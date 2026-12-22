/* ============================================================
   Contabilidad · lector de facturas electrónicas DIAN (UBL 2.1)

   Lee el ZIP que manda el proveedor (AttachedDocument con la
   factura adentro) o el XML suelto, sin IA y sin errores de
   lectura: los valores salen del XML tal cual.

   ContaXML.leer(file) → {
     tipo: "factura_electronica" | "nota_credito", numero, cufe, fecha,
     afecta (nota crédito: número de la factura que corrige),
     proveedor: { nit, dv, tipo_doc, nombre, direccion, ciudad, telefono, correo },
     cliente: { …igual }, cliente_nit, items: [{ descripcion, valor }],
     subtotal, iva, iva_detalle: [{ tarifa, base, iva }], otros_impuestos, total,
     retenciones: { retefuente, reteiva, reteica }, forma_pago
   }
   Las notas crédito vienen con valores positivos. Las notas débito
   se rechazan (todavía no entran).
   ============================================================ */
(function () {
  /* hijos directos por nombre local, sin importar el prefijo (cbc:, cac:) */
  const hijos = (el, nombre) => (el ? Array.from(el.children).filter((c) => c.localName === nombre) : []);
  const hijo = (el, nombre) => hijos(el, nombre)[0] || null;
  /* sigue una ruta de hijos directos: ruta(party, "PartyTaxScheme", "CompanyID") */
  function ruta(el, ...nombres) {
    let actual = el;
    for (const n of nombres) {
      actual = hijo(actual, n);
      if (!actual) return null;
    }
    return actual;
  }
  const texto = (el) => (el ? el.textContent.trim() : "");
  const num = (el) => {
    const v = parseFloat(texto(el));
    return Number.isFinite(v) ? v : 0;
  };

  function parsearXml(str) {
    const doc = new DOMParser().parseFromString(str.replace(/^\uFEFF/, ""), "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("El XML está dañado.");
    return doc.documentElement;
  }

  /* Del AttachedDocument saca la factura que viene incrustada como texto */
  function facturaIncrustada(raiz) {
    const descripciones = raiz.getElementsByTagNameNS("*", "Description");
    for (const d of Array.from(descripciones)) {
      const t = d.textContent.trim();
      if (t.startsWith("<") && /<(\w+:)?(Invoice|CreditNote|DebitNote)[\s>]/.test(t)) return parsearXml(t);
    }
    return null;
  }

  function datosTercero(party) {
    const esquema = hijo(party, "PartyTaxScheme");
    const legal = hijo(party, "PartyLegalEntity");
    const idEl = ruta(esquema, "CompanyID") || ruta(legal, "CompanyID");
    const direccion = ruta(party, "PhysicalLocation", "Address") || ruta(esquema, "RegistrationAddress");
    const contacto = hijo(party, "Contact");
    return {
      nit: texto(idEl).replace(/\D/g, ""),
      dv: idEl ? (idEl.getAttribute("schemeID") || "").replace(/\D/g, "") : "",
      tipo_doc: idEl ? (idEl.getAttribute("schemeName") || "31") : "31",
      nombre: texto(ruta(esquema, "RegistrationName")) || texto(ruta(legal, "RegistrationName"))
        || texto(ruta(party, "PartyName", "Name")),
      direccion: texto(ruta(direccion, "AddressLine", "Line")),
      ciudad: texto(ruta(direccion, "CityName")),
      telefono: texto(ruta(contacto, "Telephone")),
      correo: texto(ruta(contacto, "ElectronicMail")),
    };
  }

  function leerFactura(inv) {
    const tipoRaiz = inv.localName;
    if (tipoRaiz === "DebitNote") throw new Error("Es una nota débito: todavía no se contabilizan en el portal.");
    if (tipoRaiz !== "Invoice" && tipoRaiz !== "CreditNote") throw new Error("Este XML no es una factura electrónica.");
    const nota = tipoRaiz === "CreditNote";

    const proveedor = datosTercero(ruta(inv, "AccountingSupplierParty", "Party"));
    const cliente = datosTercero(ruta(inv, "AccountingCustomerParty", "Party"));

    /* impuestos del documento: 01 IVA (descontable); el resto (04 INC,
       bolsas, etc.) no se descuenta y se suma al gasto */
    let iva = 0;
    let otros = 0;
    const porTarifa = new Map();
    for (const tt of hijos(inv, "TaxTotal")) {
      for (const sub of hijos(tt, "TaxSubtotal")) {
        const id = texto(ruta(sub, "TaxCategory", "TaxScheme", "ID"));
        const valor = num(hijo(sub, "TaxAmount"));
        if (id === "01") {
          iva += valor;
          // la base manda: con AIU el IVA va solo sobre la utilidad
          const tarifa = num(ruta(sub, "TaxCategory", "Percent"));
          const t = porTarifa.get(tarifa) || { tarifa, base: 0, iva: 0 };
          t.base += num(hijo(sub, "TaxableAmount"));
          t.iva += valor;
          porTarifa.set(tarifa, t);
        } else otros += valor;
      }
    }

    /* retenciones que el emisor informó en la factura (no cambian el total) */
    const retenciones = { retefuente: 0, reteiva: 0, reteica: 0 };
    const RETE = { "05": "reteiva", "06": "retefuente", "07": "reteica" };
    for (const wt of hijos(inv, "WithholdingTaxTotal")) {
      for (const sub of hijos(wt, "TaxSubtotal")) {
        const k = RETE[texto(ruta(sub, "TaxCategory", "TaxScheme", "ID"))];
        if (k) retenciones[k] = Math.round((retenciones[k] + num(hijo(sub, "TaxAmount"))) * 100) / 100;
      }
    }

    const tot = hijo(inv, "LegalMonetaryTotal");
    const lineas = num(hijo(tot, "LineExtensionAmount"));
    const descuentos = num(hijo(tot, "AllowanceTotalAmount"));
    const cargos = num(hijo(tot, "ChargeTotalAmount"));
    /* el valor de la factura (sin restar anticipos, que no cambian el gasto) */
    const total = num(hijo(tot, "PayableAmount")) + num(hijo(tot, "PrePaidAmount"))
      || num(hijo(tot, "TaxInclusiveAmount")) - descuentos + cargos;

    const items = hijos(inv, nota ? "CreditNoteLine" : "InvoiceLine").map((l) => ({
      descripcion: texto(ruta(l, "Item", "Description")),
      valor: num(hijo(l, "LineExtensionAmount")),
    })).filter((it) => it.descripcion);

    const medio = texto(ruta(inv, "PaymentMeans", "ID"));

    return {
      tipo: nota ? "nota_credito" : "factura_electronica",
      afecta: nota ? texto(ruta(inv, "BillingReference", "InvoiceDocumentReference", "ID")) : "",
      numero: texto(hijo(inv, "ID")),
      cufe: texto(hijo(inv, "UUID")),
      fecha: texto(hijo(inv, "IssueDate")),
      proveedor,
      cliente,
      cliente_nit: cliente.nit,
      items,
      subtotal: Math.round((lineas - descuentos + cargos) * 100) / 100,
      iva: Math.round(iva * 100) / 100,
      iva_detalle: [...porTarifa.values()].filter((t) => t.iva).map((t) => ({
        tarifa: t.tarifa, base: Math.round(t.base * 100) / 100, iva: Math.round(t.iva * 100) / 100,
      })),
      retenciones,
      otros_impuestos: Math.round(otros * 100) / 100,
      total: Math.round(total * 100) / 100,
      forma_pago: medio === "1" ? "contado" : medio === "2" ? "credito" : "",
    };
  }

  /* Un XML: factura directa o AttachedDocument con la factura adentro */
  function leerTexto(str) {
    const raiz = parsearXml(str);
    if (raiz.localName === "AttachedDocument") {
      const inv = facturaIncrustada(raiz);
      if (!inv) throw new Error("El XML no trae la factura adentro.");
      return leerFactura(inv);
    }
    if (raiz.localName === "ApplicationResponse") throw new Error("Este XML es la respuesta de la DIAN, no la factura.");
    return leerFactura(raiz);
  }

  async function leer(file) {
    const nombre = (file.name || "").toLowerCase();
    if (nombre.endsWith(".xml")) return leerTexto(await file.text());
    if (!nombre.endsWith(".zip")) throw new Error("Solo se leen archivos .zip o .xml de la DIAN.");
    if (!window.JSZip) throw new Error("No cargó el lector de ZIP. Revisa la conexión.");
    const zip = await window.JSZip.loadAsync(file);
    const xmls = Object.values(zip.files).filter((f) => !f.dir && f.name.toLowerCase().endsWith(".xml"));
    if (!xmls.length) throw new Error("El ZIP no trae ningún XML de factura.");
    let ultimoError = null;
    for (const f of xmls) {
      try { return leerTexto(await f.async("string")); }
      catch (e) { ultimoError = e; }
    }
    throw ultimoError || new Error("No se encontró la factura dentro del ZIP.");
  }

  window.ContaXML = { leer, leerTexto };
})();
