/* ============================================================
   Contabilidad · capa de datos (Supabase o localStorage en demo)

   Tablas conta_* y bucket privado «contabilidad» (schema.sql §10 y §12).
   Todo es solo de administradores: el servidor lo exige con RLS.
   La lectura con IA pasa por la Edge Function «leer-factura»: la
   llave de la IA nunca llega al navegador.
   ============================================================ */
(function () {
  const BUCKET = "contabilidad";
  const FUNCION_IA = "leer-factura";
  const LS = {
    fact: "sm_conta_facturas", cuentas: "sm_conta_cuentas", terceros: "sm_conta_terceros",
    config: "sm_conta_config", seq: "sm_conta_seq", ventas: "sm_conta_ventas", mensual: "sm_conta_mensual",
  };
  const demoArchivos = new Map();   // ruta → blob URL (solo dura la sesión)
  const firmadas = new Map();       // ruta → { url, expira }

  const sb = () => Store._cliente();
  const demo = () => Store.isDemo;
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const uid = () => "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  const ahora = () => new Date().toISOString();

  const MIME = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
    pdf: "application/pdf", xml: "application/xml", zip: "application/zip",
  };

  /* Errores de Postgres → mensaje que entiende cualquiera */
  function traducir(error, porDefecto) {
    if (!error) return new Error(porDefecto);
    if (error.code === "23505") return new Error("Esa factura ya está registrada (mismo CUFE o mismo número del proveedor).");
    if (error.code === "42501" || /row-level security/i.test(error.message || ""))
      return new Error("Solo los administradores pueden usar Contabilidad.");
    if (error.code === "42703" || error.code === "PGRST204")
      return new Error("Falta actualizar las tablas de Contabilidad en Supabase (schema.sql, sección 12).");
    if (error.code === "42P01" || error.code === "PGRST205")
      return new Error("Falta crear las tablas de Contabilidad en Supabase (schema.sql, secciones 10 y 12).");
    return new Error(error.message || porDefecto);
  }

  /* numeric de Postgres → número de JS */
  function normalizarFactura(f) {
    if (!f) return f;
    const n = (v) => Number(v) || 0;
    return {
      ...f,
      subtotal: n(f.subtotal), iva: n(f.iva), otros_impuestos: n(f.otros_impuestos), total: n(f.total),
      conceptos: (Array.isArray(f.conceptos) ? f.conceptos : []).map((c) => ({
        cuenta: String(c.cuenta || ""), detalle: String(c.detalle || ""), valor: n(c.valor),
      })),
      iva_detalle: detalleIva(f),
      iva_tratamiento: f.iva_tratamiento || "descontable",
      clase: f.clase || "bien",
      afecta: f.afecta || "",
    };
  }

  const detalleIva = (f) => (Array.isArray(f.iva_detalle) ? f.iva_detalle : []).map((d) => ({
    tarifa: Number(d.tarifa) || 0, base: Number(d.base) || 0, iva: Number(d.iva) || 0,
  }));

  const NUM_VENTA = ["subtotal", "iva", "otros_impuestos", "total", "retefuente", "reteiva", "reteica"];
  function normalizarVenta(v) {
    if (!v) return v;
    const r = { ...v, iva_detalle: detalleIva(v) };
    for (const k of NUM_VENTA) r[k] = Number(v[k]) || 0;
    return r;
  }

  /* Supabase entrega máximo 1.000 filas por consulta: se pide por
     páginas para que los totales del año nunca salgan incompletos. */
  async function todasLasFilas(consulta) {
    const PAGINA = 1000, out = [];
    for (let i = 0; ; i += PAGINA) {
      const { data, error } = await consulta().range(i, i + PAGINA - 1);
      if (error) return { data: null, error };
      out.push(...data);
      if (data.length < PAGINA) return { data: out, error: null };
    }
  }

  const COLUMNAS = ["fecha", "tipo", "origen", "referencia", "cufe", "tercero_nit", "tercero_nombre",
    "detalle", "glosa", "subtotal", "iva", "otros_impuestos", "total", "conceptos", "cuenta_iva",
    "cuenta_pago", "requiere_ds", "estado", "archivo", "archivo_tipo", "extraido",
    "iva_tratamiento", "clase", "iva_detalle", "afecta"];
  const COL_VENTA = ["fecha", "tipo", "origen", "numero", "cufe", "afecta", "cliente_nit", "cliente_nombre", "detalle",
    ...NUM_VENTA, "iva_detalle", "estado", "archivo", "archivo_tipo", "extraido"];
  const fila = (f, cols = COLUMNAS) => Object.fromEntries(cols.filter((k) => k in f).map((k) => [k, f[k]]));
  const mesDe = (fecha) => String(fecha || "").slice(0, 7);          // "2026-12"
  const mesDeConsecutivo = (c) => String(c || "").slice(3, 10);     // "CC-2026-12-001" → "2026-12"

  const ContaStore = {
    get demo() { return demo(); },

    /* ---------- plan de cuentas ---------- */
    async cuentas() {
      if (demo()) return lsGet(LS.cuentas, []).slice().sort((a, b) => a.codigo.localeCompare(b.codigo));
      const { data, error } = await sb().from("conta_cuentas").select("*").order("codigo");
      if (error) throw traducir(error, "No se pudo leer el plan de cuentas.");
      return data;
    },

    /* La primera vez la tabla está vacía: se llena con la lista base. */
    async asegurarCuentasBase(base) {
      const actuales = await this.cuentas();
      if (actuales.length) return actuales;
      await this.reemplazarCuentas(base);
      return this.cuentas();
    },

    async guardarCuenta(c, codigoAnterior = null) {
      const reg = {
        codigo: String(c.codigo).replace(/\D/g, ""),
        nombre: String(c.nombre || "").trim(),
        uso: c.uso || "gasto",
        claves: String(c.claves || "").trim(),
        activa: c.activa !== false,
      };
      if (!reg.codigo || !reg.nombre) throw new Error("La cuenta necesita código y nombre.");
      if (demo()) {
        const todas = lsGet(LS.cuentas, []).filter((x) => x.codigo !== (codigoAnterior || reg.codigo));
        if (todas.some((x) => x.codigo === reg.codigo)) throw new Error("Ya existe una cuenta con ese código.");
        todas.push(reg);
        lsSet(LS.cuentas, todas);
        return reg;
      }
      if (codigoAnterior && codigoAnterior !== reg.codigo) {
        const { error: e1 } = await sb().from("conta_cuentas").insert(reg);
        if (e1) throw traducir(e1.code === "23505" ? { message: "Ya existe una cuenta con ese código." } : e1, "No se pudo guardar.");
        await sb().from("conta_cuentas").delete().eq("codigo", codigoAnterior);
        return reg;
      }
      const { error } = await sb().from("conta_cuentas").upsert(reg, { onConflict: "codigo" });
      if (error) throw traducir(error, "No se pudo guardar la cuenta.");
      return reg;
    },

    async borrarCuenta(codigo) {
      if (demo()) { lsSet(LS.cuentas, lsGet(LS.cuentas, []).filter((x) => x.codigo !== codigo)); return; }
      const { error } = await sb().from("conta_cuentas").delete().eq("codigo", codigo);
      if (error) throw traducir(error, "No se pudo borrar la cuenta.");
    },

    /* Cambia TODO el plan (lista base o el que se exporta de Siigo). */
    async reemplazarCuentas(lista) {
      const limpias = [];
      const vistos = new Set();
      for (const c of lista) {
        const codigo = String(c.codigo || "").replace(/\D/g, "");
        if (!codigo || vistos.has(codigo) || !String(c.nombre || "").trim()) continue;
        vistos.add(codigo);
        limpias.push({ codigo, nombre: String(c.nombre).trim().slice(0, 160), uso: c.uso || "otro",
          claves: String(c.claves || ""), activa: c.activa !== false });
      }
      if (!limpias.length) throw new Error("La lista no trae cuentas válidas.");
      if (demo()) { lsSet(LS.cuentas, limpias); return limpias.length; }
      const { error: e1 } = await sb().from("conta_cuentas").delete().neq("codigo", "");
      if (e1) throw traducir(e1, "No se pudo cambiar el plan de cuentas.");
      for (let i = 0; i < limpias.length; i += 500) {
        const { error } = await sb().from("conta_cuentas").insert(limpias.slice(i, i + 500));
        if (error) throw traducir(error, "No se pudo cambiar el plan de cuentas.");
      }
      return limpias.length;
    },

    /* ---------- ajustes ---------- */
    async config() {
      if (demo()) return lsGet(LS.config, {});
      const { data, error } = await sb().from("conta_config").select("clave, valor");
      if (error) throw traducir(error, "No se pudieron leer los ajustes.");
      return Object.fromEntries(data.map((r) => [r.clave, r.valor]));
    },

    async guardarConfig(valores) {
      if (demo()) { lsSet(LS.config, { ...lsGet(LS.config, {}), ...valores }); return; }
      const filas = Object.entries(valores).map(([clave, valor]) => ({ clave, valor: String(valor ?? "") }));
      const { error } = await sb().from("conta_config").upsert(filas, { onConflict: "clave" });
      if (error) throw traducir(error, "No se pudieron guardar los ajustes.");
    },

    /* ---------- terceros (proveedores) ---------- */
    async terceros() {
      if (demo()) return lsGet(LS.terceros, []).slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
      const { data, error } = await sb().from("conta_terceros").select("*").order("nombre");
      if (error) throw traducir(error, "No se pudieron leer los proveedores.");
      return data;
    },

    /* Crea o completa el proveedor. Nunca borra un dato que ya tenía
       ni cambia en_siigo (eso lo decide el usuario). */
    async guardarTercero(t) {
      const nit = String(t.nit || "").replace(/\D/g, "");
      if (nit.length < 3) return null;
      const nuevo = {
        nit, dv: String(t.dv || "").replace(/\D/g, "").slice(0, 1), tipo_doc: t.tipo_doc || "31",
        nombre: String(t.nombre || "").trim(), direccion: String(t.direccion || "").trim(),
        ciudad: String(t.ciudad || "").trim(), telefono: String(t.telefono || "").trim(),
        correo: String(t.correo || "").trim(),
      };
      const juntar = (viejo) => {
        const r = { ...viejo };
        for (const [k, v] of Object.entries(nuevo)) if (v && (!r[k] || k === "nombre")) r[k] = v;
        return r;
      };
      if (demo()) {
        const todos = lsGet(LS.terceros, []);
        const i = todos.findIndex((x) => x.nit === nit);
        if (i === -1) todos.push({ ...nuevo, en_siigo: false, created_at: ahora() });
        else todos[i] = juntar(todos[i]);
        lsSet(LS.terceros, todos);
        return todos.find((x) => x.nit === nit);
      }
      const { data: viejo } = await sb().from("conta_terceros").select("*").eq("nit", nit).maybeSingle();
      const reg = viejo ? juntar(viejo) : { ...nuevo, en_siigo: false };
      delete reg.created_at; delete reg.updated_at;
      const { data, error } = await sb().from("conta_terceros").upsert(reg, { onConflict: "nit" }).select().single();
      if (error) throw traducir(error, "No se pudo guardar el proveedor.");
      return data;
    },

    async marcarEnSiigo(nits, valor = true) {
      if (!nits.length) return;
      if (demo()) {
        lsSet(LS.terceros, lsGet(LS.terceros, []).map((t) => (nits.includes(t.nit) ? { ...t, en_siigo: valor } : t)));
        return;
      }
      const { error } = await sb().from("conta_terceros").update({ en_siigo: valor }).in("nit", nits);
      if (error) throw traducir(error, "No se pudo marcar.");
    },

    /* ---------- facturas ---------- */
    async facturasDelAnio(anio) {
      if (demo()) {
        return lsGet(LS.fact, [])
          .filter((f) => String(f.fecha).startsWith(`${anio}-`))
          .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.consecutivo.localeCompare(b.consecutivo))
          .map(normalizarFactura);
      }
      const { data, error } = await todasLasFilas(() => sb().from("conta_facturas").select("*")
        .gte("fecha", `${anio}-01-01`).lte("fecha", `${anio}-12-31`)
        .order("fecha").order("consecutivo"));
      if (error) throw traducir(error, "No se pudieron leer las facturas.");
      return data.map(normalizarFactura);
    },

    async _consecutivo(fecha) {
      if (demo()) {
        const seq = lsGet(LS.seq, {});
        const p = `CC-${mesDe(fecha)}`;
        seq[p] = (seq[p] || 0) + 1;
        lsSet(LS.seq, seq);
        return `${p}-${String(seq[p]).padStart(3, "0")}`;
      }
      const { data, error } = await sb().rpc("siguiente_consecutivo_conta", { p_fecha: fecha });
      if (error) throw traducir(error, "No se pudo asignar el consecutivo.");
      return data;
    },

    /* Sin id crea (con consecutivo nuevo); con id actualiza. Si la
       fecha cambia de mes, la factura toma consecutivo de su nuevo mes. */
    async guardarFactura(f) {
      const reg = fila(f);
      const cambioDeMes = f.id && f.consecutivo && mesDeConsecutivo(f.consecutivo) !== mesDe(f.fecha);
      if (!f.id || cambioDeMes) reg.consecutivo = await this._consecutivo(f.fecha);
      if (demo()) {
        const todas = lsGet(LS.fact, []);
        const choca = todas.find((x) => x.id !== f.id && (
          (reg.cufe && x.cufe === reg.cufe) ||
          (reg.tercero_nit && reg.referencia && x.tercero_nit === reg.tercero_nit &&
            String(x.referencia).toUpperCase() === String(reg.referencia).toUpperCase())));
        if (choca) throw traducir({ code: "23505" });
        if (f.id) {
          const i = todas.findIndex((x) => x.id === f.id);
          if (i === -1) throw new Error("Factura no encontrada.");
          todas[i] = { ...todas[i], ...reg, updated_at: ahora() };
          lsSet(LS.fact, todas);
          return normalizarFactura(todas[i]);
        }
        const nueva = { id: uid(), ...reg, created_at: ahora(), updated_at: ahora() };
        todas.push(nueva);
        lsSet(LS.fact, todas);
        return normalizarFactura(nueva);
      }
      const q = f.id
        ? sb().from("conta_facturas").update(reg).eq("id", f.id)
        : sb().from("conta_facturas").insert(reg);
      const { data, error } = await q.select().single();
      if (error) throw traducir(error, "No se pudo guardar la factura.");
      return normalizarFactura(data);
    },

    async borrarFactura(f) {
      if (demo()) {
        lsSet(LS.fact, lsGet(LS.fact, []).filter((x) => x.id !== f.id));
      } else {
        const { error } = await sb().from("conta_facturas").delete().eq("id", f.id);
        if (error) throw traducir(error, "No se pudo borrar la factura.");
      }
      if (f.archivo) await this.borrarArchivo(f.archivo);
    },

    /* ¿Ya existe? Por CUFE o por NIT + número del proveedor. */
    async duplicado({ cufe = "", nit = "", referencia = "", excluirId = null }) {
      const ref = String(referencia || "").trim().toUpperCase();
      if (demo()) {
        return lsGet(LS.fact, []).find((x) => x.id !== excluirId && (
          (cufe && x.cufe === cufe) ||
          (nit && ref && x.tercero_nit === nit && String(x.referencia).toUpperCase() === ref))) || null;
      }
      if (cufe) {
        const { data } = await sb().from("conta_facturas").select("id, consecutivo, fecha, referencia, tercero_nombre")
          .eq("cufe", cufe).limit(1);
        const hit = (data || []).find((x) => x.id !== excluirId);
        if (hit) return hit;
      }
      if (nit && ref) {
        const { data } = await sb().from("conta_facturas").select("id, consecutivo, fecha, referencia, tercero_nombre")
          .eq("tercero_nit", nit).ilike("referencia", ref.replace(/[%_\\]/g, "\\$&")).limit(2);
        const hit = (data || []).find((x) => x.id !== excluirId);
        if (hit) return hit;
      }
      return null;
    },

    /* La factura que corrige una nota crédito (para devolver por la
       misma cuenta y con el mismo tratamiento del IVA). */
    async facturaOriginal(nit, referencia) {
      const ref = String(referencia || "").trim().toUpperCase();
      if (!nit || !ref) return null;
      if (demo()) {
        return normalizarFactura(lsGet(LS.fact, []).find((x) => x.tercero_nit === nit && x.tipo !== "nota_credito" &&
          String(x.referencia).toUpperCase() === ref)) || null;
      }
      const { data } = await sb().from("conta_facturas").select("*").eq("tercero_nit", nit).neq("tipo", "nota_credito")
        .ilike("referencia", ref.replace(/[%_\\]/g, "\\$&")).limit(1);
      return data?.[0] ? normalizarFactura(data[0]) : null;
    },

    /* La cuenta que se usó la última vez con este proveedor (la
       memoria del portal: lo que ya revisó una persona). */
    async ultimaCuentaDe(nit) {
      if (!nit) return "";
      if (demo()) {
        const f = lsGet(LS.fact, []).filter((x) => x.tercero_nit === nit && x.estado === "revisada")
          .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
        return f?.conceptos?.[0]?.cuenta || "";
      }
      const { data } = await sb().from("conta_facturas").select("conceptos")
        .eq("tercero_nit", nit).eq("estado", "revisada").order("fecha", { ascending: false }).limit(1);
      return data?.[0]?.conceptos?.[0]?.cuenta || "";
    },

    /* ---------- ventas (se emiten en Siigo; aquí solo se leen) ---------- */
    async ventasDelAnio(anio) {
      if (demo()) {
        return lsGet(LS.ventas, []).filter((v) => String(v.fecha).startsWith(`${anio}-`))
          .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero)).map(normalizarVenta);
      }
      const { data, error } = await todasLasFilas(() => sb().from("conta_ventas").select("*")
        .gte("fecha", `${anio}-01-01`).lte("fecha", `${anio}-12-31`).order("fecha").order("numero").order("id"));
      if (error) throw traducir(error, "No se pudieron leer las ventas.");
      return data.map(normalizarVenta);
    },

    /* ¿Ya existe? Por CUFE o por tipo + número. */
    async ventaDuplicada({ cufe = "", tipo = "factura", numero = "", excluirId = null }) {
      const num = String(numero || "").trim().toUpperCase();
      if (demo()) {
        return lsGet(LS.ventas, []).find((x) => x.id !== excluirId && ((cufe && x.cufe === cufe) ||
          (num && x.tipo === tipo && String(x.numero).toUpperCase() === num))) || null;
      }
      const buscar = async (q) => {
        const { data, error } = await q.limit(2);
        if (error) throw traducir(error, "No se pudo revisar si la venta ya existe.");
        return data.find((x) => x.id !== excluirId) || null;
      };
      const base = () => sb().from("conta_ventas").select("id, numero, fecha");
      return (cufe && await buscar(base().eq("cufe", cufe))) ||
        (num && await buscar(base().eq("tipo", tipo).ilike("numero", num.replace(/[%_\\]/g, "\\$&")))) || null;
    },

    async guardarVenta(v) {
      const reg = fila(v, COL_VENTA);
      const repetida = () => new Error("Esa venta ya está registrada (mismo CUFE o mismo número).");
      if (demo()) {
        if (await this.ventaDuplicada({ ...reg, excluirId: v.id || null })) throw repetida();
        const todas = lsGet(LS.ventas, []);
        const i = v.id ? todas.findIndex((x) => x.id === v.id) : -1;
        if (v.id && i === -1) throw new Error("Venta no encontrada.");
        const nueva = i === -1 ? { id: uid(), ...reg, created_at: ahora() } : { ...todas[i], ...reg };
        nueva.updated_at = ahora();
        if (i === -1) todas.push(nueva); else todas[i] = nueva;
        lsSet(LS.ventas, todas);
        return normalizarVenta(nueva);
      }
      const q = v.id ? sb().from("conta_ventas").update(reg).eq("id", v.id) : sb().from("conta_ventas").insert(reg);
      const { data, error } = await q.select().single();
      if (error) throw error.code === "23505" ? repetida() : traducir(error, "No se pudo guardar la venta.");
      return normalizarVenta(data);
    },

    async borrarVenta(v) {
      if (demo()) lsSet(LS.ventas, lsGet(LS.ventas, []).filter((x) => x.id !== v.id));
      else {
        const { error } = await sb().from("conta_ventas").delete().eq("id", v.id);
        if (error) throw traducir(error, "No se pudo borrar la venta.");
      }
      if (v.archivo) await this.borrarArchivo(v.archivo);
    },

    /* ---------- registro mensual (nómina, intereses…) ---------- */
    async mensualDelAnio(anio) {
      if (demo()) return lsGet(LS.mensual, []).filter((m) => m.mes.startsWith(`${anio}-`));
      const { data, error } = await sb().from("conta_mensual").select("mes, concepto, valor")
        .gte("mes", `${anio}-01`).lte("mes", `${anio}-12`);
      if (error) throw traducir(error, "No se pudo leer el registro mensual.");
      return data.map((m) => ({ ...m, valor: Number(m.valor) || 0 }));
    },

    /* valores: { nomina: 1000, … } del mes «2026-03» */
    async guardarMensual(mes, valores) {
      const filas = Object.entries(valores).map(([concepto, valor]) => ({ mes, concepto, valor: Number(valor) || 0 }));
      if (demo()) {
        lsSet(LS.mensual, [...lsGet(LS.mensual, []).filter((m) => m.mes !== mes || !(m.concepto in valores)), ...filas]);
        return;
      }
      const { error } = await sb().from("conta_mensual").upsert(filas, { onConflict: "mes,concepto" });
      if (error) throw traducir(error, "No se pudo guardar el registro mensual.");
    },

    /* ---------- originales en el bucket privado ---------- */
    async subirArchivo(blob, nombre) {
      const ext = (String(nombre).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "bin";
      const tipo = MIME[ext];
      if (!tipo) throw new Error("Tipo de archivo no admitido.");
      if (blob.size > 15 * 1024 * 1024) throw new Error("El archivo pesa más de 15 MB.");
      const perfil = Store.getProfile();
      const ruta = `${perfil.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      if (demo()) {
        demoArchivos.set(ruta, URL.createObjectURL(blob));
        return { ruta, tipo };
      }
      const { error } = await sb().storage.from(BUCKET).upload(ruta, blob, { contentType: tipo });
      if (error) throw traducir(error, "No se pudo subir el archivo.");
      return { ruta, tipo };
    },

    async urlArchivo(ruta) {
      if (!ruta) return "";
      if (demo()) return demoArchivos.get(ruta) || "";
      const hit = firmadas.get(ruta);
      if (hit && hit.expira > Date.now()) return hit.url;
      const { data, error } = await sb().storage.from(BUCKET).createSignedUrl(ruta, 3600);
      if (error) throw traducir(error, "No se pudo abrir el archivo.");
      firmadas.set(ruta, { url: data.signedUrl, expira: Date.now() + 3300 * 1000 });
      return data.signedUrl;
    },

    async borrarArchivo(ruta) {
      if (!ruta) return;
      if (demo()) { demoArchivos.delete(ruta); return; }
      try { await sb().storage.from(BUCKET).remove([ruta]); }
      catch (e) { console.warn("No se pudo borrar el original:", e); }
    },

    /* ---------- lectura con IA (Edge Function) ---------- */
    async leerConIA(ruta) {
      if (demo()) throw new Error("En modo demo no hay lectura con IA: escribe los datos a mano.");
      const { data, error } = await sb().functions.invoke(FUNCION_IA, { body: { ruta } });
      if (error) {
        let msg = "";
        try { msg = (await error.context.json()).error; } catch (_) { /* sin cuerpo */ }
        if (!msg && /not found|404/i.test(error.message || ""))
          msg = "La función «leer-factura» no está desplegada en Supabase.";
        throw new Error(msg || "No se pudo leer la factura con la IA.");
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
  };

  window.ContaStore = ContaStore;
})();
