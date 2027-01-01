/* ============================================================
   Inventario · textos y capa de datos (Supabase o localStorage)

   Qué hay en cada obra: torre (azotea o apartamento), bodega u otro
   lugar. Tablas «inventario» e «inventario_cambios» (schema.sql §16),
   solo de administradores: el servidor lo exige con RLS, hace las
   cuentas y pone la fecha y quién hizo cada cambio.

   Depende de: Store (sesión y fotos), PlanCalculos y ReclamosStore
   (leer números escritos a mano).
   ============================================================ */
(function () {
  const LS = { todo: "sm_inventario", cambios: "sm_inventario_cambios" };
  const C = window.PlanCalculos;
  const MAX = { apto: 12, lugar: 80, articulo: 60, unidad: 20, nota: 200, cantidad: 999999 };
  const PAGINA = 100;      // cambios que se traen por tanda

  const TIPOS = { material: "Material", herramienta: "Herramienta", equipo: "Equipo" };
  const UNIDADES = ["unidad", "rollo", "cuñete", "galón", "bulto", "kilo", "metro", "par", "caja"];
  /* lo de siempre, para no escribirlo la primera vez */
  const COMUNES = [["Manto asfáltico", "material", "rollo"], ["Imprimante", "material", "cuñete"], ["Soplete", "herramienta", "unidad"],
    ["Pipeta de gas", "equipo", "unidad"], ["Rodillo", "herramienta", "unidad"], ["Guantes", "herramienta", "par"], ["Extensión", "equipo", "unidad"]]
    .map(([articulo, tipo, unidad]) => ({ articulo, tipo, unidad }));

  /* ---------- cantidades y unidades ----------
     Se guardan en singular. De «bolsa de 5 kg» cambia la primera palabra. */
  const numero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
  const primera = (u, f) => u.replace(/^\S+/, f);
  const TILDES = { á: "a", é: "e", í: "i", ó: "o", ú: "u" };

  const plural = (u) => primera(u, (p) =>
    (!/[aeiouáéíóú]/i.test(p) || /[^\p{L}]$/u.test(p) ? p                                  // kg, ml, m²
      : /[áéíóú]n$/.test(p) ? p.slice(0, -2) + TILDES[p.at(-2)] + "nes"
      : /z$/.test(p) ? `${p.slice(0, -1)}ces`
      : /[aeiouáéíóú]$/.test(p) ? `${p}s` : /s$/.test(p) ? p : `${p}es`));

  /* quien escribe «baldes» o «paneles» quiere decir «balde» y «panel» */
  const CON_E = /^(bald|sobr|mold|tanqu|bloqu|empaqu|paquet|estuch|aceit|cofr|cabl|alambr|broch|envas|pliegu|bot)es$/;
  const singular = (u) => primera(u, (p) =>
    (CON_E.test(p) ? p.slice(0, -1)
      : /ones$/.test(p) ? `${p.slice(0, -4)}ón` : /ces$/.test(p) ? `${p.slice(0, -3)}z`
      : /([aeo][nrld]|il|dad)es$/.test(p) ? p.slice(0, -2) : /[aeiouáéíóú]s$/.test(p) ? p.slice(0, -1) : p));

  const unidad = (n, u) => (n === 1 ? u : plural(u));
  const cuanto = (n, u) => `${numero.format(n)}\u00a0${unidad(n, u)}`;
  const redondo = (n) => Math.round(n * 100) / 100;

  /* ---------- en dónde ---------- */
  /* «Torre 3, azotea», «Torre 5, apartamento 402», «Bodega» */
  const sitio = (i) => (i.torre ? `Torre ${i.torre}, ${i.apto ? `apartamento ${i.apto}` : "azotea"}` : i.lugar);
  /* igual que sitio_inventario() en el servidor: «Cristalina, torre 3, azotea» */
  const sitioEntero = (i, obras) => [obras.find((o) => o.id === i.obra_id)?.nombre, i.torre ? C.mayuscula(sitio(i)).replace("T", "t") : i.lugar].filter(Boolean).join(", ");

  /* ---------- el dibujo del sitio ----------
     La torre del Planeador, en 3D, con lo naranja donde está guardado: la
     azotea o la ventana del apartamento. La bodega es una casa baja.
     [[parte, trazo], …] en un lienzo de 54 × 84; lo usan la pantalla y el PDF. */
  const cara = (x, y, m) => (u, v) => `${x + u} ${+(y + m * u + v).toFixed(2)}`;
  const cuadro = (en, u, v, an, al) => `M${en(u, v)}L${en(u + an, v)}L${en(u + an, v + al)}L${en(u, v + al)}Z`;
  const IZQ = cara(2, 13.5, .5227), DER = cara(24, 25, -.5227), CASA = cara(24, 58, -.5227);
  const SOMBRA = ["sombra", "M24 82 46 70.5 54 74.7 34 84Z"];
  const TORRE = [["izq", "M2 13.5 24 25V82L2 70.5Z"], ["der", "M46 13.5 24 25V82L46 70.5Z"], ["borde", "M24 2 46 13.5 24 25 2 13.5Z"], ["fondo", "M24 3.4 43.3 13.5 24 23.6 4.7 13.5Z"]];
  const AZOTEA = "M24 5.8 41 14.7 24 23.6 7 14.7Z";
  const PISOS = [45.5, 36, 26.5, 17, 7.5];      // de abajo arriba

  /* «402» está en el 4; del quinto para arriba, la ventana más alta */
  const piso = (apto) => Math.min(PISOS.length, Math.max(1, Math.floor((parseInt(String(apto).replace(/\D/g, ""), 10) || 0) / 100)));

  function dibujo({ torre, apto }) {
    if (!torre) return [SOMBRA, ["izq", "M2 46.5 24 58V82L2 70.5Z"], ["der", "M46 46.5 35 39.25 24 58V82L46 70.5Z"], ["borde", "M2 46.5 24 58 35 39.25 13 27.75Z"], ["luz", cuadro(CASA, 7, 4.5, 8.5, 19.5)]];
    const luz = apto && PISOS[piso(apto) - 1], de = (en) => PISOS.flatMap((v) => [4, 12.5].filter((u) => en === DER || u !== 12.5 || v !== luz).map((u) => cuadro(en, u, v, 5.5, 5.5))).join("");
    return [SOMBRA, ...TORRE, ["vent", de(IZQ)], ["ventder", de(DER)], [apto === null ? "luz" : "techo", AZOTEA], ...(luz ? [["luz", cuadro(IZQ, 11.5, luz - 1, 7.5, 7.5)]] : [])];
  }

  const OTROS = { id: null, nombre: "Otros lugares", color: C.COLOR_OTRO };
  const claveSitio = (i) => JSON.stringify([i.obra_id, i.torre, i.apto?.toLowerCase() ?? null, i.lugar?.toLowerCase() ?? null]);
  const porNombre = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true });

  const poco = (i) => i.minimo !== null && i.cantidad <= i.minimo;
  /* lo que se acabó sale de la lista, salvo lo que tiene un mínimo: eso hay que reponerlo */
  const vigente = (i) => i.cantidad > 0 || i.minimo !== null;

  /* [{ obra, sitios: [{ clave, nombre, de, articulos }] }], en orden */
  function grupos(todo, obras) {
    const out = [];
    for (const obra of [...obras, OTROS]) {
      const suyos = todo.filter((i) => i.obra_id === obra.id);
      if (!suyos.length) continue;
      const por = new Map();
      for (const i of suyos) {
        const k = claveSitio(i);
        if (!por.has(k)) por.set(k, { clave: k, nombre: sitio(i), de: i, articulos: [] });
        por.get(k).articulos.push(i);
      }
      const sitios = [...por.values()].sort((a, b) => (a.de.torre ?? 999) - (b.de.torre ?? 999) || porNombre(a.de.apto, b.de.apto) || porNombre(a.nombre, b.nombre));
      for (const s of sitios) s.articulos.sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo) || porNombre(a.articulo, b.articulo));
      out.push({ obra, sitios });
    }
    return out;
  }
  const orden = Object.keys(TIPOS);

  /* ---------- la frase de arriba ----------
     Igual en la pantalla y en el PDF: [[texto, ¿resaltado?], …] */
  const minuscula = (s) => (/^\p{Lu}\p{Ll}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  function frase(todo, obras, conObra) {
    const n = todo.length, s = new Set(todo.map(claveSitio)).size, bajos = todo.filter(poco);
    if (!n) return [["No hay nada anotado."]];
    const f = [[`Hay ${n === 1 ? "un artículo" : `${n} artículos`} en ${s === 1 ? "un solo lugar" : `${s} lugares`}.`]];
    if (bajos.length === 1) {
      const [i] = bajos, a = minuscula(i.articulo);
      const que = i.cantidad === 0 ? `Ya no hay ${a}` : /s$/.test(a) ? `Solo ${i.cantidad === 1 ? "queda" : "quedan"} ${cuanto(i.cantidad, i.unidad)} de ${a}` : `Queda poco ${a}`;
      const donde = conObra ? sitioEntero(i, obras) : i.torre ? `la torre ${i.torre}` : i.lugar;
      f.push([" "], [que, true], [` en ${donde}.`]);
    } else if (bajos.length) {
      const nombres = [...new Set(bajos.map((i) => minuscula(i.articulo)))];
      f.push([" "], [`Queda poco de ${bajos.length} artículos`, true], [nombres.length <= 3 ? `: ${C.juntar(nombres)}.` : "."]);
    }
    return f;
  }

  const avisoPoco = (i) => `${i.cantidad ? "queda poco" : "se acabó"}, el mínimo es ${numero.format(i.minimo)}`;

  /* el día de un cambio, en la hora de aquí: «2027-01-08» */
  const dia = (cuando) => { const f = new Date(cuando), d = (n) => String(n).padStart(2, "0"); return `${f.getFullYear()}-${d(f.getMonth() + 1)}-${d(f.getDate())}`; };

  /* ---------- lo que dice cada cambio ---------- */
  const HIZO = { entra: "agregó", sale: "sacó", traslada: "llevó", cuenta: "contó", edita: "cambió los datos de", elimina: "eliminó" };
  function contar(c) {
    const dif = redondo(Math.abs(c.quedan - c.antes));
    return ["entra", "sale", "traslada"].includes(c.que) ? [`${HIZO[c.que]} ${cuanto(dif, c.unidad)} de`, c.articulo] : [HIZO[c.que], c.articulo];
  }
  const resultado = (c) => (c.que === "cuenta" ? `Hay ${cuanto(c.quedan, c.unidad)}${c.antes === c.quedan ? ", como estaba" : `. Antes decía ${numero.format(c.antes)}`}`
    : c.que === "elimina" ? (c.antes ? `Tenía ${cuanto(c.antes, c.unidad)}` : "")
    : c.que === "edita" ? c.nota
    : c.quedan ? `${c.quedan === 1 ? "Quedó" : "Quedaron"} ${cuanto(c.quedan, c.unidad)}${c.que === "traslada" ? " allá" : ""}` : "No quedó nada");

  /* ---------- revisar lo que se escribió ---------- */
  const falla = (campo, texto) => Object.assign(new Error(texto), { campo });
  const seguido = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

  /* l: { obra_id (null = fuera de las obras), torre, apto (null = azotea), lugar } */
  function armarSitio({ obra_id, torre, apto, lugar }) {
    if (obra_id === undefined) throw falla("obra", "Escoge la obra.");
    if (torre === undefined) throw falla("torre", "Escoge la torre, o «Bodega u otro lugar».");
    if (!torre) {
      lugar = seguido(lugar);
      if (!lugar) throw falla("lugar", "Escribe cómo se llama el lugar.");
      return { obra_id, torre: null, apto: null, lugar };
    }
    if (apto === undefined) throw falla("parte", "Di si está en la azotea o en un apartamento.");
    if (apto !== null && !seguido(apto)) throw falla("parte", "Escribe el número del apartamento.");
    return { obra_id, torre, apto: apto === null ? null : seguido(apto), lugar: null };
  }

  function leerCantidad(campo, t, { vacio, cero } = {}) {
    const n = window.ReclamosStore.leerNumero(t, false, 2);
    if (n === null && vacio) return null;
    if (!(n > 0 || (cero && n === 0))) throw falla(campo, "Escribe la cantidad en números.");
    if (n > MAX.cantidad) throw falla(campo, "Esa cantidad es demasiado grande.");
    return n;
  }

  function armarArticulo(f) {
    const r = { articulo: C.mayuscula(seguido(f.articulo)), tipo: f.tipo, unidad: singular(seguido(f.unidad)) };
    if (!r.articulo) throw falla("articulo", "Escribe qué es.");
    if (!TIPOS[r.tipo]) throw falla("tipo", "Escoge si es material, herramienta o equipo.");
    if (!r.unidad) throw falla("unidad", "Escoge cómo se cuenta: por rollos, galones, unidades…");
    r.minimo = leerCantidad("minimo", f.minimo, { vacio: true });
    r.foto = f.foto || "";
    return r;
  }

  /* ---------- datos ---------- */
  const sb = () => Store._cliente();
  const demo = () => Store.isDemo;
  const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)) ?? []; } catch { return []; } };
  function escribir(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch { throw new Error("Ya no cabe más en este navegador. En el modo demo las fotos ocupan mucho."); }
  }

  const FALTA = "Ya no existe: alguien lo eliminó.";
  const REPETIDO = "Ya hay un artículo con ese nombre y esa unidad en ese lugar.";

  /* Errores de Postgres → mensaje que entiende cualquiera. P0001 son los
     que escribimos nosotros en las funciones: ya están en español. */
  function traducir(error, porDefecto) {
    const texto = `${error?.message || ""} ${error?.details || ""}`;
    if (error?.code === "23505") return falla("articulo", REPETIDO);
    if (error?.code === "23503") return falla("obra", "Esa obra ya no existe. Escoge otra.");
    if (error?.code === "22003") return falla("cantidad", "Esa cantidad es demasiado grande.");
    if (error?.code === "42501" || /row-level security/i.test(texto))
      return new Error("Solo los administradores pueden cambiar el inventario.");
    if (["42P01", "PGRST205", "PGRST202"].includes(error?.code))
      return new Error("Falta crear las tablas del inventario en Supabase (schema.sql, sección 16).");
    if (/failed to fetch|networkerror|load failed/i.test(texto))
      return new Error("No hay conexión. Revisa el internet e inténtalo de nuevo.");
    return new Error(error?.message || porDefecto);
  }

  /* las filas de una consulta, en tandas: Supabase no entrega más de 1000 */
  async function traer(consulta, tope = Infinity) {
    const filas = [];
    for (;;) {
      const van = Math.min(1000, tope - filas.length);
      const { data, error } = await consulta().range(filas.length, filas.length + van - 1);
      if (error) throw traducir(error, "No se pudo leer el inventario.");
      filas.push(...data);
      if (data.length < van || filas.length >= tope) return filas;
    }
  }

  const todo = async () => (demo() ? leer(LS.todo) : traer(() => sb().from("inventario").select("*").order("id")));

  /* los últimos primero. obra: id, null (otros lugares) o undefined (todos) */
  async function cambios({ obra, tope = PAGINA } = {}) {
    if (demo()) return leer(LS.cambios).filter((c) => obra === undefined || c.obra_id === obra || (c.a_sitio && c.a_obra_id === obra)).reverse().slice(0, tope);
    return traer(() => {
      const q = sb().from("inventario_cambios").select("*");
      if (obra) q.or(`obra_id.eq.${obra},a_obra_id.eq.${obra}`);
      else if (obra === null) q.or("obra_id.is.null,and(a_obra_id.is.null,a_sitio.neq.\"\")");
      return q.order("id", { ascending: false });
    }, tope);
  }

  /* ---------- lo mismo que hace el servidor, para el modo demo ---------- */
  const firma = () => ({ quien: Store.getProfile()?.name || "", cambio_el: new Date().toISOString() });
  const uid = () => `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const mismo = (a, b) => claveSitio(a) === claveSitio(b) && a.articulo.toLowerCase() === b.articulo.toLowerCase() && a.unidad.toLowerCase() === b.unidad.toLowerCase();

  async function anotar(filas, c) {
    const obras = await window.ObrasStore.obras.todas();
    const { i, a, ...resto } = c;
    escribir(LS.todo, filas);
    escribir(LS.cambios, [...leer(LS.cambios), { id: leer(LS.cambios).length + 1, articulo: i.articulo, unidad: i.unidad, obra_id: i.obra_id,
      sitio: sitioEntero(i, obras), a_obra_id: a?.obra_id ?? null, a_sitio: a ? sitioEntero(a, obras) : "", nota: "", ...resto, ...firma() }]);
  }

  function poner(filas, nuevo) {
    let i = filas.find((x) => mismo(x, nuevo));
    if (i) Object.assign(i, { cantidad: redondo(i.cantidad + nuevo.cantidad), minimo: i.minimo ?? nuevo.minimo, foto: i.foto || nuevo.foto }, firma());
    else filas.push(i = { id: uid(), ...nuevo, ...firma() });
    return i;
  }

  const enDemo = {
    async agregar(nuevo) {
      const filas = leer(LS.todo), i = poner(filas, nuevo);
      await anotar(filas, { que: "entra", i, antes: redondo(i.cantidad - nuevo.cantidad), quedan: i.cantidad });
      return i;
    },
    async mover(id, que, n, nota, destino) {
      const filas = leer(LS.todo), i = filas.find((x) => x.id === id);
      if (!i) throw new Error(FALTA);
      const antes = i.cantidad, quedan = redondo(que === "entra" ? antes + n : que === "cuenta" ? n : antes - n);
      if (quedan < 0) throw new Error(`No alcanza: ahí hay ${numero.format(antes)}.`);
      let a = null;
      if (que === "traslada") {
        const { articulo, tipo, unidad: u } = i;
        a = poner(filas, { ...destino, articulo, tipo, unidad: u, cantidad: n, minimo: null, foto: quedan ? "" : i.foto });
        if (a === i) throw new Error("Ya está en ese lugar. Escoge otro.");
        if (a.foto === i.foto && !quedan) i.foto = "";
      }
      Object.assign(i, { cantidad: quedan }, firma());
      await anotar(filas, { que, i, a, antes, quedan, nota });
      return i;
    },
    async cambiar(id, r) {
      const filas = leer(LS.todo), i = filas.find((x) => x.id === id), v = { ...i };
      if (!i) throw new Error(FALTA);
      Object.assign(i, r, firma());
      if (filas.some((x) => x !== i && mismo(x, i))) throw falla("articulo", REPETIDO);
      const nota = [v.articulo !== i.articulo && `Antes se llamaba ${v.articulo}`, v.unidad !== i.unidad && `Antes se contaba por ${v.unidad}`,
        v.tipo !== i.tipo && `Antes era ${v.tipo}`, v.minimo !== i.minimo && (i.minimo ? `Ahora avisa con ${String(i.minimo).replace(".", ",")}` : "Ya no avisa")].filter(Boolean).join(". ");
      if (nota) await anotar(filas, { que: "edita", i, antes: i.cantidad, quedan: i.cantidad, nota }); else escribir(LS.todo, filas);
      return i;
    },
    async borrar(i) { await anotar(leer(LS.todo).filter((x) => x.id !== i.id), { que: "elimina", i, antes: i.cantidad, quedan: 0 }); },
  };

  async function pedir(consulta) {
    const { data, error } = await consulta;
    if (error) throw traducir(error, "No se pudo guardar.");
    return data;
  }

  /* sube la foto (si es nueva) y guarda; si no se guarda, la borra */
  const conFoto = (r, guardar) => Store.conFotos([r.foto ? [{ src: r.foto }] : []], ([[f]]) => guardar({ ...r, foto: f?.src || "" }));

  /* Agrega en un sitio. Si ya estaba ahí, le suma → { articulo, sumo } */
  async function agregar(f) {
    const r = { ...armarSitio(f), ...armarArticulo(f), cantidad: leerCantidad("cantidad", f.cantidad) };
    return conFoto(r, async (r) => {
      const i = await (demo() ? enDemo.agregar(r) : pedir(sb().rpc("agregar_inventario", { p_articulo: r })));
      if (r.foto && i.foto !== r.foto) await Store.borrarFotos([{ src: r.foto }]);   // ya tenía la suya
      return { articulo: i, sumo: redondo(i.cantidad - r.cantidad) > 0 };
    });
  }

  /* que: entra | sale | traslada | cuenta. destino: a dónde, solo si se traslada */
  async function mover(i, que, cantidad, nota = "", destino = null) {
    const n = leerCantidad("cantidad", cantidad, { cero: que === "cuenta" });
    const a = que === "traslada" ? armarSitio(destino) : null;
    nota = seguido(nota);
    if (demo()) return enDemo.mover(i.id, que, n, nota, a);
    return pedir(sb().rpc("mover_inventario", { p_id: i.id, p_que: que, p_cantidad: n, p_nota: nota, p_destino: a }));
  }

  /* los datos, no la cantidad ni el sitio: esos se mueven */
  async function cambiar(i, f) {
    const r = armarArticulo(f);
    const listo = await conFoto(r, async (r) => {
      if (demo()) return enDemo.cambiar(i.id, r);
      const fila = await pedir(sb().from("inventario").update(r).eq("id", i.id).select().maybeSingle());
      if (!fila) throw new Error(FALTA);
      return fila;
    });
    if (i.foto && i.foto !== listo.foto) await Store.borrarFotos([{ src: i.foto }]);
    return listo;
  }

  async function borrar(i) {
    if (demo()) return enDemo.borrar(i);
    await pedir(sb().from("inventario").delete().eq("id", i.id));
    if (i.foto) await Store.borrarFotos([{ src: i.foto }]);
  }

  window.InventarioStore = { MAX, PAGINA, TIPOS, UNIDADES, COMUNES, HIZO, OTROS, numero, plural, singular, unidad, cuanto, redondo,
    sitio, sitioEntero, claveSitio, dibujo, dia, poco, vigente, avisoPoco, grupos, frase, contar, resultado, leerCantidad,
    todo, cambios, agregar, mover, cambiar, borrar };
})();
