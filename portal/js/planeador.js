/* ============================================================
   Planeador · interfaz (solo administradores)

   Dos partes: la semana (plan-semana.js) y las listas con las que
   se arma, que son las obras (nombre, torres y color) y los
   trabajadores (solo el nombre). Se toca uno para cambiarlo.

   Depende de: ObrasStore, PlanSemana y PortalUI (app.js).
   ============================================================ */
(function () {
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const ui = () => window.PortalUI;
  const esc = (s) => window.PortalUI.escapeHtml(s);
  const OS = window.ObrasStore;

  const SECCIONES = { semana: "La semana", listas: "Obras y trabajadores" };
  const est = { obras: [], trabajadores: [], seccion: "semana", montado: false };

  const textoTorres = (n) => (n === 0 ? "Sin torres todavía" : n === 1 ? "1 torre" : `${n} torres`);

  /* ---------- las torres dibujadas ----------
     Un edificio visto desde arriba, en diagonal: azotea con su
     antepecho y dos fachadas con ventanas, en tonos de un solo
     color. El número va en la azotea.
     La sombra queda aparte para que la torre se pueda levantar. */
  const VENTANAS = [7.5, 17, 26.5, 36, 45.5].map((y) => `M4 ${y}h5.5v5.5h-5.5zM12.5 ${y}h5.5v5.5h-5.5z`).join("");
  function torre(n) {
    const t = document.createElement("span");
    t.className = "torre";
    t.style.setProperty("--n", n);
    t.innerHTML = `
      <svg viewBox="0 0 54 84" focusable="false">
        <path class="t-sombra" d="M24 82 46 70.5 54 74.7 34 84Z"/>
        <g class="t-cuerpo">
          <path class="t-izq" d="M2 13.5 24 25V82L2 70.5Z"/>
          <path class="t-der" d="M46 13.5 24 25V82L46 70.5Z"/>
          <path class="t-vent" transform="matrix(1 .5227 0 1 2 13.5)" d="${VENTANAS}"/>
          <path class="t-vent t-vent-der" transform="matrix(1 -.5227 0 1 24 25)" d="${VENTANAS}"/>
          <path class="t-borde" d="M24 2 46 13.5 24 25 2 13.5Z"/>
          <path class="t-fondo" d="M24 3.4 43.3 13.5 24 23.6 4.7 13.5Z"/>
          <path class="t-techo" d="M24 5.8 41 14.7 24 23.6 7 14.7Z"/>
          <text x="24" y="19.5"${n > 99 ? ' class="largo"' : ""}>${n}</text>
        </g>
      </svg>`;
    return t;
  }

  /* Deja n torres. Solo toca las que cambian: así, al sumar una,
     sube esa y las demás se quedan quietas. */
  function ponerTorres(caja, n) {
    caja.classList.toggle("vacia", n === 0);
    while (caja.children.length > n) caja.lastElementChild.remove();
    while (caja.children.length < n) caja.append(torre(caja.children.length + 1));
  }

  /* ============================================================
     PANTALLA
     ============================================================ */
  function montar() {
    $("#plan-root").innerHTML = `
      <div class="conta-secciones plan-secciones" id="plan-secciones" role="tablist" aria-label="Partes del planeador">
        ${Object.entries(SECCIONES).map(([k, v]) => `<button type="button" class="nf-tab" id="plan-tab-${k}" data-seccion="${k}" role="tab" aria-controls="plan-${k}">${v}</button>`).join("")}
      </div>
      <p class="plan-vacio hidden" id="plan-error"><span></span> <button type="button" class="btn btn-ghost btn-sm">Reintentar</button></p>
      <div id="plan-semana" role="tabpanel" aria-labelledby="plan-tab-semana"></div>
      <div id="plan-listas" role="tabpanel" aria-labelledby="plan-tab-listas">
      <section class="plan-bloque" aria-labelledby="plan-obras-t">
        <div class="plan-cab">
          <h3 id="plan-obras-t">Obras</h3>
          <button type="button" class="btn btn-primary" id="plan-nueva-obra">+ Agregar obra</button>
        </div>
        <ul class="obras" id="plan-obras"></ul>
      </section>
      <section class="plan-bloque" aria-labelledby="plan-trab-t">
        <div class="plan-cab"><h3 id="plan-trab-t">Trabajadores</h3></div>
        <p class="plan-nota">Solo son nombres para planear la semana. No entran al portal.</p>
        <form class="trab-form" id="plan-trab-form" novalidate>
          <label class="field">
            <span>Nombre del trabajador</span>
            <input type="text" id="plan-trab-nombre" maxlength="${OS.MAX_NOMBRE}" autocomplete="off" enterkeyhint="done" />
          </label>
          <button type="submit" class="btn btn-ghost">Agregar</button>
        </form>
        <p class="form-error hidden" id="plan-trab-error" role="alert"></p>
        <ul class="trabs" id="plan-trabs"></ul>
      </section>
      </div>`;
    $("#plan-secciones").onclick = (e) => { const b = e.target.closest("[data-seccion]"); if (b) ir(b.dataset.seccion); };
    $("#plan-error button").onclick = mostrar;
    $("#plan-nueva-obra").onclick = () => abrirEditor("obra", null);
    $("#plan-trab-form").onsubmit = agregarTrabajador;
    $("#plan-trab-nombre").oninput = () => aviso("#plan-trab-error", "");
    $("#plan-obras").onclick = (e) => {
      const b = e.target.closest("[data-id]");
      if (b) abrirEditor("obra", est.obras.find((o) => o.id === b.dataset.id));
    };
    $("#plan-trabs").onclick = (e) => {
      const b = e.target.closest("[data-id]");
      if (b) abrirEditor("trabajador", est.trabajadores.find((t) => t.id === b.dataset.id));
    };
    est.montado = true;
  }

  async function mostrar() {
    if (!est.montado) montar();
    try {
      [est.obras, est.trabajadores] = await Promise.all([OS.obras.todas(), OS.trabajadores.todas()]);
      $("#plan-error").classList.add("hidden");
      await ir(est.seccion);
    } catch (e) {
      $("#plan-error span").textContent = e.message;
      $("#plan-error").classList.remove("hidden");
    }
  }

  async function ir(seccion) {
    est.seccion = seccion;
    document.querySelectorAll("#plan-secciones [data-seccion]").forEach((b) => {
      const on = b.dataset.seccion === seccion;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on);
      $(`#plan-${b.dataset.seccion}`).classList.toggle("hidden", !on);
    });
    if (seccion === "semana") await window.PlanSemana.mostrar({ obras: est.obras, trabajadores: est.trabajadores });
    else { pintarObras(); pintarTrabajadores(); }
  }

  function pintarObras() {
    const ul = $("#plan-obras");
    ul.innerHTML = est.obras.map((o) => `
      <li>
        <button type="button" class="obra ${o.activa ? "" : "inactiva"}" data-id="${esc(o.id)}" style="--obra:${esc(o.color)}">
          <span class="obra-txt">
            <strong>${esc(o.nombre)} ${window.ICONS.edit}</strong>
            <small>${textoTorres(o.torres)}${o.activa ? "" : ". Inactiva"}</small>
          </span>
          <span class="torres" aria-hidden="true"></span>
        </button>
      </li>`).join("") || `<li class="plan-vacio">Todavía no hay obras. Agrega la primera.</li>`;
    ul.querySelectorAll(".torres").forEach((caja, i) => ponerTorres(caja, est.obras[i].torres));
  }

  function pintarTrabajadores() {
    $("#plan-trabs").innerHTML = est.trabajadores.map((t) => `
      <li>
        <button type="button" class="trab ${t.activo ? "" : "inactivo"}" data-id="${esc(t.id)}">
          <i class="trab-gota" aria-hidden="true"><b>${esc(t.nombre.charAt(0).toUpperCase())}</b></i>
          <span>${esc(t.nombre)}${t.activo ? "" : " <small>Inactivo</small>"}</span>
          ${window.ICONS.edit}
        </button>
      </li>`).join("") || `<li class="plan-vacio">Todavía no hay trabajadores. Escribe el primer nombre arriba.</li>`;
  }

  function aviso(sel, texto) {
    const p = $(sel);
    p.textContent = texto;
    p.classList.toggle("hidden", !texto);
  }

  /* escribir, Enter, escribir el siguiente: el cursor no se va */
  async function agregarTrabajador(e) {
    e.preventDefault();
    const campo = $("#plan-trab-nombre");
    const boton = $("#plan-trab-form button");
    if (boton.disabled) return;
    boton.disabled = true;
    try {
      const nuevo = await OS.trabajadores.guardar({ nombre: campo.value });
      campo.value = "";
      aviso("#plan-trab-error", "");
      est.trabajadores = await OS.trabajadores.todas();
      pintarTrabajadores();
      $(`#plan-trabs [data-id="${CSS.escape(nuevo.id)}"]`)?.classList.add("nuevo");
    } catch (ex) {
      aviso("#plan-trab-error", ex.message);
    } finally {
      boton.disabled = false;
      campo.focus();
    }
  }

  /* ============================================================
     EDITOR: el mismo cuadro para una obra o un trabajador
     ============================================================ */
  let ed = null;        // { tipo, reg, torres, color }
  let volverA = null;   // qué tenía el foco antes de abrir

  function crearEditor() {
    const m = document.createElement("div");
    m.id = "plan-modal";
    m.className = "modal-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "pe-titulo");
    m.innerHTML = `
      <form class="modal pe-modal" id="pe-form" novalidate>
        <h3 id="pe-titulo"></h3>
        <div class="pe-vista solo-obra" id="pe-vista" aria-hidden="true"><span class="torres" id="pe-torres"></span></div>
        <label class="field">
          <span id="pe-nombre-t"></span>
          <input type="text" id="pe-nombre" maxlength="${OS.MAX_NOMBRE}" autocomplete="off" />
        </label>
        <div class="field solo-obra">
          <span id="pe-num-t">Número de torres</span>
          <div class="pe-cuenta" role="group" aria-labelledby="pe-num-t">
            <button type="button" class="icon-btn" data-paso="-1" aria-label="Quitar una torre">−</button>
            <input type="text" id="pe-num" inputmode="numeric" maxlength="3" autocomplete="off" aria-labelledby="pe-num-t" />
            <button type="button" class="icon-btn" data-paso="1" aria-label="Agregar una torre">+</button>
          </div>
          <small class="field-hint">Déjalo en 0 si todavía no sabes cuántas son.</small>
        </div>
        <label class="check-row">
          <input type="checkbox" id="pe-activo" />
          <span id="pe-activo-t"></span>
        </label>
        <p class="form-error hidden" id="pe-error" role="alert"></p>
        <div class="modal-actions pe-pie">
          <button type="button" class="btn btn-ghost cf-borrar" id="pe-borrar">Eliminar</button>
          <button type="button" class="btn btn-ghost" id="pe-cancelar">Cancelar</button>
          <button type="submit" class="btn btn-primary" id="pe-guardar">Guardar</button>
        </div>
      </form>`;
    document.body.appendChild(m);
    $("#pe-cancelar").onclick = cerrarEditor;
    $("#pe-borrar").onclick = borrar;
    $("#pe-form").onsubmit = guardar;
    $("#pe-nombre").oninput = () => aviso("#pe-error", "");
    $("#pe-num").oninput = (e) => ponerNumero(e.target.value.replace(/\D/g, ""), false);
    $("#pe-num").onblur = () => ponerNumero(ed?.torres ?? 0);
    m.querySelectorAll("[data-paso]").forEach((b) => { b.onclick = () => ponerNumero(ed.torres + Number(b.dataset.paso)); });
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarEditor(); });
  }

  function ponerNumero(valor, escribir = true) {
    if (!ed) return;
    ed.torres = Math.min(OS.MAX_TORRES, Math.max(0, Number(valor) || 0));
    // mientras se escribe no se corrige el campo, salvo que se pase del tope
    if (escribir || Number(valor) > OS.MAX_TORRES) $("#pe-num").value = ed.torres;
    ponerTorres($("#pe-torres"), ed.torres);
    $("#pe-vista").scrollTop = $("#pe-vista").scrollHeight;   // que se vea la última que se puso
  }

  function abrirEditor(tipo, reg) {
    if (!$("#plan-modal")) crearEditor();
    const obra = tipo === "obra";
    ed = { tipo, reg, torres: 0, color: reg?.color || OS.siguienteColor(est.obras) };
    volverA = document.activeElement;
    const m = $("#plan-modal");
    m.classList.toggle("es-obra", obra);
    $("#pe-titulo").textContent = obra ? (reg ? "Editar obra" : "Nueva obra") : "Editar trabajador";
    $("#pe-nombre-t").textContent = obra ? "Nombre de la obra" : "Nombre";
    $("#pe-nombre").value = reg?.nombre || "";
    $("#pe-activo-t").textContent = obra ? "Obra activa: sale al planear la semana" : "Activo: sale al planear la semana";
    $("#pe-activo").checked = reg ? (obra ? reg.activa : reg.activo) : true;
    $("#pe-borrar").classList.toggle("hidden", !reg);
    $("#pe-vista").style.setProperty("--obra", ed.color);
    $("#pe-torres").replaceChildren();
    if (obra) ponerNumero(reg?.torres || 0);
    aviso("#pe-error", "");
    m.classList.remove("hidden");
    $("#pe-vista").scrollTop = 0;
    $("#app").inert = true;            // el foco no se sale del cuadro
    $("#pe-nombre").focus();
  }

  function cerrarEditor() {
    if (!ed) return;
    const { tipo, reg } = ed;
    ed = null;
    $("#plan-modal").classList.add("hidden");
    $("#app").inert = false;
    // la lista se pudo repintar: se busca otra vez el mismo botón
    const otro = reg && $(`${tipo === "obra" ? "#plan-obras" : "#plan-trabs"} [data-id="${CSS.escape(reg.id)}"]`);
    (otro || (volverA?.isConnected ? volverA : $("#plan-nueva-obra"))).focus();
  }

  async function guardar(e) {
    e.preventDefault();
    const boton = $("#pe-guardar");
    if (boton.disabled) return;
    const activo = $("#pe-activo").checked;
    const base = { id: ed.reg?.id, nombre: $("#pe-nombre").value };
    boton.disabled = true;
    try {
      if (ed.tipo === "obra") await OS.obras.guardar({ ...base, torres: ed.torres, color: ed.color, activa: activo });
      else await OS.trabajadores.guardar({ ...base, activo });
      await mostrar();
      cerrarEditor();
      ui().toast("Guardado.");
    } catch (ex) {
      aviso("#pe-error", ex.message);
      $("#pe-nombre").focus();
    } finally {
      boton.disabled = false;
    }
  }

  async function borrar() {
    const { tipo, reg } = ed;
    const casilla = tipo === "obra" ? "Obra activa" : "Activo";
    const ok = await ui().showConfirm(`Eliminar ${reg.nombre}`,
      `No se puede deshacer. Si solo quieres que no salga al planear, desmarca «${casilla}» y guarda.`);
    if (!ok) { $("#pe-borrar").focus(); return; }
    try {
      await (tipo === "obra" ? OS.obras : OS.trabajadores).borrar(reg.id);
      await mostrar();
      cerrarEditor();
      ui().toast(`${reg.nombre} se eliminó.`);
    } catch (ex) {
      aviso("#pe-error", ex.message);
    }
  }

  window.Planeador = { mostrar, ir, torre };
})();
