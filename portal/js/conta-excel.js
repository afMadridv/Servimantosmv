/* ============================================================
   Contabilidad · Excel anual (ExcelJS, se arma en el navegador)

   Hojas: Resumen · Resultados · IVA (formulario 300) · Ventas · Ene…Dic (libro de compras y gastos con sumas
   iguales) · Por revisar · Documento soporte · Siigo <mes> (solo
   facturas revisadas, en el formato de importación de Siigo) ·
   Terceros nuevos · Instrucciones Siigo.
   Las ventas NO van en las hojas de Siigo: allá se emitieron.

   Formato de importación (portal de clientes de Siigo, dic-2026):
   · Siigo Nube / Contador Nube: encabezado en la fila 1, datos desde
     la 2, columnas A…AA, máximo 500 filas por archivo, sin filas
     vacías ni fórmulas, débito y crédito en columnas separadas.
   · Siigo Pyme / Contador (Windows): las columnas dependen del modelo
     que genera cada instalación; se entregan con su nombre para
     copiarlas al modelo propio.
   ============================================================ */
(function () {
  const A = () => window.ContaAsiento;
  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto",
    "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const MES_CORTO = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

  const COLOR = {
    navy: "FF0C2440", naranja: "FFFF6A1A", blanco: "FFFFFFFF", gris: "FFF4F6F9", linea: "FFD9DEE7",
    pend: "FFFFF1E6", ok: "FF1E8E5A", mal: "FFC0392B", rojoSuave: "FFFDECEA", azulSuave: "FFEAF2FB",
  };
  const MONEDA = "#,##0.00;[Red]-#,##0.00";
  const FECHA = "dd/mm/yyyy";
  const MAX_SIIGO = 500;

  const fechaExcel = (iso) => {
    const [y, m, d] = String(iso).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const letra = (n) => {
    let s = "";
    for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  };
  const relleno = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const borde = { bottom: { style: "thin", color: { argb: COLOR.linea } } };

  /* CC-2026-12-007 → 2612007 (número del comprobante en Siigo: único
     por factura, se repite en todas sus líneas y no cambia al volver
     a descargar). */
  function numeroSiigo(consecutivo) {
    const m = String(consecutivo || "").match(/^CC-(\d{4})-(\d{2})-(\d+)$/);
    return m ? Number(m[1].slice(2) + m[2] + m[3].padStart(3, "0")) : "";
  }

  /* «FE-1234» → { prefijo: "FE", numero: 1234 } */
  function partirReferencia(ref) {
    const s = String(ref || "").trim();
    const m = s.match(/^(.*?)(\d+)$/);
    if (!m) return { prefijo: s.replace(/[^A-Za-z0-9]/g, "").toUpperCase(), numero: "" };
    const n = m[2].replace(/^0+(?=\d)/, "");
    return { prefijo: m[1].replace(/[^A-Za-z0-9]/g, "").toUpperCase(), numero: n.length <= 15 ? Number(n) : n };
  }

  function encabezado(ws, fila, titulos, anchos) {
    const r = ws.getRow(fila);
    titulos.forEach((t, i) => {
      const c = r.getCell(i + 1);
      c.value = t;
      c.font = { bold: true, color: { argb: COLOR.blanco } };
      c.fill = relleno(COLOR.navy);
      c.alignment = { vertical: "middle", wrapText: true };
      if (anchos) ws.getColumn(i + 1).width = anchos[i];
    });
    r.height = 30;
  }

  function titulo(ws, texto, sub, columnas) {
    ws.mergeCells(1, 1, 1, columnas);
    const t = ws.getCell(1, 1);
    t.value = texto;
    t.font = { bold: true, size: 14, color: { argb: COLOR.navy } };
    ws.getRow(1).height = 22;
    ws.mergeCells(2, 1, 2, columnas);
    const s = ws.getCell(2, 1);
    s.value = sub;
    s.font = { italic: true, size: 9, color: { argb: "FF5B6B82" } };
  }

  function descargarBlob(buffer, nombre) {
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  /* ============================================================ */
  async function descargar({ anio, facturas, ventas = [], mensual = [], cuentas, terceros, config }) {
    if (!window.ExcelJS) throw new Error("No se cargó la librería de Excel.");
    const porCodigo = new Map(cuentas.map((c) => [c.codigo, c]));
    const K = window.ContaCalculos;
    const nombreDe = (c) => porCodigo.get(c)?.nombre || "";
    const tercerosPorNit = new Map(terceros.map((t) => [t.nit, t]));
    const empresa = config.empresa_nombre || "SERVIMANTOS MV S.A.S.";
    const nit = config.empresa_nit ? ` · NIT ${config.empresa_nit}` : "";
    const ahora = new Date();
    const generado = `Generado el ${ahora.toLocaleDateString("es-CO")} a las ${ahora.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })} · Borrador para Siigo: no es un libro oficial.`;
    const avisos = [];

    const wb = new ExcelJS.Workbook();
    wb.creator = "Portal Servimantos";
    wb.created = ahora;
    wb.calcProperties.fullCalcOnLoad = true;   // Excel recalcula las fórmulas al abrir
    const delMes = (i) => facturas.filter((f) => Number(f.fecha.slice(5, 7)) - 1 === i);
    const lineasDe = new Map(facturas.map((f) => [f.id, A().lineas(f, nombreDe)]));

    /* ---------- Resumen ---------- */
    const res = wb.addWorksheet("Resumen", { properties: { tabColor: { argb: COLOR.naranja } } });
    titulo(res, `${empresa} — Compras y gastos ${anio}`, `${empresa}${nit} · ${generado}`, 15);
    encabezado(res, 4, ["Indicador", "", ...MES_CORTO, "Total"], [34, 4, ...Array(12).fill(14), 16]);
    res.mergeCells(4, 1, 4, 2);
    const indicadores = [
      ["Facturas registradas", (fs) => fs.length, "0"],
      ["Por revisar", (fs) => fs.filter((f) => f.estado !== "revisada").length, "0"],
      ["Compras y gastos (sin IVA descontable)", (fs) => fs.reduce((s, f) => s + A().signo(f) * f.conceptos.reduce((t, c) => t + A().cent(c.valor), 0), 0) / 100, MONEDA],
      ["IVA descontable", (fs) => fs.reduce((s, f) => s + A().signo(f) * A().cent(A().ivaDescontable(f)), 0) / 100, MONEDA],
      ["Total facturas", (fs) => fs.reduce((s, f) => s + A().signo(f) * A().cent(f.total), 0) / 100, MONEDA],
      ["Requieren documento soporte", (fs) => fs.filter((f) => f.requiere_ds).length, "0"],
    ];
    indicadores.forEach(([nombre, fn, fmt], k) => {
      const r = res.getRow(5 + k);
      r.getCell(1).value = nombre;
      res.mergeCells(5 + k, 1, 5 + k, 2);
      let total = 0;
      for (let m = 0; m < 12; m++) {
        const v = fn(delMes(m));
        total += v;
        r.getCell(3 + m).value = v;
        r.getCell(3 + m).numFmt = fmt;
      }
      r.getCell(15).value = { formula: `SUM(C${5 + k}:N${5 + k})`, result: Math.round(total * 100) / 100 };
      r.getCell(15).numFmt = fmt;
      r.getCell(15).font = { bold: true };
      if (k === 1 && total) r.getCell(1).font = { bold: true, color: { argb: COLOR.mal } };
    });

    // movimiento neto por cuenta y mes
    const filaCuentas = 13;
    encabezado(res, filaCuentas, ["Código", "Cuenta", ...MES_CORTO, "Total año"]);
    res.getColumn(1).width = 12;
    res.getColumn(2).width = 40;
    const netos = new Map();
    facturas.forEach((f) => {
      const m = Number(f.fecha.slice(5, 7)) - 1;
      for (const l of lineasDe.get(f.id)) {
        if (!netos.has(l.cuenta)) netos.set(l.cuenta, Array(12).fill(0));
        netos.get(l.cuenta)[m] += A().cent(l.debito) - A().cent(l.credito);
      }
    });
    const codigos = [...netos.keys()].sort();
    codigos.forEach((cod, k) => {
      const fila = filaCuentas + 1 + k;
      const r = res.getRow(fila);
      r.getCell(1).value = cod;
      r.getCell(2).value = nombreDe(cod) || "— no existe en el plan —";
      const vals = netos.get(cod);
      vals.forEach((v, m) => {
        r.getCell(3 + m).value = v ? v / 100 : null;
        r.getCell(3 + m).numFmt = MONEDA;
      });
      r.getCell(15).value = { formula: `SUM(C${fila}:N${fila})`, result: vals.reduce((s, v) => s + v, 0) / 100 };
      r.getCell(15).numFmt = MONEDA;
      r.getCell(15).font = { bold: true };
      if (k % 2) for (let c = 1; c <= 15; c++) r.getCell(c).fill = relleno(COLOR.gris);
    });
    const filaTot = filaCuentas + 1 + codigos.length;
    const rt = res.getRow(filaTot);
    rt.getCell(1).value = "Cuadre (débitos − créditos: debe dar 0)";
    res.mergeCells(filaTot, 1, filaTot, 2);
    for (let c = 3; c <= 15; c++) {
      const col = letra(c);
      const suma = codigos.reduce((s, cod) => s + (c === 15 ? netos.get(cod).reduce((a, b) => a + b, 0) : netos.get(cod)[c - 3]), 0);
      rt.getCell(c).value = codigos.length
        ? { formula: `SUM(${col}${filaCuentas + 1}:${col}${filaTot - 1})`, result: suma / 100 }
        : 0;
      rt.getCell(c).numFmt = MONEDA;
    }
    rt.eachCell((c) => { c.font = { bold: true }; c.border = { top: { style: "thin" } }; });
    res.getCell(filaTot + 2, 1).value = "Débito positivo = gasto, costo o IVA. Crédito negativo = lo que se pagó o se debe (bancos, caja, proveedores).";
    res.getCell(filaTot + 2, 1).font = { italic: true, size: 9, color: { argb: "FF5B6B82" } };
    res.views = [{ state: "frozen", xSplit: 2, ySplit: 4 }];

    /* ---------- Resultados ---------- */
    const pyg = K.resultados({ anio, compras: facturas, ventas, mensual, cuentas });
    const er = wb.addWorksheet("Resultados", { properties: { tabColor: { argb: COLOR.naranja } }, views: [{ state: "frozen", xSplit: 1, ySplit: 4 }] });
    titulo(er, `${empresa} — Estado de resultados ${anio}`,
      `${empresa}${nit} · Solo documentos revisados${pyg.pendientes ? ` (faltan ${pyg.pendientes} por revisar)` : ""} · Borrador antes de renta, no es un estado financiero oficial.`, 14);
    encabezado(er, 4, ["Concepto", ...MES_CORTO, "Total año"], [46, ...Array(12).fill(14), 16]);
    pyg.filas.filter((f) => f.tipo !== "linea" || f.vals.some((v) => v)).forEach((f, k) => {
      const n = 5 + k, fuerte = f.tipo !== "linea";
      const r = er.getRow(n);
      r.values = [f.nombre, ...f.vals, null];
      r.getCell(14).value = { formula: `SUM(B${n}:M${n})`, result: f.total };
      for (let c = 1; c <= 14; c++) {
        const x = r.getCell(c);
        if (c > 1) x.numFmt = MONEDA;
        x.border = borde;
        if (fuerte) x.font = { bold: true, color: { argb: COLOR.navy } };
        if (f.tipo === "utilidad") x.fill = relleno(COLOR.azulSuave);
      }
    });

    /* ---------- IVA: borrador del formulario 300 ---------- */
    const iva = K.ivaDelAnio({ anio, compras: facturas, ventas, config });
    const wi = wb.addWorksheet("IVA", { properties: { tabColor: { argb: COLOR.naranja } }, views: [{ state: "frozen", ySplit: 4 }] });
    titulo(wi, `Borrador del formulario 300 (IVA) — ${anio}`,
      `${empresa}${nit} · Cuatrimestral · Solo documentos revisados, redondeado a miles. Lo confirma y lo presenta el contador.`, 5);
    encabezado(wi, 4, ["Casilla", "Concepto", ...iva.map((x) => x.periodo.nombre)], [9, 58, 20, 20, 22]);
    let fi = 5;
    for (const [grupo, filas] of K.CASILLAS) {
      wi.mergeCells(fi, 1, fi, 5);
      wi.getCell(fi, 1).value = grupo;
      wi.getCell(fi, 1).font = { bold: true, color: { argb: COLOR.navy } };
      wi.getCell(fi++, 1).fill = relleno(COLOR.gris);
      for (const [n, t, tipo] of filas) {
        const r = wi.getRow(fi++);
        r.values = [n, t, ...iva.map((x) => x.casillas[n])];
        for (let c = 1; c <= 5; c++) {
          if (c > 2) r.getCell(c).numFmt = "#,##0";
          r.getCell(c).border = borde;
          if (tipo) r.getCell(c).font = { bold: true };
        }
      }
    }
    fi++;
    const notaIva = (etiqueta, valores, fmt) => {
      const r = wi.getRow(fi++);
      r.values = [null, etiqueta, ...valores];
      for (let c = 3; c <= 5; c++) r.getCell(c).numFmt = fmt;
      r.getCell(2).font = { italic: true };
    };
    notaIva("Documentos sin revisar (no están sumados)", iva.map((x) => x.comprasPend + x.ventasPend), "0");
    notaIva("IVA de compras que no se descuenta (sumado al costo)", iva.map((x) => x.ivaAlCosto), MONEDA);
    if (config.iva_base !== "total") {
      wi.mergeCells(fi + 1, 1, fi + 1, 5);
      const c = wi.getCell(fi + 1, 1);
      c.value = "Para el contador: este borrador supone IVA sobre la utilidad (art. 1.3.1.7.9 DUR 1625 de 2016), por eso el IVA de los costos de obra no se descuenta. La DIAN (concepto 003524 int. 415 de 2025 y oficio 16896 int. 1785 de 2026) dice que las obras para mantener una edificación, como impermeabilizar, no son construcción y pagan IVA sobre todo el valor.";
      c.alignment = { wrapText: true, vertical: "top" };
      c.fill = relleno(COLOR.pend);
      wi.getRow(fi + 1).height = 62;
    }

    /* ---------- Ventas ---------- */
    const wv = wb.addWorksheet("Ventas", { properties: { tabColor: { argb: COLOR.naranja } }, views: [{ state: "frozen", ySplit: 4 }] });
    titulo(wv, `${empresa} — Ventas ${anio}`, "Emitidas en Siigo: NO se importan otra vez. Las notas crédito van en negativo.", 15);
    encabezado(wv, 4, ["Fecha", "Tipo", "Número", "NIT cliente", "Cliente", "Trabajo", "Valor sin IVA", "Base gravada", "No gravado",
      "IVA", "Total", "Retefuente", "ReteIVA", "ReteICA", "Estado"], [11, 13, 13, 13, 32, 38, 15, 15, 15, 14, 15, 13, 13, 13, 12]);
    ventas.forEach((v, i) => {
      const d = K.desgloseIva(v), g = A().signo(v);
      const r = wv.getRow(5 + i);
      r.values = [fechaExcel(v.fecha), K.esNota(v) ? "Nota crédito" : "Factura", v.numero, v.cliente_nit, v.cliente_nombre, v.detalle,
        ...[K.subtotalC(v), d.b19 + d.b5, d.resto, A().cent(v.iva), A().cent(v.total), A().cent(v.retefuente), A().cent(v.reteiva), A().cent(v.reteica)]
          .map((x) => (x ? (g * x) / 100 : 0)),
        v.estado === "revisada" ? "Revisada" : "Por revisar"];
      r.getCell(1).numFmt = FECHA;
      for (let c = 7; c <= 14; c++) r.getCell(c).numFmt = MONEDA;
      r.eachCell((c) => {
        c.alignment = { vertical: "top", wrapText: c.col === 6 };
        c.border = borde;
        if (v.estado !== "revisada") c.fill = relleno(COLOR.pend);
      });
    });
    if (ventas.length) {
      const u = 4 + ventas.length, r = wv.getRow(u + 2);
      r.getCell(6).value = "Totales";
      for (let c = 7; c <= 14; c++) {
        let t = 0;
        for (let k = 5; k <= u; k++) t += A().cent(wv.getCell(k, c).value);
        r.getCell(c).value = { formula: `SUM(${letra(c)}5:${letra(c)}${u})`, result: t / 100 };
        r.getCell(c).numFmt = MONEDA;
        r.getCell(c).border = { top: { style: "double" } };
      }
      r.font = { bold: true };
      wv.autoFilter = { from: { row: 4, column: 1 }, to: { row: u, column: 15 } };
    } else wv.getCell(5, 1).value = `No hay ventas registradas en ${anio}.`;

    /* ---------- un libro por mes ---------- */
    const COLS = ["Fecha", "Consecutivo", "Referencia", "NIT tercero", "Nombre tercero", "Código cuenta",
      "Nombre cuenta", "Detalle", "Débito", "Crédito", "Glosa", "Estado"];
    const ANCHOS = [11, 15, 14, 13, 30, 12, 32, 36, 15, 15, 44, 12];
    for (let m = 0; m < 12; m++) {
      const fs = delMes(m);
      const ws = wb.addWorksheet(MES_CORTO[m], { views: [{ state: "frozen", ySplit: 4 }] });
      titulo(ws, `${empresa} — Libro de compras y gastos — ${MESES[m]} ${anio}`, `${empresa}${nit} · ${generado}`, COLS.length);
      encabezado(ws, 4, COLS, ANCHOS);
      let fila = 5;
      fs.forEach((f, i) => {
        const pend = f.estado !== "revisada";
        const fondo = pend ? COLOR.pend : (i % 2 ? COLOR.gris : null);
        for (const l of lineasDe.get(f.id)) {
          const r = ws.getRow(fila++);
          r.values = [fechaExcel(f.fecha), f.consecutivo, f.referencia, f.tercero_nit, f.tercero_nombre,
            l.cuenta, l.nombre || "— no existe en el plan —", l.detalle, l.debito || null, l.credito || null,
            f.glosa, pend ? "Por revisar" : "Revisada"];
          r.getCell(1).numFmt = FECHA;
          r.getCell(9).numFmt = MONEDA;
          r.getCell(10).numFmt = MONEDA;
          r.eachCell({ includeEmpty: true }, (c) => {
            c.alignment = { vertical: "top", wrapText: c.col === 8 || c.col === 11 };
            c.border = borde;
            if (fondo) c.fill = relleno(fondo);
          });
          if (pend) r.getCell(12).font = { bold: true, color: { argb: COLOR.naranja } };
        }
      });
      if (!fs.length) {
        ws.getCell(5, 1).value = `Sin facturas en ${MESES[m].toLowerCase()} de ${anio}.`;
        ws.getCell(5, 1).font = { italic: true, color: { argb: "FF5B6B82" } };
        fila = 6;
      }
      const ultima = fila - 1;
      const debe = fs.reduce((s, f) => s + lineasDe.get(f.id).reduce((t, l) => t + A().cent(l.debito), 0), 0);
      const haber = fs.reduce((s, f) => s + lineasDe.get(f.id).reduce((t, l) => t + A().cent(l.credito), 0), 0);
      const rs = ws.getRow(fila + 1);
      rs.getCell(8).value = "Sumas iguales";
      rs.getCell(9).value = fs.length ? { formula: `SUM(I5:I${ultima})`, result: debe / 100 } : 0;
      rs.getCell(10).value = fs.length ? { formula: `SUM(J5:J${ultima})`, result: haber / 100 } : 0;
      const rd = ws.getRow(fila + 2);
      rd.getCell(8).value = "Diferencia (debe ser 0)";
      rd.getCell(9).value = { formula: `I${fila + 1}-J${fila + 1}`, result: (debe - haber) / 100 };
      rd.getCell(10).value = { formula: `IF(ROUND(I${fila + 2},2)=0,"✓ Cuadra","✗ No cuadra")`, result: debe === haber ? "✓ Cuadra" : "✗ No cuadra" };
      for (const r of [rs, rd]) {
        r.getCell(8).font = { bold: true };
        r.getCell(8).alignment = { horizontal: "right" };
        r.getCell(9).numFmt = MONEDA;
        r.getCell(10).numFmt = MONEDA;
        r.getCell(9).font = { bold: true };
        r.getCell(10).font = { bold: true };
      }
      rs.getCell(9).border = rs.getCell(10).border = { top: { style: "double" } };
      rd.getCell(10).font = { bold: true, color: { argb: debe === haber ? COLOR.ok : COLOR.mal } };
      if (fs.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: ultima, column: COLS.length } };
      if (debe !== haber) avisos.push(`${MESES[m]} no cuadra.`);
    }

    /* ---------- Por revisar ---------- */
    const pendientes = facturas.filter((f) => f.estado !== "revisada");
    const pr = wb.addWorksheet("Por revisar", { properties: { tabColor: { argb: pendientes.length ? COLOR.mal : COLOR.ok } },
      views: [{ state: "frozen", ySplit: 4 }] });
    titulo(pr, `Facturas por revisar — ${anio}`, "No pasan a las hojas de Siigo hasta que se marquen como revisadas en el portal.", 8);
    encabezado(pr, 4, ["Fecha", "Consecutivo", "Proveedor", "NIT", "Número", "Total", "Origen", "Qué falta o revisar"],
      [11, 15, 32, 13, 14, 15, 9, 70]);
    const ORIG = { xml: "XML", foto: "Foto", pdf: "PDF", manual: "A mano" };
    pendientes.forEach((f, i) => {
      const faltas = A().problemas(f, porCodigo);
      if (f.extraido?.dudas) faltas.push(`IA: ${f.extraido.dudas}`);
      const r = pr.getRow(5 + i);
      r.values = [fechaExcel(f.fecha), f.consecutivo, f.tercero_nombre, f.tercero_nit, f.referencia, A().signo(f) * f.total,
        ORIG[f.origen] || f.origen, faltas.join(" · ") || "Comparar con el original y marcar como revisada."];
      r.getCell(1).numFmt = FECHA;
      r.getCell(6).numFmt = MONEDA;
      r.eachCell((c) => { c.alignment = { vertical: "top", wrapText: c.col === 8 }; c.border = borde; });
    });
    if (!pendientes.length) pr.getCell(5, 1).value = "✓ Todas las facturas del año están revisadas.";

    /* ---------- Documento soporte ---------- */
    const conDs = facturas.filter((f) => f.requiere_ds);
    const ds = wb.addWorksheet("Documento soporte", { views: [{ state: "frozen", ySplit: 4 }] });
    titulo(ds, `Compras que requieren documento soporte — ${anio}`,
      "Se emiten en Siigo (Proveedores → Documento soporte) y se envían a la DIAN. Aquí están los datos listos.", 11);
    encabezado(ds, 4, ["Fecha", "Consecutivo", "Vendedor", "Identificación", "Tipo doc.", "Dirección", "Ciudad",
      "Teléfono", "Correo", "Concepto", "Valor"], [11, 15, 30, 14, 9, 28, 14, 14, 24, 36, 15]);
    conDs.forEach((f, i) => {
      const t = tercerosPorNit.get(f.tercero_nit) || {};
      const r = ds.getRow(5 + i);
      r.values = [fechaExcel(f.fecha), f.consecutivo, f.tercero_nombre, f.tercero_nit, t.tipo_doc === "13" ? "Cédula" : (t.tipo_doc === "31" ? "NIT" : t.tipo_doc || ""),
        t.direccion || "", t.ciudad || "", t.telefono || "", t.correo || "", f.detalle, f.total];
      r.getCell(1).numFmt = FECHA;
      r.getCell(11).numFmt = MONEDA;
      r.eachCell((c) => { c.alignment = { vertical: "top", wrapText: c.col === 10 }; c.border = borde; });
    });
    if (!conDs.length) ds.getCell(5, 1).value = "Ninguna compra de este año requiere documento soporte.";

    /* ---------- Importar a Siigo (solo revisadas, una hoja por mes) ---------- */
    const formato = config.siigo_formato === "pyme" ? "pyme" : "nube";
    const tipoComp = String(config.comprobante_tipo || "").trim();
    const codComp = String(config.comprobante_codigo || "").trim();
    const impIva = String(config.siigo_impuesto_iva || "").trim();
    if (!tipoComp) avisos.push("Falta el comprobante de Siigo (Ajustes → General): la columna quedó vacía.");
    if (formato === "pyme" && !codComp) avisos.push("Falta el código del comprobante de Siigo Pyme.");

    const NUBE = ["Tipo de comprobante", "Consecutivo comprobante", "Fecha de elaboración", "Sigla moneda", "Tasa de cambio",
      "Código cuenta contable", "Identificación tercero", "Sucursal", "Código producto", "Código de bodega", "Acción",
      "Cantidad producto", "Prefijo", "Consecutivo", "No. cuota", "Fecha vencimiento", "Código impuesto",
      "Código grupo activo fijo", "Código activo fijo", "Descripción", "Código centro/subcentro de costos", "Débito",
      "Crédito", "Observaciones", "Base gravable libro compras/ventas", "Base exenta libro compras/ventas", "Mes de cierre"];
    const NUBE_OBLIG = new Set([1, 2, 3, 6, 7]);
    const PYME = ["TIPO DE COMPROBANTE", "CÓDIGO COMPROBANTE", "NÚMERO DE DOCUMENTO", "CUENTA CONTABLE", "DÉBITO O CRÉDITO",
      "VALOR DE LA SECUENCIA", "AÑO DEL DOCUMENTO", "MES DEL DOCUMENTO", "DÍA DEL DOCUMENTO", "NIT", "SUCURSAL",
      "DESCRIPCIÓN DE LA SECUENCIA"];

    function filasSiigo(f) {
      const num = numeroSiigo(f.consecutivo);
      const fecha = fechaExcel(f.fecha);
      // la nota crédito cruza contra la factura que corrige
      const ref = partirReferencia(f.tipo === "nota_credito" && f.afecta ? f.afecta : f.referencia);
      const dIva = K.desgloseIva(f);
      const base = (dIva.b19 + dIva.b5) / 100;
      return lineasDe.get(f.id).map((l) => {
        const desc = A().corto(l.detalle, 100);
        if (formato === "pyme") {
          const [y, m, d] = f.fecha.split("-").map(Number);
          return [tipoComp, codComp ? Number(codComp) : "", num, l.cuenta, l.debito ? "D" : "C", l.debito || l.credito,
            y, m, d, f.tercero_nit ? Number(f.tercero_nit) : "", 0, desc];
        }
        const fila = Array(NUBE.length).fill(null);
        fila[0] = tipoComp ? (/^\d+$/.test(tipoComp) ? Number(tipoComp) : tipoComp) : null;
        fila[1] = num;
        fila[2] = fecha;
        fila[5] = l.cuenta;
        fila[6] = f.tercero_nit ? Number(f.tercero_nit) : null;
        // cuentas por pagar (manejan vencimientos): Siigo exige prefijo y número del documento
        if (l.rol === "pago" && l.porPagar) {
          fila[12] = ref.prefijo || null;
          fila[13] = ref.numero || null;
          fila[14] = 1;
          fila[15] = fecha;
        }
        if (l.rol === "iva") {
          if (impIva) fila[16] = /^\d+$/.test(impIva) ? Number(impIva) : impIva;
          fila[24] = base;
        }
        fila[19] = desc;
        fila[21] = l.debito || null;
        fila[22] = l.credito || null;
        fila[23] = A().corto(f.glosa, 200);
        return fila;
      });
    }

    const revisadas = facturas.filter((f) => f.estado === "revisada");
    let hojasSiigo = 0;
    for (let m = 0; m < 12; m++) {
      const fs = revisadas.filter((f) => Number(f.fecha.slice(5, 7)) - 1 === m);
      if (!fs.length) continue;
      // trozos de máximo 500 filas sin partir una factura
      const trozos = [[]];
      for (const f of fs) {
        const filas = filasSiigo(f);
        if (trozos[trozos.length - 1].length + filas.length > MAX_SIIGO) trozos.push([]);
        trozos[trozos.length - 1].push(...filas);
      }
      trozos.forEach((filas, k) => {
        const nombre = `Siigo ${MES_CORTO[m]}${trozos.length > 1 ? `-${k + 1}` : ""}`;
        const ws = wb.addWorksheet(nombre, { properties: { tabColor: { argb: COLOR.ok } }, views: [{ state: "frozen", ySplit: 1 }] });
        const titulos = formato === "pyme" ? PYME : NUBE;
        const r1 = ws.getRow(1);
        titulos.forEach((t, i) => {
          const c = r1.getCell(i + 1);
          c.value = t;
          const oblig = formato === "pyme" ? i < 6 || i === 9 || i === 10 : NUBE_OBLIG.has(i + 1);
          c.font = { bold: true, color: { argb: COLOR.blanco } };
          c.fill = relleno(oblig ? COLOR.mal : "FF2F6DB5");
          c.alignment = { vertical: "middle", wrapText: true };
          ws.getColumn(i + 1).width = Math.max(12, Math.min(34, t.length + 2));
        });
        r1.height = 42;
        filas.forEach((v, i) => {
          const r = ws.getRow(2 + i);
          r.values = v;
          if (formato === "nube") {
            r.getCell(3).numFmt = FECHA;
            r.getCell(16).numFmt = FECHA;
            for (const c of [22, 23, 25]) r.getCell(c).numFmt = "0.00";
          } else {
            r.getCell(6).numFmt = "0.00";
          }
        });
        hojasSiigo++;
      });
    }
    if (!hojasSiigo) {
      const ws = wb.addWorksheet("Importar a Siigo");
      ws.getCell(1, 1).value = "Todavía no hay facturas revisadas en este año: solo las revisadas pasan a Siigo.";
    }

    /* ---------- Terceros nuevos ---------- */
    const usados = new Set(facturas.map((f) => f.tercero_nit).filter(Boolean));
    const nuevos = terceros.filter((t) => !t.en_siigo && usados.has(t.nit));
    const tn = wb.addWorksheet("Terceros nuevos", { views: [{ state: "frozen", ySplit: 4 }] });
    titulo(tn, "Proveedores que todavía no están en Siigo",
      "Créalos en Siigo antes de importar los comprobantes (o con su plantilla de terceros) y márcalos en el portal: Contabilidad → Ajustes → Proveedores.", 9);
    encabezado(tn, 4, ["Identificación", "Dígito de verificación", "Tipo identificación", "Razón social / nombre",
      "Dirección", "Ciudad", "Teléfono", "Correo", "Facturas en el año"], [15, 12, 14, 36, 30, 16, 15, 28, 12]);
    nuevos.forEach((t, i) => {
      const r = tn.getRow(5 + i);
      r.values = [Number(t.nit), t.dv ? Number(t.dv) : "", t.tipo_doc ? Number(t.tipo_doc) : "", t.nombre, t.direccion || "",
        t.ciudad || "", t.telefono || "", t.correo || "", facturas.filter((f) => f.tercero_nit === t.nit).length];
      r.eachCell((c) => { c.border = borde; });
    });
    if (!nuevos.length) tn.getCell(5, 1).value = "✓ Todos los proveedores de este año ya están marcados como creados en Siigo.";
    tn.getCell(6 + nuevos.length, 1).value = "Tipo identificación: 31 = NIT, 13 = cédula de ciudadanía, 22 = cédula de extranjería.";
    tn.getCell(6 + nuevos.length, 1).font = { italic: true, size: 9, color: { argb: "FF5B6B82" } };

    /* ---------- Instrucciones ---------- */
    const ins = wb.addWorksheet("Instrucciones Siigo");
    ins.getColumn(1).width = 110;
    const pasos = formato === "pyme" ? [
      "CÓMO PASAR LAS COMPRAS A SIIGO PYME / SIIGO CONTADOR (WINDOWS)",
      "",
      "1. Crea primero en Siigo los proveedores de la hoja «Terceros nuevos».",
      "2. Las cuentas de las hojas «Siigo …» deben existir en tu plan de Siigo y ser de movimiento (auxiliares). Si no, importa en el portal el plan que exporta Siigo.",
      "3. En Siigo: Interfaces → Importaciones desde Excel → Movimiento contable → Generar modelo. El modelo de cada instalación tiene sus propias columnas (encabezados en la fila 5).",
      "4. Copia cada columna de la hoja «Siigo <mes>» a la columna del modelo que tiene el mismo nombre. Pega como «solo valores». No cambies nombres ni el orden del modelo.",
      "5. Importa: Interfaces → Importaciones desde Excel → Importar movimiento contable. La ruta del archivo no debe tener espacios.",
      "",
      "NÚMERO DE DOCUMENTO = año + mes + consecutivo del portal (CC-2026-12-007 → 2612007): es único por factura.",
      "Revisa con tu contador si las cuentas de proveedores piden prefijo, número y vencimiento del documento.",
    ] : [
      "CÓMO PASAR LAS COMPRAS A SIIGO NUBE / CONTADOR NUBE",
      "",
      "1. Crea primero en Siigo los proveedores de la hoja «Terceros nuevos» (Configuración → Clientes y proveedores → Importación, o uno por uno).",
      "2. Las cuentas de las hojas «Siigo …» deben existir en tu plan de Siigo y ser de movimiento. Si no, importa en el portal el plan que exporta Siigo (Ajustes → Plan de cuentas).",
      "3. En Siigo: Configuración → Contabilidad → Importación → Comprobantes contables → elige el comprobante → descarga la plantilla.",
      "4. Copia las filas de la hoja «Siigo <mes>» (desde la fila 2) y pégalas en la plantilla como «solo valores». Cada hoja tiene máximo 500 filas: Siigo no recibe más por archivo.",
      "5. Sube la plantilla, relaciona los campos y revisa el resultado. Un comprobante que ya existe no se puede volver a importar (Siigo responde «Infringe reglas de Unicidad»).",
      "",
      "Columnas en rojo: obligatorias. Consecutivo comprobante = año + mes + consecutivo del portal (CC-2026-12-007 → 2612007): es único por factura y se repite en todas sus líneas.",
      "Prefijo, Consecutivo, No. cuota y Fecha vencimiento solo se llenan en la línea de proveedores o cuentas por pagar (Siigo los pide en las cuentas que manejan vencimientos). El vencimiento quedó igual a la fecha de la factura: ajústalo si es a crédito.",
      "Código impuesto: solo si lo configuras en el portal (Ajustes → General). Base gravable: va en la línea del IVA para el libro de compras.",
      "Las facturas «por revisar» no aparecen aquí. Revísalas en el portal y vuelve a descargar.",
    ];
    pasos.forEach((t, i) => {
      const c = ins.getCell(1 + i, 1);
      c.value = t;
      c.alignment = { wrapText: true, vertical: "top" };
      if (i === 0) c.font = { bold: true, size: 13, color: { argb: COLOR.navy } };
    });
    ins.getCell(pasos.length + 2, 1).value = "Este archivo es un borrador de trabajo. Los libros oficiales, el balance y las declaraciones salen de Siigo y los firma el contador público.";
    ins.getCell(pasos.length + 2, 1).font = { italic: true, color: { argb: "FF5B6B82" } };

    const corta = codigos.filter((c) => c.length < 8);
    if (corta.length && formato === "nube") avisos.push(`Revisa que las cuentas ${corta.slice(0, 4).join(", ")}${corta.length > 4 ? "…" : ""} existan así en Siigo (Siigo Nube suele usar auxiliares de 8 dígitos).`);

    const buffer = await wb.xlsx.writeBuffer();
    descargarBlob(buffer, `Contabilidad-Servimantos-${anio}.xlsx`);
    return { tercerosNuevos: nuevos.length, avisos };
  }

  window.ContaExcel = { descargar, numeroSiigo, partirReferencia };
})();
