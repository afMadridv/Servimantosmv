/* ============================================================
   Plan semanal · capa de datos (Supabase o localStorage)

   Tablas «plan_semanas» y «plan_trabajos» (schema.sql §14), solo
   de administradores: el servidor lo exige con RLS. Cada guardado
   va en una sola orden: queda todo o no queda nada.

   Depende de: Store (sesión y fotos) y PlanCalculos.
   ============================================================ */
(function () {
  const LS = { semanas: "sm_plan_semanas", trabajos: "sm_plan_trabajos" };
  const C = window.PlanCalculos;

  const MAX = { tarea: 500, materiales: 500, notas: 500, falta: 300, lugar: 80, revisar: 40, revisiones: 20, fotos: 4, pie: 90 };
  const REVISAR = ["Sifones", "Medias cañas", "Traslapos", "Limpieza", "Prueba de agua"];

  const sb = () => Store._cliente();
  const demo = () => Store.isDemo;
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  /* El id lo pone el portal: así partir un trabajo en varios días es una
     sola orden. Sin randomUUID (navegador viejo) se arma a mano. */
  const uid = () => (crypto.randomUUID ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
      (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

  /* quita espacios de más, pero respeta los renglones */
  const limpio = (s) => String(s ?? "").replace(/[^\S\n]+/g, " ").replace(/ ?\n[\s]*/g, "\n").trim();
  const enOrden = (nums) => [...new Set(nums)].sort((a, b) => a - b);
  const porDia = (a, b) => a.dias[0] - b.dias[0];

  /* Errores de Postgres → mensaje que entiende cualquiera */
  function traducir(error, porDefecto) {
    const texto = `${error?.message || ""} ${error?.details || ""}`;
    const dia = /plan_trabajos_dia_(\d)/.exec(texto);
    if (dia) return new Error(`Ese trabajador ya tiene trabajo el ${C.DIAS[dia[1]]}. Quizá lo acaban de agregar: cierra y mira la semana otra vez.`);
    if (/plan_trabajos_viene_de/.test(texto)) return new Error("Ese pendiente ya se había pasado a la semana siguiente.");
    if (error?.code === "23503") return new Error("Esa obra o ese trabajador ya no existe. Cierra y vuelve a abrir la semana.");
    if (error?.code === "42501" || /row-level security/i.test(texto))
      return new Error("Solo los administradores pueden cambiar el plan.");
    if (error?.code === "42P01" || error?.code === "PGRST205")
      return new Error("Falta crear las tablas del plan en Supabase (schema.sql, sección 14).");
    if (/failed to fetch|networkerror|load failed/i.test(texto))
      return new Error("No hay conexión. Revisa el internet e inténtalo de nuevo.");
    return new Error(error?.message || porDefecto);
  }

  /* Revisa y limpia una fila. El error dice qué campo y qué fila fue,
     para que el formulario lleve allá a la persona. */
  function armar(f, i) {
    const falla = (campo, texto) => Object.assign(new Error(texto), { campo, fila: i });
    const fila = {
      id: f.id || uid(), semana: f.semana, trabajador_id: f.trabajador_id, dias: enOrden(f.dias),
      obra_id: f.obra_id || null, lugar: f.obra_id ? null : limpio(f.lugar).replace(/\n/g, " "),
      torres: f.obra_id ? enOrden(f.torres) : [],
      tarea: limpio(f.tarea), revisar: f.revisar, materiales: limpio(f.materiales), notas: limpio(f.notas),
      hecho: !!f.hecho, falta: f.hecho ? "" : limpio(f.falta),
      fotos: (f.fotos || []).map(({ src, pie }) => ({ src, pie: limpio(pie) })),
      viene_de: f.viene_de || null,
    };
    if (!fila.trabajador_id) throw falla("quien", "Escoge quién va.");
    if (!fila.dias.length) throw falla("dias", "Escoge al menos un día.");
    if (!fila.obra_id && !fila.lugar) throw falla("obra", "Escoge la obra, o «Otro lugar» y escribe en dónde.");
    if (!fila.tarea) throw falla("tarea", "Escribe qué hay que hacer.");
    for (const k of ["tarea", "materiales", "notas", "falta"])
      if (fila[k].length > MAX[k]) throw falla(k, `Ese texto es muy largo (máximo ${MAX[k]} letras).`);
    if (fila.fotos.length > MAX.fotos) throw falla("fotos", `Son máximo ${MAX.fotos} fotos por trabajo.`);
    return fila;
  }

  /* ---------- leer ----------
     Trae también la semana siguiente: hace falta para saber a qué día
     se pasó un pendiente y si hay campo para pasarlo. */
  async function semana(lunes) {
    const sigue = C.sumar(lunes, 7);
    let filas, op;
    if (demo()) {
      filas = lsGet(LS.trabajos, []).filter((t) => t.semana === lunes || t.semana === sigue);
      op = lsGet(LS.semanas, []).find((s) => s.lunes === lunes);
    } else {
      const [t, s] = await Promise.all([
        sb().from("plan_trabajos").select("*").in("semana", [lunes, sigue]),
        sb().from("plan_semanas").select("*").eq("lunes", lunes).maybeSingle(),
      ]);
      if (t.error || s.error) throw traducir(t.error || s.error, "No se pudo leer la semana.");
      filas = t.data;
      op = s.data;
    }
    return {
      lunes,
      domingo: op?.domingo ?? false,
      aviso: op?.aviso ?? true,
      trabajos: filas.filter((t) => t.semana === lunes).sort(porDia),
      siguientes: filas.filter((t) => t.semana === sigue).sort(porDia),
    };
  }

  /* Lo que ya se ha puesto en «Qué revisar», para ofrecerlo otra vez.
     Si falla, quedan las de siempre: no es motivo para no planear. */
  async function revisiones() {
    const filas = demo() ? lsGet(LS.trabajos, []).slice().reverse()
      : (await sb().from("plan_trabajos").select("revisar").order("created_at", { ascending: false }).limit(200)).data || [];
    const vistas = new Map(REVISAR.map((r) => [r.toLowerCase(), r]));
    for (const r of filas.flatMap((f) => f.revisar))
      if (vistas.size < 24 && !vistas.has(r.toLowerCase())) vistas.set(r.toLowerCase(), r);
    return [...vistas.values()];
  }

  /* ---------- guardar ---------- */
  async function opciones(lunes, { domingo, aviso }) {
    if (demo()) {
      lsSet(LS.semanas, [...lsGet(LS.semanas, []).filter((s) => s.lunes !== lunes), { lunes, domingo, aviso }]);
      return;
    }
    const { error } = await sb().from("plan_semanas").upsert({ lunes, domingo, aviso });
    if (error) throw traducir(error, "No se pudo guardar.");
  }

  const borrarFotos = (fotos) => Store._deleteImages({ data: { hojas: [{ fotos }] } });

  /* Crea o cambia varios trabajos a la vez. Si uno ya existía va de
     primero: al partirlo, suelta sus días antes de que los tome otro.
     «quitadas»: fotos que se borran cuando ya quedó guardado. */
  async function guardar(filas, quitadas = []) {
    const limpias = filas.map(armar);
    const subidas = [];
    try {
      for (const f of limpias) {
        const r = await Promise.allSettled(f.fotos.map(async ({ src, pie }) => {
          if (demo() || !src.startsWith("data:")) return { src, pie };
          const ruta = await Store.uploadImage(src);
          subidas.push({ src: ruta });
          return { src: ruta, pie };
        }));
        if (r.some((x) => x.status === "rejected")) throw new Error("No se pudieron subir las fotos. Revisa el internet e inténtalo de nuevo.");
        f.fotos = r.map((x) => x.value);
      }
      const listas = demo() ? guardarDemo(limpias) : await guardarNube(limpias);
      if (quitadas.length) await borrarFotos(quitadas);
      return listas;
    } catch (e) {
      if (subidas.length) await borrarFotos(subidas);   // que no queden fotos de algo que no se guardó
      throw e;
    }
  }

  async function guardarNube(filas) {
    const { data, error } = await sb().from("plan_trabajos").upsert(filas).select();
    if (error) throw traducir(error, "No se pudo guardar.");
    return data;
  }

  /* las mismas reglas que pone la base de datos */
  function guardarDemo(filas) {
    const ids = filas.map((f) => f.id);
    const todas = [...lsGet(LS.trabajos, []).filter((t) => !ids.includes(t.id)), ...filas];
    const vistos = new Set();
    for (const t of todas) {
      const claves = t.dias.map((d) => [`${t.trabajador_id} ${t.semana} ${d}`, `plan_trabajos_dia_${d}`]);
      if (t.viene_de) claves.push([t.viene_de, "plan_trabajos_viene_de_key"]);
      for (const [clave, regla] of claves) {
        if (vistos.has(clave)) throw traducir({ code: "23505", message: regla });
        vistos.add(clave);
      }
    }
    try { lsSet(LS.trabajos, todas); }
    catch { throw new Error("Ya no cabe más en este navegador. En el modo demo las fotos ocupan mucho."); }
    return filas;
  }

  async function borrar(trabajos) {
    const ids = trabajos.map((t) => t.id);
    if (demo()) {
      lsSet(LS.trabajos, lsGet(LS.trabajos, []).filter((t) => !ids.includes(t.id))
        .map((t) => (ids.includes(t.viene_de) ? { ...t, viene_de: null } : t)));
      return;
    }
    const { error } = await sb().from("plan_trabajos").delete().in("id", ids);
    if (error) throw traducir(error, "No se pudo eliminar.");
    await borrarFotos(trabajos.flatMap((t) => t.fotos));
  }

  window.PlanStore = { MAX, REVISAR, semana, revisiones, opciones, guardar, borrar };
})();
