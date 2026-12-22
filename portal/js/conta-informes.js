/* ============================================================
   Contabilidad · IVA (borrador del formulario 300) y Resultados

   Los números salen de ContaCalculos; aquí solo se muestran y se
   guardan los dos datos que se escriben a mano: el saldo a favor
   anterior y el registro mensual (nómina, seguridad social…).
   ============================================================ */
(function () {
  const { $, $$, esc, ui, est, MESES, MES_CORTO } = window.ContaBase;
  const A = window.ContaAsiento, K = window.ContaCalculos;
  let periodo = Math.floor(new Date().getMonth() / 4) + 1;

  /* ---------- IVA ---------- */
  function avisosIva(r) {
    const av = [];
    const pend = [r.comprasPend && `${r.comprasPend} compra${r.comprasPend === 1 ? "" : "s"}`,
      r.ventasPend && `${r.ventasPend} venta${r.ventasPend === 1 ? "" : "s"}`].filter(Boolean);
    if (pend.length) av.push(["alerta", `Falta revisar ${pend.join(" y ")} de este período: todavía no están sumadas.`]);
    if (!r.ventas) av.push(["alerta", "No hay ventas en este período. Súbelas en la sección «Ventas»."]);
    if (est.config.iva_base !== "total") {
      if (r.ivaSobreTotal) av.push(["alerta", `${r.ivaSobreTotal} venta${r.ivaSobreTotal === 1 ? " cobra" : "s cobran"} IVA sobre todo el valor, no sobre la utilidad. Revisa si el IVA de los materiales de ese trabajo se puede descontar.`]);
      av.push(["info", "Confírmalo con tu contador: la DIAN dice que impermeabilizar para mantener un edificio no es construcción y paga IVA sobre todo el valor (concepto 003524 int. 415 de 2025; oficio 16896 int. 1785 de 2026). Si aplica, cámbialo en Ajustes → General."]);
    } else if (r.ivaSobreParte) {
      av.push(["alerta", `${r.ivaSobreParte} venta${r.ivaSobreParte === 1 ? " cobra" : "s cobran"} IVA solo sobre una parte del valor. El IVA de los costos de ese trabajo no se descuenta.`]);
    }
    if (r.ivaAlCosto) av.push(["info", `IVA de compras que no se descuenta porque se sumó al costo: ${A.fmtPesos(r.ivaAlCosto)}.`]);
    return av.map(([c, t]) => `<p class="cf-aviso ${c}">${esc(t)}</p>`).join("");
  }

  function pintarIva() {
    const todos = K.ivaDelAnio({ anio: est.anio, compras: est.facturas, ventas: est.ventas, config: est.config });
    const r = todos[periodo - 1], c = r.casillas;
    const clave = `iva_saldo_${est.anio}_${periodo}`;
    const paga = c[88] > 0;
    const panel = $("#conta-panel");
    panel.innerHTML = `
      <div class="conta-tabs" role="tablist" aria-label="Cuatrimestre">${K.CUATRIMESTRES.map((p) => `
        <button type="button" class="nf-tab ${p.n === periodo ? "on" : ""}" role="tab" aria-selected="${p.n === periodo}" data-periodo="${p.n}">${p.corto}</button>`).join("")}</div>
      <div class="conta-resumen">
        <div class="cr-item"><small>IVA generado</small><strong>${A.fmtPesos(c[67])}</strong></div>
        <div class="cr-item"><small>IVA descontable</small><strong>${A.fmtPesos(c[81])}</strong></div>
        <div class="cr-item"><small>ReteIVA y saldo anterior</small><strong>${A.fmtPesos(c[84] + c[85])}</strong></div>
        <div class="cr-item ${paga ? "alerta" : ""}"><small>${paga ? "Por pagar (borrador)" : "A favor (borrador)"}</small><strong>${A.fmtPesos(paga ? c[88] : c[89])}</strong></div>
      </div>
      ${avisosIva(r)}
      <form class="ci-saldo" id="ci-saldo">
        <label class="field"><span>Saldo a favor del período anterior (casilla 84)</span>
          <input type="text" inputmode="decimal" id="ci-saldo-valor" value="${r.saldoEscrito ? esc(A.fmt.format(c[84])) : ""}" placeholder="${esc(A.fmt.format(c[84]))}" />
          <small class="field-hint">${periodo === 1 ? "Cópialo de la declaración sept–dic del año pasado." : "Vacío: pasa solo desde el borrador anterior. Escríbelo si la declaración presentada dice otra cosa."}</small></label>
        <button type="submit" class="btn btn-ghost">Guardar</button>
      </form>
      <div class="conta-tabla-wrap"><table class="conta-tabla ci-300">
        <thead><tr><th>Casilla</th><th>Concepto</th><th class="num">Valor</th></tr></thead>
        ${K.CASILLAS.map(([grupo, filas]) => `<tbody>
          <tr class="ci-grupo"><th colspan="3" scope="rowgroup">${grupo}</th></tr>
          ${filas.map(([n, t, tipo]) => `<tr class="${tipo ? "total" : ""} ${c[n] ? "" : "cero"}"><td>${n}</td><td>${t}</td>
            <td class="num">${A.fmtPesos(c[n])}</td></tr>`).join("")}</tbody>`).join("")}
      </table></div>
      <p class="field-hint">Valores redondeados a miles, como en el formulario. Las casillas que no están aquí van en cero.</p>`;

    $$("[data-periodo]", panel).forEach((b) => b.addEventListener("click", () => { periodo = Number(b.dataset.periodo); pintarIva(); }));
    $("#ci-saldo").addEventListener("submit", async (e) => {
      e.preventDefault();
      const txt = $("#ci-saldo-valor").value.trim();
      const valor = txt === "" ? "" : String(Math.max(0, A.parseMonto(txt)));
      try {
        await ContaStore.guardarConfig({ [clave]: valor });
        est.config[clave] = valor;
        ui().toast("Saldo guardado.");
        pintarIva();
      } catch (ex) { ui().toast(ex.message || "No se pudo guardar.", "error"); }
    });
  }

  /* ---------- resultados ---------- */
  const claveMes = () => `${est.anio}-${String(est.mes + 1).padStart(2, "0")}`;
  const miles = (v) => (v ? A.fmt.format(Math.round(v)) : "–");

  function pintarResultados() {
    const r = K.resultados({ anio: est.anio, compras: est.facturas, ventas: est.ventas, mensual: est.mensual, cuentas: est.cuentas });
    const actual = Object.fromEntries(est.mensual.filter((m) => m.mes === claveMes()).map((m) => [m.concepto, m.valor]));
    const fila = (k) => r.filas.find((f) => f.clave === k);
    const util = fila("utilidad");
    const visibles = r.filas.filter((f) => f.tipo !== "linea" || f.vals.some((v) => v));
    const panel = $("#conta-panel");
    const tarjeta = (t, v, alerta) => `<div class="cr-item ${alerta ? "alerta" : ""}"><small>${t}</small><strong>${A.fmtPesos(Math.round(v))}</strong></div>`;
    panel.innerHTML = `
      <div class="conta-resumen">
        ${tarjeta(`Ingresos ${MESES[est.mes].toLowerCase()}`, fila("netos").vals[est.mes])}
        ${tarjeta(`Utilidad ${MESES[est.mes].toLowerCase()}`, util.vals[est.mes], util.vals[est.mes] < 0)}
        ${tarjeta(`Ingresos ${est.anio}`, fila("netos").total)}
        ${tarjeta(`Utilidad ${est.anio}`, util.total, util.total < 0)}
      </div>
      ${r.pendientes ? `<p class="cf-aviso alerta">Falta revisar ${r.pendientes} documento${r.pendientes === 1 ? "" : "s"} de ${est.anio}: todavía no están sumados.</p>` : ""}
      ${r.sinRegistro.length ? `<p class="cf-aviso alerta">Sin nómina ni otros gastos del mes: ${r.sinRegistro.map((i) => MESES[i].toLowerCase()).join(", ")}. La utilidad de esos meses puede salir más alta que la real.</p>` : ""}
      <form class="ci-mensual" id="ci-mensual">
        <h3>Registro de ${MESES[est.mes].toLowerCase()} ${est.anio}</h3>
        <p class="field-hint">Lo que no llega como factura. No repitas lo que ya subiste en Compras.</p>
        <div class="ci-campos">${Object.entries(K.MENSUAL).map(([k, t]) => `<label class="field"><span>${t}</span>
          <input type="text" inputmode="decimal" data-m="${k}" value="${actual[k] ? esc(A.fmt.format(actual[k])) : ""}" placeholder="0" /></label>`).join("")}</div>
        <button type="submit" class="btn btn-primary">Guardar ${MESES[est.mes].toLowerCase()}</button>
      </form>
      <h3 class="conta-sub">Estado de resultados ${est.anio}</h3>
      <div class="conta-tabla-wrap"><table class="conta-tabla ci-pyg">
        <thead><tr><th>Concepto</th>${MES_CORTO.map((m, i) => `<th class="num ${i === est.mes ? "mes" : ""}">${m}</th>`).join("")}<th class="num">Total</th></tr></thead>
        <tbody>${visibles.map((f) => `<tr class="${f.tipo}"><th scope="row">${esc(f.nombre)}</th>
          ${f.vals.map((v, i) => `<td class="num ${v < 0 ? "mal" : ""} ${i === est.mes ? "mes" : ""}">${miles(v)}</td>`).join("")}
          <td class="num ${f.total < 0 ? "mal" : ""}"><b>${miles(f.total)}</b></td></tr>`).join("")}</tbody>
      </table></div>
      <p class="field-hint">Borrador para decidir, no es un estado financiero oficial. No resta el impuesto de renta.</p>`;

    // en pantallas angostas, deja a la vista el mes elegido
    const thMes = $(".ci-pyg thead .mes", panel), fijo = $(".ci-pyg thead th", panel);
    const caja = thMes.closest(".conta-tabla-wrap");
    if (thMes.offsetLeft + thMes.offsetWidth > caja.clientWidth) caja.scrollLeft = thMes.offsetLeft - fijo.offsetWidth;

    $$("[data-m]", panel).forEach((el) => el.addEventListener("blur", () => {
      const v = A.parseMonto(el.value);
      el.value = v > 0 ? A.fmt.format(v) : "";
    }));
    $("#ci-mensual").addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = $("button", e.target);
      const mes = claveMes();
      const valores = Object.fromEntries($$("[data-m]", e.target).map((el) => [el.dataset.m, Math.max(0, A.parseMonto(el.value))]));
      b.disabled = true;
      try {
        await ContaStore.guardarMensual(mes, valores);
        est.mensual = est.mensual.filter((m) => m.mes !== mes)
          .concat(Object.entries(valores).map(([concepto, valor]) => ({ mes, concepto, valor })));
        ui().toast(`Registro de ${MESES[Number(mes.slice(5)) - 1].toLowerCase()} guardado.`);
        pintarResultados();
      } catch (ex) { ui().toast(ex.message || "No se pudo guardar.", "error"); b.disabled = false; }
    });
  }

  window.ContaInformes = { pintarIva, pintarResultados };
})();
