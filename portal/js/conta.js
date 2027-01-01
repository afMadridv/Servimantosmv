/* ============================================================
   Contabilidad · interfaz (solo administradores)

   Año → mes (por fecha de emisión) → facturas. Cada factura queda
   «Por revisar» hasta que una persona la revise; el Excel anual
   para Siigo solo se descarga al hacer clic en «Descargar».

   Secciones: Compras (aquí) · Ventas (conta-ventas.js) · IVA y
   Resultados (conta-informes.js). Todas comparten el año y los datos
   de «est», que se pasan por ContaBase.

   Depende de: ContaStore, ContaAsiento, ContaPUC, ContaXML,
   ContaCalculos, ContaEscaner, ContaExcel y PortalUI (app.js).
   ============================================================ */
(function () {
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => Array.from(raiz.querySelectorAll(sel));
  const A = () => window.ContaAsiento;
  const ui = () => window.PortalUI;
  const esc = (s) => window.PortalUI.escapeHtml(s);

  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto",
    "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const MES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const ORIGEN = { xml: "XML", foto: "Foto", pdf: "PDF", manual: "A mano" };
  const USOS = { gasto: "Gasto", costo: "Costo", iva: "IVA", pago: "Pago", otro: "Otro" };

  /* Librerías pesadas: solo se bajan al entrar aquí (los trabajadores
     nunca las cargan). integrity = si el CDN las cambia, no corren. */
  const LIBS = {
    JSZip: { url: "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
      sri: "sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG" },
    ExcelJS: { url: "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",
      sri: "sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz" },
  };
  const cargando = {};
  function cargarLib(nombre) {
    if (window[nombre]) return Promise.resolve(window[nombre]);
    if (cargando[nombre]) return cargando[nombre];
    cargando[nombre] = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = LIBS[nombre].url;
      s.integrity = LIBS[nombre].sri;
      s.crossOrigin = "anonymous";
      s.onload = () => res(window[nombre]);
      s.onerror = () => { delete cargando[nombre]; s.remove(); rej(new Error("No se pudo cargar una librería. Revisa la conexión.")); };
      document.head.appendChild(s);
    });
    return cargando[nombre];
  }

  const SECCIONES = {
    compras: { nombre: "Compras", subir: "+ Subir facturas",
      ayuda: "Sube el ZIP o el XML de la factura electrónica (se lee exacto), un PDF o una foto (los lee la IA y tú revisas). Cada factura va al mes de su fecha de emisión." },
    ventas: { nombre: "Ventas", subir: "+ Subir ventas",
      ayuda: "Sube el ZIP o el XML de cada factura y nota crédito que emites en Siigo. Aquí solo se usan para el IVA y los resultados: no se vuelven a pasar a Siigo." },
    iva: { nombre: "IVA", ayuda: "Borrador del formulario 300 por cuatrimestre. Solo cuentan los documentos revisados. Lo confirma y lo presenta tu contador." },
    resultados: { nombre: "Resultados", ayuda: "Lo que se ganó cada mes: ventas menos costos y gastos, sin IVA descontable. Solo cuentan los documentos revisados." },
  };

  /* ---------- estado ---------- */
  const est = {
    montado: false,
    anio: new Date().getFullYear(),
    mes: new Date().getMonth(),
    seccion: "compras",
    pestana: "facturas",
    facturas: [],
    ventas: [],
    mensual: [],
    cuentas: [],
    porCodigo: new Map(),
    hojas: [],          // cuentas de movimiento (sin hijas), las que se eligen
    config: {},
    terceros: [],
    busqueda: "",
  };

  const nombreDe = (codigo) => est.porCodigo.get(codigo)?.nombre || "";
  const delMes = () => est.facturas.filter((f) => Number(f.fecha.slice(5, 7)) - 1 === est.mes);

  function prepararCuentas(lista) {
    est.cuentas = lista;
    est.porCodigo = new Map(lista.map((c) => [c.codigo, c]));
    const orden = lista.map((c) => c.codigo).sort();
    const padres = new Set(orden.filter((c, i) => orden[i + 1] && orden[i + 1].startsWith(c)));
    est.hojas = lista.filter((c) => c.activa !== false && !padres.has(c.codigo))
      .sort((a, b) => a.codigo.localeCompare(b.codigo));
  }

  function opcionesCuenta(usos, actual) {
    const lista = est.hojas.filter((c) => usos.includes(c.uso));
    const hayActual = !actual || lista.some((c) => c.codigo === actual);
    return `<option value="">— Elige la cuenta —</option>` +
      (hayActual ? "" : `<option value="${esc(actual)}" selected>${esc(actual)} · ${esc(nombreDe(actual) || "no existe en el plan")}</option>`) +
      lista.map((c) => `<option value="${esc(c.codigo)}" ${c.codigo === actual ? "selected" : ""}>${esc(c.codigo)} · ${esc(c.nombre)}</option>`).join("");
  }

  /* ============================================================
     MONTAJE
     ============================================================ */
  function montar() {
    const raiz = $("#conta-root");
    raiz.innerHTML = `
      <div class="conta-top">
        <div class="conta-anio" role="group" aria-label="Año">
          <button type="button" class="icon-btn" data-anio="-1" aria-label="Año anterior">‹</button>
          <strong id="conta-anio">${est.anio}</strong>
          <button type="button" class="icon-btn" data-anio="1" aria-label="Año siguiente">›</button>
        </div>
        <div class="conta-acciones">
          <button type="button" class="btn btn-primary" id="conta-subir">+ Subir facturas</button>
          <button type="button" class="btn btn-ghost" id="conta-camara" data-solo="compras">Tomar foto</button>
          <button type="button" class="btn btn-ghost" id="conta-manual">Registrar a mano</button>
          <button type="button" class="btn btn-ghost" id="conta-excel">Descargar Excel</button>
          <button type="button" class="btn btn-ghost" id="conta-ajustes">Ajustes</button>
        </div>
      </div>
      <div class="conta-secciones" role="tablist" aria-label="Secciones de contabilidad">
        ${Object.entries(SECCIONES).map(([k, v]) => `<button type="button" class="nf-tab" data-seccion="${k}" role="tab">${v.nombre}</button>`).join("")}
      </div>
      <p class="field-hint conta-ayuda" id="conta-ayuda"></p>
      <div class="conta-meses" id="conta-meses" role="tablist" aria-label="Meses"></div>
      <div class="conta-cola hidden" id="conta-cola" aria-live="polite"></div>
      <div class="conta-resumen" id="conta-resumen"></div>
      <div class="conta-tabs" role="tablist" data-solo="compras">
        <button type="button" class="nf-tab on" data-pestana="facturas" role="tab">Facturas</button>
        <button type="button" class="nf-tab" data-pestana="diario" role="tab">Libro diario</button>
        <button type="button" class="nf-tab" data-pestana="cuentas" role="tab">Totales por cuenta</button>
      </div>
      <div id="conta-panel"></div>`;

    const subir = document.createElement("input");
    subir.type = "file";
    subir.multiple = true;
    subir.accept = ".zip,.xml,.pdf,image/*,application/pdf,application/zip,text/xml";
    subir.className = "hidden";
    const camara = document.createElement("input");
    camara.type = "file";
    camara.accept = "image/*";
    camara.capture = "environment";
    camara.className = "hidden";
    raiz.append(subir, camara);

    $("#conta-subir").onclick = () => subir.click();
    $("#conta-camara").onclick = () => camara.click();
    for (const inp of [subir, camara]) {
      inp.addEventListener("change", () => {
        const files = Array.from(inp.files || []);
        inp.value = "";
        if (files.length) procesarArchivos(files);
      });
    }
    $("#conta-manual").onclick = () => (est.seccion === "ventas"
      ? window.ContaVentas.abrirEditor(window.ContaVentas.nuevaManual(), true) : abrirEditor(nuevaManual(), true));
    $$("[data-seccion]", raiz).forEach((b) => b.addEventListener("click", () => {
      est.seccion = b.dataset.seccion;
      if (!colaActiva) $("#conta-cola").classList.add("hidden");   // el resultado de la subida ya se vio
      pintar();
    }));
    $("#conta-excel").onclick = descargarExcel;
    $("#conta-ajustes").onclick = abrirAjustes;
    $$("[data-anio]", raiz).forEach((b) => b.addEventListener("click", async () => {
      est.anio += Number(b.dataset.anio);
      $("#conta-anio").textContent = est.anio;
      $("#conta-excel").textContent = `Descargar Excel ${est.anio}`;
      await cargarFacturas();
    }));
    $$(".conta-tabs [data-pestana]", raiz).forEach((b) => b.addEventListener("click", () => {
      est.pestana = b.dataset.pestana;
      $$(".conta-tabs [data-pestana]", raiz).forEach((x) => {
        x.classList.toggle("on", x === b);
        x.setAttribute("aria-selected", x === b ? "true" : "false");
      });
      pintarPanel();
    }));
    $("#conta-excel").textContent = `Descargar Excel ${est.anio}`;
    est.montado = true;
  }

  async function mostrar() {
    if (!est.montado) montar();
    const panel = $("#conta-panel");
    panel.innerHTML = '<div class="empty-state">Cargando…</div>';
    try {
      // JSZip es liviano y hace falta para los ZIP de la DIAN
      cargarLib("JSZip").catch(() => {});
      const [cuentas, config, terceros] = await Promise.all([
        ContaStore.asegurarCuentasBase(ContaPUC.BASE),
        ContaStore.config(),
        ContaStore.terceros(),
      ]);
      prepararCuentas(cuentas);
      est.config = { ...ContaPUC.CONFIG, ...config };
      est.terceros = terceros;
      await cargarFacturas();
    } catch (e) {
      panel.innerHTML = `<div class="empty-state">No se pudo abrir Contabilidad.<br><small>${esc(e.message || "")}</small></div>`;
    }
  }

  async function cargarFacturas() {
    const anio = est.anio;
    try {
      const [facturas, ventas, mensual] = await Promise.all([
        ContaStore.facturasDelAnio(anio), ContaStore.ventasDelAnio(anio), ContaStore.mensualDelAnio(anio),
      ]);
      if (anio !== est.anio) return;   // cambió de año mientras cargaba
      Object.assign(est, { facturas, ventas, mensual });
    } catch (e) {
      $("#conta-panel").innerHTML = `<div class="empty-state">No se pudieron leer las facturas.<br><small>${esc(e.message || "")}</small></div>`;
      return;
    }
    pintar();
  }

  function pintar() {
    const s = SECCIONES[est.seccion];
    const raiz = $("#conta-root");
    $$("[data-seccion]", raiz).forEach((b) => {
      b.classList.toggle("on", b.dataset.seccion === est.seccion);
      b.setAttribute("aria-selected", b.dataset.seccion === est.seccion ? "true" : "false");
    });
    $("#conta-ayuda").textContent = s.ayuda;
    $("#conta-subir").textContent = s.subir || "";
    for (const id of ["#conta-subir", "#conta-manual"]) $(id).classList.toggle("hidden", !s.subir);
    $$("[data-solo]", raiz).forEach((el) => el.classList.toggle("hidden", el.dataset.solo !== est.seccion));
    $("#conta-meses").classList.toggle("hidden", est.seccion === "iva");
    $("#conta-resumen").classList.toggle("hidden", !s.subir);
    if (est.seccion !== "iva") pintarMeses();
    if (est.seccion === "ventas") window.ContaVentas.pintar();
    else if (est.seccion === "iva") window.ContaInformes.pintarIva();
    else if (est.seccion === "resultados") window.ContaInformes.pintarResultados();
    else { pintarResumen(); pintarPanel(); }
  }

  /* ---------- meses ---------- */
  function pintarMeses() {
    const caja = $("#conta-meses");
    const lista = est.seccion === "ventas" ? est.ventas : est.seccion === "resultados" ? [...est.facturas, ...est.ventas] : est.facturas;
    caja.innerHTML = MES_CORTO.map((m, i) => {
      const del = lista.filter((f) => Number(f.fecha.slice(5, 7)) - 1 === i);
      const pend = del.filter((f) => f.estado !== "revisada").length;
      return `<button type="button" class="conta-mes ${i === est.mes ? "on" : ""} ${del.length ? "" : "vacio"}"
          role="tab" aria-selected="${i === est.mes}" data-mes="${i}"
          aria-label="${MESES[i]}: ${del.length} facturas${pend ? `, ${pend} por revisar` : ""}">
        <span>${m}</span>
        ${del.length ? `<small>${del.length}</small>` : ""}
        ${pend ? '<i class="conta-punto" aria-hidden="true"></i>' : ""}
      </button>`;
    }).join("");
    $$("[data-mes]", caja).forEach((b) => b.addEventListener("click", () => {
      est.mes = Number(b.dataset.mes);
      pintar();
    }));
  }

  /* ---------- resumen del mes ---------- */
  function pintarResumen() {
    const fs = delMes();
    const pend = fs.filter((f) => f.estado !== "revisada").length;
    const ds = fs.filter((f) => f.requiere_ds).length;
    const suma = (fn) => fs.reduce((s, f) => s + A().signo(f) * A().cent(fn(f)), 0) / 100;
    const base = suma((f) => f.conceptos.reduce((t, c) => t + A().cent(c.valor), 0) / 100);
    const alCosto = suma((f) => (f.iva_tratamiento === "costo" ? f.iva : 0));
    $("#conta-resumen").innerHTML = `
      <div class="cr-item"><small>${MESES[est.mes]} ${est.anio}</small><strong>${fs.length} factura${fs.length === 1 ? "" : "s"}</strong></div>
      <div class="cr-item ${pend ? "alerta" : ""}"><small>Por revisar</small><strong>${pend}</strong></div>
      <div class="cr-item"><small>Compras y gastos</small><strong>${A().fmtPesos(base)}</strong></div>
      <div class="cr-item"><small>IVA descontable</small><strong>${A().fmtPesos(suma(A().ivaDescontable))}</strong></div>
      ${alCosto ? `<div class="cr-item"><small>IVA sumado al costo</small><strong>${A().fmtPesos(alCosto)}</strong></div>` : ""}
      <div class="cr-item"><small>Total facturas</small><strong>${A().fmtPesos(suma((f) => f.total))}</strong></div>
      ${ds ? `<div class="cr-item alerta"><small>Documento soporte</small><strong>${ds} por emitir en Siigo</strong></div>` : ""}`;
  }

  /* ---------- panel: facturas · libro diario · totales ---------- */
  function pintarPanel() {
    const panel = $("#conta-panel");
    const fs = delMes();
    if (!fs.length) {
      panel.innerHTML = `<div class="empty-state"><div class="es-icon">${window.ICONS.folder}</div>
        No hay facturas en ${MESES[est.mes].toLowerCase()} de ${est.anio}.<br>
        <small>Usa «Subir facturas» o «Tomar foto».</small></div>`;
      return;
    }
    if (est.pestana === "diario") return pintarDiario(panel, fs);
    if (est.pestana === "cuentas") return pintarTotales(panel, fs);

    const orden = fs.slice().sort((a, b) =>
      (a.estado === "revisada") - (b.estado === "revisada") || a.fecha.localeCompare(b.fecha));
    panel.innerHTML = `<div class="cf-lista">${orden.map((f) => `
      <button type="button" class="cf-card ${f.estado === "revisada" ? "" : "pend"}" data-id="${esc(f.id)}">
        <span class="cf-estado ${f.estado === "revisada" ? "ok" : "pend"}">${f.estado === "revisada" ? "Revisada" : "Por revisar"}</span>
        <span class="cf-main">
          <strong>${esc(f.tercero_nombre || "Proveedor sin nombre")}</strong>
          <small>${esc(A().TIPO_CORTO[f.tipo] || "")} ${esc(f.referencia || "s/n")} · ${esc(fechaCorta(f.fecha))} · ${esc(f.consecutivo)}${f.tercero_nit ? ` · NIT ${esc(f.tercero_nit)}` : ""}</small>
        </span>
        <span class="cf-badges">
          <span class="cf-badge">${esc(ORIGEN[f.origen] || "")}</span>
          ${f.tipo === "nota_credito" ? '<span class="cf-badge nc" title="Nota crédito: resta">NC</span>' : ""}
          ${f.requiere_ds ? '<span class="cf-badge ds" title="Requiere documento soporte">DS</span>' : ""}
        </span>
        <span class="cf-total">${A().fmtPesos(A().signo(f) * f.total)}</span>
      </button>`).join("")}</div>`;
    $$(".cf-card", panel).forEach((b) => b.addEventListener("click", () => {
      const f = est.facturas.find((x) => x.id === b.dataset.id);
      if (f) abrirEditor(f, false);
    }));
  }

  const fechaCorta = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

  function pintarDiario(panel, fs) {
    let debe = 0, haber = 0;
    const filas = fs.map((f, i) => A().lineas(f, nombreDe).map((l, j, todas) => {
      debe += A().cent(l.debito); haber += A().cent(l.credito);
      return `<tr class="${i % 2 ? "par" : ""} ${f.estado === "revisada" ? "" : "pend"}">
        ${j === 0 ? `<td rowspan="${todas.length}">${esc(fechaCorta(f.fecha))}</td>
          <td rowspan="${todas.length}">${esc(f.consecutivo)}</td>
          <td rowspan="${todas.length}">${esc(f.referencia)}</td>
          <td rowspan="${todas.length}">${esc(f.tercero_nit)}<br><small>${esc(f.tercero_nombre)}</small></td>` : ""}
        <td><b>${esc(l.cuenta)}</b><br><small>${esc(l.nombre)}</small></td>
        <td>${esc(l.detalle)}</td>
        <td class="num">${l.debito ? A().fmtPesos(l.debito) : ""}</td>
        <td class="num">${l.credito ? A().fmtPesos(l.credito) : ""}</td>
        ${j === 0 ? `<td rowspan="${todas.length}" class="glosa">${esc(f.glosa)}</td>` : ""}
      </tr>`;
    }).join("")).join("");
    const cuadra = debe === haber;
    panel.innerHTML = `
      <div class="conta-tabla-wrap">
        <table class="conta-tabla">
          <thead><tr><th>Fecha</th><th>Consecutivo</th><th>Referencia</th><th>Tercero</th><th>Cuenta</th>
            <th>Detalle</th><th class="num">Débito</th><th class="num">Crédito</th><th>Glosa</th></tr></thead>
          <tbody>${filas}</tbody>
          <tfoot><tr><td colspan="6">Sumas del mes</td><td class="num">${A().fmtPesos(debe / 100)}</td>
            <td class="num">${A().fmtPesos(haber / 100)}</td>
            <td class="${cuadra ? "ok" : "mal"}">${cuadra ? "✓ Sumas iguales" : `Diferencia ${A().fmtPesos((debe - haber) / 100)}`}</td></tr></tfoot>
        </table>
      </div>
      <p class="field-hint">Las filas en naranja son facturas por revisar. Así mismo sale la hoja de ${MESES[est.mes].toLowerCase()} en el Excel.</p>`;
  }

  function pintarTotales(panel, fs) {
    const porCuenta = new Map();
    for (const f of fs) {
      for (const l of A().lineas(f, nombreDe)) {
        const t = porCuenta.get(l.cuenta) || { cuenta: l.cuenta, nombre: l.nombre, d: 0, c: 0 };
        t.d += A().cent(l.debito); t.c += A().cent(l.credito);
        porCuenta.set(l.cuenta, t);
      }
    }
    const filas = [...porCuenta.values()].sort((a, b) => a.cuenta.localeCompare(b.cuenta));
    const td = filas.reduce((s, t) => s + t.d, 0), tc = filas.reduce((s, t) => s + t.c, 0);
    const ds = fs.filter((f) => f.requiere_ds);
    panel.innerHTML = `
      <div class="conta-tabla-wrap">
        <table class="conta-tabla">
          <thead><tr><th>Cuenta</th><th>Nombre</th><th class="num">Débitos</th><th class="num">Créditos</th><th class="num">Saldo</th></tr></thead>
          <tbody>${filas.map((t) => `<tr><td><b>${esc(t.cuenta)}</b></td><td>${esc(t.nombre || "— no existe en el plan —")}</td>
            <td class="num">${t.d ? A().fmtPesos(t.d / 100) : ""}</td><td class="num">${t.c ? A().fmtPesos(t.c / 100) : ""}</td>
            <td class="num">${A().fmtPesos((t.d - t.c) / 100)}</td></tr>`).join("")}</tbody>
          <tfoot><tr><td colspan="2">Totales</td><td class="num">${A().fmtPesos(td / 100)}</td><td class="num">${A().fmtPesos(tc / 100)}</td>
            <td class="num ${td === tc ? "ok" : "mal"}">${td === tc ? "✓ Cuadra" : A().fmtPesos((td - tc) / 100)}</td></tr></tfoot>
        </table>
      </div>
      ${ds.length ? `<h3 class="conta-sub">Documento soporte por emitir en Siigo</h3>
      <div class="conta-tabla-wrap"><table class="conta-tabla">
        <thead><tr><th>Fecha</th><th>Proveedor</th><th>Documento</th><th>Concepto</th><th class="num">Valor</th></tr></thead>
        <tbody>${ds.map((f) => `<tr><td>${esc(fechaCorta(f.fecha))}</td><td>${esc(f.tercero_nombre)}</td><td>${esc(f.tercero_nit)}</td>
          <td>${esc(f.detalle)}</td><td class="num">${A().fmtPesos(f.total)}</td></tr>`).join("")}</tbody>
      </table></div>` : ""}`;
  }

  /* ============================================================
     SUBIR FACTURAS: ZIP/XML exacto · PDF y fotos con IA
     ============================================================ */
  function tipoArchivo(file) {
    const n = (file.name || "").toLowerCase();
    if (n.endsWith(".zip") || n.endsWith(".xml")) return "xml";
    if (n.endsWith(".pdf") || file.type === "application/pdf") return "pdf";
    if ((file.type || "").startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/.test(n)) return "foto";
    return "";
  }

  let colaActiva = false;
  async function procesarArchivos(files) {
    if (colaActiva) { ui().toast("Espera a que termine la subida anterior.", "error"); return; }
    colaActiva = true;
    const cola = $("#conta-cola");
    cola.classList.remove("hidden");
    cola.innerHTML = `<div class="cc-head"><strong>Subiendo ${files.length} archivo${files.length === 1 ? "" : "s"}</strong>
      <button type="button" class="nb-x hidden" id="cc-cerrar" aria-label="Cerrar">${window.ICONS.close || "×"}</button></div>
      <ul class="cc-lista">${files.map((f, i) => `<li data-i="${i}"><span class="cc-nombre">${esc(f.name || "foto")}</span>
        <span class="cc-estado">En espera</span></li>`).join("")}</ul>`;
    const marcar = (i, texto, clase = "") => {
      const li = $(`.cc-lista li[data-i="${i}"]`, cola);
      if (!li) return;
      li.className = clase;
      $(".cc-estado", li).textContent = texto;
    };

    let guardadas = 0;
    let ultima = null;
    for (let i = 0; i < files.length; i++) {
      try {
        marcar(i, "Leyendo…", "trabajando");
        const f = await procesarUno(files[i], (t) => marcar(i, t, "trabajando"));
        if (!f) { marcar(i, "Cancelada", "nada"); continue; }
        if (f.repetida) { marcar(i, `Repetida: ya está como ${f.repetida}`, "aviso"); continue; }
        const venta = "cliente_nombre" in f;
        // solo entra a la lista en pantalla si es del año que se ve
        if (Number(f.fecha.slice(0, 4)) === est.anio) (venta ? est.ventas : est.facturas).push(f);
        guardadas++;
        ultima = { fecha: f.fecha, seccion: venta ? "ventas" : "compras" };
        const nota = f.extraido?.dudas ? " · revisa: hay dudas" : "";
        marcar(i, `✓ ${venta ? `Venta ${f.numero}` : f.consecutivo} · ${A().corto((venta ? f.cliente_nombre : f.tercero_nombre) || "sin nombre", 28)} · ${A().fmtPesos(f.total)}${nota}`,
          f.extraido?.dudas ? "aviso" : "ok");
      } catch (e) {
        console.error(e);
        marcar(i, e.message || "No se pudo procesar.", "error");
      }
    }
    colaActiva = false;
    $(".cc-head strong", cola).textContent = `Listo: ${guardadas} de ${files.length} guardada${files.length === 1 ? "" : "s"}`;
    const cerrar = $("#cc-cerrar", cola);
    cerrar.classList.remove("hidden");
    cerrar.onclick = () => cola.classList.add("hidden");

    // lleva a la vista del mes de la última factura subida
    if (ultima) {
      const anio = Number(ultima.fecha.slice(0, 4));
      est.mes = Number(ultima.fecha.slice(5, 7)) - 1;
      est.seccion = ultima.seccion;
      if (anio !== est.anio) {
        est.anio = anio;
        $("#conta-anio").textContent = anio;
        $("#conta-excel").textContent = `Descargar Excel ${anio}`;
        await cargarFacturas();
        return;
      }
      est.facturas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.consecutivo.localeCompare(b.consecutivo));
      est.ventas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero));
    }
    est.terceros = await ContaStore.terceros().catch(() => est.terceros);
    pintar();
  }

  /* Un archivo → una factura guardada (o null si se canceló) */
  async function procesarUno(file, avisar) {
    const tipo = tipoArchivo(file);
    if (!tipo) throw new Error("Tipo de archivo no admitido (usa ZIP, XML, PDF o foto).");

    if (est.seccion === "ventas" && tipo !== "xml") {
      throw new Error("Las ventas se suben con el ZIP o el XML que da Siigo. Si no lo tienes, usa «Registrar a mano».");
    }

    let datos, archivo = "", archivoTipo = "", origen = tipo;
    if (tipo === "xml") {
      await cargarLib("JSZip");
      datos = await ContaXML.leer(file);
      // con el NIT de la empresa el XML dice solo si es venta o compra
      const nitEmpresa = String(est.config.empresa_nit || "").replace(/\D/g, "");
      if (nitEmpresa ? datos.proveedor.nit === nitEmpresa : est.seccion === "ventas") {
        return window.ContaVentas.guardarLeida(datos, file, avisar);
      }
      const dup = await ContaStore.duplicado({ cufe: datos.cufe, nit: datos.proveedor.nit, referencia: datos.numero });
      if (dup) return { repetida: dup.consecutivo };
      ({ ruta: archivo, tipo: archivoTipo } = await ContaStore.subirArchivo(file, file.name));
    } else {
      let blob = file, nombre = file.name || "factura.pdf";
      if (tipo === "foto") {
        avisar("Ajusta la foto…");
        blob = await ContaEscaner.abrir(file);
        if (!blob) return null;
        nombre = "factura.jpg";
      }
      avisar("Subiendo…");
      ({ ruta: archivo, tipo: archivoTipo } = await ContaStore.subirArchivo(blob, nombre));
      avisar("Leyendo con IA…");
      try {
        datos = (await ContaStore.leerConIA(archivo)).datos;
      } catch (e) {
        // sin lectura (sin llave, sin saldo, foto ilegible…): queda para llenarla a mano
        datos = { tipo: "factura_papel", numero: "", cufe: "", fecha: "", proveedor: {}, items: [],
          subtotal: 0, iva: 0, otros_impuestos: 0, total: 0, forma_pago: "", cuenta_sugerida: "",
          legible: false, dudas: `Sin lectura automática (${e.message}). Llena los datos mirando el original.` };
      }
      const dup = await ContaStore.duplicado({ cufe: datos.cufe, nit: String(datos.proveedor?.nit || "").replace(/\D/g, ""),
        referencia: datos.numero });
      if (dup) { await ContaStore.borrarArchivo(archivo); return { repetida: dup.consecutivo }; }
    }

    avisar("Guardando…");
    const nit = String(datos.proveedor?.nit || "").replace(/\D/g, "");
    const factura = A().desdeLectura(datos, {
      origen, cuentas: est.cuentas, config: est.config,
      ultimaCuenta: await ContaStore.ultimaCuentaDe(nit),
      original: datos.tipo === "nota_credito" ? await ContaStore.facturaOriginal(nit, datos.afecta) : null,
      archivo, archivoTipo,
    });
    if (tipo === "xml" && est.config.empresa_nit && datos.cliente_nit &&
        datos.cliente_nit !== String(est.config.empresa_nit).replace(/\D/g, "")) {
      factura.extraido.dudas = `La factura está a nombre del NIT ${datos.cliente_nit}, no de la empresa. ${factura.extraido.dudas || ""}`.trim();
    }
    try {
      if (nit) await ContaStore.guardarTercero({ ...datos.proveedor, nit });
      return await ContaStore.guardarFactura(factura);
    } catch (e) {
      await ContaStore.borrarArchivo(archivo);
      throw e;
    }
  }

  function nuevaManual() {
    const f = A().desdeLectura({ tipo: "factura_papel", fecha: A().hoy(), proveedor: {}, items: [], total: 0, iva: 0 },
      { origen: "manual", cuentas: est.cuentas, config: est.config });
    // si el mes que se está viendo no es el actual, arranca en ese mes
    const hoy = A().hoy();
    if (Number(hoy.slice(0, 4)) !== est.anio || Number(hoy.slice(5, 7)) - 1 !== est.mes) {
      f.fecha = `${est.anio}-${String(est.mes + 1).padStart(2, "0")}-01`;
    }
    f.extraido = {};
    f.glosa = "";
    return f;
  }

  /* ============================================================
     EDITOR DE UNA FACTURA
     ============================================================ */
  let ed = null;          // copia de trabajo
  let edOriginal = null;  // factura tal como está guardada (null = nueva)
  let edSucio = false;
  let glosaManual = false;
  let ivaManual = false;    // eligió a mano si el IVA se descuenta o va al costo
  let claseManual = false;

  function crearEditor() {
    if ($("#cf-modal")) return;
    const m = document.createElement("div");
    m.id = "cf-modal";
    m.className = "modal-overlay conta-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "cf-titulo");
    m.innerHTML = `
      <div class="modal cf-modal">
        <header class="cf-head">
          <div><h3 id="cf-titulo">Factura</h3><span class="cf-estado" id="cf-estado"></span></div>
          <button type="button" class="icon-btn" id="cf-x" aria-label="Cerrar">${window.ICONS.close || "×"}</button>
        </header>
        <div class="cf-cuerpo">
          <aside class="cf-original" id="cf-original"></aside>
          <div class="cf-form" id="cf-form"></div>
        </div>
        <footer class="cf-pie">
          <button type="button" class="btn btn-ghost cf-borrar" id="cf-borrar">Eliminar</button>
          <span class="cf-pie-der">
            <button type="button" class="btn btn-ghost" id="cf-cancelar">Cancelar</button>
            <button type="button" class="btn btn-ghost" id="cf-guardar">Guardar</button>
            <button type="button" class="btn btn-primary" id="cf-revisada">Guardar y marcar revisada</button>
          </span>
        </footer>
      </div>`;
    document.body.appendChild(m);
    $("#cf-x").onclick = $("#cf-cancelar").onclick = cerrarEditor;
    $("#cf-guardar").onclick = () => guardarEditor(null);
    $("#cf-revisada").onclick = () => guardarEditor(ed.estado === "revisada" ? "por_revisar" : "revisada");
    $("#cf-borrar").onclick = borrarDesdeEditor;
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarEditor(); });
  }

  async function abrirEditor(f, nueva) {
    crearEditor();
    edOriginal = nueva ? null : f;
    ed = JSON.parse(JSON.stringify(f));
    if (!ed.conceptos.length) ed.conceptos = [{ cuenta: "", detalle: "", valor: 0 }];
    edSucio = !!nueva;
    glosaManual = !!(ed.glosa && ed.glosa !== A().glosaPorDefecto(ed));
    const c0 = ed.conceptos[0].cuenta;
    ivaManual = !nueva && !!c0 && ed.iva_tratamiento !== ContaPUC.tratamientoIva(c0, est.cuentas, est.config);
    claseManual = !nueva && !!c0 && ed.clase !== ContaPUC.claseDe(c0);
    $("#cf-titulo").textContent = nueva ? "Registrar factura a mano" : `Factura ${ed.consecutivo}`;
    $("#cf-borrar").classList.toggle("hidden", !!nueva);
    pintarEstadoEditor();
    pintarFormulario();
    pintarOriginal();
    $("#cf-modal").classList.remove("hidden");
    setTimeout(() => $("#cf-form input, #cf-form select")?.focus(), 50);
  }

  function pintarEstadoEditor() {
    const rev = ed.estado === "revisada";
    const pill = $("#cf-estado");
    pill.textContent = rev ? "Revisada" : "Por revisar";
    pill.className = `cf-estado ${rev ? "ok" : "pend"}`;
    $("#cf-revisada").textContent = rev ? "Guardar y volver a «por revisar»" : "Guardar y marcar revisada";
  }

  async function pintarOriginal() {
    const caja = $("#cf-original");
    if (!ed.archivo) {
      caja.innerHTML = `<div class="cf-sin">${window.ICONS.report}<p>Registrada a mano, sin original.</p></div>`;
      return;
    }
    caja.innerHTML = '<div class="cf-sin"><p>Cargando original…</p></div>';
    let url = "";
    try { url = await ContaStore.urlArchivo(ed.archivo); } catch (_) { /* sin URL */ }
    if (!url) { caja.innerHTML = '<div class="cf-sin"><p>No se pudo abrir el original.</p></div>'; return; }
    const t = ed.archivo_tipo || "";
    const abrir = `<a class="btn btn-ghost btn-sm" href="${esc(url)}" target="_blank" rel="noopener">Abrir original</a>`;
    if (t.startsWith("image/")) {
      caja.innerHTML = `<a href="${esc(url)}" target="_blank" rel="noopener" class="cf-img"><img src="${esc(url)}" alt="Foto de la factura" /></a>${abrir}`;
    } else if (t === "application/pdf") {
      caja.innerHTML = `<iframe src="${esc(url)}" title="PDF de la factura"></iframe>${abrir}`;
    } else {
      caja.innerHTML = `<div class="cf-sin cf-xml">${window.ICONS.report}
        <p><strong>Factura electrónica leída del XML.</strong><br>Los valores son exactos: no pasaron por la IA.</p>
        <a class="btn btn-ghost btn-sm" href="${esc(url)}" download>Descargar ZIP/XML</a></div>`;
    }
  }

  function avisosEditor() {
    const av = [];
    const ex = ed.extraido || {};
    if (ed.origen === "foto" || ed.origen === "pdf") av.push(["info", "Leída con IA: compara cada dato con el original antes de marcarla revisada."]);
    if (ex.dudas) av.push(["alerta", ex.dudas]);
    if (ex.legible === false && ed.origen !== "manual") av.push(["alerta", "La IA dice que no se lee bien. Revisa los valores con cuidado."]);
    if (ex.forma_pago === "credito" && !String(ed.cuenta_pago).startsWith("2")) {
      av.push(["info", "La factura dice «crédito». Si todavía no la pagas, cambia «Pagada con» a proveedores o cuentas por pagar."]);
    }
    if (ed.tipo === "nota_credito") av.push(["info", `Nota crédito${ed.afecta ? ` de la factura ${ed.afecta}` : ""}: escribe los valores en positivo; el portal los resta.`]);
    if (ed.requiere_ds) av.push(["info", "Compra a quien no factura: emite el documento soporte en Siigo con estos datos."]);
    return av.map(([c, t]) => `<p class="cf-aviso ${c}">${esc(t)}</p>`).join("");
  }

  function pintarFormulario() {
    const f = ed;
    const tipos = Object.entries(A().TIPOS).map(([k, v]) => `<option value="${k}" ${f.tipo === k ? "selected" : ""}>${esc(v)}</option>`).join("");
    const monto = (k, label, hint = "") => `
      <label class="field"><span>${label}</span>
        <input type="text" inputmode="decimal" data-monto="${k}" value="${esc(f[k] ? A().fmt.format(f[k]) : "")}" placeholder="0" />
        ${hint ? `<small class="field-hint">${hint}</small>` : ""}</label>`;

    $("#cf-form").innerHTML = `
      <div id="cf-avisos">${avisosEditor()}</div>

      <div class="form-section-title">Documento</div>
      <label class="field"><span>Tipo</span><select data-k="tipo">${tipos}</select></label>
      <div class="form-row">
        <label class="field"><span>Fecha de emisión *</span><input type="date" data-k="fecha" value="${esc(f.fecha)}" /></label>
        <label class="field"><span>Número de la factura${f.tipo === "documento_soporte" ? "" : " *"}</span>
          <input type="text" data-k="referencia" maxlength="60" value="${esc(f.referencia)}" placeholder="Ej: FE-1234" /></label>
      </div>
      ${f.cufe ? `<label class="field"><span>CUFE</span><input type="text" data-k="cufe" value="${esc(f.cufe)}" readonly class="cf-cufe" /></label>` : ""}

      <div class="form-section-title">Proveedor</div>
      <div class="form-row">
        <label class="field"><span>NIT o cédula *</span>
          <input type="text" inputmode="numeric" data-k="tercero_nit" maxlength="15" value="${esc(f.tercero_nit)}" placeholder="Sin dígito de verificación" /></label>
        <label class="field"><span>Nombre *</span>
          <input type="text" data-k="tercero_nombre" maxlength="160" value="${esc(f.tercero_nombre)}" list="cf-terceros" /></label>
      </div>
      <datalist id="cf-terceros">${est.terceros.map((t) => `<option value="${esc(t.nombre)}">${esc(t.nit)}</option>`).join("")}</datalist>

      <div class="form-section-title">Valores</div>
      <div class="form-row">
        ${monto("subtotal", "Subtotal (antes de impuestos)")}
        ${monto("iva", "IVA")}
      </div>
      <div class="form-row">
        ${monto("otros_impuestos", "Otros impuestos (INC, bolsas)", "No se descuentan: van al gasto.")}
        ${monto("total", "Total de la factura *")}
      </div>

      <div class="form-section-title">Contabilización</div>
      ${f.tipo === "nota_credito" ? `<label class="field"><span>Factura que corrige</span>
        <input type="text" data-k="afecta" maxlength="60" value="${esc(f.afecta)}" placeholder="Ej: FE-1234" /></label>` : ""}
      <div class="form-row">
        <label class="field"><span>El IVA de esta compra</span><select data-k="iva_tratamiento">
          <option value="descontable" ${f.iva_tratamiento === "costo" ? "" : "selected"}>Se descuenta en la declaración</option>
          <option value="costo" ${f.iva_tratamiento === "costo" ? "selected" : ""}>Se suma al costo o gasto</option></select>
          <small class="field-hint">${est.config.iva_base === "total" ? "Con IVA sobre el total, se descuenta." : "Con IVA sobre la utilidad, el de los costos de obra no se descuenta."}</small></label>
        <label class="field"><span>Se compró</span><select data-k="clase">
          <option value="bien" ${f.clase === "servicio" ? "" : "selected"}>Un bien (materiales, cosas)</option>
          <option value="servicio" ${f.clase === "servicio" ? "selected" : ""}>Un servicio</option></select>
          <small class="field-hint">Decide la casilla del formulario 300.</small></label>
      </div>
      <div class="cf-conceptos" id="cf-conceptos"></div>
      <button type="button" class="btn btn-ghost btn-sm" id="cf-add-concepto">+ Dividir en otra cuenta</button>
      <div class="form-row cf-mt">
        <label class="field"><span>Pagada con *</span><select data-k="cuenta_pago">${opcionesCuenta(["pago"], f.cuenta_pago)}</select>
          <small class="field-hint">Bancos o caja si ya se pagó; proveedores o cuentas por pagar si se debe.</small></label>
        <label class="field"><span>Cuenta del IVA</span><select data-k="cuenta_iva">${opcionesCuenta(["iva"], f.cuenta_iva)}</select></label>
      </div>
      <label class="field"><span>Detalle</span><input type="text" data-k="detalle" maxlength="200" value="${esc(f.detalle)}" placeholder="Qué se compró" /></label>
      <label class="field"><span>Glosa</span><input type="text" data-k="glosa" maxlength="250" value="${esc(f.glosa)}" />
        <small class="field-hint">La explicación del registro. Se arma sola; puedes cambiarla.</small></label>
      <label class="check-row"><input type="checkbox" data-k="requiere_ds" ${f.requiere_ds ? "checked" : ""} />
        <span>Requiere documento soporte (el vendedor no factura)</span></label>

      <div class="form-section-title">Asiento</div>
      <div id="cf-asiento"></div>
      <ul class="cf-problemas" id="cf-problemas"></ul>`;

    pintarConceptos();
    pintarAsiento();

    const form = $("#cf-form");
    $$("[data-k]", form).forEach((el) => {
      const ev = el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(ev, () => {
        const k = el.dataset.k;
        ed[k] = el.type === "checkbox" ? el.checked : el.value;
        if (k === "tercero_nit") ed[k] = el.value.replace(/\D/g, "");
        if (k === "glosa") glosaManual = !!el.value.trim();
        if (k === "clase") claseManual = true;
        if (k === "iva_tratamiento") { ivaManual = true; sincronizarConcepto(); pintarConceptos(); }
        if (k === "tipo") {
          ed.requiere_ds = ed.tipo === "documento_soporte";
          pintarFormulario();   // la nota crédito muestra un campo más
          edSucio = true;
          return cambio();
        }
        if (k === "tercero_nombre") {
          const t = est.terceros.find((x) => x.nombre === el.value);
          if (t && !ed.tercero_nit) { ed.tercero_nit = t.nit; $('[data-k="tercero_nit"]', form).value = t.nit; }
        }
        cambio();
      });
    });
    // al terminar de escribir el NIT, completa el nombre si ya se conoce
    $('[data-k="tercero_nit"]', form).addEventListener("change", async () => {
      const t = est.terceros.find((x) => x.nit === ed.tercero_nit);
      if (t && !ed.tercero_nombre) { ed.tercero_nombre = t.nombre; $('[data-k="tercero_nombre"]', form).value = t.nombre; }
      const c0 = ed.conceptos[0];
      if (c0 && !c0.cuenta) {
        const ultima = await ContaStore.ultimaCuentaDe(ed.tercero_nit);
        if (ultima) { c0.cuenta = ultima; seguirCuenta(); pintarConceptos(); }
      }
      cambio();
    });
    $$("[data-monto]", form).forEach((el) => {
      el.addEventListener("input", () => {
        ed[el.dataset.monto] = A().parseMonto(el.value);
        sincronizarConcepto();
        cambio();
      });
      el.addEventListener("blur", () => { el.value = ed[el.dataset.monto] ? A().fmt.format(ed[el.dataset.monto]) : ""; });
    });
    $("#cf-add-concepto").onclick = () => {
      ed.conceptos.push({ cuenta: "", detalle: "", valor: 0 });
      pintarConceptos();
      cambio();
    };
  }

  /* Al elegir la cuenta, el IVA y la clase la siguen (si no se
     cambiaron a mano) */
  function seguirCuenta() {
    const cuenta = ed.conceptos[0]?.cuenta;
    if (!cuenta) return;
    if (!ivaManual) ed.iva_tratamiento = ContaPUC.tratamientoIva(cuenta, est.cuentas, est.config);
    if (!claseManual) ed.clase = ContaPUC.claseDe(cuenta);
    for (const k of ["iva_tratamiento", "clase"]) {
      const el = $(`#cf-form [data-k="${k}"]`);
      if (el) el.value = ed[k];
    }
    sincronizarConcepto();
  }

  /* Con un solo concepto, su valor sigue al total: total − IVA descontable */
  function sincronizarConcepto() {
    if (ed.conceptos.length === 1) {
      ed.conceptos[0].valor = A().pesos(A().cent(ed.total) - A().cent(A().ivaDescontable(ed)));
      const inp = $('#cf-conceptos [data-c="valor"]');
      if (inp && document.activeElement !== inp) inp.value = ed.conceptos[0].valor ? A().fmt.format(ed.conceptos[0].valor) : "";
    }
  }

  function pintarConceptos() {
    const caja = $("#cf-conceptos");
    const varios = ed.conceptos.length > 1;
    caja.innerHTML = ed.conceptos.map((c, i) => `
      <div class="cf-concepto" data-i="${i}">
        <label class="field"><span>${varios ? `Cuenta ${i + 1}` : "Cuenta del gasto o costo"} *</span>
          <select data-c="cuenta">${opcionesCuenta(["gasto", "costo"], c.cuenta)}</select></label>
        ${varios ? `<label class="field"><span>Detalle</span><input type="text" data-c="detalle" maxlength="200" value="${esc(c.detalle)}" placeholder="Opcional" /></label>` : ""}
        <label class="field cf-valor"><span>Valor${varios ? "" : A().ivaDescontable(ed) ? " (total − IVA)" : " (total)"}</span>
          <input type="text" inputmode="decimal" data-c="valor" value="${esc(c.valor ? A().fmt.format(c.valor) : "")}" ${varios ? "" : "readonly"} /></label>
        ${varios ? `<button type="button" class="icon-btn danger" data-quitar aria-label="Quitar este concepto">${window.ICONS.trash}</button>` : ""}
      </div>`).join("");
    $$(".cf-concepto", caja).forEach((fila) => {
      const i = Number(fila.dataset.i);
      $('[data-c="cuenta"]', fila).addEventListener("change", (e) => {
        ed.conceptos[i].cuenta = e.target.value;
        if (i === 0) seguirCuenta();
        cambio();
      });
      const det = $('[data-c="detalle"]', fila);
      if (det) det.addEventListener("input", (e) => { ed.conceptos[i].detalle = e.target.value; cambio(); });
      const val = $('[data-c="valor"]', fila);
      val.addEventListener("input", (e) => { ed.conceptos[i].valor = A().parseMonto(e.target.value); cambio(); });
      val.addEventListener("blur", (e) => { e.target.value = ed.conceptos[i].valor ? A().fmt.format(ed.conceptos[i].valor) : ""; });
      const q = $("[data-quitar]", fila);
      if (q) q.addEventListener("click", () => {
        ed.conceptos.splice(i, 1);
        sincronizarConcepto();
        pintarConceptos();
        cambio();
      });
    });
  }

  function cambio() {
    edSucio = true;
    if (!glosaManual) {
      ed.glosa = A().glosaPorDefecto(ed);
      const g = $('#cf-form [data-k="glosa"]');
      if (g && document.activeElement !== g) g.value = ed.glosa;
    }
    pintarAsiento();
    $("#cf-avisos").innerHTML = avisosEditor();
  }

  function pintarAsiento() {
    const ls = A().lineas(ed, nombreDe);
    const s = A().sumas(ls);
    $("#cf-asiento").innerHTML = ls.length ? `
      <div class="conta-tabla-wrap"><table class="conta-tabla cf-asiento">
        <thead><tr><th>Cuenta</th><th>Detalle</th><th class="num">Débito</th><th class="num">Crédito</th></tr></thead>
        <tbody>${ls.map((l) => `<tr><td><b>${esc(l.cuenta || "¿?")}</b><br><small>${esc(l.nombre)}</small></td><td>${esc(l.detalle)}</td>
          <td class="num">${l.debito ? A().fmtPesos(l.debito) : ""}</td><td class="num">${l.credito ? A().fmtPesos(l.credito) : ""}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td colspan="2" class="${s.cuadra ? "ok" : "mal"}">${s.cuadra ? "✓ Sumas iguales" : `No cuadra: diferencia ${A().fmtPesos(s.diferencia)}`}</td>
          <td class="num">${A().fmtPesos(s.debe)}</td><td class="num">${A().fmtPesos(s.haber)}</td></tr></tfoot>
      </table></div>` : '<p class="field-hint">Escribe el total para ver el asiento.</p>';
    const p = A().problemas(ed, est.porCodigo);
    $("#cf-problemas").innerHTML = p.map((t) => `<li>${esc(t)}</li>`).join("");
  }

  async function cerrarEditor() {
    if (edSucio && !(await ui().showConfirm("Descartar cambios", "Los cambios de esta factura no se han guardado.", "Descartar"))) return;
    $("#cf-modal").classList.add("hidden");
    ed = edOriginal = null;
    edSucio = false;
  }

  async function guardarEditor(nuevoEstado) {
    const f = { ...ed };
    if (nuevoEstado) f.estado = nuevoEstado;
    if (!A().fechaValida(f.fecha)) { ui().toast("Escribe una fecha de emisión válida.", "error"); return; }
    if (f.estado === "revisada") {
      const p = A().problemas(f, est.porCodigo);
      if (p.length) {
        ui().toast("Falta completar: " + p[0], "error");
        $("#cf-problemas").scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    f.conceptos = f.conceptos.filter((c) => c.cuenta || A().cent(c.valor));
    const botones = $$(".cf-pie .btn");
    botones.forEach((b) => { b.disabled = true; });
    try {
      const dup = await ContaStore.duplicado({ cufe: f.cufe, nit: f.tercero_nit, referencia: f.referencia, excluirId: f.id || null });
      if (dup) throw new Error(`Esa factura ya está registrada como ${dup.consecutivo}.`);
      if (f.tercero_nit) {
        const t = await ContaStore.guardarTercero({ nit: f.tercero_nit, nombre: f.tercero_nombre,
          dv: f.extraido?.proveedor?.dv, tipo_doc: f.extraido?.proveedor?.tipo_doc,
          direccion: f.extraido?.proveedor?.direccion, ciudad: f.extraido?.proveedor?.ciudad,
          telefono: f.extraido?.proveedor?.telefono, correo: f.extraido?.proveedor?.correo });
        if (t && !est.terceros.some((x) => x.nit === t.nit)) est.terceros.push(t);
      }
      const guardada = await ContaStore.guardarFactura(f);
      const i = est.facturas.findIndex((x) => x.id === guardada.id);
      const delAnio = Number(guardada.fecha.slice(0, 4)) === est.anio;
      if (i === -1 && delAnio) est.facturas.push(guardada);
      else if (i !== -1 && delAnio) est.facturas[i] = guardada;
      else if (i !== -1) est.facturas.splice(i, 1);
      est.facturas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.consecutivo.localeCompare(b.consecutivo));
      edSucio = false;
      $("#cf-modal").classList.add("hidden");
      if (delAnio) est.mes = Number(guardada.fecha.slice(5, 7)) - 1;
      pintar();
      ui().toast(guardada.estado === "revisada" ? `${guardada.consecutivo} revisada.` : `${guardada.consecutivo} guardada.`);
    } catch (e) {
      ui().toast(e.message || "No se pudo guardar.", "error");
    } finally {
      botones.forEach((b) => { b.disabled = false; });
    }
  }

  async function borrarDesdeEditor() {
    if (!edOriginal) return;
    const ok = await ui().showConfirm("Eliminar factura",
      `Se eliminará ${edOriginal.consecutivo} (${edOriginal.tercero_nombre || "sin proveedor"}) y su original. No se puede deshacer.`);
    if (!ok) return;
    try {
      await ContaStore.borrarFactura(edOriginal);
      est.facturas = est.facturas.filter((x) => x.id !== edOriginal.id);
      edSucio = false;
      $("#cf-modal").classList.add("hidden");
      pintar();
      ui().toast("Factura eliminada.");
    } catch (e) { ui().toast(e.message || "No se pudo eliminar.", "error"); }
  }

  /* ============================================================
     EXCEL ANUAL (solo al hacer clic)
     ============================================================ */
  async function descargarExcel() {
    const b = $("#conta-excel");
    if (!est.facturas.length && !est.ventas.length) { ui().toast(`No hay facturas en ${est.anio}.`, "error"); return; }
    b.disabled = true;
    const texto = b.textContent;
    b.textContent = "Armando Excel…";
    try {
      await cargarLib("ExcelJS");
      const terceros = await ContaStore.terceros();
      const r = await ContaExcel.descargar({
        anio: est.anio, facturas: est.facturas, ventas: est.ventas, mensual: est.mensual,
        cuentas: est.cuentas, terceros, config: est.config,
      });
      const pend = est.facturas.filter((f) => f.estado !== "revisada").length;
      const vPend = est.ventas.filter((v) => v.estado !== "revisada").length;
      const partes = ["Excel descargado."];
      if (vPend) partes.push(`${vPend} venta${vPend === 1 ? "" : "s"} por revisar: no cuenta${vPend === 1 ? "" : "n"} en IVA ni resultados.`);
      if (pend) partes.push(`${pend} factura${pend === 1 ? " sigue" : "s siguen"} por revisar y no pasa${pend === 1 ? "" : "n"} a Siigo.`);
      if (r.tercerosNuevos) partes.push(`${r.tercerosNuevos} proveedor${r.tercerosNuevos === 1 ? "" : "es"} nuevo${r.tercerosNuevos === 1 ? "" : "s"} para crear en Siigo.`);
      partes.push(...r.avisos.slice(0, 2));
      ui().toast(partes.join(" "), r.avisos.length ? "error" : undefined);
    } catch (e) {
      console.error(e);
      ui().toast(e.message || "No se pudo armar el Excel.", "error");
    } finally {
      b.disabled = false;
      b.textContent = texto;
    }
  }

  /* ============================================================
     AJUSTES: general · plan de cuentas · proveedores
     ============================================================ */
  let ajPestana = "general";

  function crearAjustes() {
    if ($("#ca-modal")) return;
    const m = document.createElement("div");
    m.id = "ca-modal";
    m.className = "modal-overlay conta-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "ca-titulo");
    m.innerHTML = `
      <div class="modal ca-modal">
        <header class="cf-head">
          <h3 id="ca-titulo">Ajustes de contabilidad</h3>
          <button type="button" class="icon-btn" id="ca-x" aria-label="Cerrar">${window.ICONS.close || "×"}</button>
        </header>
        <div class="nf-tabs ca-tabs" role="tablist">
          <button type="button" class="nf-tab" data-aj="general" role="tab">General</button>
          <button type="button" class="nf-tab" data-aj="cuentas" role="tab">Plan de cuentas</button>
          <button type="button" class="nf-tab" data-aj="terceros" role="tab">Proveedores</button>
        </div>
        <div class="ca-cuerpo" id="ca-cuerpo"></div>
      </div>`;
    document.body.appendChild(m);
    $("#ca-x").onclick = cerrarAjustes;
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarAjustes(); });
    $$("[data-aj]", m).forEach((b) => b.addEventListener("click", () => { ajPestana = b.dataset.aj; pintarAjustes(); }));
  }

  function abrirAjustes() {
    crearAjustes();
    $("#ca-modal").classList.remove("hidden");
    pintarAjustes();
  }

  function cerrarAjustes() {
    $("#ca-modal").classList.add("hidden");
    if (est.montado) pintar();
  }

  function pintarAjustes() {
    $$("#ca-modal [data-aj]").forEach((b) => {
      b.classList.toggle("on", b.dataset.aj === ajPestana);
      b.setAttribute("aria-selected", b.dataset.aj === ajPestana ? "true" : "false");
    });
    if (ajPestana === "cuentas") return pintarAjCuentas();
    if (ajPestana === "terceros") return pintarAjTerceros();
    pintarAjGeneral();
  }

  function leerAjGeneral() {
    const valores = {};
    $$("#ca-cuerpo [data-cfg]").forEach((el) => {
      valores[el.dataset.cfg] = /nit|codigo/.test(el.dataset.cfg) ? el.value.replace(/\D/g, "") : el.value.trim();
    });
    return valores;
  }

  function pintarAjGeneral(borrador = null) {
    const c = borrador || est.config;
    const sel = (k, usos) => `<select data-cfg="${k}">${opcionesCuenta(usos, c[k])}</select>`;
    const pyme = c.siigo_formato === "pyme";
    $("#ca-cuerpo").innerHTML = `
      <div class="form-section-title">Siigo</div>
      <p class="field-hint">Pregúntale a tu contador qué Siigo usa y con qué comprobante registra las compras. Esto llena las hojas «Siigo» del Excel.</p>
      <label class="field"><span>Versión de Siigo</span>
        <select data-cfg="siigo_formato" id="ca-formato">
          <option value="nube" ${pyme ? "" : "selected"}>Siigo Nube / Contador Nube (en el navegador)</option>
          <option value="pyme" ${pyme ? "selected" : ""}>Siigo Pyme / Siigo Contador (instalado en Windows)</option>
        </select></label>
      <div class="form-row">
        <label class="field"><span>${pyme ? "Tipo de comprobante (letra)" : "Comprobante (código numérico)"}</span>
          <input type="text" data-cfg="comprobante_tipo" maxlength="4" value="${esc(c.comprobante_tipo)}" placeholder="${pyme ? "Ej: P" : "Ej: 9"}" />
          <small class="field-hint">Vacío hasta que el contador lo confirme. Ponlo antes de la primera importación.</small></label>
        ${pyme
          ? `<label class="field"><span>Código del comprobante</span><input type="text" inputmode="numeric" data-cfg="comprobante_codigo" maxlength="4" value="${esc(c.comprobante_codigo)}" placeholder="Ej: 1" /></label>`
          : `<label class="field"><span>Código del impuesto IVA (opcional)</span><input type="text" data-cfg="siigo_impuesto_iva" maxlength="10" value="${esc(c.siigo_impuesto_iva)}" />
              <small class="field-hint">Solo si Siigo lo pide en la cuenta del IVA.</small></label>`}
      </div>
      <div class="form-section-title">Empresa</div>
      <div class="form-row">
        <label class="field"><span>NIT de la empresa</span><input type="text" inputmode="numeric" data-cfg="empresa_nit" maxlength="15" value="${esc(c.empresa_nit)}" placeholder="Sin dígito de verificación" />
          <small class="field-hint">Separa solo las ventas de las compras al subirlas, y avisa si llega una a nombre de otro NIT.</small></label>
        <label class="field"><span>Nombre</span><input type="text" data-cfg="empresa_nombre" maxlength="120" value="${esc(c.empresa_nombre)}" /></label>
      </div>
      <div class="form-section-title">IVA</div>
      <label class="field"><span>Las ventas cobran IVA sobre…</span>
        <select data-cfg="iva_base">
          <option value="utilidad" ${c.iva_base === "total" ? "" : "selected"}>La utilidad (contrato con AIU)</option>
          <option value="total" ${c.iva_base === "total" ? "selected" : ""}>Todo el valor del trabajo</option>
        </select>
        <small class="field-hint">Sobre la utilidad: el IVA de los materiales y costos de obra se suma al costo. Sobre el total: todo el IVA de las compras se descuenta. Cambiarlo solo afecta las facturas nuevas.</small></label>
      <div class="form-section-title">Cuentas por defecto</div>
      <div class="form-row">
        <label class="field"><span>Pagada de contado</span>${sel("cuenta_contado", ["pago"])}</label>
        <label class="field"><span>A crédito (por pagar)</span>${sel("cuenta_credito", ["pago"])}</label>
      </div>
      <div class="form-row">
        <label class="field"><span>IVA descontable</span>${sel("cuenta_iva", ["iva"])}</label>
        <label class="field"><span>Gasto si no se reconoce</span>${sel("cuenta_defecto", ["gasto", "costo"])}</label>
      </div>
      <div class="modal-actions"><button type="button" class="btn btn-primary" id="ca-guardar">Guardar ajustes</button></div>`;
    // cambiar de versión cambia los campos; lo escrito se conserva
    $("#ca-formato").addEventListener("change", () => pintarAjGeneral({ ...c, ...leerAjGeneral() }));
    $("#ca-guardar").onclick = async (e) => {
      const valores = leerAjGeneral();
      e.target.disabled = true;
      try {
        await ContaStore.guardarConfig(valores);
        est.config = { ...est.config, ...valores };
        ui().toast("Ajustes guardados.");
      } catch (ex) { ui().toast(ex.message || "No se pudieron guardar.", "error"); }
      finally { e.target.disabled = false; }
    };
  }

  function pintarAjCuentas() {
    const q = est.busqueda.trim().toLowerCase();
    const lista = est.cuentas.filter((c) => !q || c.codigo.startsWith(q) || c.nombre.toLowerCase().includes(q));
    $("#ca-cuerpo").innerHTML = `
      <p class="field-hint">Lista base del PUC: confírmala con tu contador. Los códigos deben ser los mismos de Siigo para que la importación funcione; lo más seguro es importar el plan que exporta Siigo.</p>
      <div class="toolbar">
        <input type="search" class="search-input" id="ca-buscar" placeholder="Buscar código o nombre…" value="${esc(est.busqueda)}" />
        <button type="button" class="btn btn-primary btn-sm" id="ca-nueva">+ Nueva cuenta</button>
        <button type="button" class="btn btn-ghost btn-sm" id="ca-importar">Importar plan de Siigo</button>
        <button type="button" class="btn btn-ghost btn-sm" id="ca-base">Volver a la lista base</button>
      </div>
      <div class="ca-cuentas">${lista.slice(0, 400).map((c) => `
        <div class="ca-cuenta ${c.activa === false ? "inactiva" : ""}" data-codigo="${esc(c.codigo)}">
          <b>${esc(c.codigo)}</b><span>${esc(c.nombre)}</span><em>${esc(USOS[c.uso] || c.uso)}</em>
          <button type="button" class="btn btn-ghost btn-sm" data-editar>Editar</button>
        </div>`).join("") || '<div class="empty-state">Sin cuentas.</div>'}
        ${lista.length > 400 ? `<p class="field-hint">Mostrando 400 de ${lista.length}. Usa la búsqueda.</p>` : ""}
      </div>`;
    const buscar = $("#ca-buscar");
    buscar.addEventListener("input", () => {
      est.busqueda = buscar.value;
      const pos = buscar.selectionStart;
      pintarAjCuentas();
      const b = $("#ca-buscar");
      b.focus();
      b.setSelectionRange(pos, pos);
    });
    $("#ca-nueva").onclick = () => editarCuenta(null);
    $$("[data-editar]", $("#ca-cuerpo")).forEach((b) => b.addEventListener("click", () =>
      editarCuenta(est.porCodigo.get(b.closest(".ca-cuenta").dataset.codigo))));
    $("#ca-base").onclick = async () => {
      const ok = await ui().showConfirm("Volver a la lista base",
        "Se reemplaza todo el plan de cuentas por la lista base del portal. Las facturas no cambian.", "Reemplazar");
      if (!ok) return;
      await reemplazarPlan(ContaPUC.BASE);
    };
    $("#ca-importar").onclick = importarPlan;
  }

  async function reemplazarPlan(lista) {
    try {
      const n = await ContaStore.reemplazarCuentas(lista);
      prepararCuentas(await ContaStore.cuentas());
      ui().toast(`Plan de cuentas listo: ${n} cuentas.`);
      pintarAjCuentas();
    } catch (e) { ui().toast(e.message || "No se pudo cambiar el plan.", "error"); }
  }

  function editarCuenta(c) {
    const nueva = !c;
    c = c || { codigo: "", nombre: "", uso: "gasto", claves: "", activa: true };
    $("#ca-cuerpo").innerHTML = `
      <div class="form-section-title">${nueva ? "Nueva cuenta" : `Cuenta ${esc(c.codigo)}`}</div>
      <div class="form-row">
        <label class="field"><span>Código *</span><input type="text" inputmode="numeric" id="cc-codigo" maxlength="12" value="${esc(c.codigo)}" /></label>
        <label class="field"><span>Uso</span><select id="cc-uso">${Object.entries(USOS).map(([k, v]) =>
          `<option value="${k}" ${c.uso === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      </div>
      <label class="field"><span>Nombre *</span><input type="text" id="cc-nombre" maxlength="160" value="${esc(c.nombre)}" /></label>
      <label class="field"><span>Palabras clave</span><input type="text" id="cc-claves" value="${esc(c.claves)}" placeholder="manto, imprimante, sellador" />
        <small class="field-hint">Si la factura dice alguna de estas palabras, se sugiere esta cuenta.</small></label>
      <label class="check-row"><input type="checkbox" id="cc-activa" ${c.activa !== false ? "checked" : ""} /><span>Activa (sale en las listas)</span></label>
      <div class="modal-actions">
        ${nueva ? "" : '<button type="button" class="btn btn-danger" id="cc-borrar">Borrar</button>'}
        <button type="button" class="btn btn-ghost" id="cc-volver">Volver</button>
        <button type="button" class="btn btn-primary" id="cc-ok">Guardar cuenta</button>
      </div>`;
    $("#cc-volver").onclick = pintarAjCuentas;
    $("#cc-ok").onclick = async () => {
      try {
        await ContaStore.guardarCuenta({
          codigo: $("#cc-codigo").value, nombre: $("#cc-nombre").value, uso: $("#cc-uso").value,
          claves: $("#cc-claves").value, activa: $("#cc-activa").checked,
        }, nueva ? null : c.codigo);
        prepararCuentas(await ContaStore.cuentas());
        ui().toast("Cuenta guardada.");
        pintarAjCuentas();
      } catch (e) { ui().toast(e.message || "No se pudo guardar.", "error"); }
    };
    const borrar = $("#cc-borrar");
    if (borrar) borrar.onclick = async () => {
      const ok = await ui().showConfirm("Borrar cuenta", `Se borra ${c.codigo} ${c.nombre} del plan. Las facturas que la usan quedarán marcadas para corregir.`);
      if (!ok) return;
      try {
        await ContaStore.borrarCuenta(c.codigo);
        prepararCuentas(await ContaStore.cuentas());
        pintarAjCuentas();
      } catch (e) { ui().toast(e.message || "No se pudo borrar.", "error"); }
    };
  }

  /* Plan exportado de Siigo (Excel o CSV): busca las columnas de
     código y nombre; el uso sale del código (5 gasto, 6-7 costo…). */
  function usoPorCodigo(c) {
    if (/^2408/.test(c)) return "iva";
    if (/^(1105|1110|1120|2205|2335|2380)/.test(c)) return "pago";
    if (/^5/.test(c)) return "gasto";
    if (/^[67]/.test(c)) return "costo";
    return "otro";
  }

  function filasAPlan(filas) {
    let ci = 0, ni = 1, desde = 0;
    for (let r = 0; r < Math.min(filas.length, 15); r++) {
      const fila = filas[r].map((v) => String(v ?? "").toLowerCase());
      const c = fila.findIndex((v) => /c[oó]digo|^cuenta$|cuenta contable/.test(v));
      const n = fila.findIndex((v, i) => i !== c && /nombre|descripci/.test(v));
      if (c !== -1 && n !== -1) { ci = c; ni = n; desde = r + 1; break; }
    }
    const base = new Map(ContaPUC.BASE.map((x) => [x.codigo, x]));
    const out = [];
    for (const fila of filas.slice(desde)) {
      const codigo = String(fila[ci] ?? "").replace(/\D/g, "");
      const nombre = String(fila[ni] ?? "").trim();
      if (!codigo || !nombre) continue;
      // conserva las palabras clave de la lista base si el código coincide
      out.push({ codigo, nombre, uso: usoPorCodigo(codigo), claves: base.get(codigo)?.claves || "" });
    }
    return out;
  }

  function parsearCSV(txt) {
    const lineas = txt.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
    const sep = (lineas[0] || "").split(";").length > (lineas[0] || "").split(",").length ? ";" : ",";
    return lineas.map((l) => {
      const out = []; let cur = "", q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (ch === sep && !q) { out.push(cur); cur = ""; }
        else cur += ch;
      }
      out.push(cur);
      return out;
    });
  }

  function importarPlan() {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".xlsx,.csv";
    inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        let filas;
        if (file.name.toLowerCase().endsWith(".csv")) {
          filas = parsearCSV(await file.text());
        } else {
          const ExcelJS = await cargarLib("ExcelJS");
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(await file.arrayBuffer());
          const hoja = wb.worksheets[0];
          filas = [];
          hoja.eachRow({ includeEmpty: false }, (row) => {
            filas.push(row.values.slice(1).map((v) => (v && typeof v === "object" ? (v.result ?? v.text ?? "") : v)));
          });
        }
        const plan = filasAPlan(filas);
        if (plan.length < 5) throw new Error("No se encontraron cuentas en ese archivo (columnas de código y nombre).");
        const ok = await ui().showConfirm("Importar plan de cuentas",
          `Se encontraron ${plan.length} cuentas. Reemplazan TODO el plan actual. Revisa después las cuentas por defecto en «General».`, "Importar");
        if (ok) await reemplazarPlan(plan);
      } catch (e) { ui().toast(e.message || "No se pudo leer el archivo.", "error"); }
    };
    inp.click();
  }

  function pintarAjTerceros() {
    const lista = est.terceros;
    const nuevos = lista.filter((t) => !t.en_siigo).length;
    $("#ca-cuerpo").innerHTML = `
      <p class="field-hint">Los proveedores sin marcar salen en la hoja «Terceros nuevos» del Excel. Márcalos cuando ya estén creados en Siigo.</p>
      <div class="toolbar">
        <span class="ca-nuevos">${nuevos} sin crear en Siigo</span>
        <button type="button" class="btn btn-ghost btn-sm" id="ca-todos" ${nuevos ? "" : "disabled"}>Marcar todos como creados</button>
      </div>
      <div class="ca-cuentas">${lista.map((t) => `
        <label class="ca-cuenta ca-tercero">
          <input type="checkbox" data-nit="${esc(t.nit)}" ${t.en_siigo ? "checked" : ""} />
          <b>${esc(t.nit)}${t.dv ? `-${esc(t.dv)}` : ""}</b><span>${esc(t.nombre)}</span><em>${t.en_siigo ? "En Siigo" : "Nuevo"}</em>
        </label>`).join("") || '<div class="empty-state">Todavía no hay proveedores.</div>'}</div>`;
    $$("#ca-cuerpo [data-nit]").forEach((cb) => cb.addEventListener("change", async () => {
      try {
        await ContaStore.marcarEnSiigo([cb.dataset.nit], cb.checked);
        const t = est.terceros.find((x) => x.nit === cb.dataset.nit);
        if (t) t.en_siigo = cb.checked;
        pintarAjTerceros();
      } catch (e) { ui().toast(e.message, "error"); cb.checked = !cb.checked; }
    }));
    const todos = $("#ca-todos");
    todos.onclick = async () => {
      const nits = est.terceros.filter((t) => !t.en_siigo).map((t) => t.nit);
      try {
        await ContaStore.marcarEnSiigo(nits, true);
        est.terceros.forEach((t) => { t.en_siigo = true; });
        pintarAjTerceros();
      } catch (e) { ui().toast(e.message, "error"); }
    };
  }

  /* lo que comparten conta-ventas.js y conta-informes.js */
  window.ContaBase = { $, $$, esc, ui, est, MESES, MES_CORTO, fechaCorta, pintar };
  window.Conta = { mostrar, cargarLib };
})();
