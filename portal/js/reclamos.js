/* ============================================================
   Reclamaciones · pantalla (solo administradores)

   La lista, con las tres gotas que dicen en qué va cada una; el
   formulario, que ocupa la página (se puede ir a otra sección y
   volver sin perder lo escrito); y la lista de ingenieros.

   Depende de: ReclamosStore, ReclamosPDF, VistaPDF, ObrasStore,
   PlanCalculos, Planeador.torre y PortalUI (app.js).
   ============================================================ */
(function () {
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const ui = () => window.PortalUI;
  const esc = (s) => window.PortalUI.escapeHtml(s);
  const C = window.PlanCalculos, OS = window.ObrasStore, RS = window.ReclamosStore;
  const ver = (sel, si) => $(sel).classList.toggle("hidden", !si);

  const OTRO = "otro";   // «Otro lugar» en la lista de obras
  const SECCIONES = { lista: "Reclamaciones", ingenieros: "Ingenieros" };
  const est = { todas: [], obras: [], ingenieros: [], seccion: "lista", montado: false };
  let ed = null;         // la que se está escribiendo (null = se ve la lista)

  /* ---------- la cubierta dibujada ----------
     La misma vista de las torres: desde arriba y en diagonal. Encima, el daño. */
  const DANOS = {
    mezcla: `<g class="d-mezcla"><path d="M25 27c-1-5 7-9 14-8 6 1 13 1 14 6 1 6-6 7-11 9-7 2-16-1-17-7z"/><path d="M57 34c0-4 5-6 10-5 5 0 9 2 8 5-1 4-6 5-10 5s-8-2-8-5z"/><path d="M46 13c1-2 5-3 8-2s5 2 3 4-6 2-8 1-3-1-3-3z"/></g>`,
    plantilla: `<path class="d-hueco" d="M34 24l9-5 10 1 8 5-3 6-11 4-11-4z"/><path class="d-grieta" d="M34 24l-10 1-6 5M61 25l9-2 8 4M47 35l2 6-5 4M43 19l-2-6 6-3"/>`,
    manto: `<path class="d-mortero" d="M35 20l17-5 12 9-5 11-19 2-9-8z"/><path class="d-solapa" d="M35 20l17-5-3 9-18 5z"/>`,
    sucio: `<g class="d-tierra"><path d="M26 25l5-3 5 2-3 4zM54 17l4-3 5 2-2 4zM63 32l6-2 4 3-5 3z"/></g><g class="d-ladrillo"><path d="M41 31l6-3 5 2-5 4zM43 15l4-2 3 2-3 3zM20 31l3-2 4 2-3 3zM51 41l4-2 4 2-4 2z"/></g>`,
    otro: `<path class="d-gota" d="M48 8c0 0-9 11-9 17a9 9 0 0 0 18 0c0-6-9-17-9-17z"/>`,
  };
  const cubierta = (tipo) => `
    <svg class="cubierta${tipo === "plantilla" ? " sin-manto" : ""}" viewBox="0 0 96 64" aria-hidden="true" focusable="false">
      <path class="c-izq" d="M4 28 48 50V60L4 38Z"/><path class="c-der" d="M92 28 48 50V60L92 38Z"/>
      <path class="c-techo" d="M48 6 92 28 48 50 4 28Z"/>
      <path class="c-franja" d="M18.7 20.7l44 22M33.3 13.3l44 22"/>${DANOS[tipo] || ""}
    </svg>`;

  /* ============================================================
     PANTALLA
     ============================================================ */
  function montar() {
    $("#rc-root").innerHTML = `
      <div id="rc-inicio">
        <div class="conta-secciones plan-secciones" id="rc-secciones" role="tablist" aria-label="Partes de las reclamaciones">
          ${Object.entries(SECCIONES).map(([k, v]) => `<button type="button" class="nf-tab" id="rc-tab-${k}" data-seccion="${k}" role="tab" aria-controls="rc-${k}">${v}</button>`).join("")}
        </div>
        <p class="plan-vacio hidden" id="rc-falla"><span></span> <button type="button" class="btn btn-ghost btn-sm">Reintentar</button></p>
        <div id="rc-lista" role="tabpanel" aria-labelledby="rc-tab-lista"></div>
        <div id="rc-ingenieros" role="tabpanel" aria-labelledby="rc-tab-ingenieros">
          <form class="trab-form rc-ing-form" id="rc-ing-form" novalidate>
            <label class="field"><span id="rc-ing-t">Nombre del ingeniero</span>
              <input type="text" id="rc-ing-nombre" maxlength="${OS.MAX_NOMBRE}" autocomplete="off" /></label>
            <label class="field"><span>Obra</span><select id="rc-ing-obra"></select></label>
            <button type="submit" class="btn btn-ghost" id="rc-ing-ok">Agregar</button>
            <button type="button" class="btn btn-ghost" id="rc-ing-no">Cancelar</button>
            <button type="button" class="btn btn-ghost cf-borrar" id="rc-ing-borrar">Eliminar</button>
          </form>
          <p class="form-error hidden" id="rc-ing-error" role="alert"></p>
          <div id="rc-ings"></div>
        </div>
      </div>
      <div id="rc-editor"></div>`;
    $("#rc-secciones").onclick = (e) => { const b = e.target.closest("[data-seccion]"); if (b) ir(b.dataset.seccion); };
    $("#rc-falla button").onclick = mostrar;
    $("#rc-lista").onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const r = est.todas.find((x) => x.id === b.closest("[data-id]")?.dataset.id);
      if (b.dataset.nueva !== undefined) abrir(null);
      else if (b.dataset.paso) cambiarEstado(r, b);
      else if (b.dataset.pdf !== undefined) verPdf(r);
      else if (r) abrir(r);
    };
    $("#rc-ing-form").onsubmit = guardarIngeniero;
    $("#rc-ing-no").onclick = () => editarIngeniero(null);
    $("#rc-ing-borrar").onclick = borrarIngeniero;
    $("#rc-ing-nombre").oninput = () => aviso("#rc-ing-error", "");
    $("#rc-ings").onclick = (e) => {
      const b = e.target.closest("[data-id]");
      if (b) editarIngeniero(est.ingenieros.find((i) => i.id === b.dataset.id));
    };
    window.addEventListener("beforeunload", (e) => { if (ed && cambiado()) e.preventDefault(); });
    est.montado = true;
  }

  async function cargar() {
    [est.todas, est.obras, est.ingenieros] = await Promise.all([RS.todas(), OS.obras.todas(), OS.ingenieros.todas()]);
  }

  async function mostrar() {
    if (!est.montado) montar();
    ver("#rc-inicio", !ed);
    ver("#rc-editor", ed);
    try {
      await cargar();
      ver("#rc-falla", false);
    } catch (e) {
      if (ed) return;              // lo que se estaba escribiendo sigue ahí
      $("#rc-falla span").textContent = e.message;
      ver("#rc-falla", true);
      ver("#rc-lista", false);
      ver("#rc-ingenieros", false);
      return;
    }
    if (ed) { pintarObras(); pintarIngenieros(); } else ir(est.seccion);   // pudieron cambiar en el Planeador
  }

  function ir(seccion) {
    est.seccion = seccion;
    for (const b of $$("#rc-secciones [data-seccion]")) {
      const on = b.dataset.seccion === seccion;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on);
      ver(`#rc-${b.dataset.seccion}`, on);
    }
    if (seccion === "lista") pintarLista(); else { pintarListaIngenieros(); editarIngeniero(null, false); }
  }

  function aviso(sel, texto) {
    $(sel).textContent = texto;
    ver(sel, texto);
  }

  /* ============================================================
     LA LISTA
     ============================================================ */
  const PASOS = ["enviada", "respondida", "resuelta"];

  /* «hoy», «ayer», «hace 6 días» */
  function hace(fecha) {
    const dias = Math.round((new Date(`${C.hoy()}T12:00`) - new Date(`${fecha}T12:00`)) / 864e5);
    return dias <= 0 ? "hoy" : dias === 1 ? "ayer" : `hace ${dias} días`;
  }

  const nombresDanos = (r) => C.mayuscula(C.juntar(r.danos.map((d) => d.titulo.charAt(0).toLowerCase() + d.titulo.slice(1))));

  function pintarLista() {
    const abiertas = est.todas.filter((r) => r.estado !== "resuelta"), listas = est.todas.filter((r) => r.estado === "resuelta");
    $("#rc-lista").innerHTML = !est.todas.length ? `
      <div class="rc-vacia">
        ${cubierta("mezcla")}
        <div><p>Cuando otros dañen el manto o la plantilla, o dejen sucio, haz aquí la reclamación. Sale en PDF, con las fotos y la firma ya puesta.</p>
        <button type="button" class="btn btn-primary" data-nueva>Nueva reclamación</button></div>
      </div>` : `
      <div class="plan-cab">
        <h3>${!abiertas.length ? "Todas están resueltas" : abiertas.length === 1 ? "Una sin resolver" : `${abiertas.length} sin resolver`}</h3>
        <button type="button" class="btn btn-primary" data-nueva>Nueva reclamación</button>
      </div>
      <ul class="rc-filas">${abiertas.map(fila).join("")}</ul>
      ${listas.length && abiertas.length ? `<h3 class="rc-sub">Resueltas</h3>` : ""}
      <ul class="rc-filas">${listas.map(fila).join("")}</ul>`;
    for (const img of $$("#rc-lista [data-foto]"))
      Store.imageUrl(img.dataset.foto).then((u) => { img.src = u; }, () => img.remove());
  }

  function fila(r) {
    const l = C.lugarDe(r, est.obras), foto = r.danos.flatMap((d) => d.fotos)[0], va = PASOS.indexOf(r.estado);
    return `
      <li class="rc-fila" data-id="${esc(r.id)}" style="--obra:${esc(l.color)}">
        <button type="button" class="rc-abrir" aria-label="Abrir ${r.numero}, ${esc(RS.lugar(r, est.obras))}">
          <span class="rc-mini">${cubierta(r.danos[0].tipo)}${foto ? `<img data-foto="${esc(foto.src)}" alt="" />` : ""}</span>
          <span class="rc-txt">
            <small><b>${r.numero}</b> ${C.rango(r.fecha, r.fecha, true)}</small>
            <strong>${esc(l.nombre)}</strong>
            <span>${esc(nombresDanos(r))}</span>
            <small>${esc(C.mayuscula([l.torres, r.sitio, RS.dirigida(r.dirigido_a)].filter(Boolean).join(", ")))}</small>
          </span>
        </button>
        <div class="rc-va">
          <div class="rc-pasos" role="group" aria-label="En qué va ${r.numero}">
            ${PASOS.map((p, i) => `<button type="button" data-paso="${p}" aria-pressed="${i <= va}"><i class="rc-gota" aria-hidden="true"></i><span>${RS.ESTADOS[p]}</span></button>`).join("")}
          </div>
          <p class="rc-desde${va < 0 ? " falta" : ""}">${va < 0 ? "Falta enviarla" : `${RS.ESTADOS[r.estado]} ${hace(r.estado_el)}`}</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-pdf aria-label="Ver el PDF de ${r.numero}">PDF</button>
      </li>`;
  }

  /* Tocar una gota la llena hasta ahí; tocar la última llena la devuelve */
  async function cambiarEstado(r, boton) {
    const i = PASOS.indexOf(boton.dataset.paso);
    await poner(r, r.estado === PASOS[i] ? (PASOS[i - 1] || "por_enviar") : PASOS[i]);
  }

  async function poner(r, estado) {
    const paso = document.activeElement?.dataset.paso;
    try {
      const lista = await RS.ponerEstado(r.id, estado);
      est.todas = est.todas.map((x) => (x.id === r.id ? lista : x));
      pintarLista();
      if (paso) $(`#rc-lista [data-id="${CSS.escape(r.id)}"] [data-paso="${paso}"]`)?.focus();
      ui().toast(`${r.numero}: ${RS.ESTADOS[estado].toLowerCase()}.`);
    } catch (e) {
      ui().toast(e.message, "error");
    }
  }

  function verPdf(r) {
    window.VistaPDF.abrir({
      titulo: `Reclamación ${r.numero || ""}`,
      crear: () => window.ReclamosPDF.carta(r, est.obras),
      alEnviar: () => { if (r.id && r.estado === "por_enviar") poner(r, "enviada"); },
    });
  }

  /* ============================================================
     INGENIEROS
     Agregar y cambiar se hacen en los mismos dos campos de arriba.
     ============================================================ */
  let cual = null;   // el que se está cambiando (null = uno nuevo)

  const opcionesObra = (elegida) => `<option value="">Sin obra</option>` + est.obras.filter((o) => o.activa || o.id === elegida)
    .map((o) => `<option value="${esc(o.id)}">${esc(o.nombre)}</option>`).join("");

  function pintarListaIngenieros(nuevo) {
    const grupos = [...est.obras, { id: null, nombre: "Sin obra", color: C.COLOR_OTRO }]
      .map((o) => ({ o, suyos: est.ingenieros.filter((i) => (est.obras.some((x) => x.id === i.obra_id) ? i.obra_id : null) === o.id) }))
      .filter((g) => g.suyos.length);
    $("#rc-ings").innerHTML = grupos.map(({ o, suyos }) => `
      <h3 class="rc-sub" style="color:${esc(o.color)}">${esc(o.nombre)}</h3>
      <ul class="trabs">${suyos.map((i) => `
        <li><button type="button" class="trab${i.id === nuevo ? " nuevo" : ""}" data-id="${esc(i.id)}">
          <i class="trab-gota" style="background:${esc(o.color)}" aria-hidden="true"><b>${esc(i.nombre.charAt(0).toUpperCase())}</b></i>
          <span>${esc(i.nombre)}</span>${window.ICONS.edit}</button></li>`).join("")}</ul>`).join("")
      || `<p class="plan-vacio">Todavía no hay ingenieros. Escribe el primer nombre arriba.</p>`;
  }

  function editarIngeniero(i, enfocar = true) {
    const antes = cual;
    cual = i;
    $("#rc-ing-t").textContent = i ? `Cambiar a ${i.nombre}` : "Nombre del ingeniero";
    $("#rc-ing-obra").innerHTML = opcionesObra(i?.obra_id);
    $("#rc-ing-nombre").value = i?.nombre || "";
    $("#rc-ing-obra").value = i?.obra_id || "";
    if ($("#rc-ing-obra").selectedIndex < 0) $("#rc-ing-obra").value = "";   // su obra ya no existe
    $("#rc-ing-ok").textContent = i ? "Guardar" : "Agregar";
    ver("#rc-ing-no", i);
    ver("#rc-ing-borrar", i);
    aviso("#rc-ing-error", "");
    if (enfocar) (i || !antes ? $("#rc-ing-nombre") : $(`#rc-ings [data-id="${CSS.escape(antes.id)}"]`) || $("#rc-ing-nombre")).focus();
  }

  async function guardarIngeniero(e) {
    e.preventDefault();
    const boton = $("#rc-ing-ok"), obra = $("#rc-ing-obra").value;
    if (boton.disabled) return;
    boton.disabled = true;
    try {
      const i = await OS.ingenieros.guardar({ id: cual?.id, nombre: $("#rc-ing-nombre").value, obra_id: obra });
      est.ingenieros = await OS.ingenieros.todas();
      pintarListaIngenieros(i.id);
      if (!cual) ui().toast(`${i.nombre} quedó en la lista.`);
      editarIngeniero(null);
      $("#rc-ing-obra").value = obra;      // lo normal es agregar varios de la misma obra
    } catch (ex) {
      aviso("#rc-ing-error", ex.message);
      $("#rc-ing-nombre").focus();
    } finally {
      boton.disabled = false;
    }
  }

  async function borrarIngeniero() {
    const i = cual;
    if (!await ui().showConfirm(`Eliminar a ${i.nombre}`, "Sale de esta lista. Las reclamaciones que ya tienen su nombre no cambian.")) return;
    try {
      await OS.ingenieros.borrar(i.id);
      est.ingenieros = await OS.ingenieros.todas();
      pintarListaIngenieros();
      editarIngeniero(null);
      ui().toast(`${i.nombre} se eliminó.`);
    } catch (ex) {
      aviso("#rc-ing-error", ex.message);
    }
  }

  /* ============================================================
     EL FORMULARIO
     ed: { orig, obra, torres, dirigido, tipos: tipo → { puesto, titulo, texto, fotos },
           pedidos: [{ texto, puesto }], plazo, quitadas, traido, inicio }
     Lo demás se lee de los campos al guardar.
     ============================================================ */
  const ficha = (tipo, nombre, valor, texto, atributos = "") =>
    `<label class="ficha" ${atributos}><input type="${tipo}" name="${nombre}" value="${esc(valor)}" /><span>${texto}</span></label>`;
  const campo = (id, texto, atributos = "") =>
    `<label class="field" data-campo="${id}"><span>${texto}</span><input type="text" id="rc-${id}" autocomplete="off" ${atributos} /></label>`;
  const paso = (id, titulo, nota, contenido) => `
    <section class="rc-paso" aria-labelledby="rc-p-${id}">
      <div class="rc-paso-t"><h3 id="rc-p-${id}">${titulo}</h3>${nota ? `<p>${nota}</p>` : ""}</div>
      <div class="rc-paso-c">${contenido}</div>
    </section>`;

  function crearEditor() {
    const M = RS.MAX;
    $("#rc-editor").innerHTML = `
      <form id="rc-form" class="rc-form" novalidate>
        <div class="rc-cab">
          <button type="button" class="back-btn" id="rc-volver">← Reclamaciones</button>
          <h3 id="rc-titulo" tabindex="-1"></h3>
        </div>
        ${paso("donde", "¿Dónde fue?", "", `
          <fieldset class="pt-grupo" data-campo="obra"><legend class="sr-only">Obra</legend><div class="fichas" id="rc-obras"></div></fieldset>
          <div id="rc-lugar-c">${campo("lugar", "Nombre del lugar", `maxlength="${M.lugar}"`)}</div>
          <fieldset class="pt-grupo" id="rc-torres-c">
            <legend>Torres</legend>
            <div class="torres torres-op" id="rc-torres"></div>
            <p class="pt-nota" id="rc-torres-t" aria-live="polite"></p>
          </fieldset>
          <div class="rc-dos">
            ${campo("sitio", "¿En qué parte?", `maxlength="${M.sitio}" placeholder="Azotea, costado norte"`)}
            <label class="field" data-campo="fecha"><span>Fecha de la carta</span><input type="date" id="rc-fecha" /></label>
          </div>`)}
        ${paso("quien", "¿A quién va dirigida?", "", `
          <fieldset class="pt-grupo"><legend class="sr-only">Ingeniero</legend>
            <div class="fichas" id="rc-dirigido"></div>
            <div class="pt-otra">
              <input type="text" class="search-input" id="rc-nuevo-ing" maxlength="${OS.MAX_NOMBRE}" autocomplete="off" enterkeyhint="done" aria-label="Nombre de otro ingeniero" placeholder="Nombre de otro ingeniero" />
              <button type="button" class="btn btn-ghost" id="rc-nuevo-ing-ok">Agregar</button>
            </div>
          </fieldset>
          <div class="rc-dos">
            ${campo("constructora", "Constructora", `maxlength="${M.constructora}"`)}
            ${campo("contrato", "Contrato u orden de servicio", `maxlength="${M.contrato}"`)}
          </div>`)}
        ${paso("danos", "¿Qué dañaron?", "Toca uno o varios. El texto sale escrito y lo puedes cambiar.", `
          <fieldset class="rc-tipos" data-campo="danos"><legend class="sr-only">Daños</legend>
            ${Object.entries(RS.TIPOS).map(([k, t]) => `<label class="rc-tipo"><input type="checkbox" name="tipo" value="${k}" />${cubierta(k)}<span>${t.titulo || "Otro daño"}</span></label>`).join("")}
          </fieldset>
          <div id="rc-danos"></div>
          <input type="file" id="rc-archivos" accept="image/*" multiple hidden />`)}
        ${paso("efecto", "¿Cómo nos afecta?", "Llena solo lo que sepas.", `
          <div class="rc-cifras">
            ${campo("horas", "Horas perdidas", 'inputmode="decimal" maxlength="7"')}
            ${campo("personas", "Personas que pararon", 'inputmode="numeric" maxlength="3"')}
            ${campo("area", "m² por reparar", 'inputmode="decimal" maxlength="9"')}
            ${campo("valor", "Costo de reparar ($)", 'inputmode="numeric" maxlength="18"')}
          </div>
          <p class="rc-frase" id="rc-frase" aria-live="polite"></p>`)}
        ${paso("pide", "¿Qué solicitamos?", "", `
          <fieldset class="pt-grupo"><legend class="sr-only">Solicitudes</legend>
            <div id="rc-pedidos"></div>
            <div class="pt-otra">
              <input type="text" class="search-input" id="rc-otro-pedido" maxlength="${M.solicitud}" autocomplete="off" enterkeyhint="done" aria-label="Otra solicitud" placeholder="Otra solicitud" />
              <button type="button" class="btn btn-ghost" id="rc-otro-pedido-ok">Agregar</button>
            </div>
          </fieldset>
          <div class="field">
            <span id="rc-plazo-t">Días hábiles para responder por escrito</span>
            <div class="pe-cuenta" role="group" aria-labelledby="rc-plazo-t">
              <button type="button" class="icon-btn" data-dias="-1" aria-label="Un día menos">−</button>
              <input type="text" id="rc-plazo" inputmode="numeric" maxlength="2" autocomplete="off" aria-labelledby="rc-plazo-t" />
              <button type="button" class="icon-btn" data-dias="1" aria-label="Un día más">+</button>
            </div>
            <small class="field-hint">En 0, la carta no pone plazo.</small>
          </div>
          <label class="field" data-campo="intro"><span>Así empieza la carta</span>
            <textarea id="rc-intro" rows="3" maxlength="${M.intro}"></textarea></label>`)}
        <div id="rc-respuesta-c">${paso("respuesta", "¿Qué respondieron?", "Es solo para el portal. No sale en el PDF.", `
          <label class="field"><span class="sr-only">Respuesta</span><textarea id="rc-respuesta" rows="3" maxlength="${M.respuesta}"></textarea></label>`)}</div>
        <div class="rc-pie">
          <p class="form-error hidden" id="rc-error" role="alert"></p>
          <button type="button" class="btn btn-ghost cf-borrar" id="rc-borrar">Eliminar</button>
          <div class="rc-pie-der">
            <button type="button" class="btn btn-ghost" id="rc-previa">Vista previa</button>
            <button type="submit" class="btn btn-primary" id="rc-guardar">Guardar</button>
          </div>
        </div>
      </form>`;

    const f = $("#rc-form");
    $("#rc-volver").onclick = salir;
    $("#rc-borrar").onclick = borrar;
    $("#rc-previa").onclick = previa;
    f.onsubmit = (e) => { e.preventDefault(); guardar(); };
    f.onchange = alCambiar;
    // Enter en un campo no guarda la carta a medio escribir
    f.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches("input")) e.preventDefault(); };
    f.oninput = ({ target: c }) => {
      aviso("#rc-error", "");
      if (c.dataset.parte) ed.tipos[c.dataset.tipo][c.dataset.parte] = c.value;
      else if (c.dataset.pie) ed.tipos[c.dataset.tipo].fotos[c.dataset.pie].pie = c.value;
      else if (c.closest(".rc-cifras")) decirEfecto();
      else if (c.id === "rc-plazo") ponerPlazo(c.value.replace(/\D/g, ""), false);
    };
    $("#rc-plazo").onblur = () => { if (ed) ponerPlazo(ed.plazo); };
    for (const b of $$("[data-dias]", f)) b.onclick = () => ponerPlazo(ed.plazo + Number(b.dataset.dias));
    conEnter("#rc-nuevo-ing", "#rc-nuevo-ing-ok", agregarIngeniero);
    conEnter("#rc-otro-pedido", "#rc-otro-pedido-ok", agregarPedido);
    $("#rc-danos").onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.mas) { $("#rc-archivos").dataset.tipo = b.dataset.mas; $("#rc-archivos").click(); }
      if (b.dataset.quitar) quitarFoto(b.dataset.tipo, b.dataset.quitar);
    };
    $("#rc-archivos").onchange = agregarFotos;
  }

  function conEnter(entrada, boton, hacer) {
    $(boton).onclick = hacer;
    $(entrada).onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); hacer(); } };
  }

  /* ---------- abrir y cerrar ---------- */
  function abrir(orig) {
    if (!$("#rc-form")) crearEditor();
    const r = orig || { torres: [], danos: [], solicitudes: RS.SOLICITUDES.slice(0, RS.MARCADAS), plazo: RS.PLAZO, intro: RS.INTRO, fecha: C.hoy() };
    ed = {
      orig, obra: r.obra_id || (r.lugar ? OTRO : ""), torres: new Set(r.torres), dirigido: r.dirigido_a || "",
      tipos: Object.fromEntries(Object.entries(RS.TIPOS).map(([k, t]) => {
        const d = r.danos.find((x) => x.tipo === k);
        return [k, { puesto: !!d, titulo: d ? d.titulo : t.titulo, texto: d ? d.texto : t.texto, fotos: (d?.fotos || []).map((x) => ({ ...x })) }];
      })),
      pedidos: [...new Set([...RS.SOLICITUDES, ...r.solicitudes])].map((texto) => ({ texto, puesto: r.solicitudes.includes(texto) })),
      plazo: r.plazo, quitadas: [], traido: {},
    };
    $("#rc-titulo").textContent = orig ? `Reclamación ${orig.numero}` : "Nueva reclamación";
    for (const k of ["lugar", "sitio", "fecha", "constructora", "contrato", "intro", "respuesta"]) $(`#rc-${k}`).value = r[k] || "";
    for (const k of ["horas", "personas", "area", "valor"])
      $(`#rc-${k}`).value = r[k] ? new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(r[k]) : "";
    for (const k of ["nuevo-ing", "otro-pedido"]) $(`#rc-${k}`).value = "";
    for (const c of $$('#rc-form [name="tipo"]')) c.checked = ed.tipos[c.value].puesto;
    ver("#rc-borrar", orig);
    ver("#rc-respuesta-c", orig && orig.estado !== "por_enviar");
    pintarObras();
    pintarIngenieros();
    pintarDanos();
    pintarPedidos();
    ponerPlazo(ed.plazo);
    decirEfecto();
    aviso("#rc-error", "");
    ed.inicio = foto();
    ver("#rc-inicio", false);
    ver("#rc-editor", true);
    window.scrollTo(0, 0);
    $("#rc-titulo").focus({ preventScroll: true });
  }

  const foto = () => JSON.stringify(leer());
  const cambiado = () => foto() !== ed.inicio;

  function cerrar(id) {
    ed = null;
    ver("#rc-editor", false);
    ver("#rc-inicio", true);
    ir("lista");
    window.scrollTo(0, 0);
    ((id && $(`#rc-lista [data-id="${CSS.escape(id)}"] .rc-abrir`)) || $("#rc-lista [data-nueva]")).focus();
  }

  async function salir() {
    if ($("#rc-guardar").disabled) return;
    if (cambiado() && !await ui().showConfirm("Salir sin guardar", "Lo que escribiste se pierde.", "Salir sin guardar")) return;
    cerrar(ed.orig?.id);
  }

  /* ---------- lo que se escoge ---------- */
  function alCambiar({ target: c }) {
    aviso("#rc-error", "");
    if (c.name === "obra") {
      ed.obra = c.value;
      ed.torres.clear();            // eran de la otra obra
      traerDeLaAnterior();
      pintarSitio();
      pintarIngenieros();
      if (ed.obra === OTRO) $("#rc-lugar").focus();
    } else if (c.name === "torre") {
      if (c.checked) ed.torres.add(Number(c.value)); else ed.torres.delete(Number(c.value));
      decirTorres();
    } else if (c.name === "dirigido") {
      ed.dirigido = c.value;
    } else if (c.name === "tipo") {
      ed.tipos[c.value].puesto = c.checked;
      pintarDanos(c.checked && c.value);
    } else if (c.name === "pedido") {
      if (c.checked && ed.pedidos.filter((p) => p.puesto).length >= RS.MAX.solicitudes) {
        c.checked = false;
        return aviso("#rc-error", `Son máximo ${RS.MAX.solicitudes} solicitudes.`);
      }
      ed.pedidos[c.value].puesto = c.checked;
    }
  }

  function pintarObras() {
    $("#rc-obras").innerHTML = est.obras.filter((o) => o.activa || o.id === ed.obra)
      .map((o) => ficha("radio", "obra", o.id, `<i class="gota" aria-hidden="true"></i> ${esc(o.nombre)}`, `style="--obra:${esc(o.color)}"`)).join("")
      + ficha("radio", "obra", OTRO, '<i class="gota" aria-hidden="true"></i> Otro lugar', `style="--obra:${C.COLOR_OTRO}"`);
    for (const c of $$("#rc-obras input")) c.checked = c.value === ed.obra;
    pintarSitio();
  }

  function pintarSitio() {
    const o = est.obras.find((x) => x.id === ed.obra);
    $("#rc-form").style.setProperty("--obra", o?.color || C.COLOR_OTRO);
    ver("#rc-lugar-c", ed.obra === OTRO);
    ver("#rc-torres-c", o?.torres);
    $("#rc-torres").replaceChildren(...Array.from({ length: o?.torres || 0 }, (_, i) => {
      const op = document.createElement("label");
      op.className = "torre-op";
      op.innerHTML = `<input type="checkbox" name="torre" value="${i + 1}" aria-label="Torre ${i + 1}" ${ed.torres.has(i + 1) ? "checked" : ""} />`;
      const dibujo = window.Planeador.torre(i + 1);
      dibujo.setAttribute("aria-hidden", "true");
      op.append(dibujo);
      return op;
    }));
    decirTorres();
  }

  function decirTorres() {
    const total = $$("#rc-torres input").length;
    $("#rc-torres-t").textContent = ed.torres.size ? C.mayuscula(C.textoTorres([...ed.torres], total)) : "Toca la torre donde pasó.";
  }

  /* la constructora, el contrato y el ingeniero casi siempre son los de la
     última reclamación de esa obra: se traen si no se ha escrito otra cosa */
  function traerDeLaAnterior() {
    const r = est.todas.find((x) => x.obra_id === ed.obra && x.id !== ed.orig?.id);
    for (const k of ["constructora", "contrato"]) {
      const c = $(`#rc-${k}`);
      if (c.value && c.value !== ed.traido[k]) continue;
      c.value = ed.traido[k] = r?.[k] || "";
    }
    const suyos = est.ingenieros.filter((i) => i.obra_id === ed.obra);
    const otro = !ed.dirigido || ed.dirigido === ed.traido.dirigido;
    if (otro) ed.dirigido = ed.traido.dirigido = r?.dirigido_a || (suyos.length === 1 ? suyos[0].nombre : "");
  }

  /* primero los de la obra. El que ya está en la carta sale aunque lo hayan quitado de la lista */
  function pintarIngenieros() {
    const de = (i) => est.obras.find((o) => o.id === i.obra_id);
    const gente = [...est.ingenieros].sort((a, b) => (b.obra_id === ed.obra) - (a.obra_id === ed.obra));
    if (ed.dirigido && !gente.some((i) => i.nombre === ed.dirigido)) gente.unshift({ nombre: ed.dirigido });
    $("#rc-dirigido").innerHTML = gente.map((i) => {
      const o = de(i);
      return ficha("radio", "dirigido", i.nombre, `${o ? `<i class="gota" style="--obra:${esc(o.color)}" aria-hidden="true"></i> ` : ""}${esc(i.nombre)}${o && o.id !== ed.obra ? ` <small>${esc(o.nombre)}</small>` : ""}`);
    }).join("") + ficha("radio", "dirigido", "", "Residente de obra, sin nombre");
    for (const c of $$("#rc-dirigido input")) c.checked = c.value === ed.dirigido;
  }

  async function agregarIngeniero() {
    const c = $("#rc-nuevo-ing"), boton = $("#rc-nuevo-ing-ok"), mio = ed;
    if (!c.value.trim() || boton.disabled) return c.focus();
    boton.disabled = true;
    try {
      const i = await OS.ingenieros.guardar({ nombre: c.value, obra_id: ed.obra === OTRO ? "" : ed.obra });
      est.ingenieros = await OS.ingenieros.todas();
      if (ed !== mio) return;
      ed.dirigido = i.nombre;
      c.value = "";
      pintarIngenieros();
    } catch (e) {
      aviso("#rc-error", e.message);
    } finally {
      boton.disabled = false;
      if (ed === mio) c.focus();
    }
  }

  /* ---------- los daños y sus fotos ---------- */
  const puestos = () => Object.entries(ed.tipos).filter(([, d]) => d.puesto);
  const cuantasFotos = () => puestos().reduce((n, [, d]) => n + d.fotos.length, 0);

  function pintarDanos(nuevo) {
    $("#rc-danos").innerHTML = puestos().map(([k, d]) => `
      <section class="rc-dano${k === nuevo ? " nuevo" : ""}" data-tipo="${k}" aria-label="${esc(d.titulo || "Otro daño")}">
        ${k === "otro" ? `<label class="field" data-campo="titulo-otro"><span>¿Qué daño es?</span>
          <input type="text" data-parte="titulo" data-tipo="otro" value="${esc(d.titulo)}" maxlength="${RS.MAX.titulo}" autocomplete="off" /></label>` : `<h4>${esc(d.titulo)}</h4>`}
        <label class="field" data-campo="texto-${k}"><span${k === "otro" ? "" : ' class="sr-only"'}>Qué pasó</span>
          <textarea data-parte="texto" data-tipo="${k}" rows="3" maxlength="${RS.MAX.texto}">${esc(d.texto)}</textarea></label>
        <ul class="pt-fotos">${d.fotos.map((f, i) => `
          <li>
            <div class="pt-foto"><img alt="Foto ${i + 1}" />
              <button type="button" class="foto-del" data-quitar="${i}" data-tipo="${k}" aria-label="Quitar la foto ${i + 1}">${window.ICONS.close}</button></div>
            <input type="text" class="foto-desc" data-pie="${i}" data-tipo="${k}" value="${esc(f.pie)}" maxlength="${RS.MAX.pie}" placeholder="¿En dónde es?" aria-label="En dónde es la foto ${i + 1}" />
          </li>`).join("")}</ul>
        <button type="button" class="btn btn-ghost rc-mas" data-mas="${k}">${window.ICONS.camera} Agregar fotos</button>
      </section>`).join("");
    for (const [k, d] of puestos())
      $$(`#rc-danos [data-tipo="${k}"] img`).forEach((img, i) => {
        Store.imageUrl(d.fotos[i].src).then((u) => { img.src = u; }, () => { img.alt = "La foto no cargó"; });
      });
    for (const b of $$("#rc-danos [data-mas]")) b.classList.toggle("hidden", cuantasFotos() >= RS.MAX.fotos);
  }

  async function agregarFotos({ target: entrada }) {
    const archivos = [...entrada.files], { tipo } = entrada.dataset, mio = ed;
    entrada.value = "";
    const caben = archivos.slice(0, RS.MAX.fotos - cuantasFotos());
    const botones = $$("#rc-danos [data-mas]");
    botones.forEach((b) => { b.disabled = true; });      // dos tandas a la vez podrían pasarse del tope
    const r = await Promise.allSettled(caben.map((f) => Store.compressImage(f)));
    botones.forEach((b) => { b.disabled = false; });
    if (ed !== mio) return;              // se cerró mientras se preparaban
    ed.tipos[tipo].fotos.push(...r.filter((x) => x.status === "fulfilled").map((x) => ({ src: x.value, pie: "" })));
    pintarDanos();
    if (r.some((x) => x.status === "rejected")) aviso("#rc-error", "Una de las fotos no se pudo abrir. Prueba con una en JPG o PNG.");
    else if (archivos.length > caben.length) aviso("#rc-error", `Son máximo ${RS.MAX.fotos} fotos entre todos los daños.`);
  }

  function quitarFoto(tipo, i) {
    const [f] = ed.tipos[tipo].fotos.splice(i, 1);
    if (!f.src.startsWith("data:")) ed.quitadas.push(f);   // se borra al guardar
    pintarDanos();
    $(`#rc-danos [data-mas="${tipo}"]`).focus();
  }

  /* ---------- cómo afecta y qué se pide ---------- */
  function decirEfecto() {
    const r = Object.fromEntries(["horas", "personas", "area", "valor"].map((k) => [k, RS.leerNumero($(`#rc-${k}`).value, k === "valor") || null]));
    $("#rc-frase").innerHTML = RS.efecto(r).map(([t, fuerte]) => (fuerte ? `<b>${esc(t)}</b>` : esc(t))).join("");
  }

  function pintarPedidos() {
    $("#rc-pedidos").innerHTML = ed.pedidos.map((p, i) =>
      `<label class="check-row"><input type="checkbox" name="pedido" value="${i}" ${p.puesto ? "checked" : ""} /><span>${esc(p.texto)}</span></label>`).join("");
  }

  function agregarPedido() {
    const c = $("#rc-otro-pedido");
    let texto = c.value.replace(/\s+/g, " ").trim();
    c.focus();
    if (!texto) return;
    if (ed.pedidos.filter((p) => p.puesto).length >= RS.MAX.solicitudes) return aviso("#rc-error", `Son máximo ${RS.MAX.solicitudes} solicitudes.`);
    texto = C.mayuscula(texto) + (/[.!?]$/.test(texto) || texto.length >= RS.MAX.solicitud ? "" : ".");
    const ya = ed.pedidos.find((p) => p.texto.toLowerCase() === texto.toLowerCase());
    if (ya) ya.puesto = true; else ed.pedidos.push({ texto, puesto: true });
    c.value = "";
    pintarPedidos();
  }

  function ponerPlazo(valor, escribir = true) {
    ed.plazo = Math.min(RS.MAX.plazo, Math.max(0, Number(valor) || 0));
    if (escribir || Number(valor) > RS.MAX.plazo) $("#rc-plazo").value = ed.plazo;
  }

  /* ---------- guardar ---------- */
  function leer() {
    const v = (k) => $(`#rc-${k}`).value;
    return {
      id: ed.orig?.id, fecha: v("fecha"), obra_id: ed.obra === OTRO ? null : ed.obra, lugar: ed.obra === OTRO ? v("lugar") : "",
      torres: [...ed.torres], sitio: v("sitio"), dirigido_a: ed.dirigido, constructora: v("constructora"), contrato: v("contrato"), intro: v("intro"),
      danos: puestos().map(([tipo, { titulo, texto, fotos }]) => ({ tipo, titulo, texto, fotos })),
      horas: v("horas"), personas: v("personas"), area: v("area"), valor: v("valor"),
      solicitudes: ed.pedidos.filter((p) => p.puesto).map((p) => p.texto), plazo: ed.plazo, respuesta: v("respuesta"),
    };
  }

  /* sin guardar: con lo que hay escrito en este momento */
  function previa() {
    try {
      verPdf({ ...RS.armar(leer()), numero: ed.orig?.numero });
    } catch (e) { falla(e); }
  }

  async function guardar() {
    const boton = $("#rc-guardar"), mio = ed;
    if (boton.disabled) return;
    const datos = leer();
    // las fotos de un daño que se desmarcó tampoco se quedan guardadas
    const sueltas = Object.values(ed.tipos).filter((d) => !d.puesto).flatMap((d) => d.fotos).filter((f) => !f.src.startsWith("data:"));
    boton.disabled = $("#rc-previa").disabled = $("#rc-borrar").disabled = true;
    boton.textContent = "Guardando…";
    try {
      const r = await RS.guardar(datos, [...ed.quitadas, ...sueltas]);
      est.todas = [r, ...est.todas.filter((x) => x.id !== r.id)].sort((a, b) => b.numero.localeCompare(a.numero, "es", { numeric: true }));
      if (ed === mio) cerrar(r.id);
      ui().toast(mio.orig ? "Guardado." : `Guardada como ${r.numero}. Mira el PDF y mándala.`);
    } catch (e) {
      falla(e);
    } finally {
      boton.disabled = $("#rc-previa").disabled = $("#rc-borrar").disabled = false;
      boton.textContent = "Guardar";
    }
  }

  /* dice qué falta y lleva hasta allá */
  function falla(e) {
    aviso("#rc-error", e.message);
    const caja = e.campo && $(`#rc-form [data-campo="${e.campo}"]`);
    if (!caja) return;
    const c = e.campo === "obra" && ed.obra === OTRO ? $("#rc-lugar") : $("input, textarea", caja);
    c.focus({ preventScroll: true });
    c.closest(".ficha, .rc-tipo, .field").scrollIntoView({ block: "center" });
  }

  async function borrar() {
    const { orig } = ed;
    if (!await ui().showConfirm(`Eliminar ${orig.numero}`, "Se borra con sus fotos y no se puede deshacer. El número no se vuelve a usar.")) return;
    try {
      await RS.borrar(orig);
      est.todas = est.todas.filter((x) => x.id !== orig.id);
      cerrar();
      ui().toast(`${orig.numero} se eliminó.`);
    } catch (e) {
      aviso("#rc-error", e.message);
    }
  }

  window.Reclamos = { mostrar };
})();
