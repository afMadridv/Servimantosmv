/* ============================================================
   Contabilidad · cálculos de fase 2 (sin pantalla)

   · desgloseIva   base e IVA de una factura por tarifa (19 % / 5 %)
   · iva300        borrador del formulario 300 por cuatrimestre
   · resultados    estado de resultados por mes y año

   Solo cuentan los documentos REVISADOS. Las notas crédito se
   guardan en positivo y aquí se restan. Todo en centavos.

   Casillas: formulario 300 de la DIAN (Resolución 000019 de 2020).
   La utilidad de un contrato con AIU va en la 28 y su IVA en la 59
   (tarifa general); el resto del contrato, en la 40. Las casillas 29
   y 60 son solo para aseo, vigilancia y similares (art. 462-1 E.T.).
   ============================================================ */
(function () {
  const cent = (v) => Math.round((Number(v) || 0) * 100);
  const esNota = (f) => f.tipo === "nota_credito";
  const mesDe = (f) => Number(String(f.fecha).slice(5, 7)) - 1;
  const revisada = (f) => f.estado === "revisada";

  const CUATRIMESTRES = [
    { n: 1, nombre: "Enero – abril", corto: "Ene–Abr", meses: [0, 1, 2, 3] },
    { n: 2, nombre: "Mayo – agosto", corto: "May–Ago", meses: [4, 5, 6, 7] },
    { n: 3, nombre: "Septiembre – diciembre", corto: "Sep–Dic", meses: [8, 9, 10, 11] },
  ];

  /* Valor antes de impuestos (en centavos). Una foto puede venir sin subtotal. */
  function subtotalC(f) {
    return cent(f.subtotal) || Math.max(0, cent(f.total) - cent(f.iva) - cent(f.otros_impuestos));
  }

  /* { b19, i19, b5, i5, resto }: base gravada, IVA y lo no gravado.
     Con XML sale exacto; a mano o con foto se deduce del IVA. */
  function desgloseIva(f) {
    const r = { b19: 0, i19: 0, b5: 0, i5: 0, resto: 0 };
    const sub = subtotalC(f);
    const iva = cent(f.iva);
    const det = (Array.isArray(f.iva_detalle) ? f.iva_detalle : []).filter((d) => cent(d.iva));
    if (det.length && det.reduce((s, d) => s + cent(d.iva), 0) === iva) {
      for (const d of det) {
        if (Math.abs(Number(d.tarifa) - 5) < 0.01) { r.b5 += cent(d.base); r.i5 += cent(d.iva); }
        else { r.b19 += cent(d.base); r.i19 += cent(d.iva); }
      }
    } else if (iva) {
      if (sub && Math.abs(iva / sub - 0.05) < 0.0005) { r.b5 = sub; r.i5 = iva; }
      else { r.b19 = Math.min(sub, Math.round(iva / 0.19)); r.i19 = iva; }
      // el redondeo del IVA no debe dejar centavos sueltos como «no gravado»
      if (r.b19 && Math.abs(sub - r.b19) <= 1000) r.b19 = sub;
    }
    r.resto = Math.max(0, sub - r.b19 - r.b5);
    return r;
  }

  const descontable = (f) => f.iva_tratamiento !== "costo";

  /* ---------- formulario 300 ---------- */
  const CASILLAS = [
    ["Ingresos", [
      [27, "Por operaciones gravadas al 5 %"],
      [28, "Por operaciones gravadas a la tarifa general"],
      [40, "Por operaciones no gravadas"],
      [41, "Total ingresos brutos", "t"],
      [42, "Devoluciones en ventas anuladas, rescindidas o resueltas"],
      [43, "Total ingresos netos del período", "t"],
    ]],
    ["Compras", [
      [50, "Bienes gravados al 5 %"],
      [51, "Bienes gravados a la tarifa general"],
      [52, "Servicios gravados al 5 %"],
      [53, "Servicios gravados a la tarifa general"],
      [54, "Bienes y servicios excluidos, exentos y no gravados"],
      [55, "Total compras brutas", "t"],
      [56, "Devoluciones en compras"],
      [57, "Total compras netas", "t"],
    ]],
    ["Impuesto generado", [
      [58, "A la tarifa del 5 %"],
      [59, "A la tarifa general"],
      [66, "IVA recuperado en devoluciones en compras"],
      [67, "Total impuesto generado", "t"],
    ]],
    ["Impuesto descontable", [
      [71, "Compras de bienes al 5 %"],
      [72, "Compras de bienes a la tarifa general"],
      [74, "Servicios al 5 %"],
      [75, "Servicios a la tarifa general"],
      [77, "Total impuesto pagado o facturado", "t"],
      [79, "IVA de devoluciones en ventas"],
      [81, "Total impuestos descontables", "t"],
    ]],
    ["Saldo", [
      [82, "Saldo a pagar por el período", "t"],
      [83, "Saldo a favor del período", "t"],
      [84, "Saldo a favor del período anterior"],
      [85, "Retenciones de IVA que le practicaron"],
      [88, "Total saldo a pagar", "t"],
      [89, "Total saldo a favor", "t"],
    ]],
  ];

  /* saldoAnterior en pesos. Devuelve casillas en pesos, ya redondeadas
     a miles (así se presenta) y con los totales sumados desde las
     casillas redondeadas, como lo hace el formulario. */
  function iva300({ compras, ventas, periodo, saldoAnterior = 0 }) {
    const p = CUATRIMESTRES[periodo - 1];
    const del = (lista) => lista.filter((f) => p.meses.includes(mesDe(f)));
    const cp = del(compras), vt = del(ventas);
    const c = {};
    for (const [, filas] of CASILLAS) for (const [n] of filas) c[n] = 0;
    let ivaAlCosto = 0;

    for (const v of vt.filter(revisada)) {
      const d = desgloseIva(v);
      if (esNota(v)) {
        c[42] += d.b19 + d.b5 + d.resto;
        c[79] += d.i19 + d.i5;
        c[85] -= cent(v.reteiva);
      } else {
        c[27] += d.b5; c[28] += d.b19; c[40] += d.resto;
        c[58] += d.i5; c[59] += d.i19;
        c[85] += cent(v.reteiva);
      }
    }
    for (const f of cp.filter(revisada)) {
      const d = desgloseIva(f);
      const servicio = f.clase === "servicio";
      if (esNota(f)) {
        c[56] += d.b19 + d.b5 + d.resto;
        if (descontable(f)) c[66] += d.i19 + d.i5; else ivaAlCosto -= d.i19 + d.i5;
        continue;
      }
      c[servicio ? 52 : 50] += d.b5;
      c[servicio ? 53 : 51] += d.b19;
      c[54] += d.resto;
      if (descontable(f)) {
        c[servicio ? 74 : 71] += d.i5;
        c[servicio ? 75 : 72] += d.i19;
      } else ivaAlCosto += d.i19 + d.i5;
    }

    for (const n of Object.keys(c)) c[n] = Math.round(c[n] / 100000) * 1000;
    c[84] = Math.round((Number(saldoAnterior) || 0) / 1000) * 1000;
    c[41] = c[27] + c[28] + c[40];
    c[43] = c[41] - c[42];
    c[55] = c[50] + c[51] + c[52] + c[53] + c[54];
    c[57] = c[55] - c[56];
    c[67] = c[58] + c[59] + c[66];
    c[77] = c[71] + c[72] + c[74] + c[75];
    c[81] = c[77] + c[79];
    c[82] = Math.max(0, c[67] - c[81]);
    c[83] = Math.max(0, c[81] - c[67]);
    const neto = c[82] - c[83] - c[84] - c[85];
    c[88] = Math.max(0, neto);
    c[89] = Math.max(0, -neto);

    return {
      periodo: p, casillas: c, ivaAlCosto: ivaAlCosto / 100,
      compras: cp.length, ventas: vt.length,
      comprasPend: cp.filter((f) => !revisada(f)).length,
      ventasPend: vt.filter((f) => !revisada(f)).length,
      ivaSobreTotal: vt.filter((v) => !esNota(v) && cent(v.iva) && desgloseIva(v).resto === 0).length,
      ivaSobreParte: vt.filter((v) => !esNota(v) && cent(v.iva) && desgloseIva(v).resto > 0).length,
    };
  }

  /* Los tres cuatrimestres del año. El saldo a favor pasa solo al
     siguiente, salvo que se haya escrito uno (config iva_saldo_AÑO_N). */
  function ivaDelAnio({ anio, compras, ventas, config }) {
    let previo = 0;
    return CUATRIMESTRES.map(({ n }) => {
      const escrito = String(config[`iva_saldo_${anio}_${n}`] ?? "").trim();
      const saldoAnterior = escrito !== "" ? Number(escrito) || 0 : previo;
      const r = iva300({ compras, ventas, periodo: n, saldoAnterior });
      r.saldoEscrito = escrito !== "";
      previo = r.casillas[89];
      return r;
    });
  }

  /* ---------- estado de resultados ---------- */
  const MENSUAL = {
    nomina: "Nómina (sueldos y prestaciones)",
    seguridad_social: "Seguridad social y parafiscales",
    intereses: "Intereses y gastos bancarios",
    impuestos: "Impuestos (ICA, 4×1000, predial…)",
    depreciacion: "Depreciación",
  };

  /* mensual: [{ mes: "2026-03", concepto, valor }]. Devuelve filas
     { clave, nombre, tipo: "linea"|"total", vals: [12 en pesos], total } */
  function resultados({ anio, compras, ventas, mensual, cuentas }) {
    const uso = new Map(cuentas.map((c) => [c.codigo, c]));
    const cero = () => Array(12).fill(0);
    const ing = cero(), dev = cero();
    for (const v of ventas.filter(revisada)) (esNota(v) ? dev : ing)[mesDe(v)] += subtotalC(v);

    const porCuenta = new Map();
    for (const f of compras.filter(revisada)) {
      const s = esNota(f) ? -1 : 1;
      for (const c of f.conceptos || []) {
        if (!cent(c.valor)) continue;
        if (!porCuenta.has(c.cuenta)) porCuenta.set(c.cuenta, cero());
        porCuenta.get(c.cuenta)[mesDe(f)] += s * cent(c.valor);
      }
    }
    const grupoDe = (cod) => {
      if (uso.get(cod)?.uso === "costo" || /^[67]/.test(cod)) return "costo";
      return /^53/.test(cod) ? "financiero" : "gasto";
    };
    const mens = Object.fromEntries(Object.keys(MENSUAL).map((k) => [k, cero()]));
    for (const m of mensual) {
      if (mens[m.concepto] && m.mes.startsWith(`${anio}-`)) mens[m.concepto][Number(m.mes.slice(5)) - 1] += cent(m.valor);
    }

    const filas = [];
    const poner = (clave, nombre, vals, tipo = "linea") =>
      filas.push({ clave, nombre, tipo, vals: vals.map((v) => v / 100), total: vals.reduce((a, b) => a + b, 0) / 100 });
    const suma = (listas) => listas.reduce((a, l) => a.map((v, i) => v + l[i]), cero());
    const resta = (a, b) => a.map((v, i) => v - b[i]);
    const delGrupo = (g) => [...porCuenta.keys()].filter((c) => grupoDe(c) === g).sort();
    const cuentasDe = (g) => {
      const cods = delGrupo(g);
      cods.forEach((c) => poner(c, `${c} · ${uso.get(c)?.nombre || "sin nombre"}`, porCuenta.get(c)));
      return cods.map((c) => porCuenta.get(c));
    };

    poner("ingresos", "Ventas (sin IVA)", ing);
    poner("devoluciones", "Menos: notas crédito", dev.map((v) => -v));
    const netos = resta(ing, dev);
    poner("netos", "Ingresos netos", netos, "total");
    const costo = suma(cuentasDe("costo"));
    poner("costo", "Costo de las obras", costo, "total");
    const bruta = resta(netos, costo);
    poner("bruta", "Utilidad bruta", bruta, "utilidad");
    const gCuentas = cuentasDe("gasto");
    for (const k of ["nomina", "seguridad_social", "impuestos", "depreciacion"]) poner(k, MENSUAL[k], mens[k]);
    const gasto = suma([...gCuentas, mens.nomina, mens.seguridad_social, mens.impuestos, mens.depreciacion]);
    poner("gastos", "Gastos de administración", gasto, "total");
    const oper = resta(bruta, gasto);
    poner("operacional", "Utilidad operacional", oper, "utilidad");
    const fin = suma([...cuentasDe("financiero"), mens.intereses]);
    poner("intereses", MENSUAL.intereses, mens.intereses);
    poner("financieros", "Gastos financieros", fin, "total");
    poner("utilidad", "Utilidad antes de renta", resta(oper, fin), "utilidad");

    const conDatos = cero().map((_, i) => ing[i] || dev[i] || [...porCuenta.values()].some((v) => v[i]));
    return {
      filas,
      sinRegistro: conDatos.map((x, i) => (x && !Object.values(mens).some((m) => m[i]) ? i : -1)).filter((i) => i >= 0),
      pendientes: [...compras, ...ventas].filter((f) => !revisada(f)).length,
    };
  }

  window.ContaCalculos = { CUATRIMESTRES, CASILLAS, MENSUAL, desgloseIva, subtotalC, iva300, ivaDelAnio, resultados, esNota };
})();
