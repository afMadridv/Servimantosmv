/* ============================================================
   Contabilidad · Ventas (solo administradores)

   Las facturas y notas crédito se emiten en Siigo; aquí se sube su
   ZIP/XML (o se registran a mano) para el borrador del IVA y el
   estado de resultados. No salen en las hojas de Siigo del Excel:
   quedarían dobles.

   Depende de: ContaBase (conta.js), ContaStore, ContaAsiento y
   ContaCalculos.
   ============================================================ */
(function () {
  const { $, $$, esc, ui, est, MESES, fechaCorta } = window.ContaBase;
  const A = window.ContaAsiento, K = window.ContaCalculos;
  const TIPOS = { factura: "Factura de venta", nota_credito: "Nota crédito (devolución o anulación)" };
  const cent = A.cent, pesos = A.pesos;

  const baseIva = (v) => pesos((v.iva_detalle || []).reduce((s, d) => s + cent(d.base), 0));
  const totalDe = (v) => pesos(cent(v.subtotal) + cent(v.iva) + cent(v.otros_impuestos));
  const delMes = () => est.ventas.filter((v) => Number(v.fecha.slice(5, 7)) - 1 === est.mes);

  /* Lo que falta para marcarla revisada ([] = lista) */
  function problemas(v) {
    const p = [];
    if (!A.fechaValida(v.fecha)) p.push("Falta la fecha de emisión.");
    if (!String(v.numero || "").trim()) p.push("Falta el número.");
    if (!String(v.cliente_nombre || "").trim()) p.push("Falta el nombre del cliente.");
    if (cent(v.subtotal) <= 0) p.push("El valor antes de IVA debe ser mayor que cero.");
    if (Math.abs(cent(totalDe(v)) - cent(v.total)) > 200) {
      p.push(`El valor más el IVA (${A.fmtPesos(totalDe(v))}) no da el total (${A.fmtPesos(v.total)}).`);
    }
    const d = K.desgloseIva(v);
    if (cent(v.iva)) {
      if (d.b19 + d.b5 > K.subtotalC(v) + 200) p.push("La base del IVA es mayor que el valor de la factura.");
      const esperado = d.b19 * 0.19 + d.b5 * 0.05;
      if (Math.abs(esperado - d.i19 - d.i5) > Math.max(10000, esperado * 0.005)) p.push("El IVA no corresponde al 19 % de su base.");
    } else if (baseIva(v)) p.push("Hay base de IVA pero el IVA está en cero.");
    if (cent(v.reteiva) > cent(v.iva)) p.push("El reteIVA no puede ser mayor que el IVA.");
    if (cent(v.retefuente) + cent(v.reteiva) + cent(v.reteica) > cent(v.total)) p.push("Las retenciones pasan del total.");
    return p;
  }

  /* ---------- guardar lo que trae el XML ---------- */
  async function guardarLeida(d, file, avisar) {
    const tipo = d.tipo === "nota_credito" ? "nota_credito" : "factura";
    const dup = await ContaStore.ventaDuplicada({ cufe: d.cufe, tipo, numero: d.numero });
    if (dup) return { repetida: `venta ${dup.numero}` };
    const dudas = [];
    let fecha = d.fecha;
    if (!A.fechaValida(fecha)) { fecha = A.hoy(); dudas.push("No se leyó la fecha: quedó la de hoy, corrígela."); }
    if (tipo === "nota_credito" && !(d.afecta && await ContaStore.ventaDuplicada({ tipo: "factura", numero: d.afecta }))) {
      dudas.push(`La factura ${d.afecta || "que corrige"} no está en el portal: súbela también.`);
    }
    avisar("Guardando…");
    const { ruta, tipo: archivoTipo } = await ContaStore.subirArchivo(file, file.name);
    const items = (d.items || []).map((it) => A.corto(it.descripcion, 80));
    try {
      return await ContaStore.guardarVenta({
        fecha, tipo, origen: "xml", numero: A.corto(d.numero, 60), cufe: String(d.cufe || "").slice(0, 200),
        afecta: A.corto(d.afecta, 60), cliente_nit: d.cliente.nit, cliente_nombre: A.corto(d.cliente.nombre, 160),
        detalle: A.corto(items.slice(0, 3).join(", ") + (items.length > 3 ? "…" : ""), 200),
        subtotal: d.subtotal, iva: d.iva, iva_detalle: d.iva_detalle, otros_impuestos: d.otros_impuestos, total: d.total,
        ...d.retenciones, estado: "por_revisar", archivo: ruta, archivo_tipo: archivoTipo,
        extraido: { ...d, dudas: dudas.join(" ") },
      });
    } catch (e) {
      await ContaStore.borrarArchivo(ruta);
      throw e;
    }
  }

  function nuevaManual() {
    const hoy = A.hoy();
    const esteMes = `${est.anio}-${String(est.mes + 1).padStart(2, "0")}`;
    return {
      fecha: hoy.startsWith(esteMes) ? hoy : `${esteMes}-01`, tipo: "factura", origen: "manual", numero: "", cufe: "", afecta: "",
      cliente_nit: "", cliente_nombre: "", detalle: "", subtotal: 0, iva: 0, iva_detalle: [], otros_impuestos: 0, total: 0,
      retefuente: 0, reteiva: 0, reteica: 0, estado: "por_revisar", archivo: "", archivo_tipo: "", extraido: {},
    };
  }

  /* ---------- lista del mes ---------- */
  function pintar() {
    const vs = delMes();
    const suma = (fn) => vs.reduce((s, v) => s + A.signo(v) * cent(fn(v)), 0) / 100;
    const pend = vs.filter((v) => v.estado !== "revisada").length;
    const rete = suma((v) => v.retefuente + v.reteiva + v.reteica);
    $("#conta-resumen").innerHTML = `
      <div class="cr-item"><small>${MESES[est.mes]} ${est.anio}</small><strong>${vs.length} documento${vs.length === 1 ? "" : "s"}</strong></div>
      <div class="cr-item ${pend ? "alerta" : ""}"><small>Por revisar</small><strong>${pend}</strong></div>
      <div class="cr-item"><small>Ventas sin IVA</small><strong>${A.fmtPesos(suma((v) => K.subtotalC(v) / 100))}</strong></div>
      <div class="cr-item"><small>IVA cobrado</small><strong>${A.fmtPesos(suma((v) => v.iva))}</strong></div>
      <div class="cr-item"><small>Total facturado</small><strong>${A.fmtPesos(suma((v) => v.total))}</strong></div>
      ${rete ? `<div class="cr-item"><small>Te retuvieron</small><strong>${A.fmtPesos(rete)}</strong></div>` : ""}`;

    const panel = $("#conta-panel");
    if (!vs.length) {
      panel.innerHTML = `<div class="empty-state"><div class="es-icon">${window.ICONS.folder}</div>
        No hay ventas en ${MESES[est.mes].toLowerCase()} de ${est.anio}.<br>
        <small>Descarga de Siigo el ZIP o el XML de cada factura y súbelo aquí.</small></div>`;
      return;
    }
    const orden = vs.slice().sort((a, b) =>
      (a.estado === "revisada") - (b.estado === "revisada") || a.fecha.localeCompare(b.fecha));
    panel.innerHTML = `<div class="cf-lista">${orden.map((v) => `
      <button type="button" class="cf-card ${v.estado === "revisada" ? "" : "pend"}" data-id="${esc(v.id)}">
        <span class="cf-estado ${v.estado === "revisada" ? "ok" : "pend"}">${v.estado === "revisada" ? "Revisada" : "Por revisar"}</span>
        <span class="cf-main">
          <strong>${esc(v.cliente_nombre || "Cliente sin nombre")}</strong>
          <small>${esc(v.numero || "s/n")} · ${esc(fechaCorta(v.fecha))}${v.detalle ? ` · ${esc(v.detalle)}` : ""}</small>
        </span>
        <span class="cf-badges">
          <span class="cf-badge">${v.origen === "xml" ? "XML" : "A mano"}</span>
          ${v.tipo === "nota_credito" ? '<span class="cf-badge nc" title="Nota crédito: resta">NC</span>' : ""}
        </span>
        <span class="cf-total">${A.fmtPesos(A.signo(v) * v.total)}</span>
      </button>`).join("")}</div>`;
    $$(".cf-card", panel).forEach((b) => b.addEventListener("click", () => {
      const v = est.ventas.find((x) => x.id === b.dataset.id);
      if (v) abrirEditor(v, false);
    }));
  }

  /* ============================================================
     EDITOR
     ============================================================ */
  let ed = null, original = null, sucio = false;

  function crear() {
    if ($("#cv-modal")) return;
    const m = document.createElement("div");
    m.id = "cv-modal";
    m.className = "modal-overlay conta-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "cv-titulo");
    m.innerHTML = `
      <div class="modal ca-modal">
        <header class="cf-head">
          <div><h3 id="cv-titulo">Venta</h3><span class="cf-estado" id="cv-estado"></span></div>
          <button type="button" class="icon-btn" id="cv-x" aria-label="Cerrar">${window.ICONS.close || "×"}</button>
        </header>
        <div class="ca-cuerpo cf-form" id="cv-form"></div>
        <footer class="cf-pie">
          <button type="button" class="btn btn-ghost cf-borrar" id="cv-borrar">Eliminar</button>
          <span class="cf-pie-der">
            <button type="button" class="btn btn-ghost" id="cv-cancelar">Cancelar</button>
            <button type="button" class="btn btn-ghost" id="cv-guardar">Guardar</button>
            <button type="button" class="btn btn-primary" id="cv-revisada">Guardar y marcar revisada</button>
          </span>
        </footer>
      </div>`;
    document.body.appendChild(m);
    $("#cv-x").onclick = $("#cv-cancelar").onclick = cerrar;
    $("#cv-guardar").onclick = () => guardar(null);
    $("#cv-revisada").onclick = () => guardar(ed.estado === "revisada" ? "por_revisar" : "revisada");
    $("#cv-borrar").onclick = borrar;
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
  }

  function abrirEditor(v, nueva) {
    crear();
    original = nueva ? null : v;
    ed = JSON.parse(JSON.stringify(v));
    sucio = false;
    const rev = ed.estado === "revisada";
    $("#cv-titulo").textContent = nueva ? "Registrar venta a mano" : `Venta ${ed.numero}`;
    $("#cv-estado").textContent = rev ? "Revisada" : "Por revisar";
    $("#cv-estado").className = `cf-estado ${rev ? "ok" : "pend"}`;
    $("#cv-revisada").textContent = rev ? "Guardar y volver a «por revisar»" : "Guardar y marcar revisada";
    $("#cv-borrar").classList.toggle("hidden", !!nueva);
    pintarForm();
    $("#cv-modal").classList.remove("hidden");
    $("#cv-form").scrollTop = 0;
    setTimeout(() => $("#cv-form select")?.focus(), 50);
  }

  const valorDe = (k) => (k === "base" ? baseIva(ed) : ed[k]);

  function pintarForm() {
    const v = ed;
    const nota = v.tipo === "nota_credito";
    const monto = (k, label, hint = "") => `<label class="field"><span>${label}</span>
      <input type="text" inputmode="decimal" data-monto="${k}" value="${esc(valorDe(k) ? A.fmt.format(valorDe(k)) : "")}" placeholder="0" />
      ${hint ? `<small class="field-hint">${hint}</small>` : ""}</label>`;
    const clientes = new Map(est.ventas.map((x) => [x.cliente_nombre, x.cliente_nit]));
    $("#cv-form").innerHTML = `
      ${v.origen === "xml" ? `<p class="cf-aviso info">Leída del XML: los valores son exactos.
        <button type="button" class="cv-link" id="cv-archivo">Descargar el original</button></p>` : ""}
      ${v.extraido?.dudas ? `<p class="cf-aviso alerta">${esc(v.extraido.dudas)}</p>` : ""}
      <div class="form-section-title">Documento</div>
      <div class="form-row">
        <label class="field"><span>Tipo</span><select data-k="tipo">${Object.entries(TIPOS).map(([k, t]) =>
          `<option value="${k}" ${v.tipo === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="field"><span>Fecha de emisión *</span><input type="date" data-k="fecha" value="${esc(v.fecha)}" /></label>
      </div>
      <div class="form-row">
        <label class="field"><span>Número *</span><input type="text" data-k="numero" maxlength="60" value="${esc(v.numero)}" placeholder="Ej: FV-123" /></label>
        ${nota ? `<label class="field"><span>Factura que corrige</span><input type="text" data-k="afecta" maxlength="60" value="${esc(v.afecta)}" /></label>` : ""}
      </div>
      <div class="form-row">
        <label class="field"><span>Cliente *</span><input type="text" data-k="cliente_nombre" maxlength="160" value="${esc(v.cliente_nombre)}" list="cv-clientes" /></label>
        <label class="field"><span>NIT o cédula</span><input type="text" inputmode="numeric" data-k="cliente_nit" maxlength="15" value="${esc(v.cliente_nit)}" /></label>
      </div>
      <datalist id="cv-clientes">${[...clientes].map(([n, nit]) => `<option value="${esc(n)}">${esc(nit)}</option>`).join("")}</datalist>
      <label class="field"><span>Trabajo</span><input type="text" data-k="detalle" maxlength="200" value="${esc(v.detalle)}" /></label>

      <div class="form-section-title">Valores${nota ? " (en positivo: el portal los resta)" : ""}</div>
      <div class="form-row">
        ${monto("subtotal", "Valor antes de IVA *")}
        ${monto("base", "Base del IVA", est.config.iva_base === "total" ? "Normalmente, todo el valor." : "La utilidad que dice la factura.")}
      </div>
      <div class="form-row">
        ${monto("iva", "IVA")}
        <label class="field"><span>Total</span><input type="text" id="cv-total" readonly value="" /></label>
      </div>

      <div class="form-section-title">Lo que te retuvo el cliente</div>
      <p class="field-hint">Está en el pago o en el certificado del cliente. Déjalo en cero si pagó completo.</p>
      <div class="form-row cv-rete">
        ${monto("retefuente", "Retefuente")}
        ${monto("reteiva", "ReteIVA", "Baja el IVA por pagar.")}
        ${monto("reteica", "ReteICA")}
      </div>
      <p class="cv-neto" id="cv-neto"></p>
      <ul class="cf-problemas" id="cv-problemas"></ul>`;
    refrescar();

    const form = $("#cv-form");
    const archivo = $("#cv-archivo");
    if (archivo) archivo.onclick = async () => {
      try {
        const url = await ContaStore.urlArchivo(ed.archivo);
        if (!url) throw new Error("No se pudo abrir el original.");
        const a = document.createElement("a");
        a.href = url; a.target = "_blank"; a.rel = "noopener"; a.download = "";
        a.click();
      } catch (e) { ui().toast(e.message, "error"); }
    };
    $$("[data-k]", form).forEach((el) => el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
      const k = el.dataset.k;
      ed[k] = k === "cliente_nit" ? el.value.replace(/\D/g, "") : el.value;
      sucio = true;
      if (k === "tipo") return pintarForm();
      if (k === "cliente_nombre" && !ed.cliente_nit && clientes.get(el.value)) {
        ed.cliente_nit = clientes.get(el.value);
        $('[data-k="cliente_nit"]', form).value = ed.cliente_nit;
      }
      refrescar();
    }));
    $$("[data-monto]", form).forEach((el) => {
      el.addEventListener("input", () => { cambiarMonto(el.dataset.monto, Math.max(0, A.parseMonto(el.value))); });
      el.addEventListener("blur", () => { el.value = valorDe(el.dataset.monto) ? A.fmt.format(valorDe(el.dataset.monto)) : ""; });
    });
  }

  /* subtotal → (base si el IVA es sobre el total) → IVA 19 % → total */
  function cambiarMonto(k, valor) {
    sucio = true;
    const ponerBase = (b) => {
      ed.iva = pesos(Math.round(cent(b) * 0.19));
      ed.iva_detalle = cent(b) ? [{ tarifa: 19, base: b, iva: ed.iva }] : [];
    };
    if (k === "base") ponerBase(valor);
    else if (k === "iva") {
      const b = baseIva(ed);
      ed.iva = valor;
      ed.iva_detalle = cent(b) ? [{ tarifa: 19, base: b, iva: valor }] : [];
    } else {
      ed[k] = valor;
      if (k === "subtotal" && est.config.iva_base === "total") ponerBase(valor);
    }
    if (["subtotal", "base", "iva"].includes(k)) ed.total = totalDe(ed);
    $$("#cv-form [data-monto]").forEach((el) => {
      if (el !== document.activeElement) el.value = valorDe(el.dataset.monto) ? A.fmt.format(valorDe(el.dataset.monto)) : "";
    });
    refrescar();
  }

  function refrescar() {
    $("#cv-total").value = A.fmtPesos(ed.total);
    const rete = pesos(cent(ed.retefuente) + cent(ed.reteiva) + cent(ed.reteica));
    $("#cv-neto").textContent = rete ? `Te pagan ${A.fmtPesos(pesos(cent(ed.total) - cent(rete)))} después de retenciones.` : "";
    $("#cv-problemas").innerHTML = problemas(ed).map((t) => `<li>${esc(t)}</li>`).join("");
  }

  async function cerrar() {
    if (sucio && !(await ui().showConfirm("Descartar cambios", "Los cambios de esta venta no se han guardado.", "Descartar"))) return;
    $("#cv-modal").classList.add("hidden");
    ed = original = null;
    sucio = false;
  }

  async function guardar(nuevoEstado) {
    const v = { ...ed };
    if (nuevoEstado) v.estado = nuevoEstado;
    if (!A.fechaValida(v.fecha)) { ui().toast("Escribe una fecha de emisión válida.", "error"); return; }
    const p = problemas(v);
    if (v.estado === "revisada" && p.length) { ui().toast("Falta completar: " + p[0], "error"); return; }
    const botones = $$("#cv-modal .cf-pie .btn");
    botones.forEach((b) => { b.disabled = true; });
    try {
      const g = await ContaStore.guardarVenta(v);
      est.ventas = est.ventas.filter((x) => x.id !== g.id);
      if (Number(g.fecha.slice(0, 4)) === est.anio) {
        est.ventas.push(g);
        est.mes = Number(g.fecha.slice(5, 7)) - 1;
      }
      est.ventas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero));
      sucio = false;
      $("#cv-modal").classList.add("hidden");
      window.ContaBase.pintar();
      ui().toast(g.estado === "revisada" ? `Venta ${g.numero} revisada.` : "Venta guardada.");
    } catch (e) {
      ui().toast(e.message || "No se pudo guardar.", "error");
    } finally { botones.forEach((b) => { b.disabled = false; }); }
  }

  async function borrar() {
    if (!original) return;
    const ok = await ui().showConfirm("Eliminar venta",
      `Se eliminará la venta ${original.numero} (${original.cliente_nombre || "sin cliente"}) del portal. En Siigo no cambia nada. No se puede deshacer.`);
    if (!ok) return;
    try {
      await ContaStore.borrarVenta(original);
      est.ventas = est.ventas.filter((x) => x.id !== original.id);
      sucio = false;
      $("#cv-modal").classList.add("hidden");
      window.ContaBase.pintar();
      ui().toast("Venta eliminada.");
    } catch (e) { ui().toast(e.message || "No se pudo eliminar.", "error"); }
  }

  window.ContaVentas = { pintar, abrirEditor, nuevaManual, guardarLeida, problemas };
})();
