/* ============================================================
   Contabilidad · el asiento de cada factura de compra

   SAS responsable de IVA, NO agente de retención:
     Débito   gasto o costo  (conceptos: base + impuestos que no
                              se descuentan, como el INC)
     Débito   IVA descontable (si no se descuenta, va dentro del
              gasto o costo: iva_tratamiento = "costo")
     Crédito  bancos / caja / proveedores  (el total)
   Nota crédito del proveedor: el mismo asiento, al revés.
   Debe = Haber siempre: si no cuadra, la factura no se puede
   marcar como revisada.

   Todo se calcula en centavos (enteros) para que no aparezcan
   diferencias de $0,01 por los decimales de JavaScript.
   ============================================================ */
(function () {
  const cent = (v) => Math.round((Number(v) || 0) * 100);
  const pesos = (c) => c / 100;

  const TIPOS = {
    factura_electronica: "Factura electrónica",
    factura_papel: "Factura o recibo en papel",
    documento_soporte: "Documento soporte (no obligado a facturar)",
    nota_credito: "Nota crédito del proveedor (devolución o anulación)",
  };
  const TIPO_CORTO = { factura_electronica: "FE", factura_papel: "Factura", documento_soporte: "DS", nota_credito: "NC" };

  /* las notas crédito se guardan en positivo y restan */
  const signo = (f) => (f.tipo === "nota_credito" ? -1 : 1);
  /* el IVA que va a su propia cuenta (0 si se suma al costo) */
  const ivaDescontable = (f) => (f.iva_tratamiento === "costo" ? 0 : Number(f.iva) || 0);

  const hoy = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const fechaValida = (s) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return false;
    const d = new Date(s + "T12:00:00");
    return !isNaN(d) && d.toISOString().slice(0, 10) === s && d.getFullYear() >= 2000 && d.getFullYear() <= 2100;
  };

  /* «1.250.000», «1250000,50», «$ 1.250.000,5» → número */
  function parseMonto(txt) {
    if (typeof txt === "number") return txt;
    let s = String(txt || "").replace(/[\s$COP]/gi, "");
    if (!s) return 0;
    const neg = s.startsWith("-");
    s = s.replace(/-/g, "");
    if (s.includes(".") && s.includes(",")) {
      s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    } else if (s.includes(",")) {
      const partes = s.split(",");
      s = partes.length === 2 && partes[1].length <= 2 ? partes.join(".") : partes.join("");
    } else if (s.includes(".")) {
      const partes = s.split(".");
      if (partes.length > 2 || partes[partes.length - 1].length === 3) s = partes.join("");
    }
    const v = parseFloat(s);
    return Number.isFinite(v) ? (neg ? -v : v) : 0;
  }

  const fmt = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const fmtPesos = (v) => "$ " + fmt.format(Math.round((Number(v) || 0) * 100) / 100);

  function corto(s, n) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
  }

  function glosaPorDefecto(f) {
    const doc = `${TIPO_CORTO[f.tipo] || "Factura"} ${f.referencia || "s/n"}`.trim();
    const quien = f.tercero_nombre ? ` de ${corto(f.tercero_nombre, 40)}` : "";
    const que = f.detalle ? `: ${corto(f.detalle, 60)}` : "";
    return `Registro ${doc}${quien}${que}`;
  }

  /* Las líneas del asiento, listas para la vista previa y el Excel */
  function lineas(f, nombreDe = () => "") {
    const ref = f.referencia || f.consecutivo || "";
    const quien = corto(f.tercero_nombre, 40);
    const out = [];
    for (const c of f.conceptos || []) {
      if (!cent(c.valor)) continue;
      out.push({ rol: "concepto", cuenta: c.cuenta, nombre: nombreDe(c.cuenta), detalle: c.detalle || f.detalle || "",
        debito: pesos(cent(c.valor)), credito: 0 });
    }
    if (cent(ivaDescontable(f))) {
      out.push({ rol: "iva", cuenta: f.cuenta_iva, nombre: nombreDe(f.cuenta_iva), detalle: `IVA descontable ${ref}`.trim(),
        debito: pesos(cent(f.iva)), credito: 0 });
    }
    if (cent(f.total)) {
      // contrapartida en el pasivo (clase 2) = quedó debiendo
      const porPagar = String(f.cuenta_pago || "").startsWith("2");
      out.push({ rol: "pago", porPagar, cuenta: f.cuenta_pago, nombre: nombreDe(f.cuenta_pago),
        detalle: `${porPagar ? "Por pagar" : "Pago"} ${ref} ${quien}`.replace(/\s+/g, " ").trim(),
        debito: 0, credito: pesos(cent(f.total)) });
    }
    if (signo(f) < 0) {
      for (const l of out) {
        [l.debito, l.credito] = [l.credito, l.debito];
        if (l.rol === "pago") l.detalle = `${l.porPagar ? "Menor valor por pagar" : "Devolución"} NC ${ref} ${quien}`.replace(/\s+/g, " ").trim();
        if (l.rol === "iva") l.detalle = `IVA devuelto NC ${ref}`.trim();
      }
    }
    return out;
  }

  function sumas(ls) {
    const debe = ls.reduce((s, l) => s + cent(l.debito), 0);
    const haber = ls.reduce((s, l) => s + cent(l.credito), 0);
    return { debe: pesos(debe), haber: pesos(haber), diferencia: pesos(debe - haber), cuadra: debe === haber };
  }

  /* Lo que falta para poder marcarla como revisada ([] = lista) */
  function problemas(f, cuentasPorCodigo) {
    const p = [];
    const existe = (c) => !!c && (!cuentasPorCodigo || cuentasPorCodigo.has(c));
    if (!fechaValida(f.fecha)) p.push("Falta la fecha de emisión.");
    if (!String(f.tercero_nombre || "").trim()) p.push("Falta el nombre del proveedor.");
    if (String(f.tercero_nit || "").replace(/\D/g, "").length < 3) p.push("Falta el NIT o la cédula del proveedor.");
    if (f.tipo !== "documento_soporte" && !String(f.referencia || "").trim()) p.push("Falta el número de la factura.");
    if (cent(f.total) <= 0) p.push("El total debe ser mayor que cero.");
    if (cent(f.iva) < 0 || cent(f.otros_impuestos) < 0) p.push("Los impuestos no pueden ser negativos.");
    const conceptos = (f.conceptos || []).filter((c) => cent(c.valor));
    if (!conceptos.length) p.push("Falta el concepto del gasto o costo.");
    conceptos.forEach((c, i) => { if (!existe(c.cuenta)) p.push(`El concepto ${i + 1} no tiene una cuenta válida.`); });
    const ivaD = cent(ivaDescontable(f));
    if (ivaD && !existe(f.cuenta_iva)) p.push("Falta la cuenta del IVA descontable.");
    if (!existe(f.cuenta_pago)) p.push("Falta la cuenta con la que se pagó.");
    const base = conceptos.reduce((s, c) => s + cent(c.valor), 0);
    if (base + ivaD !== cent(f.total)) {
      p.push(ivaD
        ? `Los conceptos (${fmtPesos(pesos(base))}) más el IVA (${fmtPesos(pesos(ivaD))}) no dan el total (${fmtPesos(f.total)}).`
        : `Los conceptos (${fmtPesos(pesos(base))}) no dan el total (${fmtPesos(f.total)}).`);
    }
    return p;
  }

  /* Factura nueva a partir de lo que leyó el XML o la IA */
  function desdeLectura(d, { origen, cuentas, config, ultimaCuenta = "", original = null, archivo = "", archivoTipo = "" }) {
    const dudas = [];
    let fecha = d.fecha;
    if (!fechaValida(fecha)) {
      fecha = hoy();
      dudas.push("No se leyó la fecha: quedó la de hoy, corrígela.");
    }
    let iva = Math.max(0, Number(d.iva) || 0);
    let otros = Math.max(0, Number(d.otros_impuestos) || 0);
    let total = Math.max(0, Number(d.total) || 0);
    if (!total && d.subtotal) total = (Number(d.subtotal) || 0) + iva + otros;
    const items = (d.items || []).map((it) => corto(it.descripcion, 80)).filter(Boolean);
    const detalle = corto(items.slice(0, 3).join(", ") + (items.length > 3 ? "…" : ""), 200);

    const porCodigo = new Map(cuentas.map((c) => [c.codigo, c]));
    const usable = (c) => porCodigo.has(c) && ["gasto", "costo"].includes(porCodigo.get(c).uso);
    // nota crédito: se devuelve por donde entró la factura original
    const cuenta = [original?.conceptos?.[0]?.cuenta, ultimaCuenta, d.cuenta_sugerida,
      window.ContaPUC.sugerirCuenta(`${detalle} ${d.proveedor?.nombre || ""}`, cuentas),
      config.cuenta_defecto].find(usable) || "";

    const tratamiento = original?.iva_tratamiento || window.ContaPUC.tratamientoIva(cuenta, cuentas, config);
    if (d.tipo === "nota_credito" && !original) {
      dudas.push(`No está en el portal la factura ${d.afecta || "que corrige"}: revisa la cuenta y el IVA.`);
    } else if (original?.conceptos?.length > 1) {
      dudas.push(`La factura ${d.afecta} se repartió en varias cuentas: reparte igual esta nota.`);
    }

    const f = {
      fecha,
      tipo: TIPOS[d.tipo] ? d.tipo : "factura_papel",
      origen,
      referencia: corto(d.numero, 60),
      cufe: String(d.cufe || "").trim().slice(0, 200),
      tercero_nit: String(d.proveedor?.nit || "").replace(/\D/g, ""),
      tercero_nombre: corto(d.proveedor?.nombre, 160),
      detalle,
      subtotal: Number(d.subtotal) || 0,
      iva, otros_impuestos: otros, total,
      iva_detalle: Array.isArray(d.iva_detalle) ? d.iva_detalle : [],
      iva_tratamiento: tratamiento,
      clase: original?.clase || window.ContaPUC.claseDe(cuenta),
      afecta: corto(d.afecta, 60),
      conceptos: [{ cuenta, detalle, valor: pesos(cent(total) - (tratamiento === "costo" ? 0 : cent(iva))) }],
      cuenta_iva: original?.cuenta_iva || config.cuenta_iva || "",
      // acordado: por defecto «pagada de contado» (bancos); se cambia por factura
      cuenta_pago: original?.cuenta_pago || config.cuenta_contado || "",
      requiere_ds: d.tipo === "documento_soporte",
      estado: "por_revisar",
      archivo, archivo_tipo: archivoTipo,
      extraido: { ...d, dudas: [d.dudas, ...dudas].filter(Boolean).join(" ") },
    };
    f.glosa = glosaPorDefecto(f);
    return f;
  }

  window.ContaAsiento = {
    TIPOS, TIPO_CORTO, cent, pesos, hoy, fechaValida, parseMonto, fmtPesos, fmt, corto,
    signo, ivaDescontable, glosaPorDefecto, lineas, sumas, problemas, desdeLectura,
  };
})();
