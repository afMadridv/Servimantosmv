/* ============================================================
   Obras y trabajadores · capa de datos (Supabase o localStorage)

   Las listas que comparten el Planeador, las Reclamaciones y el
   Inventario. Tablas «obras» y «trabajadores» (schema.sql §13),
   solo de administradores: el servidor lo exige con RLS.
   ============================================================ */
(function () {
  const LS = { obras: "sm_obras", trabajadores: "sm_trabajadores", plan: "sm_plan_trabajos" };
  const MAX_TORRES = 100;
  const MAX_NOMBRE = 60;

  /* El color de cada obra lo pone el portal. Todos aguantan texto
     blanco encima y ninguno es naranja: ese es el de «pendiente». */
  const COLORES = ["#185fa5", "#0f6e56", "#993556", "#5b4bb5", "#0b6b82", "#7a4b2a",
    "#4d6b1a", "#8a2f8f", "#9b2f2f", "#44546a", "#7a5a00", "#2f3f9e"];

  /* las mismas cuatro que deja puestas el schema.sql */
  const DE_ARRANQUE = [
    { nombre: "Cristalina", torres: 17 }, { nombre: "El Lago", torres: 0 },
    { nombre: "Natura", torres: 0 }, { nombre: "Marisma", torres: 0 },
  ];

  const sb = () => Store._cliente();
  const demo = () => Store.isDemo;
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const uid = () => "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

  const limpio = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const igual = (a, b) => a.toLowerCase() === b.toLowerCase();

  /* primero lo activo; dentro de cada grupo, por nombre */
  const ordenar = (lista, activo) => lista.slice().sort((a, b) =>
    (b[activo] - a[activo]) || a.nombre.localeCompare(b.nombre, "es", { numeric: true }));

  /* el primer color sin usar; si ya se usaron todos, el menos repetido */
  function siguienteColor(obras) {
    const veces = (c) => obras.filter((o) => o.color === c).length;
    return COLORES.reduce((mejor, c) => (veces(c) < veces(mejor) ? c : mejor));
  }

  /* Errores de Postgres → mensaje que entiende cualquiera */
  function traducir(error, que, porDefecto) {
    if (error?.code === "23505") return new Error(`Ya hay ${que} con ese nombre.`);
    // tiene trabajos en el plan: llega uno u otro según la versión de Postgres
    if (error?.code === "23503" || error?.code === "23001")
      return new Error("No se puede eliminar porque ya tiene trabajos en el plan. Desmarca la casilla de arriba y guarda: deja de salir y no se pierde lo hecho.");
    if (error?.code === "42501" || /row-level security/i.test(error?.message || ""))
      return new Error("Solo los administradores pueden cambiar las obras y los trabajadores.");
    if (error?.code === "42P01" || error?.code === "PGRST205")
      return new Error("Falta crear las tablas de obras en Supabase (schema.sql, sección 13).");
    if (/failed to fetch|networkerror|load failed/i.test(error?.message || ""))
      return new Error("No hay conexión. Revisa el internet e inténtalo de nuevo.");
    return new Error(error?.message || porDefecto);
  }

  /* Las dos listas funcionan igual: solo cambia la tabla y los campos. */
  function lista({ tabla, clave, activo, que, enPlan, sembrar, armar }) {
    const leer = () => {
      const g = lsGet(clave, null);
      if (g) return g;
      lsSet(clave, sembrar());
      return lsGet(clave, []);
    };
    return {
      async todas() {
        if (demo()) return ordenar(leer(), activo);
        const { data, error } = await sb().from(tabla).select("*");
        if (error) throw traducir(error, que, "No se pudo leer la lista.");
        return ordenar(data, activo);
      },

      /* con id actualiza; sin id crea */
      async guardar(datos) {
        const reg = armar(datos);
        reg.nombre = limpio(datos.nombre);
        reg[activo] = datos[activo] !== false;
        if (!reg.nombre) throw new Error("Escribe el nombre.");
        if (reg.nombre.length > MAX_NOMBRE) throw new Error(`El nombre es muy largo (máximo ${MAX_NOMBRE} letras).`);
        if (demo()) {
          const todas = leer();
          if (todas.some((x) => x.id !== datos.id && igual(x.nombre, reg.nombre))) throw traducir({ code: "23505" }, que);
          const i = datos.id ? todas.findIndex((x) => x.id === datos.id) : -1;
          if (datos.id && i === -1) throw new Error("Ya no existe: alguien la borró.");
          const nueva = i === -1 ? { id: uid(), ...reg } : { ...todas[i], ...reg };
          if (i === -1) todas.push(nueva); else todas[i] = nueva;
          lsSet(clave, todas);
          return nueva;
        }
        const q = datos.id ? sb().from(tabla).update(reg).eq("id", datos.id) : sb().from(tabla).insert(reg);
        const { data, error } = await q.select().maybeSingle();
        if (error) throw traducir(error, que, "No se pudo guardar.");
        if (!data) throw new Error("Ya no existe: alguien la borró.");
        return data;
      },

      async borrar(id) {
        if (demo()) {
          if (lsGet(LS.plan, []).some((t) => t[enPlan] === id)) throw traducir({ code: "23503" });
          lsSet(clave, leer().filter((x) => x.id !== id));
          return;
        }
        const { error } = await sb().from(tabla).delete().eq("id", id);
        if (error) throw traducir(error, que, "No se pudo eliminar.");
      },
    };
  }

  window.ObrasStore = {
    MAX_TORRES, MAX_NOMBRE, COLORES, siguienteColor,
    obras: lista({
      tabla: "obras", clave: LS.obras, activo: "activa", que: "una obra", enPlan: "obra_id",
      sembrar: () => DE_ARRANQUE.map((o, i) => ({ id: uid(), ...o, color: COLORES[i], activa: true })),
      armar: ({ torres, color }) => {
        const n = Number(torres);
        if (!Number.isInteger(n) || n < 0 || n > MAX_TORRES) throw new Error(`Las torres van de 0 a ${MAX_TORRES}.`);
        return { torres: n, color };
      },
    }),
    trabajadores: lista({
      tabla: "trabajadores", clave: LS.trabajadores, activo: "activo", que: "un trabajador", enPlan: "trabajador_id",
      sembrar: () => [],
      armar: () => ({}),
    }),
  };
})();
