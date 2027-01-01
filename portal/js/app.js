/* ============================================================
   Lógica de la interfaz: login, formatos, formulario, hojas de
   fotos, vista previa, historial y administración del sitio.

   Rutas (hash): #formatos (inicio) · #reporte · #historial · #pagina ·
   #contabilidad · #usuarios · #planeador · #reclamaciones ·
   #inventario
   ============================================================ */
(function () {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const N_FOTOS = window.FOTOS_POR_HOJA;

  /* ---------- estado ---------- */
  let editingRecord = null;   // registro en edición (null = nuevo)
  let formHojas = [];         // [{ titulo, fotos: [{src, desc} × 4] }]
  let formDirty = false;      // hay cambios sin guardar

  /* ---------- helpers ---------- */
  function toast(msg, type = "ok") {
    const el = $("#toast");
    el.textContent = msg;
    el.className = `toast ${type}`;
    clearTimeout(el._t);
    // los mensajes largos (contabilidad) se quedan más tiempo
    el._t = setTimeout(() => el.classList.add("hidden"), Math.min(9000, Math.max(2800, String(msg).length * 55)));
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function showConfirm(title, text, okLabel = "Eliminar") {
    return new Promise((resolve) => {
      $("#confirm-title").textContent = title;
      $("#confirm-text").textContent = text;
      $("#confirm-ok").textContent = okLabel;
      const modal = $("#confirm-modal");
      modal.classList.remove("hidden");
      const done = (val) => {
        modal.classList.add("hidden");
        $("#confirm-ok").onclick = null;
        modal.querySelector("[data-close-modal]").onclick = null;
        resolve(val);
      };
      $("#confirm-ok").onclick = () => done(true);
      modal.querySelector("[data-close-modal]").onclick = () => done(false);
    });
  }

  // para los módulos que viven en otros archivos (contabilidad)
  window.PortalUI = { toast, escapeHtml, showConfirm };

  const fechaLarga = (iso) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  };

  function hojaVacia() {
    return { titulo: "", fotos: Array.from({ length: N_FOTOS }, () => ({ src: "", desc: "" })) };
  }

  /* ============================================================
     ARRANQUE Y SESIÓN
     ============================================================ */
  async function boot() {
    $("#demo-hint")?.classList.toggle("hidden", !Store.isDemo);
    let profile = null;
    try { profile = await Store.init(); }
    catch (e) { console.error(e); }
    if (profile) enterApp(profile);
    else $("#view-login").classList.remove("hidden");
  }

  function enterApp(profile) {
    $("#view-login").classList.add("hidden");
    $("#app").classList.remove("hidden");
    $("#app").classList.toggle("es-admin", profile.rol === "admin");
    $("#app").classList.toggle("es-dueno", Store.esDueno());
    if (profile.rol === "admin") $("#historial-sub").textContent = "Todos los reportes guardados o descargados por cualquier usuario.";
    $("#user-name").textContent = profile.name;
    $("#user-email").textContent = profile.email;
    $("#user-avatar").textContent = (profile.name || "?").trim().charAt(0).toUpperCase();
    renderFormatos();
    irARuta(location.hash);
    // los avisos nunca deben frenar la entrada al portal
    NotificationService.init(profile, { guard: guardExit }).catch((e) => console.warn("Notificaciones:", e));
  }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#login-btn");
    const err = $("#login-error");
    err.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Ingresando…";
    try {
      const profile = await Store.login(
        $("#login-email").value.trim(),
        $("#login-password").value,
        $("#login-keep").checked
      );
      enterApp(profile);
    } catch (ex) {
      err.textContent = ex.message || "No fue posible iniciar sesión.";
      err.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Ingresar";
    }
  });

  $("#logout-btn").addEventListener("click", async () => {
    const ok = await showConfirm("Cerrar sesión", "¿Seguro que deseas salir del portal?", "Cerrar sesión");
    if (!ok) return;
    // primero los avisos: borrar la suscripción push necesita la sesión viva
    await NotificationService.alCerrarSesion();
    await Store.logout();
    history.replaceState(null, "", location.pathname);
    location.reload();
  });

  /* aviso nativo al recargar o cerrar la pestaña con cambios sin guardar */
  window.addEventListener("beforeunload", (e) => {
    if (formDirty && !$("#view-generar").classList.contains("hidden")) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  /* modal propio para la navegación interna */
  function guardExit(proceed) {
    if (!formDirty || $("#view-generar").classList.contains("hidden")) { proceed(); return; }
    const modal = $("#exit-modal");
    modal.classList.remove("hidden");
    const close = () => {
      modal.classList.add("hidden");
      $("#exit-save").onclick = $("#exit-discard").onclick = null;
      modal.querySelector("[data-close-modal]").onclick = null;
    };
    $("#exit-save").onclick = async () => {
      const ok = await guardar(false);
      close();
      if (ok) proceed();
    };
    $("#exit-discard").onclick = () => { formDirty = false; close(); proceed(); };
    modal.querySelector("[data-close-modal]").onclick = close;
  }

  /* ============================================================
     NAVEGACIÓN
     ============================================================ */
  const VISTAS = ["formatos", "generar", "historial", "contabilidad", "pagina", "usuarios", "planeador", "reclamaciones", "inventario"];
  /* vista → hash de la URL (el formulario se comparte como #reporte) */
  const HASH_DE = { formatos: "formatos", generar: "reporte", historial: "historial", contabilidad: "contabilidad",
    pagina: "pagina", usuarios: "usuarios", planeador: "planeador", reclamaciones: "reclamaciones", inventario: "inventario" };
  /* solo de administradores (el servidor también lo exige) */
  const SOLO_ADMIN = ["pagina", "contabilidad", "planeador", "reclamaciones", "inventario"];

  /* en el teléfono el menú es una fila que se desliza: la sección abierta queda a la vista */
  function centrarMenu() {
    const b = $(".nav-item.active");
    if (b) b.parentElement.scrollLeft = b.offsetLeft - (b.parentElement.clientWidth - b.offsetWidth) / 2;
  }
  document.fonts?.ready.then(centrarMenu);   // con la letra ya cargada los botones cambian de ancho
  window.addEventListener("resize", centrarMenu);

  function switchView(view) {
    if (SOLO_ADMIN.includes(view) && !Store.esAdmin()) view = "formatos";
    if (view === "usuarios" && !Store.esDueno()) view = "formatos";
    const nav = view === "generar" ? "formatos" : view;   // el formulario cuelga de «Formatos»
    $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === nav));
    centrarMenu();
    VISTAS.forEach((v) => $(`#view-${v}`).classList.toggle("hidden", v !== view));
    // replaceState: cambia la URL sin disparar hashchange ni llenar el historial
    if (location.hash.slice(1) !== HASH_DE[view]) history.replaceState(null, "", `#${HASH_DE[view]}`);
    if (view === "historial") renderHistorial();
    if (view === "pagina") renderProyectos();
    if (view === "usuarios") renderUsuarios();
    if (view === "contabilidad") window.Conta.mostrar();
    if (view === "planeador") window.Planeador.mostrar();
    if (view === "reclamaciones") window.Reclamos.mostrar();
    if (view === "inventario") window.Inventario.mostrar();
  }

  /* #reporte abre un formulario en blanco; lo demás, la vista que diga */
  function irARuta(hash) {
    const r = String(hash || "").replace(/^#/, "").split("?")[0];
    if (r === "reporte" || r === "reporte-obra") {
      if (!$("#view-generar").classList.contains("hidden")) return;   // ya está ahí
      openForm(null);
    } else if (VISTAS.includes(r) && r !== "generar") {
      switchView(r);
    } else {
      switchView("formatos");
    }
  }

  /* un aviso, un acceso directo de la app o el usuario cambiaron el hash */
  window.addEventListener("hashchange", () => {
    if ($("#app").classList.contains("hidden")) return;
    guardExit(() => irARuta(location.hash));
  });

  $$(".nav-item").forEach((b) => b.addEventListener("click", () => {
    guardExit(() => switchView(b.dataset.view));
  }));

  $("#nuevo-btn").addEventListener("click", () => guardExit(() => openForm(null)));
  $("#form-back").addEventListener("click", () => guardExit(() => switchView("formatos")));

  /* ============================================================
     FORMATOS: una caja por formato. Para sumar uno nuevo, se
     agrega a window.FORMATOS (formats.js) y aquí su apertura.
     ============================================================ */
  const ABRIR_FORMATO = {
    reporte_obra: () => openForm(null),
  };

  function renderFormatos() {
    const grid = $("#formatos-grid");
    grid.innerHTML = (window.FORMATOS || []).map((f, i) => `
      <button type="button" class="fmt-card" data-formato="${escapeHtml(f.key)}">
        <span class="fmt-num">${String(i + 1).padStart(2, "0")}</span>
        <span class="fmt-ic">${window.ICONS[f.icon] || window.ICONS.report}</span>
        <span class="fmt-body">
          <strong>${escapeHtml(f.nombre)}</strong>
          <small>${escapeHtml(f.descripcion)}</small>
        </span>
        <span class="fmt-tags">${(f.etiquetas || []).map((t) => `<span>${escapeHtml(t)}</span>`).join("")}</span>
        <span class="fmt-go">Abrir formato ${window.ICONS.arrowRight}</span>
      </button>`).join("");
    grid.querySelectorAll(".fmt-card").forEach((card) => card.addEventListener("click", () => {
      const abrir = ABRIR_FORMATO[card.dataset.formato];
      if (abrir) guardExit(abrir);
      else toast("Este formato todavía no está disponible.", "error");
    }));
  }

  /* el <form> vive toda la sesión: el aviso de "cambios sin guardar"
     se engancha una sola vez y no en cada openForm() */
  $("#dynamic-form").addEventListener("input", () => { formDirty = true; });

  /* ============================================================
     FORMULARIO
     ============================================================ */
  function openForm(record) {
    editingRecord = record;
    const data = record ? (record.data || {}) : {};
    formHojas = normalizarHojas(data.hojas);
    if (!formHojas.length) formHojas = [hojaVacia()];

    $("#form-title").textContent = record ? `Editando ${record.numero}` : "Nuevo reporte de obra";
    $("#form-sub").textContent = record
      ? "Cambia lo que necesites y vuelve a generar el PDF."
      : "Completa los datos, agrega las hojas de fotos y genera el PDF.";
    $("#generate-btn-label").textContent = record ? "Guardar cambios y descargar PDF" : "Generar PDF";
    $("#save-status").textContent = "";

    const form = $("#dynamic-form");
    form.innerHTML = "";
    let rowOpen = null;
    const closeRow = () => { rowOpen = null; };
    const container = (half) => {
      if (!half) { closeRow(); return form; }
      if (!rowOpen) {
        rowOpen = document.createElement("div");
        rowOpen.className = "form-row";
        form.appendChild(rowOpen);
      }
      const target = rowOpen;
      if (target.children.length >= 1) rowOpen = null;   // la fila se llena con 2
      return target;
    };

    for (const f of FORMATO.fields) {
      if (f.section) {
        closeRow();
        const h = document.createElement("div");
        h.className = "form-section-title";
        h.textContent = f.section;
        form.appendChild(h);
        continue;
      }
      const val = data[f.key];
      const hint = f.hint ? `<small class="field-hint">${escapeHtml(f.hint)}</small>` : "";

      switch (f.type) {
        case "text": case "number": case "date": {
          const label = document.createElement("label");
          label.className = "field";
          /* sin título: el espacio del título se conserva (en blanco) para
             que la casilla quede alineada con la de al lado */
          const titulo = f.label
            ? `<span>${escapeHtml(f.label)}${f.required ? " *" : ""}</span>`
            : `<span aria-hidden="true">&nbsp;</span>`;
          label.innerHTML = `${titulo}
            <input type="${f.type}" id="f-${f.key}" ${f.required ? "required" : ""}
              ${f.min != null ? `min="${f.min}"` : ""}
              ${f.maxlength ? `maxlength="${f.maxlength}"` : ""}
              ${f.ariaLabel ? `aria-label="${escapeHtml(f.ariaLabel)}"` : ""}
              placeholder="${escapeHtml(f.placeholder || "")}" value="${escapeHtml(val ?? "")}" />${hint}`;
          container(f.half).appendChild(label);
          break;
        }
        case "textarea": {
          const label = document.createElement("label");
          label.className = "field";
          label.innerHTML = `<span>${escapeHtml(f.label)}${f.required ? " *" : ""}</span>
            <textarea id="f-${f.key}" rows="${f.rows || 5}" ${f.required ? "required" : ""}
              placeholder="${escapeHtml(f.placeholder || "")}">${escapeHtml(val || "")}</textarea>${hint}`;
          container(false).appendChild(label);
          break;
        }
        case "hojas":
          container(false).appendChild(buildHojasField());
          break;
      }
    }

    formDirty = false;
    $("#preview-panel").classList.add("hidden");
    $("#pdf-preview").removeAttribute("src");
    switchView("generar");
    window.scrollTo({ top: 0, behavior: "smooth" });

    // auditoría: los administradores ven quién abre qué formato
    NotificationService.formatoAbierto({
      formato_key: FORMATO.key, formato: FORMATO.name,
      numero: record ? record.numero : "", proyecto: data.proyecto || "",
    });
  }

  function normalizarHojas(hojas) {
    return (Array.isArray(hojas) ? hojas : []).map((h) => ({
      titulo: h.titulo || "",
      fotos: Array.from({ length: N_FOTOS }, (_, i) => {
        const f = (h.fotos || [])[i];
        if (!f) return { src: "", desc: "" };
        return typeof f === "string" ? { src: f, desc: "" } : { src: f.src || "", desc: f.desc || "" };
      }),
    }));
  }

  /* ----- campo: hojas de fotos ----- */
  function buildHojasField() {
    const wrap = document.createElement("div");
    wrap.className = "field hojas-field";
    wrap.innerHTML = `
      <p class="field-hint">Cada hoja del PDF lleva ${N_FOTOS} fotos en dos columnas, cada una con su descripción debajo.</p>
      <div class="hojas-list"></div>
      <button type="button" class="btn btn-ghost add-hoja-btn">+ Agregar hoja</button>`;

    const list = wrap.querySelector(".hojas-list");
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.className = "hidden";
    wrap.appendChild(input);

    /* un solo <input file> para todos los huecos: guarda a cuál va */
    let destino = null;
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (!file || !destino) return;
      try {
        const dataURL = await Store.compressImage(file);
        formHojas[destino.hoja].fotos[destino.foto].src = dataURL;
        formDirty = true;
        render();
      } catch { toast("No se pudo leer la imagen.", "error"); }
    });

    function render() {
      list.innerHTML = "";
      formHojas.forEach((hoja, hi) => {
        const card = document.createElement("div");
        card.className = "hoja-card";
        card.innerHTML = `
          <div class="hoja-head">
            <span class="hoja-num">Hoja ${hi + 1}</span>
            <input type="text" class="hoja-titulo" maxlength="60"
              placeholder="Título de la hoja (opcional) — ej. Placa 2"
              value="${escapeHtml(hoja.titulo)}" />
            <button type="button" class="icon-btn danger hoja-del" title="Quitar hoja">${window.ICONS.trash}</button>
          </div>
          <div class="foto-grid"></div>`;

        card.querySelector(".hoja-titulo").addEventListener("input", (e) => {
          formHojas[hi].titulo = e.target.value;
          formDirty = true;
        });
        card.querySelector(".hoja-del").addEventListener("click", async () => {
          if (formHojas.length === 1) { toast("El reporte necesita al menos una hoja.", "error"); return; }
          const ok = await showConfirm("Quitar hoja",
            `Se quitará la hoja ${hi + 1} con sus ${N_FOTOS} fotos.`, "Quitar hoja");
          if (!ok) return;
          formHojas.splice(hi, 1);
          formDirty = true;
          render();
        });

        const grid = card.querySelector(".foto-grid");
        hoja.fotos.forEach((foto, fi) => {
          const slot = document.createElement("div");
          slot.className = "foto-slot" + (foto.src ? " lleno" : "");
          slot.innerHTML = `
            <div class="foto-box">
              <span class="foto-idx">${fi + 1}</span>
              ${foto.src
                ? `<img alt="Foto ${fi + 1}" /><button type="button" class="foto-del" title="Quitar foto">×</button>`
                : `<span class="foto-empty">${window.ICONS.camera}<em>Agregar foto</em></span>`}
            </div>
            <input type="text" class="foto-desc" maxlength="110"
              placeholder="Descripción de la foto ${fi + 1}" value="${escapeHtml(foto.desc)}" />`;

          const box = slot.querySelector(".foto-box");
          const img = slot.querySelector("img");
          if (img) Store.imageUrl(foto.src).then((u) => { img.src = u; }).catch(() => {});

          box.addEventListener("click", (e) => {
            if (e.target.closest(".foto-del")) return;
            destino = { hoja: hi, foto: fi };
            input.click();
          });
          const del = slot.querySelector(".foto-del");
          if (del) del.addEventListener("click", () => {
            formHojas[hi].fotos[fi] = { src: "", desc: formHojas[hi].fotos[fi].desc };
            formDirty = true;
            render();
          });
          slot.querySelector(".foto-desc").addEventListener("input", (e) => {
            formHojas[hi].fotos[fi].desc = e.target.value;
            formDirty = true;
          });

          grid.appendChild(slot);
        });

        list.appendChild(card);
      });
    }

    wrap.querySelector(".add-hoja-btn").addEventListener("click", () => {
      formHojas.push(hojaVacia());
      formDirty = true;
      render();
      list.lastElementChild.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    render();
    return wrap;
  }

  /* ============================================================
     DATOS, VISTA PREVIA Y GUARDADO
     ============================================================ */
  function collectData() {
    const data = {};
    for (const f of FORMATO.fields) {
      if (f.section) continue;
      if (f.type === "hojas") {
        data[f.key] = formHojas.map((h) => ({
          titulo: h.titulo.trim(),
          fotos: h.fotos.map((x) => ({ src: x.src, desc: x.desc.trim() })),
        }));
        continue;
      }
      const el = $(`#f-${f.key}`);
      if (!el) continue;
      data[f.key] = el.value.trim();
    }
    return data;
  }

  /* Devuelve el primer problema encontrado, o null si todo está bien */
  function validar(data) {
    for (const f of FORMATO.fields) {
      if (f.required && !f.section && f.type !== "hojas" && !String(data[f.key] ?? "").trim()) {
        return { msg: `Completa el campo: ${f.label}`, focus: `#f-${f.key}` };
      }
    }
    if (!data.hojas.length) return { msg: "Agrega al menos una hoja de fotos." };
    for (let i = 0; i < data.hojas.length; i++) {
      const h = data.hojas[i];
      if (h.fotos.some((f) => !f.src)) {
        return { msg: `A la hoja ${i + 1} le faltan fotos: cada hoja lleva ${N_FOTOS}.` };
      }
      if (h.fotos.some((f) => !f.desc)) {
        return { msg: `A la hoja ${i + 1} le falta la descripción de alguna foto.` };
      }
    }
    return null;
  }

  async function refreshPreview() {
    $("#preview-panel").classList.remove("hidden");
    try {
      /* Sin guardar todavía no hay número: la casilla va vacía. Antes
         salía «INF-VT-BORRADOR» y se colaba en PDF impresos a mano. */
      const record = await Store.hydrateImages({
        numero: editingRecord ? editingRecord.numero : "",
        data: collectData(),
      });
      $("#pdf-preview").src = await PDFGen.previewURL(record);
    } catch (e) {
      console.error("vista previa:", e);
      toast("No se pudo generar la vista previa.", "error");
    }
  }

  $("#refresh-preview").addEventListener("click", refreshPreview);

  $("#preview-btn").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await refreshPreview();
      $("#preview-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
    } finally { btn.disabled = false; }
  });

  $("#generate-btn").addEventListener("click", () => guardar(true));
  $("#save-btn").addEventListener("click", () => guardar(false));

  /* guarda el reporte; download=false para "guardar y salir" */
  async function guardar(download = true) {
    const data = collectData();
    const problema = validar(data);
    if (problema) {
      toast(problema.msg, "error");
      if (problema.focus) $(problema.focus)?.focus();
      return false;
    }

    const btns = [$("#generate-btn"), $("#save-btn")];
    btns.forEach((b) => { b.disabled = true; });
    $("#save-status").textContent = "Guardando…";
    try {
      const conFotos = await Store.uploadPending(data);

      let record;
      const esNuevo = !editingRecord;
      if (editingRecord) {
        record = await Store.updateReporte(editingRecord.id, conFotos);
      } else {
        const numero = await Store.nextNumber();
        record = await Store.createReporte({ numero, data: conFotos });
        $("#form-title").textContent = `Editando ${record.numero}`;
        $("#generate-btn-label").textContent = "Guardar cambios y descargar PDF";
      }
      editingRecord = record;
      // las fotos ya viven en el bucket: el formulario trabaja con las rutas
      formHojas = normalizarHojas(conFotos.hojas);

      if (download) await PDFGen.download(await Store.hydrateImages(record));
      formDirty = false;
      $("#save-status").textContent = "✓ Guardado en el historial";

      const aviso = { formato_key: FORMATO.key, formato: FORMATO.name, numero: record.numero, proyecto: conFotos.proyecto || "" };
      NotificationService.formatoCompletado({ ...aviso, nuevo: esNuevo });
      if (download) {
        // si el usuario apagó ese aviso, al menos el toast confirma
        NotificationService.formatoListo(aviso).then((avisado) => {
          if (!avisado) toast(`Reporte ${record.numero} generado y guardado.`);
        });
      } else {
        toast(`Reporte ${record.numero} guardado.`);
      }
      return true;
    } catch (e) {
      console.error(e);
      $("#save-status").textContent = "";
      toast(e.message || "Error al generar el PDF.", "error");
      return false;
    } finally {
      btns.forEach((b) => { b.disabled = false; });
    }
  }

  /* ============================================================
     HISTORIAL
     ============================================================ */
  let historialCache = [];

  async function renderHistorial() {
    const list = $("#historial-list");
    list.innerHTML = '<div class="empty-state">Cargando…</div>';
    try { historialCache = await Store.listReportes(); }
    catch (e) {
      list.innerHTML = `<div class="empty-state">Error al cargar el historial.<br><small>${escapeHtml(e.message || "")}</small></div>`;
      return;
    }
    drawHistorial();
  }

  function drawHistorial() {
    const q = $("#search-historial").value.trim().toLowerCase();
    const list = $("#historial-list");
    const rows = historialCache.filter((r) => !q ||
      [r.numero, r.proyecto, r.visita, r.autor].some((s) => String(s || "").toLowerCase().includes(q)));

    if (!rows.length) {
      list.innerHTML = `<div class="empty-state"><div class="es-icon">${window.ICONS.folder}</div>
        ${q ? "Sin resultados para la búsqueda."
            : "Aún no hay reportes. Crea el primero desde «Nuevo reporte»."}</div>`;
      return;
    }

    list.innerHTML = rows.map((r) => {
      const editado = new Date(r.updated_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
      return `
      <div class="hist-card" data-id="${r.id}">
        <div class="hist-icon">${window.ICONS.report}</div>
        <div class="hist-info">
          <strong>${escapeHtml(r.proyecto || "Sin proyecto")}</strong>
          <small>${r.autor ? `<span class="hist-autor">${escapeHtml(r.autor)}</span> · ` : ""}${r.visita ? `${escapeHtml(r.visita)} · ` : ""}${escapeHtml(fechaLarga(r.fecha))} · editado ${editado}</small>
        </div>
        <span class="hist-num">${escapeHtml(r.numero)}</span>
        <div class="hist-actions">
          <button class="btn btn-primary btn-sm" data-act="edit">Editar</button>
          <button class="btn btn-ghost btn-sm" data-act="pdf">PDF</button>
          <button class="icon-btn danger" data-act="del" title="Eliminar">${window.ICONS.trash}</button>
        </div>
      </div>`;
    }).join("");

    list.querySelectorAll(".hist-card").forEach((card) => {
      const id = card.dataset.id;
      card.querySelector('[data-act="edit"]').addEventListener("click", async () => {
        try { openForm(await Store.getReporte(id)); }
        catch (e) { toast("No se pudo abrir el reporte.", "error"); }
      });
      card.querySelector('[data-act="pdf"]').addEventListener("click", async (e) => {
        e.target.disabled = true;
        try {
          const rec = await Store.getReporte(id);
          await PDFGen.download(await Store.hydrateImages(rec));
          NotificationService.formatoListo({ formato: FORMATO.name, numero: rec.numero, proyecto: rec.data?.proyecto || "" });
        } catch (ex) {
          toast(ex.message || "No se pudo generar el PDF.", "error");
        } finally { e.target.disabled = false; }
      });
      card.querySelector('[data-act="del"]').addEventListener("click", async () => {
        const rec = historialCache.find((r) => r.id === id);
        const ok = await showConfirm("Eliminar reporte",
          `Se eliminará ${rec.numero} (${rec.proyecto || "sin proyecto"}) junto con sus fotos. Esta acción no se puede deshacer.`);
        if (!ok) return;
        try {
          await Store.deleteReporte(id);
          if (editingRecord && editingRecord.id === id) { editingRecord = null; openForm(null); }
          toast("Reporte eliminado.");
          renderHistorial();
        } catch (e) { toast(e.message || "Error al eliminar.", "error"); }
      });
    });
  }

  $("#search-historial").addEventListener("input", drawHistorial);

  /* ============================================================
     USUARIOS — solo la cuenta dueña (ADMIN_EMAIL). Cambiar una
     contraseña pasa por la Edge Function «usuarios»: la llave de
     servicio nunca llega al navegador.
     ============================================================ */
  async function renderUsuarios() {
    const list = $("#usuarios-list");
    list.innerHTML = '<div class="empty-state">Cargando…</div>';
    let usuarios;
    try { usuarios = await Store.listUsuarios(); }
    catch (e) {
      list.innerHTML = `<div class="empty-state">No se pudieron cargar los usuarios.<br><small>${escapeHtml(e.message || "")}</small></div>`;
      return;
    }
    const yo = Store.getProfile().id;
    list.innerHTML = usuarios.map((u) => {
      const ultimo = u.ultimo_ingreso
        ? new Date(u.ultimo_ingreso).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })
        : "nunca";
      return `
      <div class="hist-card" data-id="${escapeHtml(u.id)}">
        <div class="hist-icon">${escapeHtml((u.nombre || u.email || "?").trim().charAt(0).toUpperCase())}</div>
        <div class="hist-info">
          <strong>${escapeHtml(u.nombre || u.email)}</strong>
          <small>${escapeHtml(u.email)} · último ingreso ${escapeHtml(ultimo)}</small>
        </div>
        <span class="hist-num">${u.rol === "admin" ? "Admin" : "Trabajador"}</span>
        <div class="hist-actions">
          ${u.id === yo ? "" : '<button class="btn btn-primary btn-sm" data-act="clave">Cambiar contraseña</button>'}
        </div>
      </div>`;
    }).join("") || '<div class="empty-state">No hay usuarios.</div>';
    list.querySelectorAll('[data-act="clave"]').forEach((b) => b.addEventListener("click", () => {
      const u = usuarios.find((x) => x.id === b.closest(".hist-card").dataset.id);
      if (u) abrirClave(u);
    }));
  }

  function abrirClave(u) {
    const modal = $("#clave-modal");
    const err = $("#clave-error");
    $("#clave-para").textContent = `Cuenta: ${u.email}`;
    $("#clave-nueva").value = $("#clave-repite").value = "";
    err.classList.add("hidden");
    modal.classList.remove("hidden");
    $("#clave-nueva").focus();
    const cerrar = () => {
      modal.classList.add("hidden");
      $("#clave-nueva").value = $("#clave-repite").value = "";
      $("#clave-ok").onclick = modal.querySelector("[data-close-modal]").onclick = null;
    };
    modal.querySelector("[data-close-modal]").onclick = cerrar;
    $("#clave-ok").onclick = async () => {
      const nueva = $("#clave-nueva").value;
      const fallo = nueva.length < 8 ? "La contraseña debe tener al menos 8 caracteres."
        : nueva !== $("#clave-repite").value ? "Las dos contraseñas no coinciden." : "";
      if (fallo) { err.textContent = fallo; err.classList.remove("hidden"); return; }
      const btn = $("#clave-ok");
      btn.disabled = true;
      try {
        await Store.cambiarClave(u.id, nueva);
        cerrar();
        toast(`Contraseña de ${u.email} cambiada.`);
      } catch (e) {
        err.textContent = e.message || "No se pudo cambiar la contraseña.";
        err.classList.remove("hidden");
      } finally { btn.disabled = false; }
    };
  }

  /* ============================================================
     ADMINISTRAR PÁGINA — los proyectos que se ven en el sitio
     ============================================================ */
  let proyectos = [];       // guardados, en el orden en que salen en la web
  let proyEditando = null;   // proyecto abierto en el modal (null = nuevo)
  let proyFotos = [];        // fotos del modal: [{ src, desc }]

  /* un solo <input file> para todo el modal */
  const proyInput = document.createElement("input");
  proyInput.type = "file";
  proyInput.accept = "image/*";
  proyInput.multiple = true;
  proyInput.className = "hidden";
  document.body.appendChild(proyInput);

  async function renderProyectos() {
    const list = $("#proyectos-list");
    list.innerHTML = '<div class="empty-state">Cargando…</div>';
    try { proyectos = await Store.listProyectos(); }
    catch (e) {
      list.innerHTML = `<div class="empty-state">Error al cargar los proyectos.<br><small>${escapeHtml(e.message || "")}</small></div>`;
      return;
    }
    drawProyectos();
  }

  function drawProyectos() {
    const q = $("#search-proyectos").value.trim().toLowerCase();
    const list = $("#proyectos-list");
    const rows = proyectos.filter((p) => !q ||
      [p.nombre, p.descripcion].some((s) => String(s || "").toLowerCase().includes(q)));

    if (!rows.length) {
      list.innerHTML = `<div class="empty-state"><div class="es-icon">${window.ICONS.image}</div>
        ${q ? "Sin resultados para la búsqueda."
            : "Aún no hay proyectos en la web. Crea el primero desde «Nuevo proyecto»."}</div>`;
      return;
    }

    list.innerHTML = rows.map((p) => {
      const i = proyectos.indexOf(p);
      const portada = p.imagenes[0] ? Store.proyectoImageUrl(p.imagenes[0].src) : "";
      const nFotos = p.imagenes.length;
      return `
      <div class="proy-card" data-id="${p.id}">
        <div class="proy-thumb">${portada
          ? `<img src="${escapeHtml(portada)}" alt="" loading="lazy" />`
          : `<span class="proy-thumb-empty">${window.ICONS.image}</span>`}</div>
        <div class="proy-info">
          <strong>${escapeHtml(p.nombre || "Sin nombre")}</strong>
          <small>${escapeHtml(p.descripcion || "Sin descripción")} · ${nFotos} foto${nFotos === 1 ? "" : "s"}</small>
        </div>
        <span class="proy-state ${p.publicado ? "on" : "off"}">${p.publicado ? "Visible" : "Oculto"}</span>
        <div class="proy-move">
          <button class="icon-btn" data-act="up" title="Subir" ${q || i === 0 ? "disabled" : ""}>${window.ICONS.up}</button>
          <button class="icon-btn" data-act="down" title="Bajar" ${q || i === proyectos.length - 1 ? "disabled" : ""}>${window.ICONS.down}</button>
        </div>
        <div class="hist-actions">
          <button class="btn btn-primary btn-sm" data-act="edit">Editar</button>
          <button class="btn btn-ghost btn-sm" data-act="toggle">${p.publicado ? "Ocultar" : "Mostrar"}</button>
          <button class="icon-btn danger" data-act="del" title="Eliminar">${window.ICONS.trash}</button>
        </div>
      </div>`;
    }).join("");

    list.querySelectorAll(".proy-card").forEach((card) => {
      const id = card.dataset.id;
      const proy = () => proyectos.find((p) => p.id === id);

      card.querySelector('[data-act="edit"]').addEventListener("click", () => openProyectoModal(proy()));

      card.querySelector('[data-act="toggle"]').addEventListener("click", async (e) => {
        const p = proy();
        e.target.disabled = true;
        try {
          await Store.saveProyecto({ ...p, publicado: !p.publicado });
          p.publicado = !p.publicado;
          toast(p.publicado ? "Proyecto visible en la web." : "Proyecto oculto de la web.");
          drawProyectos();
        } catch (ex) {
          toast(ex.message || "No se pudo cambiar la visibilidad.", "error");
          e.target.disabled = false;
        }
      });

      card.querySelector('[data-act="del"]').addEventListener("click", async () => {
        const p = proy();
        const ok = await showConfirm("Eliminar proyecto",
          `Se quitará «${p.nombre}» de la web junto con sus ${p.imagenes.length} foto(s). Esta acción no se puede deshacer.`);
        if (!ok) return;
        try {
          await Store.deleteProyecto(id);
          proyectos = proyectos.filter((x) => x.id !== id);
          toast("Proyecto eliminado.");
          drawProyectos();
        } catch (e) { toast(e.message || "Error al eliminar.", "error"); }
      });

      card.querySelectorAll('[data-act="up"], [data-act="down"]').forEach((b) =>
        b.addEventListener("click", () => mover(id, b.dataset.act === "up" ? -1 : 1)));
    });
  }

  async function mover(id, paso) {
    const i = proyectos.findIndex((p) => p.id === id);
    const j = i + paso;
    if (i === -1 || j < 0 || j >= proyectos.length) return;
    [proyectos[i], proyectos[j]] = [proyectos[j], proyectos[i]];
    proyectos.forEach((p, k) => { p.orden = k; });
    drawProyectos();   // el orden nuevo se ve enseguida; se guarda detrás
    try { await Store.ordenarProyectos(proyectos.map((p) => p.id)); }
    catch (e) {
      toast("No se pudo guardar el orden.", "error");
      renderProyectos();
    }
  }

  $("#search-proyectos").addEventListener("input", drawProyectos);
  $("#nuevo-proyecto-btn").addEventListener("click", () => openProyectoModal(null));

  /* ----- modal del proyecto ----- */
  function openProyectoModal(p) {
    proyEditando = p || null;
    proyFotos = p ? p.imagenes.map((im) => ({ ...im })) : [];
    $("#proyecto-modal-title").textContent = p ? `Editar «${p.nombre}»` : "Nuevo proyecto";
    $("#proy-nombre").value = p ? p.nombre : "";
    $("#proy-descripcion").value = p ? p.descripcion : "";
    $("#proy-publicado").checked = p ? p.publicado : true;
    $("#proyecto-error").classList.add("hidden");
    drawProyFotos();
    $("#proyecto-modal").classList.remove("hidden");
    $("#proy-nombre").focus();
  }

  function closeProyectoModal() {
    $("#proyecto-modal").classList.add("hidden");
    proyEditando = null;
    proyFotos = [];
  }

  function drawProyFotos() {
    const box = $("#proy-fotos");
    box.innerHTML = proyFotos.map((im, i) => `
      <div class="proy-foto" data-i="${i}">
        <div class="proy-foto-box">
          <img src="${escapeHtml(Store.proyectoImageUrl(im.src))}" alt="Foto ${i + 1}" />
          ${i === 0 ? '<span class="proy-portada">Portada</span>' : ""}
          <button type="button" class="foto-del" data-act="del" title="Quitar foto">×</button>
        </div>
        <div class="proy-foto-tools">
          <button type="button" class="icon-btn" data-act="izq" title="Mover a la izquierda" ${i === 0 ? "disabled" : ""}>‹</button>
          <input type="text" class="foto-desc" maxlength="90" placeholder="Descripción (opcional)" value="${escapeHtml(im.desc)}" />
          <button type="button" class="icon-btn" data-act="der" title="Mover a la derecha" ${i === proyFotos.length - 1 ? "disabled" : ""}>›</button>
        </div>
      </div>`).join("");

    box.querySelectorAll(".proy-foto").forEach((el) => {
      const i = Number(el.dataset.i);
      el.querySelector('[data-act="del"]').addEventListener("click", () => {
        proyFotos.splice(i, 1);
        drawProyFotos();
      });
      el.querySelector(".foto-desc").addEventListener("input", (e) => { proyFotos[i].desc = e.target.value; });
      el.querySelectorAll('[data-act="izq"], [data-act="der"]').forEach((b) =>
        b.addEventListener("click", () => {
          const j = i + (b.dataset.act === "izq" ? -1 : 1);
          if (j < 0 || j >= proyFotos.length) return;
          [proyFotos[i], proyFotos[j]] = [proyFotos[j], proyFotos[i]];
          drawProyFotos();
        }));
    });
  }

  $("#proy-add-foto").addEventListener("click", () => proyInput.click());

  proyInput.addEventListener("change", async () => {
    const files = Array.from(proyInput.files || []);
    proyInput.value = "";
    if (!files.length) return;
    const btn = $("#proy-add-foto");
    btn.disabled = true;
    try {
      for (const file of files) {
        proyFotos.push({ src: await Store.compressImage(file), desc: "" });
      }
      drawProyFotos();
    } catch { toast("No se pudo leer alguna imagen.", "error"); }
    finally { btn.disabled = false; }
  });

  $("#proyecto-modal").querySelector("[data-close-modal]").addEventListener("click", closeProyectoModal);

  $("#proy-save").addEventListener("click", async () => {
    const nombre = $("#proy-nombre").value.trim();
    const err = $("#proyecto-error");
    const fallo = !nombre ? "Escribe el nombre del proyecto."
      : !proyFotos.length ? "Agrega al menos una foto."
      : "";
    if (fallo) {
      err.textContent = fallo;
      err.classList.remove("hidden");
      return;
    }
    err.classList.add("hidden");

    const btn = $("#proy-save");
    btn.disabled = true;
    btn.textContent = "Guardando…";
    try {
      const imagenes = await Store.uploadProyectoPending(proyFotos);
      await Store.saveProyecto({
        id: proyEditando ? proyEditando.id : null,
        nombre,
        descripcion: $("#proy-descripcion").value.trim(),
        imagenes,
        publicado: $("#proy-publicado").checked,
        /* uno nuevo va al final de la fila */
        orden: proyEditando ? proyEditando.orden : proyectos.length,
      });
      closeProyectoModal();
      toast("Proyecto guardado. Ya se ve en la web.");
      renderProyectos();
    } catch (e) {
      console.error(e);
      err.textContent = e.message || "No se pudo guardar el proyecto.";
      err.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Guardar proyecto";
    }
  });

  /* ---------- go ---------- */
  boot();
})();
