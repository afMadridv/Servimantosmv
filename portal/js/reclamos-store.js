/* ============================================================
   Reclamaciones · textos y capa de datos (Supabase o localStorage)

   Los textos que el portal escribe solo (se pueden cambiar) y las
   frases que salen igual en la pantalla y en el PDF.
   Tabla «reclamaciones» (schema.sql §15), solo de administradores:
   el servidor lo exige con RLS. El número lo da el servidor.

   Depende de: Store (sesión, fotos y número) y PlanCalculos.
   ============================================================ */
(function () {
  const LS = "sm_reclamaciones";
  const C = window.PlanCalculos;

  const MAX = { lugar: 80, sitio: 80, dirigido_a: 60, constructora: 80, contrato: 40, intro: 600, titulo: 60, texto: 600,
    solicitud: 160, solicitudes: 8, plazo: 60, fotos: 12, pie: 90, respuesta: 600 };

  /* ---------- textos ---------- */
  const INTRO = "Le informamos los daños que otros contratistas causaron en el área que nuestra empresa está impermeabilizando. Estos daños nos quitan tiempo y ponen en riesgo el trabajo ya hecho.";

  const TIPOS = {
    mezcla: {
      titulo: "Mezcla sobre el manto",
      texto: "Se hicieron arreglos en los muros de la cubierta y se dejó la mezcla encima del manto ya instalado. Al secarse y retirarla, el manto se puede romper.",
    },
    plantilla: {
      titulo: "Plantilla dañada",
      texto: "La plantilla, que es la capa de mortero debajo del manto, apareció rota. Hay que repararla antes de seguir con la impermeabilización.",
    },
    manto: {
      titulo: "Manto roto",
      texto: "El manto ya instalado apareció roto. Por ahí puede entrar el agua, así que hay que repararlo y probar el área otra vez.",
    },
    sucio: {
      titulo: "Área sucia",
      texto: "El piso quedó con residuos de obra. Nuestro personal tuvo que limpiarlo, aunque no le correspondía.",
    },
    otro: { titulo: "", texto: "" },
  };

  /* las dos primeras vienen marcadas */
  const SOLICITUDES = [
    "Reparar los daños o reconocer el costo de repararlos.",
    "Proteger el área impermeabilizada y no dejar que otros trabajen encima.",
    "Limpiar el área antes de que sigamos trabajando.",
    "Reconocer el tiempo que perdió nuestro personal.",
    "Avisarnos antes de hacer otro trabajo en la cubierta.",
  ];
  const MARCADAS = 2, PLAZO = 3;

  const ESTADOS = { por_enviar: "Por enviar", enviada: "Enviada", respondida: "Respondida", resuelta: "Resuelta" };

  const numero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
  const entero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });

  /* «Ing. Carlos Pérez». Sin nombre, al cargo */
  const dirigida = (nombre) => (!nombre ? "Residente de obra" : /^(ing|arq|dra?|sra?|ingenier[oa]|arquitect[oa])\.?\s/i.test(nombre) ? nombre : `Ing. ${nombre}`);

  /* «Cristalina, torre 3, azotea» */
  function lugar(r, obras) {
    const l = C.lugarDe(r, obras);
    return [l.nombre, l.torres, r.sitio].filter(Boolean).join(", ");
  }

  /* «Perdimos 6 horas de trabajo, 2 personas pararon su labor y quedaron
     12 m² por reparar.» Devuelve [[texto, ¿resaltado?], …], o [] si no hay datos */
  function efecto({ horas, personas, area, valor }) {
    const cuanto = (n, uno, varios) => [`${numero.format(n)}\u00a0${n === 1 ? uno : varios}`, true];
    const trozos = [
      horas && [["perdimos "], cuanto(horas, "hora", "horas"), [" de trabajo"]],
      personas && [cuanto(personas, "persona", "personas"), [personas === 1 ? " paró su labor" : " pararon su labor"]],
      area && [[area === 1 ? "quedó " : "quedaron "], cuanto(area, "m²", "m²"), [" por reparar"]],
    ].filter(Boolean);
    const out = trozos.flatMap((t, i) => [...(i ? [[i === trozos.length - 1 ? " y " : ", "]] : []), ...t]);
    if (out.length) {
      out[0] = [C.mayuscula(out[0][0]), out[0][1]];
      out.push([". "]);
    }
    if (valor) out.push(["El costo de la reparación es de "], [`$\u00a0${entero.format(valor)}`, true], ["."]);
    return out;
  }

  /* lo que se pide, con el plazo de último */
  const solicitudes = (r) => [...r.solicitudes,
    ...(r.plazo ? [`Respondernos por escrito en ${r.plazo} ${r.plazo === 1 ? "día hábil" : "días hábiles"}.`] : [])];

  /* ---------- números escritos a mano ----------
     «1,5», «1.5», «1.200» y «$ 850.000». Vacío = null; lo que no es un número, NaN */
  function leerNumero(s, pesos = false, decimales = 1) {
    let t = String(s ?? "").replace(/[$\s]/g, "");
    if (!t) return null;
    if (pesos) t = t.replace(/[.,]\d{1,2}$/, "").replace(/[.,]/g, "");
    else t = (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "") : t).replace(",", ".");
    return /^\d+(\.\d+)?$/.test(t) ? Number(Number(t).toFixed(decimales)) : NaN;
  }

  /* ---------- datos ---------- */
  const sb = () => Store._cliente();
  const demo = () => Store.isDemo;
  const leer = () => { try { return JSON.parse(localStorage.getItem(LS)) ?? []; } catch { return []; } };
  function escribir(todas) {
    try { localStorage.setItem(LS, JSON.stringify(todas)); }
    catch { throw new Error("Ya no cabe más en este navegador. En el modo demo las fotos ocupan mucho."); }
  }

  const seguido = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  /* quita espacios de más, pero respeta los renglones */
  const limpio = (s) => String(s ?? "").replace(/[^\S\n]+/g, " ").replace(/ ?\n\s*/g, "\n").trim();

  /* Errores de Postgres → mensaje que entiende cualquiera */
  function traducir(error, porDefecto) {
    const texto = `${error?.message || ""} ${error?.details || ""}`;
    if (error?.code === "23503") return new Error("Esa obra ya no existe. Escoge otra.");
    if (error?.code === "42501" || /row-level security/i.test(texto))
      return new Error("Solo los administradores pueden cambiar las reclamaciones.");
    if (error?.code === "42P01" || error?.code === "PGRST205")
      return new Error("Falta crear las tablas de reclamaciones en Supabase (schema.sql, sección 15).");
    if (/failed to fetch|networkerror|load failed/i.test(texto))
      return new Error("No hay conexión. Revisa el internet e inténtalo de nuevo.");
    return new Error(error?.message || porDefecto);
  }

  /* Revisa y limpia. El error dice en qué campo fue, para que el
     formulario lleve allá a la persona. */
  function armar(f) {
    const falla = (campo, texto) => Object.assign(new Error(texto), { campo });
    const cifra = (campo, tope, pesos) => {
      const n = leerNumero(f[campo], pesos);
      if (n !== null && !(n > 0 && n <= tope)) throw falla(campo, "Escribe un número mayor que cero, o deja el campo vacío.");
      return n;
    };
    const r = {
      fecha: f.fecha, obra_id: f.obra_id || null, lugar: f.obra_id ? null : seguido(f.lugar),
      torres: f.obra_id ? [...new Set(f.torres)].sort((a, b) => a - b) : [],
      sitio: seguido(f.sitio), dirigido_a: seguido(f.dirigido_a), constructora: seguido(f.constructora), contrato: seguido(f.contrato),
      intro: limpio(f.intro) || INTRO,
      danos: f.danos.map((d) => ({
        tipo: d.tipo, titulo: seguido(d.titulo), texto: limpio(d.texto),
        fotos: d.fotos.map(({ src, pie }) => ({ src, pie: seguido(pie) })),
      })),
    };
    if (!r.obra_id && !r.lugar) throw falla("obra", "Escoge la obra, o «Otro lugar» y escribe en dónde.");
    if (!/^\d{4}-\d\d-\d\d$/.test(r.fecha)) throw falla("fecha", "Escoge la fecha.");
    if (!r.danos.length) throw falla("danos", "Escoge al menos un daño.");
    for (const d of r.danos) {
      if (!d.titulo) throw falla(`titulo-${d.tipo}`, "Escribe cómo se llama ese daño.");
      if (!d.texto) throw falla(`texto-${d.tipo}`, `Cuenta qué pasó con «${d.titulo}».`);
    }
    if (r.danos.flatMap((d) => d.fotos).length > MAX.fotos) throw falla("danos", `Son máximo ${MAX.fotos} fotos entre todos los daños.`);
    r.horas = cifra("horas", 9999);
    r.personas = cifra("personas", 999);
    if (r.personas % 1) throw falla("personas", "Las personas van en números enteros.");
    r.area = cifra("area", 999999);
    r.valor = cifra("valor", 99999999999, true);
    r.solicitudes = f.solicitudes.map(seguido).filter(Boolean);
    r.plazo = f.plazo;
    r.respuesta = limpio(f.respuesta);
    return r;
  }

  /* las últimas primero */
  async function todas() {
    let filas;
    if (demo()) filas = leer();
    else {
      const { data, error } = await sb().from("reclamaciones").select("*");
      if (error) throw traducir(error, "No se pudieron leer las reclamaciones.");
      filas = data;
    }
    return filas.sort((a, b) => b.numero.localeCompare(a.numero, "es", { numeric: true }));
  }

  async function siguienteNumero() {
    if (demo()) return `REC-${String(Math.max(0, ...leer().map((r) => Number(r.numero.slice(4)))) + 1).padStart(3, "0")}`;
    const { data, error } = await sb().rpc("siguiente_numero", { p_prefijo: "REC" });
    if (error) throw traducir(error, "No se pudo sacar el número.");
    return data;
  }

  const FALTA = "Ya no existe: alguien la borró.";
  async function cambiar(id, campos) {
    if (demo()) {
      const filas = leer(), i = filas.findIndex((x) => x.id === id);
      if (i === -1) throw new Error(FALTA);
      filas[i] = { ...filas[i], ...campos };
      escribir(filas);
      return filas[i];
    }
    const { data, error } = await sb().from("reclamaciones").update(campos).eq("id", id).select().maybeSingle();
    if (error) throw traducir(error, "No se pudo guardar.");
    if (!data) throw new Error(FALTA);
    return data;
  }

  async function crear(r) {
    r.numero = await siguienteNumero();
    if (demo()) {
      const nueva = { id: `id-${Date.now().toString(36)}`, estado: "por_enviar", estado_el: C.hoy(), ...r };
      escribir([...leer(), nueva]);
      return nueva;
    }
    const { data, error } = await sb().from("reclamaciones").insert({ ...r, estado_el: C.hoy() }).select().single();
    if (error) throw traducir(error, "No se pudo guardar.");
    return data;
  }

  /* con id cambia; sin id crea y le da número. quitadas: fotos que se
     borran cuando ya quedó guardado */
  async function guardar(datos, quitadas = []) {
    const r = armar(datos);
    const lista = await Store.conFotos(r.danos.map((d) => d.fotos), (fotos) => {
      const van = { ...r, danos: r.danos.map((d, i) => ({ ...d, fotos: fotos[i] })) };
      return datos.id ? cambiar(datos.id, van) : crear(van);
    });
    if (quitadas.length) await Store.borrarFotos(quitadas);
    return lista;
  }

  const ponerEstado = (id, estado) => cambiar(id, { estado, estado_el: C.hoy() });

  async function borrar(r) {
    if (demo()) return escribir(leer().filter((x) => x.id !== r.id));
    const { error } = await sb().from("reclamaciones").delete().eq("id", r.id);
    if (error) throw traducir(error, "No se pudo eliminar.");
    await Store.borrarFotos(r.danos.flatMap((d) => d.fotos));
  }

  window.ReclamosStore = { MAX, INTRO, TIPOS, SOLICITUDES, MARCADAS, PLAZO, ESTADOS,
    dirigida, lugar, efecto, solicitudes, leerNumero, armar, todas, guardar, ponerEstado, borrar };
})();
