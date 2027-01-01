/* ============================================================
   Inventario · el Excel (ExcelJS, se arma en el navegador)

   Hojas: Inventario (un renglón por artículo y sitio) · Totales
   (cada artículo sumando todos los sitios) · Cambios (la historia,
   con quién hizo cada uno).

   Depende de: InventarioStore. ExcelJS ya tiene que estar cargada.
   ============================================================ */
(function () {
  const I = window.InventarioStore;
  const COLOR = { navy: "FF0C2440", naranja: "FFFF6A1A", blanco: "FFFFFFFF", gris: "FF51637A", linea: "FFD9DEE7", pend: "FFFFF1E6", alerta: "FFB84300" };
  const CANTIDAD = "#,##0.##", FECHA = "dd/mm/yyyy", HORA = "dd/mm/yyyy hh:mm";

  /* Excel no guarda la zona: se le da la hora de aquí como si fuera UTC */
  const aqui = (cuando) => { const f = new Date(cuando); return new Date(Date.UTC(f.getFullYear(), f.getMonth(), f.getDate(), f.getHours(), f.getMinutes())); };
  const relleno = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  /* «#,##0.##» le deja una coma suelta a los enteros: «12,» */
  const formato = (n) => (Number.isInteger(n) ? "#,##0" : CANTIDAD);

  /* hoja con título, encabezado en la fila 4 y las filas. columnas: [[título, ancho], …] */
  function hoja(wb, nombre, titulo, sub, columnas, filas) {
    const ws = wb.addWorksheet(nombre, { properties: { tabColor: { argb: COLOR.naranja } }, views: [{ state: "frozen", ySplit: 4 }],
      pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" } });
    ws.getCell("A1").value = titulo;
    ws.getCell("A1").font = { name: "Arial", bold: true, size: 14, color: { argb: COLOR.navy } };
    ws.getCell("A2").value = sub;
    ws.getCell("A2").font = { name: "Arial", italic: true, size: 9, color: { argb: COLOR.gris } };
    columnas.forEach(([t, ancho], i) => {
      const c = ws.getCell(4, i + 1);
      ws.getColumn(i + 1).width = ancho;
      c.value = t;
      c.font = { name: "Arial", size: 10, bold: true, color: { argb: COLOR.blanco } };
      c.fill = relleno(COLOR.navy);
      c.alignment = { vertical: "middle", wrapText: true };
    });
    ws.getRow(4).height = 30;
    filas.forEach((f, n) => f.forEach((v, i) => {
      const c = ws.getCell(n + 5, i + 1);
      c.value = v === "" || v === null ? null : v;
      c.font = { name: "Arial", size: 10 };
      c.alignment = { vertical: "top", wrapText: typeof v === "string" };
      c.border = { bottom: { style: "thin", color: { argb: COLOR.linea } } };
      if (typeof v === "number") c.numFmt = formato(v);
    }));
    if (filas.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: filas.length + 4, column: columnas.length } };
    return ws;
  }

  async function hacer({ ExcelJS, todo, obras, obra, cambios }) {
    const wb = new ExcelJS.Workbook();
    wb.creator = APP_CONFIG.COMPANY.name;
    wb.calcProperties.fullCalcOnLoad = true;
    const de = obra ? (obra === I.OTROS ? "otros lugares" : obra.nombre) : "todas las obras", sub = `${APP_CONFIG.COMPANY.name}. Descargado el ${I.dia(new Date()).split("-").reverse().join("/")}`;

    // 1) lo que hay
    const filas = I.grupos(todo, obras).flatMap((g) => g.sitios.flatMap((s) => s.articulos.map((i) => ({ i, o: g.obra }))));
    const ws = hoja(wb, "Inventario", `Inventario de ${de}`, sub,
      [["Obra", 18], ["Torre", 8], ["Lugar", 22], ["Artículo", 30], ["Tipo", 13], ["Cantidad", 11], ["Unidad", 13], ["Mínimo", 10], ["Aviso", 13], ["Último cambio", 14], ["Quién", 20]],
      filas.map(({ i, o }) => [o === I.OTROS ? "" : o.nombre, i.torre, i.torre ? (i.apto ? `Apartamento ${i.apto}` : "Azotea") : i.lugar, i.articulo, I.TIPOS[i.tipo], i.cantidad, i.unidad, i.minimo, null, aqui(i.cambio_el), i.quien]));
    filas.forEach(({ i }, n) => {
      const r = n + 5;
      ws.getCell(r, 9).value = { formula: `IF(H${r}="","",IF(F${r}=0,"Se acabó",IF(F${r}<=H${r},"Queda poco","")))`, result: !I.poco(i) ? "" : i.cantidad ? "Queda poco" : "Se acabó" };
      ws.getCell(r, 9).font = { name: "Arial", size: 10, bold: true, color: { argb: COLOR.alerta } };
      ws.getCell(r, 10).numFmt = FECHA;
    });
    const hasta = Math.max(5, filas.length + 4);
    ws.addConditionalFormatting({ ref: `A5:K${hasta}`, rules: [{ type: "expression", priority: 1, formulae: ['AND($H5<>"",$F5<=$H5)'], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: COLOR.pend } } } }] });

    // 2) cada artículo, sumando todos los sitios (la fórmula se ajusta si cambian una cantidad)
    const sumas = new Map();
    for (const { i } of filas) {
      const k = JSON.stringify([i.articulo.toLowerCase(), i.unidad.toLowerCase()]), t = sumas.get(k) || { i, total: 0, sitios: 0 };
      sumas.set(k, { ...t, total: I.redondo(t.total + i.cantidad), sitios: t.sitios + (i.cantidad > 0) });
    }
    const totales = [...sumas.values()].sort((a, b) => a.i.articulo.localeCompare(b.i.articulo, "es"));
    const wt = hoja(wb, "Totales", `Totales de ${de}`, "Suma de cada artículo en todos los lugares de la hoja Inventario",
      [["Artículo", 32], ["Cantidad", 12], ["Unidad", 14], ["En cuántos lugares", 14]], totales.map(({ i, total, sitios }) => [i.articulo, total, i.unidad, sitios]));
    const col = (c) => `Inventario!$${c}$5:$${c}$${hasta}`;
    totales.forEach(({ total, sitios }, n) => {
      const r = n + 5, son = `(${col("D")}=$A${r})*(${col("G")}=$C${r})`;
      wt.getCell(r, 2).value = { formula: `SUMPRODUCT(${son}*${col("F")})`, result: total };
      wt.getCell(r, 4).value = { formula: `SUMPRODUCT(${son}*(${col("F")}>0))`, result: sitios };
    });

    // 3) la historia
    const wc = hoja(wb, "Cambios", `Cambios en ${de}`, "Del más nuevo al más viejo",
      [["Cuándo", 17], ["Quién", 20], ["Qué hizo", 18], ["Artículo", 30], ["Unidad", 13], ["Había", 10], ["Quedó", 10], ["En dónde", 34], ["Para dónde", 34], ["Nota", 40]],
      cambios.map((c) => [aqui(c.cambio_el), c.quien, { entra: "Agregó", sale: "Sacó", traslada: "Llevó a otro lugar", cuenta: "Contó", edita: "Cambió los datos", elimina: "Eliminó" }[c.que], c.articulo, c.unidad, c.antes, c.quedan, c.sitio, c.a_sitio, c.nota]));
    cambios.forEach((_, n) => { wc.getCell(n + 5, 1).numFmt = HORA; });

    return { bytes: await wb.xlsx.writeBuffer(), nombre: `Inventario de ${de} ${I.dia(new Date())}.xlsx`.replace(/[\\/:*?"<>|]+/g, " ") };
  }

  window.InventarioExcel = { hacer };
})();
