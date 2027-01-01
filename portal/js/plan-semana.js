/* ============================================================
   Plan semanal · pantalla (solo administradores)

   Cada fila es un trabajador y cada barra un trabajo, del color de
   su obra y del largo de sus días. Se toca un día libre para poner
   un trabajo, y una barra para cambiarlo o contar cómo quedó. De
   aquí salen el PDF de cada trabajador y el informe del jefe.

   Depende de: PlanCalculos, PlanStore, PlanPDF, VistaPDF,
   Planeador.torre (planeador.js) y PortalUI (app.js).
   ============================================================ */
(function () {
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const ui = () => window.PortalUI;
  const esc = (s) => window.PortalUI.escapeHtml(s);
  const C = window.PlanCalculos, PS = window.PlanStore;

  const OTRO = "otro";   // «Otro lugar» en la lista de obras

  const est = { lunes: "", datos: null, obras: [], trabajadores: [], revisiones: PS.REVISAR };

  const nombreDe = (id) => est.trabajadores.find((p) => p.id === id)?.nombre || "Alguien que ya no está";
  const ultimoDia = (t) => C.fechaDe(t.semana, t.dias[t.dias.length - 1]);
  const ver = (sel, si) => $(sel).classList.toggle("hidden", !si);

  /* ============================================================
     LA SEMANA
     ============================================================ */
  function montar() {
    $("#plan-semana").innerHTML = `
      <div class="sem-cab">
        <div class="conta-anio sem-nav">
          <button type="button" class="icon-btn" id="ps-antes" aria-label="Semana anterior">‹</button>
          <strong id="ps-rango" aria-live="polite"></strong>
          <button type="button" class="icon-btn" id="ps-despues" aria-label="Semana siguiente">›</button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="ps-hoy">Ir a esta semana</button>
        <div class="sem-botones">
          <button type="button" class="btn btn-ghost" id="ps-jefe">Informe para el jefe</button>
          <button type="button" class="btn btn-primary" id="ps-agregar">+ Agregar trabajo</button>
        </div>
      </div>
      <div class="sem-tabla" id="ps-tabla"></div>
      <div class="sem-pie" id="ps-pie">
        <button type="button" class="btn btn-ghost" id="ps-copiar">Copiar la semana anterior</button>
        <label class="check-row"><input type="checkbox" id="ps-domingo" /><span>Esta semana también se trabaja el domingo</span></label>
      </div>`;
    $("#ps-antes").onclick = () => irA(C.sumar(est.lunes, -7));
    $("#ps-despues").onclick = () => irA(C.sumar(est.lunes, 7));
    $("#ps-hoy").onclick = () => irA(C.lunesDe(C.hoy()));
    $("#ps-jefe").onclick = verInforme;
    $("#ps-agregar").onclick = () => abrir(null);
    $("#ps-copiar").onclick = copiarAnterior;
    $("#ps-domingo").onchange = cambiarDomingo;
    $("#ps-tabla").onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.trabajo) abrir(est.datos.trabajos.find((t) => t.id === b.dataset.trabajo));
      else if (b.dataset.libre) abrir(null, { quien: b.dataset.quien, dia: Number(b.dataset.libre) });
      else if (b.dataset.pdf) verPlan(est.trabajadores.find((p) => p.id === b.dataset.pdf));
      else if (b.id === "ps-gente") window.Planeador.ir("listas").then(() => $("#plan-trab-nombre").focus());
      else irA(est.lunes);   // «Reintentar»
    };
  }

  /* listas: las obras y los trabajadores, que ya trae el Planeador */
  async function mostrar(listas) {
    Object.assign(est, listas);
    if (!$("#ps-tabla")) montar();
    PS.revisiones().then((r) => { est.revisiones = r; }, () => {});   // si falla, quedan las de siempre
    await irA(est.lunes || C.lunesDe(C.hoy()));
  }

  /* mientras llega otra semana no se puede tocar lo de la anterior */
  const quieta = (si) => {
    for (const sel of ["#ps-tabla", "#ps-pie", ".sem-botones"]) $(sel).inert = si;
    $("#ps-tabla").classList.toggle("cargando", si);
  };

  let turno = 0;
  async function irA(lunes, nuevos = []) {
    const mio = ++turno, cambia = lunes !== est.datos?.lunes;
    est.lunes = lunes;
    $("#ps-rango").textContent = C.rango(lunes, C.sumar(lunes, cambia || !est.datos.domingo ? 5 : 6));
    ver("#ps-hoy", lunes !== C.lunesDe(C.hoy()));
    if (cambia) { est.datos = null; quieta(true); }
    try {
      const datos = await PS.semana(lunes);
      if (mio !== turno) return;          // ya se pasó a otra semana
      est.datos = datos;
      pintar(nuevos);
    } catch (e) {
      if (mio !== turno) return;
      est.datos = null;
      $("#ps-tabla").innerHTML = `<p class="plan-vacio">${esc(e.message)} <button type="button" class="btn btn-ghost btn-sm">Reintentar</button></p>`;
      ver("#ps-pie", false);
      $("#ps-jefe").disabled = $("#ps-agregar").disabled = true;
    } finally {
      if (mio === turno) quieta(false);
    }
  }

  function pintar(nuevos = []) {
    const { lunes, domingo, trabajos } = est.datos;
    const dias = C.diasDe(domingo), hoy = C.hoy();
    const gente = est.trabajadores.filter((p) => p.activo || trabajos.some((t) => t.trabajador_id === p.id));
    $("#ps-rango").textContent = C.rango(lunes, C.fechaDe(lunes, dias.length));
    $("#ps-domingo").checked = domingo;
    $("#ps-jefe").disabled = !trabajos.length;
    $("#ps-agregar").disabled = !gente.length;
    ver("#ps-pie", gente.length);

    const tabla = $("#ps-tabla");
    tabla.style.setProperty("--dias", dias.length);
    if (!gente.length) {
      tabla.innerHTML = `
        <div class="sem-vacia">
          <p>Para armar la semana primero hay que agregar a los trabajadores.</p>
          <button type="button" class="btn btn-primary" id="ps-gente">Agregar trabajadores</button>
        </div>`;
      return;
    }
    tabla.innerHTML = `
      ${trabajos.length ? "" : `<p class="sem-ayuda">Toca un día para poner quién va y a qué obra.</p>`}
      <div class="sem-dias" aria-hidden="true">
        ${dias.map((d) => `<span${C.fechaDe(lunes, d) === hoy ? ' class="hoy"' : ""}>${C.CORTOS[d]} <b>${C.numero(lunes, d)}</b></span>`).join("")}
      </div>
      <ul class="sem-filas">${gente.map((p) => fila(p, dias, nuevos)).join("")}</ul>`;
  }

  function fila(p, dias, nuevos) {
    const suyos = est.datos.trabajos.filter((t) => t.trabajador_id === p.id);
    const celdas = C.bloques(suyos, dias).flatMap(({ t, dias: ds }) => (t ? [barra(t, ds, nuevos)] : ds.map((d) => libre(p, d))));
    return `
      <li class="sem-fila">
        <div class="sem-quien">
          <strong>${esc(p.nombre)}</strong>
          <button type="button" class="btn btn-ghost btn-sm" data-pdf="${esc(p.id)}" aria-label="Ver el PDF de ${esc(p.nombre)}" ${suyos.length ? "" : "disabled"}>PDF</button>
        </div>
        <div class="sem-celdas">${celdas.join("")}</div>
      </li>`;
  }

  function barra(t, ds, nuevos) {
    const l = C.lugarDe(t, est.obras);
    const tarde = !t.hecho && ultimoDia(t) < C.hoy();
    const detalle = [l.torres && C.mayuscula(l.torres), t.tarea].filter(Boolean).join(". ");
    const estado = t.hecho ? " Hecho." : tarde ? " Pendiente." : "";
    return `
      <button type="button" class="sem-barra${nuevos.includes(t.id) ? " nuevo" : ""}" data-trabajo="${esc(t.id)}" style="--obra:${esc(l.color)};--son:${ds.length}">
        <span class="sem-cuando">${C.textoDias(est.lunes, ds, C.CORTOS)}</span>
        <strong>${esc(l.nombre)}</strong>
        <small>${esc(detalle)}</small>
        ${t.hecho ? `<i class="sem-marca hecho" aria-hidden="true">${window.ICONS.check}</i>` : tarde ? `<i class="sem-marca tarde" aria-hidden="true"></i>` : ""}
        <span class="sr-only">${estado}</span>
      </button>`;
  }

  const libre = (p, d) => (p.activo ? `
      <button type="button" class="sem-libre" data-libre="${d}" data-quien="${esc(p.id)}" aria-label="Poner trabajo a ${esc(p.nombre)} el ${C.DIAS[d]} ${C.numero(est.lunes, d)}">
        <span aria-hidden="true">+ <span class="sem-cuando">${C.CORTOS[d]} ${C.numero(est.lunes, d)}</span></span>
      </button>` : `<span class="sem-nada"></span>`);

  /* ---------- acciones de la semana ---------- */
  async function copiarAnterior() {
    const boton = $("#ps-copiar"), { lunes, datos } = est;
    boton.disabled = true;
    try {
      const antes = (await PS.semana(C.sumar(lunes, -7))).trabajos;
      const filas = C.copiar(antes, { lunes, conDomingo: datos.domingo, trabajos: datos.trabajos, obras: est.obras, trabajadores: est.trabajadores });
      if (!antes.length) return ui().toast("La semana anterior no tiene trabajos.", "error");
      if (!filas.length) return ui().toast("No hay nada por copiar: esos días ya están ocupados.", "error");
      const puestos = await PS.guardar(filas);
      if (est.lunes === lunes) await irA(lunes, puestos.map((t) => t.id));
      const faltan = antes.length - filas.length;
      ui().toast(`${filas.length === 1 ? "Se copió un trabajo." : `Se copiaron ${filas.length} trabajos.`}${faltan ? ` ${faltan === 1 ? "Uno no cabía" : `${faltan} no cabían`}: el día ya está ocupado, o la obra o la persona están inactivas.` : ""}`);
    } catch (e) {
      ui().toast(e.message, "error");
    } finally {
      boton.disabled = false;
      if (document.activeElement === document.body) boton.focus();
    }
  }

  async function cambiarDomingo({ target: casilla }) {
    const domingo = casilla.checked, { datos } = est;
    if (!domingo && datos.trabajos.some((t) => t.dias.includes(7))) {
      casilla.checked = true;
      return ui().toast("El domingo ya tiene trabajos. Quítalos primero.", "error");
    }
    try {
      await PS.opciones(datos.lunes, { domingo, aviso: datos.aviso });
      datos.domingo = domingo;
      if (est.datos === datos) pintar();
    } catch (e) {
      if (est.datos === datos) casilla.checked = !domingo;
      ui().toast(e.message, "error");
    }
  }

  /* ---------- los PDF ---------- */
  function verPlan(p) {
    const semana = est.datos;
    const dias = [...C.ocupados(semana.trabajos, p.id).keys()].sort((a, b) => a - b);
    window.VistaPDF.abrir({
      titulo: `Plan de ${p.nombre}`,
      opciones: `
        <fieldset class="pt-grupo">
          <legend>¿Qué días van en el PDF?</legend>
          <div class="fichas">
            <label class="ficha"><input type="radio" name="dia" value="" checked /><span>Toda la semana</span></label>
            ${dias.map((d) => `<label class="ficha"><input type="radio" name="dia" value="${d}" /><span>${C.mayuscula(C.DIAS[d])} ${C.numero(semana.lunes, d)}</span></label>`).join("")}
          </div>
        </fieldset>
        <label class="check-row"><input type="checkbox" name="aviso" ${semana.aviso ? "checked" : ""} /><span>Avisar que puede haber un cambio de obra</span></label>`,
      crear: async (form) => {
        const aviso = form.elements.aviso.checked;
        if (aviso !== semana.aviso) {
          semana.aviso = aviso;      // queda igual para los demás PDF de la semana
          PS.opciones(semana.lunes, semana).catch((e) => ui().toast(`La casilla del aviso no se guardó. ${e.message}`, "error"));
        }
        return window.PlanPDF.trabajador({ semana, trabajador: p, obras: est.obras, dia: Number(form.elements.dia.value) });
      },
    });
  }

  function verInforme() {
    const semana = est.datos;
    window.VistaPDF.abrir({
      titulo: "Informe para el jefe",
      crear: () => window.PlanPDF.jefe({ semana, trabajadores: est.trabajadores, obras: est.obras }),
    });
  }

  /* ============================================================
     EL FORMULARIO
     Un trabajo es una obra, sus días y lo que toca. Si cada día es
     distinto, al guardar sale un trabajo por cada contenido.
     ============================================================ */
  let ed = null;
  /* { orig: el que se está cambiando (null = nuevo), iguales: los de otros en lo mismo,
       quienes, dias, obra, hecho, falta, fotos, quitadas,
       comun: lo que toca si todos los días son iguales,
       distinto, partes: día → lo que toca, dia: el que se está llenando } */

  const parte = ({ torres, revisar, tarea = "", materiales = "", notas = "" } = {}) =>
    ({ torres: new Set(torres), revisar: new Set(revisar), tarea, materiales, notas });
  const huella = (p) => JSON.stringify([[...p.torres].sort((a, b) => a - b), [...p.revisar].sort(), p.tarea.trim(), p.materiales.trim(), p.notas.trim()]);
  const actual = () => (ed.distinto ? ed.partes.get(ed.dia) : ed.comun);
  const enOrden = () => [...ed.dias].sort((a, b) => a - b);
  const conIguales = () => (ed.iguales.length && $("#pt-iguales").checked ? ed.iguales : []);

  const ficha = (tipo, nombre, valor, texto, atributos = "") =>
    `<label class="ficha" ${atributos}><input type="${tipo}" name="${nombre}" value="${esc(valor)}" /><span>${texto}</span></label>`;

  function crearEditor() {
    const m = document.createElement("div");
    m.id = "pt-modal";
    m.className = "modal-overlay conta-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "pt-titulo");
    m.innerHTML = `
      <form class="modal cf-modal pt-modal" id="pt-form" novalidate>
        <div class="cf-head">
          <div class="pt-cab"><h3 id="pt-titulo" tabindex="-1"></h3><p id="pt-sub"></p></div>
          <button type="button" class="icon-btn" id="pt-cerrar" aria-label="Cerrar">${window.ICONS.close}</button>
        </div>
        <div class="pt-cuerpo" id="pt-cuerpo">
          <div class="pt-arriba" id="pt-arriba">
            <div class="conta-secciones" role="tablist" aria-label="Partes del trabajo">
              <button type="button" class="nf-tab" role="tab" id="pt-tab-plan" data-pestana="plan" aria-controls="pt-plan">Lo que toca</button>
              <button type="button" class="nf-tab" role="tab" id="pt-tab-quedo" data-pestana="quedo" aria-controls="pt-quedo">Cómo quedó</button>
            </div>
            <label class="check-row" id="pt-iguales-c"><input type="checkbox" id="pt-iguales" /><span id="pt-iguales-t"></span></label>
          </div>

          <div class="pt-plan" id="pt-plan" role="tabpanel" aria-labelledby="pt-tab-plan">
            <div>
              <fieldset class="pt-grupo" data-campo="quien">
                <legend>¿Quién va?</legend>
                <div class="fichas" id="pt-quien"></div>
                <p class="pt-nota" id="pt-quien-nota"></p>
              </fieldset>
              <fieldset class="pt-grupo" data-campo="dias">
                <legend>¿Qué días?</legend>
                <div class="dias-op" id="pt-dias"></div>
                <p class="pt-nota" id="pt-dias-nota"></p>
              </fieldset>
              <fieldset class="pt-grupo" data-campo="obra">
                <legend>¿En qué obra?</legend>
                <div class="fichas" id="pt-obras"></div>
                <label class="field" id="pt-lugar-c">
                  <span>¿En dónde?</span>
                  <input type="text" id="pt-lugar" maxlength="${PS.MAX.lugar}" autocomplete="off" />
                </label>
              </fieldset>
            </div>
            <p class="pt-espera" id="pt-espera">Escoge la obra y aquí salen sus torres.</p>
            <div id="pt-detalle">
              <fieldset class="pt-modo" id="pt-modo">
                <legend class="sr-only">¿Hacen lo mismo todos los días?</legend>
                <label><input type="radio" name="modo" value="" /><span>Igual todos los días</span></label>
                <label><input type="radio" name="modo" value="1" /><span>Distinto cada día</span></label>
              </fieldset>
              <div class="pt-cada" id="pt-cada">
                <div class="fichas" id="pt-cada-dia" role="tablist" aria-label="Día que se está llenando"></div>
                <button type="button" class="btn btn-ghost btn-sm" id="pt-copiar"></button>
              </div>
              <fieldset class="pt-grupo" id="pt-torres-c">
                <legend>¿Qué torres?</legend>
                <button type="button" class="btn btn-ghost btn-sm" id="pt-todas"></button>
                <div class="torres torres-op" id="pt-torres"></div>
                <p class="pt-nota" id="pt-torres-t" aria-live="polite"></p>
              </fieldset>
              <label class="field" data-campo="tarea">
                <span>¿Qué hay que hacer?</span>
                <textarea id="pt-tarea" data-parte="tarea" rows="3" maxlength="${PS.MAX.tarea}"></textarea>
              </label>
              <fieldset class="pt-grupo">
                <legend>¿Qué hay que revisar?</legend>
                <div class="fichas" id="pt-revisar"></div>
                <div class="pt-otra">
                  <input type="text" class="search-input" id="pt-otra" maxlength="${PS.MAX.revisar}" autocomplete="off" enterkeyhint="done" aria-label="Otra cosa para revisar" placeholder="Otra cosa para revisar" />
                  <button type="button" class="btn btn-ghost" id="pt-otra-mas">Agregar</button>
                </div>
              </fieldset>
              <label class="field" data-campo="materiales">
                <span>Materiales o herramientas</span>
                <textarea id="pt-materiales" data-parte="materiales" rows="2" maxlength="${PS.MAX.materiales}"></textarea>
              </label>
              <label class="field" data-campo="notas">
                <span>Nota</span>
                <textarea id="pt-notas" data-parte="notas" rows="2" maxlength="${PS.MAX.notas}"></textarea>
              </label>
            </div>
          </div>

          <div class="pt-quedo" id="pt-quedo" role="tabpanel" aria-labelledby="pt-tab-quedo">
            <fieldset class="pt-grupo">
              <legend>¿Cómo quedó?</legend>
              <div class="fichas">
                ${ficha("radio", "hecho", "1", `${window.ICONS.check} Hecho`, 'style="--obra:#0f7a55"')}
                ${ficha("radio", "hecho", "", '<i class="gota" aria-hidden="true"></i> Pendiente', 'style="--obra:#c24400"')}
              </div>
            </fieldset>
            <div id="pt-pendiente">
              <label class="field" data-campo="falta">
                <span>¿Qué faltó?</span>
                <textarea id="pt-falta" rows="2" maxlength="${PS.MAX.falta}"></textarea>
              </label>
              <button type="button" class="btn btn-ghost" id="pt-pasar">Pasar a la semana siguiente</button>
            </div>
            <p class="pt-nota" id="pt-paso"></p>
            <fieldset class="pt-grupo" data-campo="fotos">
              <legend>Fotos</legend>
              <p class="pt-nota">Hasta ${PS.MAX.fotos}. Salen en el informe del jefe.</p>
              <ul class="pt-fotos" id="pt-fotos"></ul>
              <button type="button" class="btn btn-ghost" id="pt-foto-mas">${window.ICONS.camera} Agregar fotos</button>
              <input type="file" id="pt-archivos" accept="image/*" multiple hidden />
            </fieldset>
          </div>
        </div>
        <div class="cf-pie pt-pie">
          <p class="form-error hidden" id="pt-error" role="alert"></p>
          <button type="button" class="btn btn-ghost cf-borrar" id="pt-borrar">Eliminar</button>
          <div class="cf-pie-der">
            <button type="button" class="btn btn-ghost" id="pt-cancelar">Cancelar</button>
            <button type="submit" class="btn btn-primary" id="pt-guardar">Guardar</button>
          </div>
        </div>
      </form>`;
    document.body.appendChild(m);

    $("#pt-cerrar").onclick = $("#pt-cancelar").onclick = salir;
    $("#pt-borrar").onclick = borrar;
    $("#pt-pasar").onclick = () => guardar(true);
    $("#pt-form").onsubmit = (e) => { e.preventDefault(); guardar(); };
    $("#pt-form").onchange = alCambiar;
    $("#pt-form").oninput = ({ target: c }) => {
      avisar("");
      if (c.dataset.parte) actual()[c.dataset.parte] = c.value;
      else if (c.id === "pt-falta") ed.falta = c.value;
      else if (c.dataset.pie) ed.fotos[c.dataset.pie].pie = c.value;
    };
    $("#pt-arriba").onclick = (e) => { const b = e.target.closest("[data-pestana]"); if (b) pestana(b.dataset.pestana); };
    $("#pt-cada-dia").onclick = (e) => { const b = e.target.closest("[data-dia]"); if (b) { ed.dia = Number(b.dataset.dia); pintarParte(); $("#pt-cada-dia [aria-selected=true]").focus(); } };
    $("#pt-copiar").onclick = () => { ed.partes.set(ed.dia, parte(ed.partes.get(diaAntes()))); pintarParte(); };
    $("#pt-todas").onclick = () => {
      const total = $$("#pt-torres input"), todas = actual().torres.size < total.length;
      actual().torres = new Set(todas ? total.map((c) => Number(c.value)) : []);
      $("#pt-torres").classList.add("ola");        // suben una tras otra
      pintarParte();
    };
    $("#pt-otra-mas").onclick = agregarRevision;
    $("#pt-otra").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); agregarRevision(); } };
    $("#pt-foto-mas").onclick = () => $("#pt-archivos").click();
    $("#pt-archivos").onchange = agregarFotos;
    $("#pt-fotos").onclick = (e) => {
      const b = e.target.closest("[data-quitar]");
      if (!b) return;
      const [f] = ed.fotos.splice(b.dataset.quitar, 1);
      if (!f.src.startsWith("data:")) ed.quitadas.push(f);   // se borra al guardar
      pintarFotos();
      $("#pt-foto-mas").focus();
    };
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") salir(); });
  }

  /* ---------- abrir y cerrar ---------- */
  function abrir(orig, { quien, dia } = {}) {
    if (!$("#pt-modal")) crearEditor();
    const t = orig || { trabajador_id: quien, dias: dia ? [dia] : [], fotos: [] };
    ed = {
      orig, iguales: orig ? C.iguales(orig, est.datos.trabajos) : [],
      quienes: new Set([t.trabajador_id].filter(Boolean)), dias: new Set(t.dias),
      obra: t.obra_id || (t.lugar ? OTRO : ""), comun: parte(t), distinto: false, partes: new Map(), dia: 0,
      hecho: !!t.hecho, falta: t.falta || "", fotos: t.fotos.map((f) => ({ ...f })), quitadas: [],
      volver: orig ? `[data-trabajo="${CSS.escape(orig.id)}"]` : dia ? `[data-libre="${dia}"][data-quien="${CSS.escape(quien)}"]` : "#ps-agregar",
    };

    const l = orig && C.lugarDe(orig, est.obras);
    $("#pt-titulo").textContent = orig ? `${nombreDe(orig.trabajador_id)} en ${l.nombre}` : "Nuevo trabajo";
    $("#pt-sub").textContent = C.mayuscula(orig ? [l.torres, C.textoDias(est.lunes, orig.dias)].filter(Boolean).join(", ")
      : `semana del ${C.rango(est.lunes, C.fechaDe(est.lunes, C.diasDe(est.datos.domingo).length))}`);
    ver("#pt-arriba", orig);
    ver("#pt-borrar", orig);
    ver("#pt-iguales-c", ed.iguales.length);
    $("#pt-iguales").checked = true;
    $("#pt-iguales-t").textContent = `Cambiar también lo de ${C.juntar(ed.iguales.map((x) => nombreDe(x.trabajador_id)))}, que ${ed.iguales.length === 1 ? "está" : "están"} en lo mismo`;

    // quién: al crear pueden ser varios; al cambiar uno, se le pasa a otro
    $("#pt-quien").innerHTML = est.trabajadores.filter((p) => p.activo || ed.quienes.has(p.id))
      .map((p) => ficha(orig ? "radio" : "checkbox", "quien", p.id, esc(p.nombre))).join("");
    $("#pt-dias").innerHTML = C.diasDe(est.datos.domingo).map((d) => `
      <label class="dia-op"><input type="checkbox" name="dia" value="${d}" aria-label="${C.DIAS[d]} ${C.numero(est.lunes, d)}" />
        <span class="dia-gota"><b>${C.numero(est.lunes, d)}</b></span><small>${C.CORTOS[d]}</small></label>`).join("");
    $("#pt-obras").innerHTML = est.obras.filter((o) => o.activa || o.id === ed.obra)
      .map((o) => ficha("radio", "obra", o.id, `<i class="gota" aria-hidden="true"></i> ${esc(o.nombre)}`, `style="--obra:${esc(o.color)}"`)).join("")
      + ficha("radio", "obra", OTRO, '<i class="gota" aria-hidden="true"></i> Otro lugar', `style="--obra:${C.COLOR_OTRO}"`);
    $("#pt-lugar").value = t.lugar || "";
    $("#pt-revisar").innerHTML = [...new Set([...est.revisiones, ...ed.comun.revisar])].map((r) => ficha("checkbox", "revisar", r, esc(r))).join("");
    $("#pt-otra").value = "";
    $("#pt-falta").value = ed.falta;
    for (const c of $$("#pt-quien input")) c.checked = ed.quienes.has(c.value);
    for (const c of $$("#pt-dias input")) c.checked = ed.dias.has(Number(c.value));
    for (const c of $$("#pt-obras input")) c.checked = c.value === ed.obra;

    pintarObra();
    pintarParte();
    pintarQuedo();
    pintarFotos();
    refrescar();
    avisar("");
    pestana(orig && (orig.hecho || ultimoDia(orig) <= C.hoy()) ? "quedo" : "plan");
    ed.inicio = JSON.stringify(filas());

    $("#pt-modal").classList.remove("hidden");
    $("#pt-cuerpo").scrollTop = 0;
    $("#app").inert = true;            // el foco no se sale del cuadro
    $("#pt-titulo").focus();
  }

  /* El cuadro de confirmar va encima: mientras está, el formulario no recibe
     ni el foco ni las teclas. Escape es «Cancelar». */
  async function preguntar(titulo, texto, si) {
    const foco = document.activeElement, cuadro = $("#confirm-modal"), no = $("[data-close-modal]", cuadro);
    const tecla = (e) => { if (e.key === "Escape") no.click(); };
    const respuesta = ui().showConfirm(titulo, texto, si);
    $("#pt-modal").inert = true;
    cuadro.addEventListener("keydown", tecla);
    no.focus();
    const ok = await respuesta;
    cuadro.removeEventListener("keydown", tecla);
    $("#pt-modal").inert = false;
    if (!ok) foco.focus();
    return ok;
  }

  /* cerrar sin guardar: si hubo cambios, pregunta */
  async function salir() {
    if (!ed || $("#pt-guardar").disabled) return;
    if (JSON.stringify(filas()) !== ed.inicio
      && !await preguntar("Cerrar sin guardar", "Lo que cambiaste se pierde.", "Cerrar sin guardar")) return;
    cerrar();
  }

  function cerrar() {
    const { volver } = ed;
    ed = null;
    $("#pt-modal").classList.add("hidden");
    $("#app").inert = false;
    ($(`#plan-semana ${volver}`) || $("#ps-agregar")).focus();
  }

  function pestana(cual) {
    for (const b of $$("#pt-arriba [data-pestana]")) {
      b.classList.toggle("on", b.dataset.pestana === cual);
      b.setAttribute("aria-selected", b.dataset.pestana === cual);
    }
    ver("#pt-plan", cual === "plan");
    ver("#pt-quedo", cual === "quedo");
    $("#pt-cuerpo").scrollTop = 0;
  }

  /* ---------- lo que se escoge ---------- */
  function alCambiar({ target: c }) {
    avisar("");
    const marcar = (set, valor) => (c.checked ? set.add(valor) : set.delete(valor));
    if (c.name === "quien") {
      if (ed.orig) ed.quienes = new Set([c.value]); else marcar(ed.quienes, c.value);
      refrescar();
    } else if (c.name === "dia") {
      cambiarDia(Number(c.value), c.checked);
    } else if (c.name === "obra") {
      ed.obra = c.value;
      for (const p of [ed.comun, ...ed.partes.values()]) p.torres.clear();   // eran de la otra obra
      pintarObra();
      pintarParte();
      if (ed.obra === OTRO) $("#pt-lugar").focus();
    } else if (c.name === "modo") {
      cambiarModo(!!c.value);
    } else if (c.name === "torre") {
      marcar(actual().torres, Number(c.value));
      $("#pt-torres").classList.remove("ola");
      decirTorres();
    } else if (c.name === "revisar") {
      marcar(actual().revisar, c.value);
    } else if (c.name === "hecho") {
      ed.hecho = !!c.value;
      pintarQuedo();
    } else if (c.id === "pt-iguales") {
      refrescar();
    }
  }

  function cambiarDia(d, puesto) {
    if (puesto) {
      ed.dias.add(d);
      if (ed.distinto) {       // el día nuevo arranca con lo del que se estaba llenando
        if (!ed.partes.has(d)) ed.partes.set(d, parte(actual()));
        ed.dia = d;
      }
    } else {
      ed.dias.delete(d);
      if (ed.distinto && ed.dias.size === 1) { ed.dia = enOrden()[0]; cambiarModo(false); }
      else if (ed.dia === d) ed.dia = enOrden()[0];
    }
    refrescar();
    pintarParte();
  }

  function cambiarModo(distinto) {
    if (distinto === ed.distinto) return;
    if (distinto) {
      // si lo de todos los días no cambió, vuelve lo que ya se había puesto en cada uno
      if (ed.antes !== huella(ed.comun)) ed.partes.clear();
      for (const d of ed.dias) if (!ed.partes.has(d)) ed.partes.set(d, parte(ed.comun));
      ed.dia = ed.dias.has(ed.dia) ? ed.dia : enOrden()[0];
    } else {
      ed.comun = parte(actual());
      ed.antes = huella(ed.comun);
    }
    ed.distinto = distinto;
    pintarParte();
  }

  const diaAntes = () => enOrden().filter((d) => d < ed.dia).pop();

  /* quién y qué días se pueden escoger: nadie está en dos obras el mismo día */
  function refrescar() {
    const { trabajos } = est.datos;
    const gente = [...ed.quienes].map((id) => [id, C.ocupados(trabajos, id, ed.orig?.id)])
      .concat(conIguales().map((t) => [t.trabajador_id, C.ocupados(trabajos, t.trabajador_id, t.id)]));
    for (const c of $$("#pt-dias input")) c.disabled = !c.checked && gente.some(([, dias]) => dias.has(Number(c.value)));
    $("#pt-dias-nota").textContent = gente.filter(([, dias]) => dias.size)
      .map(([id, dias]) => `${nombreDe(id)} ya tiene trabajo: ${C.textoDias(est.lunes, [...dias.keys()])}.`).join(" ");

    const no = [];
    for (const c of $$("#pt-quien input")) {
      const dias = C.ocupados(trabajos, c.value, ed.orig?.id);
      c.disabled = !c.checked && [...ed.dias].some((d) => dias.has(d));
      if (c.disabled) no.push(nombreDe(c.value));
    }
    $("#pt-quien-nota").textContent = !no.length ? ""
      : `${C.juntar(no)} ya ${no.length === 1 ? "tiene" : "tienen"} trabajo ${ed.dias.size === 1 ? "ese día" : "alguno de esos días"}.`;
  }

  /* ---------- lo que se ve al escoger la obra ---------- */
  function pintarObra() {
    const o = est.obras.find((x) => x.id === ed.obra);
    const color = o?.color || C.COLOR_OTRO;
    $("#pt-form").style.setProperty("--obra", ed.obra ? color : "#0c2440");
    ver("#pt-lugar-c", ed.obra === OTRO);
    ver("#pt-espera", !ed.obra);
    ver("#pt-detalle", ed.obra);
    ver("#pt-torres-c", o);
    const caja = $("#pt-torres");
    caja.replaceChildren(...Array.from({ length: o?.torres || 0 }, (_, i) => {
      const op = document.createElement("label");
      op.className = "torre-op";
      op.innerHTML = `<input type="checkbox" name="torre" value="${i + 1}" aria-label="Torre ${i + 1}" />`;
      const dibujo = window.Planeador.torre(i + 1);
      dibujo.setAttribute("aria-hidden", "true");
      op.append(dibujo);
      return op;
    }));
    caja.classList.toggle("vacia", !o?.torres);
  }

  /* pone en el formulario lo que toca en el día que se está llenando */
  function pintarParte() {
    const varios = ed.dias.size > 1, p = actual();
    ver("#pt-modo", varios);
    for (const c of $$("#pt-modo input")) c.checked = !!c.value === ed.distinto;
    ver("#pt-cada", ed.distinto);
    if (ed.distinto) {
      $("#pt-cada-dia").innerHTML = enOrden().map((d) =>
        `<button type="button" class="ficha-dia" role="tab" data-dia="${d}" aria-selected="${d === ed.dia}">${C.mayuscula(C.DIAS[d])} ${C.numero(est.lunes, d)}</button>`).join("");
      const antes = diaAntes();
      ver("#pt-copiar", antes);
      if (antes) $("#pt-copiar").textContent = `Copiar lo del ${C.DIAS[antes]}`;
    }
    for (const c of $$("#pt-detalle [data-parte]")) c.value = p[c.dataset.parte];
    for (const c of $$("#pt-torres input")) c.checked = p.torres.has(Number(c.value));
    for (const c of $$("#pt-revisar input")) c.checked = p.revisar.has(c.value);
    decirTorres();
  }

  function decirTorres() {
    const total = $$("#pt-torres input").length, { torres } = actual();
    ver("#pt-todas", total > 1);
    $("#pt-todas").textContent = torres.size < total ? "Escoger todas" : "Quitar todas";
    $("#pt-torres-t").textContent = !total ? "Esta obra todavía no tiene torres. Se le ponen en «Obras y trabajadores»."
      : torres.size ? C.mayuscula(C.textoTorres([...torres], total)) : "Si no escoges ninguna, en el PDF sale solo el nombre de la obra.";
  }

  function agregarRevision() {
    const campo = $("#pt-otra"), texto = campo.value.replace(/\s+/g, " ").trim();
    campo.focus();
    if (!texto) return;
    let c = $$("#pt-revisar input").find((x) => x.value.toLowerCase() === texto.toLowerCase());
    if (!c && actual().revisar.size >= PS.MAX.revisiones) return avisar(`Son máximo ${PS.MAX.revisiones} cosas para revisar.`);
    if (!c) {
      $("#pt-revisar").insertAdjacentHTML("beforeend", ficha("checkbox", "revisar", texto, esc(texto)));
      c = $("#pt-revisar").lastElementChild.querySelector("input");
      est.revisiones = [...est.revisiones, texto];
    }
    c.checked = true;
    actual().revisar.add(c.value);
    campo.value = "";
  }

  /* ---------- cómo quedó ---------- */
  function pintarQuedo() {
    if (!ed.orig) return;
    const pasa = C.pasoA(ed.orig, est.datos.siguientes);
    for (const c of $$('#pt-quedo [name="hecho"]')) c.checked = !!c.value === ed.hecho;
    ver("#pt-pendiente", !ed.hecho);
    ver("#pt-pasar", !pasa);
    $("#pt-paso").textContent = !pasa ? "" : ed.hecho
      ? `También quedó para el ${pasa}. Si ya no hace falta, elimínalo en esa semana.` : `Pasa al ${pasa}.`;
  }

  function pintarFotos() {
    $("#pt-fotos").innerHTML = ed.fotos.map((f, i) => `
      <li>
        <div class="pt-foto"><img alt="Foto ${i + 1}" />
          <button type="button" class="foto-del" data-quitar="${i}" aria-label="Quitar la foto ${i + 1}">${window.ICONS.close}</button></div>
        <input type="text" class="foto-desc" data-pie="${i}" value="${esc(f.pie)}" maxlength="${PS.MAX.pie}" placeholder="¿Qué se ve?" aria-label="Qué se ve en la foto ${i + 1}" />
      </li>`).join("");
    $$("#pt-fotos img").forEach((img, i) => {
      Store.imageUrl(ed.fotos[i].src).then((u) => { img.src = u; }, () => { img.alt = "La foto no cargó"; });
    });
    ver("#pt-foto-mas", ed.fotos.length < PS.MAX.fotos);
  }

  async function agregarFotos({ target: campo }) {
    const archivos = [...campo.files], mio = ed;
    campo.value = "";
    const caben = archivos.slice(0, PS.MAX.fotos - ed.fotos.length);
    $("#pt-foto-mas").disabled = true;
    const r = await Promise.allSettled(caben.map((f) => Store.compressImage(f)));
    $("#pt-foto-mas").disabled = false;
    if (ed !== mio) return;              // se cerró mientras se preparaban
    ed.fotos.push(...r.filter((x) => x.status === "fulfilled").map((x) => ({ src: x.value, pie: "" })));
    pintarFotos();
    if (r.some((x) => x.status === "rejected")) avisar("Una de las fotos no se pudo abrir. Prueba con una en JPG o PNG.");
    else if (archivos.length > caben.length) avisar(`Son máximo ${PS.MAX.fotos} fotos por trabajo.`);
  }

  /* ---------- guardar ---------- */
  /* Una fila por persona y por cada contenido distinto. La que ya existía va
     de primera, con sus fotos y lo que faltó; los días que se separan salen
     en filas nuevas. */
  function filas() {
    const por = new Map();
    for (const d of enOrden()) {
      const p = ed.distinto ? ed.partes.get(d) : ed.comun, k = huella(p);
      if (!por.has(k)) por.set(k, { p, dias: [] });
      por.get(k).dias.push(d);
    }
    if (!por.size) por.set("", { p: ed.comun, dias: [] });
    const sitio = ed.obra === OTRO ? { obra_id: null, lugar: $("#pt-lugar").value } : { obra_id: ed.obra || null, lugar: null };
    const gente = ed.orig ? [{ ...ed.orig, trabajador_id: [...ed.quienes][0], fotos: ed.fotos }, ...conIguales()]
      : (ed.quienes.size ? [...ed.quienes] : [""]).map((trabajador_id) => ({ trabajador_id }));
    return gente.flatMap((g) => [...por.values()].map(({ p, dias }, i) => ({
      semana: est.lunes, trabajador_id: g.trabajador_id, dias, ...sitio,
      torres: [...p.torres], revisar: [...p.revisar], tarea: p.tarea, materiales: p.materiales, notas: p.notas,
      hecho: ed.hecho,
      ...(i || !ed.orig ? {} : { id: g.id, viene_de: g.viene_de, falta: ed.falta, fotos: g.fotos }),
    })));
  }

  async function guardar(pasando = false) {
    const boton = $("#pt-guardar");
    if (boton.disabled) return;
    const van = filas();
    boton.disabled = $("#pt-pasar").disabled = true;
    boton.textContent = "Guardando…";
    try {
      let aviso = "Guardado.";
      if (pasando) {
        // lo de esta semana queda pendiente, y lo que faltó sale en la otra
        const { siguientes } = est.datos;
        for (const f of van.filter((x) => x.id && !C.pasoA(x, siguientes))) {
          const otra = C.pasar(f, siguientes);
          if (!otra) throw new Error(`${nombreDe(f.trabajador_id)} ya tiene ocupada toda la semana siguiente.`);
          van.push(otra);
          aviso = `Pasó al ${C.textoDias(otra.semana, otra.dias)}.`;
        }
      }
      const listas = await PS.guardar(van, ed.quitadas);
      ed.volver = `[data-trabajo="${CSS.escape(listas[0].id)}"]`;
      await irA(est.lunes, ed.orig ? [] : listas.map((t) => t.id));
      cerrar();
      ui().toast(aviso);
    } catch (e) {
      avisar(e.message);
      if (e.campo) llevarA(e.campo, van[e.fila]);
    } finally {
      boton.disabled = $("#pt-pasar").disabled = false;
      boton.textContent = "Guardar";
    }
  }

  function avisar(texto) {
    $("#pt-error").textContent = texto;
    ver("#pt-error", texto);
  }

  /* al campo que falta, en el día que falta */
  function llevarA(campo, f) {
    if (ed.orig) pestana(campo === "falta" || campo === "fotos" ? "quedo" : "plan");
    if (ed.distinto && f?.dias.length) { ed.dia = f.dias[0]; pintarParte(); }
    const caja = $(`#pt-modal [data-campo="${campo}"]`);
    const c = $(campo === "obra" && ed.obra === OTRO ? "#pt-lugar" : "input:not(:disabled), textarea", caja);
    c?.focus({ preventScroll: true });
    caja.scrollIntoView({ block: "center" });
  }

  async function borrar() {
    const van = [ed.orig, ...conIguales()], dias = C.textoDias(est.lunes, ed.orig.dias);
    const ok = await preguntar("Eliminar este trabajo",
      `Se borra lo de ${C.juntar(van.map((t) => nombreDe(t.trabajador_id)))} del ${dias}${van.some((t) => t.fotos.length) ? ", con sus fotos" : ""}. No se puede deshacer.`, "Eliminar");
    if (!ok) return;
    try {
      await PS.borrar(van);
      ed.volver = `[data-libre="${ed.orig.dias[0]}"][data-quien="${CSS.escape(ed.orig.trabajador_id)}"]`;
      await irA(est.lunes);
      cerrar();
      ui().toast("El trabajo se eliminó.");
    } catch (e) {
      avisar(e.message);
    }
  }

  window.PlanSemana = { mostrar };
})();
