/* ============================================================
   Reclamaciones · el PDF

   Carta formal: a quién va, cada daño con sus fotos, cómo nos
   afecta, qué solicitamos y las dos firmas (la nuestra ya puesta y
   el espacio de quien recibe).
   Devuelve { bytes, nombre, aviso }.

   Depende de: PdfBase, PlanCalculos y ReclamosStore (los textos).
   ============================================================ */
(function () {
  const C = window.PlanCalculos, RS = window.ReclamosStore;
  const { nuevo, COL, ML, MR, CW, ALTO, TOPE_RECIBIDO } = window.PdfBase;

  const S = 12.5, LH = 18.5;            // letra de la carta y alto del renglón
  const FOTO = { w: 206, h: 240 };      // lo más que ocupa la foto al lado del texto
  const TITULO = { s: 17, lh: 20 };

  async function carta(r, obras) {
    const numero = r.numero || "Borrador";
    const d = await nuevo(r.numero ? `Reclamación ${numero}` : "Reclamación (borrador)");
    // las fotos se traen todas a la vez; la que no llega no sale
    const danos = await Promise.all(r.danos.map(async (x) => {
      const fotos = await Promise.all(x.fotos.map(async (f) => ({ img: await d.foto(f.src), titulo: f.pie, detalle: "" })));
      return { ...x, fotos: fotos.filter((f) => f.img) };
    }));
    const sin = r.danos.flatMap((x) => x.fotos).length - danos.flatMap((x) => x.fotos).length;

    d.portada("Reclamación por daños en la cubierta", null, [numero, C.rango(r.fecha, r.fecha, true)]);
    datos(d, [["Proyecto", RS.lugar(r, obras)], ["Constructora", r.constructora], ["Dirigido a", RS.dirigida(r.dirigido_a)], ["Contrato", r.contrato]]);
    d.texto("Cordial saludo:", ML, d.y, S);
    d.y += 20;
    seguido(d, r.intro);
    d.y += 8;

    danos.forEach((x) => dano(d, x));

    const efecto = RS.efecto(r);
    if (efecto.length) {
      d.subtitulo("Cómo nos afecta", 70);
      d.y += 14;
      d.y += d.parrafo(efecto.map(([t, fuerte]) => [t, fuerte ? { p: 700, col: COL.alerta } : {}]), ML, d.y, 13.5, CW, 20);
    }

    const pide = RS.solicitudes(r).map((t) => d.renglones(t, S, CW - 20));
    if (pide.length) {
      // va en la misma hoja que las firmas: así nadie firma una hoja suelta
      const alto = 48 + pide.reduce((s, p) => s + p.length * LH + 2.5, 0);
      if (d.y + alto + 107 > TOPE_RECIBIDO) d.hoja();
      d.subtitulo("Qué solicitamos", 0);
      d.y += 14;
      pide.forEach((p, i) => {
        d.texto(`${i + 1}.`, ML, d.y, S, { p: 700, col: COL.alerta });
        p.forEach((l) => { d.renglon(l, ML + 20, d.y, S); d.y += LH; });
        d.y += 2.5;
      });
    }
    d.firmar(true);

    return {
      bytes: await d.bytes(),
      nombre: `Reclamación ${numero} ${C.lugarDe(r, obras).nombre}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() + ".pdf",
      aviso: sin && `${sin === 1 ? "Una foto no cargó y no salió" : `${sin} fotos no cargaron y no salieron`} en el PDF. Cierra y vuelve a abrirlo.`,
    };
  }

  /* de a dos por renglón; los que están vacíos no salen */
  function datos(d, pares) {
    const COLS = [[ML, 180], [ML + 268, CW - 346]], LLAVE = 78;
    const llenos = pares.filter(([, v]) => v);
    d.y += 2;
    for (let i = 0; i < llenos.length; i += 2) {
      const altos = llenos.slice(i, i + 2).map(([k, v], c) => {
        const [x, an] = COLS[c];
        d.texto(k, x, d.y, 12, { col: COL.gris });
        // si va solo en su renglón, usa todo el ancho
        return d.parrafo([[v, { p: 600 }]], x + LLAVE, d.y, 12, llenos.length - i === 1 ? CW - LLAVE : an, 16);
      });
      d.y += Math.max(...altos) + 4;
    }
    d.y -= 6;
    d.linea(ML, d.y, MR, d.y);
    d.y += 26;
  }

  /* párrafo a todo el ancho que sí puede pasar de una hoja a otra */
  function seguido(d, t) {
    for (const l of d.renglones(t, S, CW)) {
      d.cabe(0);
      d.renglon(l, ML, d.y, S);
      d.y += LH;
    }
  }

  /* Con una foto, va al lado del texto. Con varias, debajo y con su forma real. */
  function dano(d, { titulo, texto, fotos }) {
    const t = (an) => d.renglones([[titulo, { p: 700, col: COL.marino }]], TITULO.s, an);
    const pintarTitulo = (r) => { r.forEach((l, i) => d.renglon(l, ML, d.y + 18 + i * TITULO.lh, TITULO.s)); return 41 + (r.length - 1) * TITULO.lh; };

    if (fotos.length === 1) {
      const [{ img, titulo: pie }] = fotos;
      const e = Math.min(FOTO.w / img.width, FOTO.h / img.height), w = img.width * e, h = img.height * e;
      const an = CW - w - 30, rt = t(an), rx = d.renglones(texto, S, an), rp = d.resumido(pie, 10.5, 400, w, 2).filter(Boolean);
      const alto = Math.max(h + rp.length * 13 + 17, 41 + (rt.length - 1) * TITULO.lh + rx.length * LH);
      if (alto < ALTO) {
        d.cabe(alto);
        d.pintarFoto(img, MR - w, d.y, w, h);
        rp.forEach((v, i) => d.texto(v, MR - w + 1, d.y + h + 14 + i * 13, 10.5, { col: COL.gris }));
        const y = d.y + pintarTitulo(rt);
        rx.forEach((l, i) => d.renglon(l, ML, y + i * LH, S));
        d.y += alto;
        return;
      }
    }

    const rt = t(CW), altoTexto = 41 + (rt.length - 1) * TITULO.lh + d.renglones(texto, S, CW).length * LH;
    d.cabe(Math.min(altoTexto + (fotos.length ? 240 : 0), ALTO - 1));   // que las fotos no queden lejos de su texto
    d.y += pintarTitulo(rt);
    seguido(d, texto);
    if (fotos.length) d.mosaico(fotos, false);
    d.y += 6;
  }

  window.ReclamosPDF = { carta };
})();
