/* ============================================================
   Inventario · pantalla (solo administradores)

   Lo que hay, por obra y sitio; el cuadro para mover una cantidad
   (llegó, se gastó, se llevó a otro lugar, se volvió a contar); el
   formulario para agregar o cambiar un artículo, que ocupa la
   página; y la historia de los cambios.

   Depende de: InventarioStore, InventarioPDF, InventarioExcel,
   VistaPDF, ObrasStore, PlanCalculos, Planeador.torre,
   Conta.cargarLib y PortalUI (app.js).
   ============================================================ */
(function () {
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const ui = () => window.PortalUI;
  const esc = (s) => window.PortalUI.escapeHtml(s);
  const C = window.PlanCalculos, I = window.InventarioStore, M = I.MAX;
  const ver = (sel, si) => $(sel).classList.toggle("hidden", !si);

  const TODAS = "todas", FUERA = "fuera";     // además de las obras, lo que se puede ver
  const est = { todo: [], obras: [], filtro: TODAS, buscar: "", seccion: "hay", acabados: false, tope: I.PAGINA, montado: false };
  let ed = null;         // lo que se está agregando o cambiando (null = se ve la lista)
  let mov = null;        // el cuadro de mover: { i, que, sitio, volver }

  const sinTildes = (s) => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const obraDe = (id) => est.obras.find((o) => o.id === id) || I.OTROS;
  const ficha = (tipo, nombre, valor, texto, marcada, atributos = "") =>
    `<label class="ficha" ${atributos}><input type="${tipo}" name="${nombre}" value="${esc(valor)}" ${marcada ? "checked" : ""} /><span>${texto}</span></label>`;
  const fichaObra = (nombre, id, o, marcada) => ficha("radio", nombre, id, `<i class="gota" aria-hidden="true"></i> ${esc(o.nombre)}`, marcada, `style="--obra:${esc(o.color)}"`);

  /* la torre (o la bodega) con lo naranja donde está guardado */
  const dibujo = (de) => `<svg class="iv-dibujo" viewBox="${de.torre ? "0 0 54 84" : "0 24 54 60"}" aria-hidden="true" focusable="false">${I.dibujo(de).map(([p, d]) => `<path class="d-${p}" d="${d}"/>`).join("")}${de.torre ? `<text x="24" y="19.5">${de.torre}</text>` : ""}</svg>`;

  /* «hoy», «ayer», «hace 6 días», «4 de enero de 2027» */
  function hace(cuando) {
    const f = I.dia(cuando), dias = Math.round((new Date(`${C.hoy()}T12:00`) - new Date(`${f}T12:00`)) / 864e5);
    return dias <= 0 ? "hoy" : dias === 1 ? "ayer" : dias <= 30 ? `hace ${dias} días` : C.rango(f, f, true);
  }

  function aviso(sel, texto) {
    $(sel).textContent = texto;
    ver(sel, texto);
  }

  /* ============================================================
     EN DÓNDE
     Obra, torre y parte. Lo usan el formulario y el cuadro de mover.
     s: { obra: id | FUERA | "", torre: número | 0 (otro lugar) | undefined, parte: "azotea" | "apto" | undefined, apto, lugar }
     ============================================================ */
  const sitioNuevo = (de) => (de ? { obra: de.obra_id || FUERA, torre: de.torre || 0, parte: de.torre ? (de.apto ? "apto" : "azotea") : undefined, apto: de.apto || "", lugar: de.lugar || "" }
    : { obra: "", torre: undefined, parte: undefined, apto: "", lugar: "" });

  /* lo que entiende InventarioStore */
  const leerSitio = (s) => ({ obra_id: s.obra === "" ? undefined : s.obra === FUERA ? null : s.obra, torre: s.torre,
    apto: s.parte === undefined ? undefined : s.parte === "azotea" ? null : s.apto, lugar: s.lugar });

  /* pre: para que los dos no compartan nombres. Cambia «s» y avisa con alCambiar() */
  function ponerSitio(caja, pre, s, alCambiar) {
    const n = (k) => `${pre}-${k}`;
    caja.innerHTML = `
      <fieldset class="pt-grupo" data-campo="obra"><legend>¿En qué obra?</legend>
        <div class="fichas">${est.obras.filter((o) => o.activa || o.id === s.obra).map((o) => fichaObra(n("obra"), o.id, o, o.id === s.obra)).join("")}
          ${fichaObra(n("obra"), FUERA, { nombre: "Fuera de las obras", color: C.COLOR_OTRO }, s.obra === FUERA)}</div></fieldset>
      <fieldset class="pt-grupo" data-campo="torre"><legend>¿En qué torre?</legend>
        <div class="torres torres-op"></div>
        <div class="fichas iv-sin-torre">${ficha("radio", n("torre"), 0, "Bodega u otro lugar", s.torre === 0)}</div>
        <p class="pt-nota iv-nota-torres">Esta obra todavía no tiene torres. Se ponen en el Planeador.</p></fieldset>
      <div class="iv-parte"><div class="iv-parte-d"></div>
        <fieldset class="pt-grupo" data-campo="parte"><legend>¿En qué parte?</legend>
          <div class="fichas">${ficha("radio", n("parte"), "azotea", "Azotea", s.parte === "azotea")}${ficha("radio", n("parte"), "apto", "Apartamento", s.parte === "apto")}</div>
          <label class="field iv-apto"><span>Número del apartamento</span><input type="text" data-texto="apto" value="${esc(s.apto)}" maxlength="${M.apto}" autocomplete="off" /></label></fieldset></div>
      <label class="field" data-campo="lugar"><span>¿Cómo se llama el lugar?</span>
        <input type="text" data-texto="lugar" value="${esc(s.lugar)}" maxlength="${M.lugar}" autocomplete="off" list="${n("lugares")}" placeholder="Bodega" /><datalist id="${n("lugares")}"></datalist></label>`;

    const si = (sel, x) => $(sel, caja).classList.toggle("hidden", !x);
    function torres() {
      const o = est.obras.find((x) => x.id === s.obra), hay = o ? Math.max(o.torres, s.torre || 0) : 0;
      if (s.obra && !hay) s.torre = 0;       // sin torres solo queda «otro lugar»
      caja.style.setProperty("--obra", o?.color || C.COLOR_OTRO);
      $(".torres-op", caja).replaceChildren(...Array.from({ length: hay }, (_, k) => {
        const op = document.createElement("label"), d = window.Planeador.torre(k + 1);
        op.className = "torre-op";
        op.innerHTML = `<input type="radio" name="${n("torre")}" value="${k + 1}" aria-label="Torre ${k + 1}" ${s.torre === k + 1 ? "checked" : ""} />`;
        d.setAttribute("aria-hidden", "true");
        op.append(d);
        return op;
      }));
      $(`[name="${n("torre")}"][value="0"]`, caja).checked = s.torre === 0;
      si('[data-campo="torre"]', o);
      si(".iv-sin-torre", hay);
      si(".iv-nota-torres", o && !hay);
      $("datalist", caja).innerHTML = [...new Set(est.todo.filter((i) => i.lugar && i.obra_id === (o?.id ?? null)).map((i) => i.lugar))].map((l) => `<option value="${esc(l)}"></option>`).join("");
      parte();
    }
    function parte() {
      si(".iv-parte", s.torre);
      si(".iv-apto", s.parte === "apto");
      si('[data-campo="lugar"]', s.obra && s.torre === 0);
      if (s.torre) $(".iv-parte-d", caja).innerHTML = dibujo({ torre: s.torre, apto: s.parte === "azotea" ? null : s.parte === "apto" && /\d/.test(s.apto) ? s.apto : undefined });
    }
    caja.onchange = ({ target: c }) => {
      const k = c.name?.slice(pre.length + 1);
      if (!["obra", "torre", "parte"].includes(k)) return;
      if (k === "obra") { s.obra = c.value; s.torre = c.value === FUERA ? 0 : undefined; torres(); }      // la torre era de la otra obra
      else if (k === "torre") { s.torre = Number(c.value); parte(); }
      else { s.parte = c.value; parte(); if (s.parte === "apto") $('[data-texto="apto"]', caja).focus(); }
      if (k !== "parte" && s.torre === 0) $('[data-texto="lugar"]', caja).focus();
      alCambiar();
    };
    caja.oninput = ({ target: c }) => {
      if (!c.dataset.texto) return;
      s[c.dataset.texto] = c.value;
      if (c.dataset.texto === "apto") parte();
      alCambiar();
    };
    torres();
  }

  /* dice qué falta y lleva hasta allá */
  function falla(raiz, sel, e) {
    aviso(sel, e.message);
    const caja = e.campo && $(`[data-campo="${e.campo}"]`, raiz);
    if (!caja || !caja.getClientRects().length) return;
    caja.scrollIntoView({ block: "center" });
    const c = (e.campo === "parte" && $(".iv-apto:not(.hidden) input", caja)) || $("input:checked, input", caja);
    c?.focus({ preventScroll: true });
  }

  /* ============================================================
     PANTALLA
     ============================================================ */
  function montar() {
    $("#iv-root").innerHTML = `
      <div id="iv-inicio">
        <div class="conta-secciones plan-secciones" id="iv-secciones" role="tablist" aria-label="Inventario">
          <button type="button" class="nf-tab" role="tab" id="iv-tab-hay" data-seccion="hay" aria-controls="iv-hay">Lo que hay</button>
          <button type="button" class="nf-tab" role="tab" id="iv-tab-cambios" data-seccion="cambios" aria-controls="iv-cambios">Cambios</button>
        </div>
        <p class="form-error hidden" id="iv-falla" role="alert"><span></span> <button type="button" class="btn btn-ghost btn-sm">Reintentar</button></p>
        <div id="iv-todo" class="hidden">
          <fieldset class="iv-filtro"><legend class="sr-only">¿Qué obra?</legend><div class="fichas" id="iv-obras"></div></fieldset>
          <div id="iv-hay" role="tabpanel" aria-labelledby="iv-tab-hay">
            <div class="iv-cab">
              <p class="iv-frase" id="iv-frase" aria-live="polite"></p>
              <div class="iv-botones">
                <button type="button" class="btn btn-ghost" id="iv-pdf">PDF</button>
                <button type="button" class="btn btn-ghost" id="iv-excel">Excel</button>
                <button type="button" class="btn btn-primary" id="iv-agregar">Agregar artículo</button>
              </div>
            </div>
            <input type="search" class="search-input" id="iv-buscar" autocomplete="off" aria-label="Buscar en el inventario" placeholder="Buscar un artículo o un lugar" />
            <div id="iv-lista"></div>
            <label class="check-row" id="iv-acabados-c"><input type="checkbox" id="iv-acabados" /><span>Ver también lo que se acabó</span></label>
          </div>
          <div id="iv-cambios" role="tabpanel" aria-labelledby="iv-tab-cambios"></div>
        </div>
        <div id="iv-vacio" class="hidden">
          <div class="rc-vacia iv-vacio">${dibujo({ torre: 3, apto: null })}
            <div><p>Anota los materiales, las herramientas y los equipos que hay en cada obra. Después sumas, gastas o llevas de un lugar a otro, y queda guardado quién lo hizo.</p>
            <button type="button" class="btn btn-primary" id="iv-primero">Agregar el primer artículo</button></div>
          </div>
        </div>
      </div>
      <div id="iv-editor" class="hidden"></div>`;
    $("#iv-secciones").onclick = (e) => { const b = e.target.closest("[data-seccion]"); if (b) ir(b.dataset.seccion); };
    $("#iv-falla button").onclick = mostrar;
    $("#iv-obras").onchange = (e) => { est.filtro = e.target.value; est.tope = I.PAGINA; ir(est.seccion); };
    $("#iv-buscar").oninput = (e) => { est.buscar = e.target.value; pintarLista(); };
    $("#iv-acabados").onchange = (e) => { est.acabados = e.target.checked; pintarLista(); };
    $("#iv-agregar").onclick = () => editar(null, est.filtro === TODAS ? null : { obra: est.filtro });
    $("#iv-primero").onclick = () => editar(null);
    $("#iv-pdf").onclick = verPdf;
    $("#iv-excel").onclick = descargarExcel;
    $("#iv-lista").onclick = (e) => {
      const b = e.target.closest("button"), i = b && est.todo.find((x) => x.id === (b.dataset.id || b.dataset.aqui));
      if (!i) return;
      if (b.dataset.aqui) editar(null, sitioNuevo(i)); else abrirMover(i);
    };
    $("#iv-cambios").onclick = (e) => { if (e.target.closest("[data-mas]")) { est.tope += I.PAGINA; pintarCambios(); } };
    window.addEventListener("beforeunload", (e) => { if (ed && foto() !== ed.inicio) e.preventDefault(); });
    est.montado = true;
  }

  async function cargar() {
    [est.todo, est.obras] = await Promise.all([I.todo(), window.ObrasStore.obras.todas()]);
  }

  async function mostrar() {
    if (!est.montado) montar();
    ver("#iv-inicio", !ed);
    ver("#iv-editor", ed);
    try {
      await cargar();
      ver("#iv-falla", false);
    } catch (e) {
      if (ed) return;              // lo que se estaba escribiendo sigue ahí
      $("#iv-falla span").textContent = e.message;
      ver("#iv-falla", true);
      ver("#iv-todo", false);
      ver("#iv-vacio", false);
      return;
    }
    if (!ed) ir(est.seccion);
  }

  function ir(seccion) {
    est.seccion = seccion;
    for (const b of $$("#iv-secciones [data-seccion]")) {
      const on = b.dataset.seccion === seccion;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on);
      ver(`#iv-${b.dataset.seccion}`, on);
    }
    const nada = seccion === "hay" && !est.todo.length;
    ver("#iv-vacio", nada);
    ver("#iv-todo", !nada);
    pintarFiltro();
    if (seccion === "hay") pintarLista(); else pintarCambios();
  }

  /* solo las obras que tienen algo; en «Cambios» todas, porque pudo acabarse */
  function pintarFiltro() {
    const con = new Set(est.todo.map((i) => i.obra_id ?? FUERA)), foco = document.activeElement?.name === "iv-filtro";
    const obras = est.obras.filter((o) => con.has(o.id) || est.seccion === "cambios" || o.id === est.filtro);
    $("#iv-obras").innerHTML = ficha("radio", "iv-filtro", TODAS, "Todas", est.filtro === TODAS)
      + obras.map((o) => fichaObra("iv-filtro", o.id, o, o.id === est.filtro)).join("")
      + (con.has(FUERA) || est.seccion === "cambios" || est.filtro === FUERA ? fichaObra("iv-filtro", FUERA, I.OTROS, est.filtro === FUERA) : "");
    if (foco) $("#iv-obras :checked")?.focus();
  }

  const delFiltro = () => est.todo.filter((i) => est.filtro === TODAS || (i.obra_id ?? FUERA) === est.filtro);
  const obraFiltro = () => (est.filtro === TODAS ? null : est.filtro === FUERA ? I.OTROS : obraDe(est.filtro));

  /* ============================================================
     LO QUE HAY
     ============================================================ */
  function pintarLista() {
    const suyos = delFiltro(), vivos = suyos.filter(I.vigente), q = sinTildes(est.buscar).split(/\s+/).filter(Boolean);
    const salen = (est.acabados ? suyos : vivos).filter((i) => {
      const t = sinTildes([i.articulo, I.TIPOS[i.tipo], obraDe(i.obra_id).nombre, I.sitio(i)].join(" "));
      return q.every((p) => t.includes(p));
    });
    $("#iv-frase").innerHTML = I.frase(vivos, est.obras, est.filtro === TODAS).map(([t, fuerte]) => (fuerte ? `<b>${esc(t)}</b>` : esc(t))).join("");
    ver("#iv-buscar", suyos.length > 5 || est.buscar);
    ver("#iv-acabados-c", suyos.length > vivos.length);
    for (const b of ["#iv-pdf", "#iv-excel"]) ver(b, vivos.length);
    $("#iv-lista").innerHTML = I.grupos(salen, est.obras).map((g) => `
      <section class="iv-obra" style="--obra:${esc(g.obra.color)}" aria-label="${esc(g.obra.nombre)}">
        ${est.filtro === TODAS ? `<h3>${esc(g.obra.nombre)}</h3>` : ""}
        ${g.sitios.map((s) => `
          <div class="iv-sitio">${dibujo(s.de)}
            <div class="iv-sitio-t"><h4>${esc(s.nombre)}</h4>
              <button type="button" class="btn btn-ghost btn-sm" data-aqui="${esc(s.de.id)}" aria-label="Agregar en ${esc(I.sitioEntero(s.de, est.obras))}">Agregar aquí</button></div>
            <ul class="iv-arts">${s.articulos.map(articulo).join("")}</ul>
          </div>`).join("")}
      </section>`).join("") || (est.buscar ? `<p class="iv-nada">Nada coincide con «${esc(est.buscar.trim())}».</p>` : "");
    for (const img of $$("#iv-lista [data-foto]"))
      Store.imageUrl(img.dataset.foto).then((u) => { img.src = u; }, () => img.remove());
  }

  function articulo(i) {
    const bajo = I.poco(i);
    return `
      <li><button type="button" class="iv-art${bajo ? " poco" : ""}" data-id="${esc(i.id)}">
        <span class="iv-cuanto"><b>${I.numero.format(i.cantidad)}</b> ${esc(I.unidad(i.cantidad, i.unidad))}</span>
        <span class="iv-que"><strong>${esc(i.articulo)}</strong><small>${bajo ? C.mayuscula(I.avisoPoco(i)) : i.cantidad ? I.TIPOS[i.tipo] : "Se acabó"}</small></span>
        ${i.foto ? `<img data-foto="${esc(i.foto)}" alt="" />` : ""}
        <small class="iv-cuando">${C.mayuscula(hace(i.cambio_el))}${i.quien ? `, ${esc(i.quien)}` : ""}</small>
      </button></li>`;
  }

  /* ---------- PDF y Excel: lo del filtro, sin lo que se acabó ---------- */
  const paraBajar = () => ({ todo: delFiltro().filter(I.vigente), obras: est.obras, obra: obraFiltro() });

  function verPdf() {
    const datos = paraBajar();
    window.VistaPDF.abrir({ titulo: datos.obra ? `Inventario de ${datos.obra === I.OTROS ? "otros lugares" : datos.obra.nombre}` : "Inventario de todas las obras",
      crear: () => window.InventarioPDF.hacer(datos) });
  }

  async function descargarExcel() {
    const b = $("#iv-excel"), obra = obraFiltro();
    b.disabled = true;
    b.textContent = "Armando…";
    try {
      const [ExcelJS, cambios] = await Promise.all([window.Conta.cargarLib("ExcelJS"), I.cambios({ obra: obra ? obra.id : undefined, tope: Infinity })]);
      const { bytes, nombre } = await window.InventarioExcel.hacer({ ExcelJS, ...paraBajar(), cambios });
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: nombre });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      ui().toast("Excel descargado.");
    } catch (e) {
      ui().toast(e.message, "error");
    } finally {
      b.disabled = false;
      b.textContent = "Excel";
    }
  }

  /* ============================================================
     CAMBIOS
     ============================================================ */
  let turno = 0;
  async function pintarCambios() {
    const caja = $("#iv-cambios"), mio = ++turno, obra = obraFiltro(), otraVez = est.tope > I.PAGINA;
    if (!otraVez) caja.innerHTML = '<p class="iv-nada">Buscando los cambios…</p>';
    let lista;
    try {
      lista = await I.cambios({ obra: obra ? obra.id : undefined, tope: est.tope });
    } catch (e) {
      if (mio === turno) caja.innerHTML = `<p class="form-error" role="alert">${esc(e.message)}</p>`;
      return;
    }
    if (mio !== turno) return;             // ya pidieron otra
    const dias = Map.groupBy ? Map.groupBy(lista, (c) => I.dia(c.cambio_el)) : lista.reduce((m, c) => { const k = I.dia(c.cambio_el); return m.set(k, [...(m.get(k) || []), c]); }, new Map());
    const vistos = $$("#iv-cambios li").length;
    caja.innerHTML = !lista.length ? '<p class="iv-nada">Todavía no hay cambios.</p>' : [...dias].map(([dia, cs]) => `
      <section class="iv-dia"><h3>${hace(cs[0].cambio_el) === "hoy" ? "Hoy" : hace(cs[0].cambio_el) === "ayer" ? "Ayer" : C.rango(dia, dia, true)}</h3>
        <ul>${cs.map(cambio).join("")}</ul></section>`).join("")
      + (lista.length === est.tope ? '<button type="button" class="btn btn-ghost" data-mas>Ver más</button>' : "");
    if (otraVez) { const li = $$("#iv-cambios li")[vistos]; if (li) { li.tabIndex = -1; li.focus({ preventScroll: true }); } }
  }

  function cambio(c) {
    const [hizo, que] = I.contar(c), dice = I.resultado(c);
    const hora = new Date(c.cambio_el).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });
    return `
      <li style="--obra:${esc(obraDe(c.obra_id).color)}"><i class="gota" aria-hidden="true"></i>
        <div><p>${esc(c.quien || "Alguien")} ${esc(hizo)} <strong>${esc(que)}</strong></p>
          <small>${esc(c.sitio)}${c.a_sitio ? ` <span aria-hidden="true">→</span><span class="sr-only">hasta</span> ${esc(c.a_sitio)}` : ""}</small>
          ${[dice, c.que === "edita" ? "" : c.nota].filter(Boolean).map((t, k) => `<small${k ? ' class="iv-nota"' : ""}>${esc(t)}</small>`).join("")}</div>
        <time datetime="${esc(c.cambio_el)}">${hora}</time></li>`;
  }

  /* ============================================================
     MOVER UNA CANTIDAD
     ============================================================ */
  const QUE = (i) => ({ sale: i.tipo === "material" ? "Se gastó" : "Se perdió o se dañó", entra: "Llegó más", traslada: "Lo llevo a otro lugar", cuenta: "Lo conté de nuevo" });

  function crearMover() {
    const m = document.createElement("div");
    m.id = "iv-modal";
    m.className = "modal-overlay conta-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "iv-m-titulo");
    m.innerHTML = `
      <form class="modal cf-modal pt-modal iv-mover" id="iv-m-form" novalidate>
        <div class="cf-head">
          <div class="pt-cab"><h3 id="iv-m-titulo" tabindex="-1"></h3><p id="iv-m-sitio"></p></div>
          <button type="button" class="icon-btn" id="iv-m-cerrar" aria-label="Cerrar">${window.ICONS.close}</button>
        </div>
        <div class="pt-cuerpo" id="iv-m-cuerpo">
          <div class="iv-m-hay"><img id="iv-m-foto" alt="" /><p><small>Hay</small><strong id="iv-m-hay"></strong><small id="iv-m-ultimo"></small></p></div>
          <fieldset class="pt-grupo"><legend>¿Qué pasó?</legend><div class="fichas" id="iv-m-que"></div></fieldset>
          <div class="field" data-campo="cantidad"><span id="iv-m-cant-t"></span>
            <div class="iv-cuenta"><div class="pe-cuenta" role="group" aria-labelledby="iv-m-cant-t">
              <button type="button" class="icon-btn" data-suma="-1" aria-label="Uno menos">−</button>
              <input type="text" id="iv-m-cant" inputmode="decimal" maxlength="10" autocomplete="off" aria-labelledby="iv-m-cant-t" aria-describedby="iv-m-queda" />
              <button type="button" class="icon-btn" data-suma="1" aria-label="Uno más">+</button></div>
              <button type="button" class="btn btn-ghost" id="iv-m-todo">Todo</button></div></div>
          <p class="iv-queda" id="iv-m-queda" aria-live="polite"></p>
          <div id="iv-m-destino"></div>
          <label class="field"><span>Nota (opcional)</span><input type="text" id="iv-m-nota" maxlength="${M.nota}" autocomplete="off" placeholder="Para la torre 4" /></label>
          <p class="form-error hidden" id="iv-m-error" role="alert"></p>
        </div>
        <div class="cf-pie"><button type="button" class="btn btn-ghost" id="iv-m-datos">Cambiar los datos</button>
          <div class="cf-pie-der"><button type="submit" class="btn btn-primary" id="iv-m-guardar">Guardar</button></div></div>
      </form>`;
    document.body.appendChild(m);
    $("#iv-m-cerrar").onclick = () => cerrarMover();
    $("#iv-m-form").onsubmit = (e) => { e.preventDefault(); guardarMover(); };
    $("#iv-m-que").onchange = (e) => { mov.que = e.target.value; $("#iv-m-cant").value = mov.que === "cuenta" ? escrito(mov.i.cantidad) : "1"; pintarMover(); };
    $("#iv-m-cant").oninput = decirQueda;
    for (const b of $$("[data-suma]", m)) b.onclick = () => { $("#iv-m-cant").value = escrito(Math.max(mov.que === "cuenta" ? 0 : 1, I.redondo((numeroDe($("#iv-m-cant").value) || 0) + Number(b.dataset.suma)))); decirQueda(); };
    $("#iv-m-todo").onclick = () => { $("#iv-m-cant").value = escrito(mov.i.cantidad); decirQueda(); };
    $("#iv-m-datos").onclick = () => { const { i } = mov; cerrarMover(false); editar(i); };
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarMover(); });
  }

  const escrito = (n) => String(n).replace(".", ",");
  const numeroDe = (t) => window.ReclamosStore.leerNumero(t, false, 2);

  function abrirMover(i) {
    if (!$("#iv-modal")) crearMover();
    mov = { i, que: i.cantidad ? "sale" : "entra", sitio: { ...sitioNuevo(null), obra: i.obra_id || "" } };
    const q = QUE(i);
    $("#iv-m-titulo").textContent = i.articulo;
    $("#iv-m-sitio").textContent = C.mayuscula(I.sitioEntero(i, est.obras));
    $("#iv-m-hay").textContent = I.cuanto(i.cantidad, i.unidad);
    $("#iv-m-ultimo").textContent = `Último cambio ${hace(i.cambio_el)}${i.quien ? `, ${i.quien}` : ""}`;
    $("#iv-m-que").innerHTML = (i.cantidad ? ["sale", "entra", "traslada", "cuenta"] : ["entra", "cuenta"]).map((k) => ficha("radio", "iv-m-que", k, q[k], k === mov.que)).join("");
    $("#iv-m-cant").value = "1";
    $("#iv-m-nota").value = "";
    const img = $("#iv-m-foto");
    img.removeAttribute("src");
    ver("#iv-m-foto", false);
    if (i.foto) Store.imageUrl(i.foto).then((u) => { if (mov?.i === i) { img.src = u; ver("#iv-m-foto", true); } }, () => {});
    $("#iv-m-form").style.setProperty("--obra", obraDe(i.obra_id).color);
    pintarMover();
    $("#iv-modal").classList.remove("hidden");
    $("#iv-m-cuerpo").scrollTop = 0;
    $("#app").inert = true;            // el foco no se sale del cuadro
    $("#iv-m-titulo").focus();
  }

  function pintarMover() {
    $("#iv-m-cant-t").textContent = { sale: `¿Cuántos ${I.plural(mov.i.unidad)}?`, entra: `¿Cuántos ${I.plural(mov.i.unidad)} llegaron?`, traslada: `¿Cuántos ${I.plural(mov.i.unidad)} llevas?`, cuenta: `¿Cuántos ${I.plural(mov.i.unidad)} hay?` }[mov.que].replace("Cuántos", /(a|dad|ción)$/.test(mov.i.unidad.split(" ")[0]) ? "Cuántas" : "Cuántos");
    ver("#iv-m-todo", ["sale", "traslada"].includes(mov.que));
    ver("#iv-m-destino", mov.que === "traslada");
    if (mov.que === "traslada") ponerSitio($("#iv-m-destino"), "iv-d", mov.sitio, () => aviso("#iv-m-error", ""));
    decirQueda();
  }

  function decirQueda() {
    const { i, que } = mov, n = numeroDe($("#iv-m-cant").value), p = $("#iv-m-queda");
    aviso("#iv-m-error", "");
    const queda = I.redondo(que === "entra" ? i.cantidad + n : que === "cuenta" ? n : i.cantidad - n), mal = queda < 0;
    const poco = !mal && I.poco({ ...i, cantidad: queda });
    p.textContent = n === null || Number.isNaN(n) ? "" : mal ? `No alcanza: ahí hay ${I.cuanto(i.cantidad, i.unidad)}.`
      : que === "cuenta" && n === i.cantidad ? "Está igual que antes."
      : `${queda === 0 ? "No queda nada" : `${queda === 1 ? "Queda" : "Quedan"} ${I.cuanto(queda, i.unidad)}`}${que === "traslada" ? " aquí" : ""}${poco ? `. El mínimo es ${I.numero.format(i.minimo)}` : ""}.`;
    p.classList.toggle("poco", mal || poco);
  }

  async function guardarMover() {
    const b = $("#iv-m-guardar"), mio = mov, { i, que } = mov;
    if (b.disabled) return;
    b.disabled = true;
    aviso("#iv-m-error", "");
    try {
      const r = await I.mover(i, que, $("#iv-m-cant").value, $("#iv-m-nota").value, que === "traslada" ? leerSitio(mov.sitio) : null);
      ui().toast(`${i.articulo}: ${r.cantidad ? `${r.cantidad === 1 ? "queda" : "quedan"} ${I.cuanto(r.cantidad, r.unidad)}` : "no queda nada"}${que === "traslada" ? " aquí" : ""}.`);
      if (mov === mio) cerrarMover();
      await mostrar();
      enfocar(i.id);
    } catch (e) {
      if (mov === mio) falla($("#iv-m-form"), "#iv-m-error", e); else ui().toast(e.message, "error");
    } finally {
      b.disabled = false;
    }
  }

  const enfocar = (id) => ($(`#iv-lista [data-id="${CSS.escape(id ?? "")}"]`) || $("#iv-agregar")).focus({ preventScroll: true });

  function cerrarMover(volver = true) {
    if (!mov) return;
    const { i } = mov;
    mov = null;
    $("#iv-modal").classList.add("hidden");
    $("#app").inert = false;
    if (volver) enfocar(i.id);
  }

  /* ============================================================
     EL FORMULARIO: agregar, o cambiar los datos de uno
     ============================================================ */
  const paso = (id, titulo, nota, contenido) => `
    <section class="rc-paso" id="iv-p-${id}"><div class="rc-paso-t"><h3>${titulo}</h3>${nota ? `<p>${nota}</p>` : ""}</div><div>${contenido}</div></section>`;

  function crearEditor() {
    $("#iv-editor").innerHTML = `
      <form id="iv-form" class="rc-form iv-form" novalidate>
        <div class="rc-cab"><button type="button" class="btn btn-ghost btn-sm" id="iv-volver">← Volver</button><h3 id="iv-titulo" tabindex="-1"></h3><p class="iv-donde-es" id="iv-donde-es"></p></div>
        ${paso("donde", "¿En dónde está?", "", '<div id="iv-donde"></div>')}
        ${paso("que", "¿Qué es?", "", `
          <label class="field" data-campo="articulo"><span>Nombre</span><input type="text" id="iv-articulo" maxlength="${M.articulo}" autocomplete="off" list="iv-conocidos" placeholder="Manto asfáltico" /><datalist id="iv-conocidos"></datalist></label>
          <div class="fichas iv-rapidos" id="iv-rapidos" role="group" aria-label="Artículos conocidos"></div>
          <fieldset class="pt-grupo" data-campo="tipo"><legend>Es un</legend><div class="fichas" id="iv-tipos"></div></fieldset>`)}
        ${paso("cuanto", "¿Cuánto hay?", "", `
          <fieldset class="pt-grupo" data-campo="unidad"><legend>Se cuenta por</legend><div class="fichas" id="iv-unidades"></div>
            <label class="field iv-otra"><span>Otra forma de contar</span><input type="text" id="iv-otra" maxlength="${M.unidad}" autocomplete="off" placeholder="Bolsa de 5 kg" /></label></fieldset>
          <div class="iv-numeros">
            <label class="field" data-campo="cantidad" id="iv-cantidad-c"><span>Cantidad</span><input type="text" id="iv-cantidad" inputmode="decimal" maxlength="10" autocomplete="off" /></label>
            <label class="field" data-campo="minimo"><span>Avisar cuando queden</span><input type="text" id="iv-minimo" inputmode="decimal" maxlength="10" autocomplete="off" /><small class="field-hint">Vacío, no avisa.</small></label>
          </div>
          <p class="iv-queda" id="iv-ya" aria-live="polite"></p>`)}
        ${paso("foto", "Foto", "Es opcional. No sale en el PDF.", `
          <div class="pt-foto iv-foto" id="iv-foto"><img alt="Foto del artículo" /><button type="button" class="foto-del" id="iv-foto-no" aria-label="Quitar la foto">${window.ICONS.close}</button></div>
          <button type="button" class="btn btn-ghost rc-mas" id="iv-foto-mas">${window.ICONS.camera} <span></span></button>
          <input type="file" id="iv-archivo" accept="image/*" hidden />`)}
        <div class="rc-pie"><p class="form-error hidden" id="iv-error" role="alert"></p>
          <button type="button" class="btn btn-ghost cf-borrar" id="iv-borrar">Eliminar</button>
          <div class="rc-pie-der"><button type="button" class="btn btn-ghost" id="iv-otro">Guardar y agregar otro</button><button type="submit" class="btn btn-primary" id="iv-guardar">Guardar</button></div></div>
      </form>`;
    const f = $("#iv-form");
    $("#iv-volver").onclick = salir;
    $("#iv-borrar").onclick = borrar;
    $("#iv-otro").onclick = () => guardar(true);
    f.onsubmit = (e) => { e.preventDefault(); guardar(false); };
    // Enter en un campo no guarda a medio llenar
    f.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches("input")) e.preventDefault(); };
    f.addEventListener("input", () => aviso("#iv-error", ""));
    f.addEventListener("change", ({ target: c }) => {
      if (c.name === "iv-tipo") ed.tipo = c.value;
      else if (c.name === "iv-unidad") { ed.unidad = c.value; $("#iv-otra").value = ""; }
      decirYa();
    });
    $("#iv-articulo").oninput = (e) => { const k = conocidos().find((x) => x.articulo.toLowerCase() === e.target.value.trim().toLowerCase()); if (k) traer(k); decirYa(); };
    $("#iv-rapidos").onclick = (e) => { const b = e.target.closest("[data-k]"); if (b) { const k = conocidos()[b.dataset.k]; $("#iv-articulo").value = k.articulo; traer(k); decirYa(); aviso("#iv-error", ""); $("#iv-cantidad").focus(); } };
    $("#iv-otra").oninput = (e) => { ed.unidad = e.target.value; pintarUnidades(); decirYa(); };
    $("#iv-foto-mas").onclick = () => $("#iv-archivo").click();
    $("#iv-foto-no").onclick = () => { ed.foto = ""; pintarFoto(); $("#iv-foto-mas").focus(); };
    $("#iv-archivo").onchange = ponerFoto;
  }

  /* lo que ya se ha usado, lo más repetido primero, y lo de siempre */
  function conocidos() {
    const por = new Map();
    for (const { articulo, tipo, unidad } of [...est.todo, ...I.COMUNES]) {
      const k = articulo.toLowerCase();
      if (por.has(k)) por.get(k).n++; else por.set(k, { articulo, tipo, unidad, n: 1 });
    }
    return [...por.values()].sort((a, b) => b.n - a.n);
  }

  function traer({ tipo, unidad }) {
    Object.assign(ed, { tipo, unidad });
    $("#iv-otra").value = "";
    pintarTipos();
    pintarUnidades();
  }

  const pintarTipos = () => { $("#iv-tipos").innerHTML = Object.entries(I.TIPOS).map(([k, t]) => ficha("radio", "iv-tipo", k, t, k === ed.tipo)).join(""); };

  function pintarUnidades() {
    const otra = $("#iv-otra").value, todas = [...new Set([...I.UNIDADES, ...est.todo.map((i) => i.unidad), ...(otra || !ed.unidad ? [] : [ed.unidad])])];
    $("#iv-unidades").innerHTML = todas.map((u) => ficha("radio", "iv-unidad", u, esc(C.mayuscula(u)), !otra && u === ed.unidad)).join("");
  }

  function pintarFoto() {
    ver("#iv-foto", ed.foto);
    $("#iv-foto-mas span").textContent = ed.foto ? "Cambiar la foto" : "Agregar una foto";
    const img = $("#iv-foto img"), { foto: f } = ed;
    img.removeAttribute("src");
    if (f) Store.imageUrl(f).then((u) => { if (ed?.foto === f) img.src = u; }, () => {});
  }

  async function ponerFoto({ target: c }) {
    const [archivo] = c.files, mio = ed;
    c.value = "";
    if (!archivo) return;
    try {
      const f = await Store.compressImage(archivo);
      if (ed !== mio) return;            // se cerró mientras se preparaba
      ed.foto = f;
      pintarFoto();
    } catch {
      if (ed === mio) aviso("#iv-error", "La foto no se pudo abrir. Prueba con una en JPG o PNG.");
    }
  }

  /* si ya hay de eso en ese sitio, avisa que se suma */
  function decirYa() {
    const p = $("#iv-ya");
    p.textContent = "";
    if (ed.orig) return;
    const s = leerSitio(ed.sitio), limpio = (t) => String(t ?? "").replace(/\s+/g, " ").trim(), igual = (a, b) => limpio(a).toLowerCase() === limpio(b).toLowerCase();
    const aqui = { obra_id: s.obra_id, torre: s.torre || null, apto: s.torre ? (s.apto === null ? null : limpio(s.apto)) : null, lugar: s.torre ? null : limpio(s.lugar) };
    const ya = est.todo.find((i) => i.cantidad && I.claveSitio(i) === I.claveSitio(aqui) && igual(i.articulo, $("#iv-articulo").value) && igual(i.unidad, I.singular(limpio(ed.unidad))));
    if (ya) p.textContent = `Ahí ya hay ${I.cuanto(ya.cantidad, ya.unidad)}. Lo que agregues se suma.`;
  }

  /* orig: el que se cambia (null = nuevo). sitio: el que ya viene escogido */
  function editar(orig, sitio) {
    if (!$("#iv-form")) crearEditor();
    ed = { orig, sitio: { ...sitioNuevo(null), ...sitio }, tipo: orig?.tipo || "", unidad: orig?.unidad || "", foto: orig?.foto || "" };
    $("#iv-titulo").textContent = orig ? "Cambiar los datos" : "Agregar artículo";
    $("#iv-donde-es").textContent = orig ? `${C.mayuscula(I.sitioEntero(orig, est.obras))}. Hay ${I.cuanto(orig.cantidad, orig.unidad)}.` : "";
    $("#iv-p-cuanto h3").textContent = orig ? "¿Cómo se cuenta?" : "¿Cuánto hay?";
    for (const s of ["#iv-p-donde", "#iv-cantidad-c", "#iv-otro", "#iv-rapidos"]) ver(s, !orig);
    ver("#iv-borrar", orig);
    llenar(orig);
    if (!orig) ponerSitio($("#iv-donde"), "iv-a", ed.sitio, () => { aviso("#iv-error", ""); decirYa(); });
    ver("#iv-inicio", false);
    ver("#iv-editor", true);
    window.scrollTo(0, 0);
    $("#iv-titulo").focus({ preventScroll: true });
  }

  function llenar(de) {
    $("#iv-articulo").value = de?.articulo || "";
    $("#iv-otra").value = $("#iv-cantidad").value = "";
    $("#iv-minimo").value = de?.minimo ? escrito(de.minimo) : "";
    const k = conocidos();
    $("#iv-conocidos").innerHTML = k.map((x) => `<option value="${esc(x.articulo)}"></option>`).join("");
    $("#iv-rapidos").innerHTML = k.slice(0, 8).map((x, n) => `<button type="button" class="ficha-dia" data-k="${n}">${esc(x.articulo)}</button>`).join("");
    pintarTipos();
    pintarUnidades();
    pintarFoto();
    decirYa();
    aviso("#iv-error", "");
    ed.inicio = foto();
  }

  const leer = () => ({ ...leerSitio(ed.sitio), articulo: $("#iv-articulo").value, tipo: ed.tipo, unidad: ed.unidad, cantidad: $("#iv-cantidad").value, minimo: $("#iv-minimo").value, foto: ed.foto });
  const foto = () => JSON.stringify([ed.sitio, leer()]);

  async function guardar(otro) {
    const botones = ["#iv-guardar", "#iv-otro", "#iv-borrar"].map((s) => $(s)), mio = ed;
    if (botones[0].disabled) return;
    botones.forEach((b) => { b.disabled = true; });
    aviso("#iv-error", "");
    try {
      let id = ed.orig?.id;
      if (ed.orig) {
        await I.cambiar(ed.orig, leer());
        ui().toast("Guardado.");
      } else {
        const r = await I.agregar(leer());
        id = r.articulo.id;
        ui().toast(`${r.articulo.articulo}: ${r.sumo ? "se sumó, ahora hay" : "hay"} ${I.cuanto(r.articulo.cantidad, r.articulo.unidad)}.`);
      }
      if (ed !== mio) return;
      if (otro) {                          // el mismo sitio, lo demás en blanco
        await cargar().catch(() => {});
        if (ed !== mio) return;
        Object.assign(ed, { tipo: "", unidad: "", foto: "" });
        llenar(null);
        $("#iv-p-que").scrollIntoView({ block: "start" });
        $("#iv-articulo").focus({ preventScroll: true });
      } else {
        // si se guardó en otra obra, el filtro no lo esconde
        if (!ed.orig && est.filtro !== TODAS && est.filtro !== ed.sitio.obra) est.filtro = ed.sitio.obra;
        est.buscar = $("#iv-buscar").value = "";
        await cerrar(id);
      }
    } catch (e) {
      if (ed === mio) falla($("#iv-form"), "#iv-error", e); else ui().toast(e.message, "error");
    } finally {
      botones.forEach((b) => { b.disabled = false; });
    }
  }

  async function cerrar(id) {
    ed = null;
    est.seccion = "hay";
    await mostrar();
    window.scrollTo(0, 0);
    const b = $(`#iv-lista [data-id="${CSS.escape(id ?? "")}"]`);
    if (b) { b.scrollIntoView({ block: "center" }); b.focus({ preventScroll: true }); }
    else ($("#iv-vacio").classList.contains("hidden") ? $("#iv-agregar") : $("#iv-primero")).focus({ preventScroll: true });
  }

  async function salir() {
    if ($("#iv-guardar").disabled) return;
    if (foto() !== ed.inicio && !await ui().showConfirm("Salir sin guardar", "Lo que escribiste se pierde.", "Salir sin guardar")) return;
    cerrar(ed.orig?.id);
  }

  async function borrar() {
    const { orig } = ed, botones = ["#iv-guardar", "#iv-borrar"].map((s) => $(s));
    if (!await ui().showConfirm(`Eliminar ${orig.articulo}`, `Sale del inventario${orig.cantidad ? `. Ahí hay ${I.cuanto(orig.cantidad, orig.unidad)}` : ""}. En los cambios queda anotado quién lo eliminó.`)) return;
    botones.forEach((b) => { b.disabled = true; });
    try {
      await I.borrar(orig);
      ui().toast("Eliminado.");
      await cerrar();
    } catch (e) {
      aviso("#iv-error", e.message);
    } finally {
      botones.forEach((b) => { b.disabled = false; });
    }
  }

  window.Inventario = { mostrar };
})();
