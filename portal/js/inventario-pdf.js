/* ============================================================
   Inventario · el PDF

   Lo que hay en una obra, o en todas: cada sitio con su dibujo y
   debajo sus artículos. Dice cuándo cambió cada cosa, no quién
   (eso queda en el portal y en el Excel).
   Devuelve { bytes, nombre }.

   Depende de: PdfBase, PlanCalculos e InventarioStore (los textos).
   ============================================================ */
(function () {
  const C = window.PlanCalculos, I = window.InventarioStore;
  const { nuevo, color, COL, ML, MR, ALTO } = window.PdfBase;

  const X = ML + 62;                    // el dibujo queda a la izquierda
  const S = 13, FILA = 27, E = .74;     // letra, alto de la fila y escala del dibujo
  const FECHA = 96;

  /* los tonos de la torre salen del color de la obra, como en la pantalla */
  const mezcla = (hex, parte, con) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * parte + con * (1 - parte)).toString(16).padStart(2, "0")).join("");
  const tonos = (o) => Object.fromEntries(Object.entries({ izq: o, der: mezcla(o, .74, 0), borde: mezcla(o, .42, 255), fondo: mezcla(o, .78, 255),
    techo: mezcla(o, .16, 255), vent: mezcla(o, .38, 255), ventder: mezcla(o, .62, 255), sombra: mezcla(o, .2, 255) }).map(([k, v]) => [k, color(v)]));

  function dibujar(d, de, tono, x, y) {
    for (const [parte, trazo] of I.dibujo(de)) d.trazo(trazo, x, y, E, { color: parte === "luz" ? COL.naranja : tono[parte] });
    if (de.torre) d.texto(String(de.torre), x + 24 * E, y + 19.2 * E, de.torre > 99 ? 7 : 9.5, { p: 800, centro: true, col: de.apto ? tono.der : COL.marino });
  }

  /* obra: la escogida, o null si van todas */
  async function hacer({ todo, obras, obra }) {
    const d = await nuevo(obra ? `Inventario de ${obra === I.OTROS ? "otros lugares" : obra.nombre}` : "Inventario de todas las obras");
    d.portada(d.titulo, I.frase(todo, obras, !obra).map(([t, fuerte]) => [t, fuerte ? { p: 700, col: COL.alerta } : {}]), ["Inventario de obra", C.rango(C.hoy(), C.hoy(), true)]);

    // las columnas se acomodan a la cantidad y a la unidad más largas
    const w = Math.max(18, ...todo.map((i) => d.ancho(I.numero.format(i.cantidad), 15, 700)));
    const u = Math.min(126, Math.max(0, ...todo.map((i) => d.ancho(d.limpio(I.unidad(i.cantidad, i.unidad)), 12))));
    const NOMBRE = X + w + 5 + u + 16, AN = MR - FECHA - NOMBRE;

    const filaDe = (i) => {
      const bajo = I.poco(i), nota = bajo ? I.avisoPoco(i) : I.TIPOS[i.tipo], p = bajo ? 600 : 400;
      const nombre = d.renglones([[i.articulo, { p: 600 }]], S, AN), ultimo = nombre.at(-1).f.at(-1);
      const fin = ultimo[1] + d.ancho(ultimo[0], S, 600) + 9, cabe = fin + d.ancho(nota, 11.5, p) <= AN;
      return { i, bajo, nota, p, nombre, fin, cabe, alto: FILA + (nombre.length - 1 + !cabe) * 16 };
    };
    const encabezado = () => d.texto("Último cambio", MR, d.y, 10.5, { fin: true, col: COL.gris });

    for (const g of I.grupos(todo, obras)) {
      const tono = tonos(g.obra.color);
      if (!obra) {
        const primero = filaDe(g.sitios[0].articulos[0]);
        d.cabe(64 + primero.alto + 30);
        d.y += 26;
        d.texto(d.cortar(g.obra.nombre, 21, 800, 330), ML - 1, d.y, 21, { p: 800, col: color(g.obra.color) });
        encabezado();
        d.y += 6;
      } else { d.y += 20; encabezado(); d.y -= 8; }

      for (const s of g.sitios) {
        const filas = s.articulos.map(filaDe), titulo = d.renglones([[s.nombre, { p: 800, col: COL.marino }]], 17, MR - X), cabeza = 26 + titulo.length * 20;
        const alto = cabeza + filas.reduce((n, f) => n + f.alto, 0);
        // el sitio va junto si cabe en una hoja; si no, al menos con dos filas
        d.cabe(Math.max(74, alto < ALTO ? alto : cabeza + filas[0].alto + filas[1].alto));
        const arriba = d.y, hoja = d.p;
        dibujar(d, s.de, tono, ML, s.de.torre ? d.y + 6 : d.y - 12);
        d.y += 24;
        titulo.forEach((l, k) => d.renglon(l, X, d.y + k * 20, 17));
        d.y += 2 + titulo.length * 20;
        filas.forEach((f, n) => {
          if (d.cabe(f.alto)) {
            d.texto(d.cortar(`${s.nombre} (sigue)`, 13, 700, MR - X - 90), X, d.y + 4, 13, { p: 700, col: COL.marino });
            d.y += 4; encabezado(); d.y += 22;
          } else if (n) d.linea(X, d.y - 17.5, MR, d.y - 17.5);
          const { i } = f, col = f.bajo ? COL.alerta : COL.tinta;
          d.texto(I.numero.format(i.cantidad), X + w, d.y, 15, { p: 700, col, fin: true });
          d.texto(d.cortar(I.unidad(i.cantidad, i.unidad), 12, 400, 126), X + w + 5, d.y, 12, { col: f.bajo ? COL.alerta : COL.gris });
          f.nombre.forEach((l, k) => d.renglon(l, NOMBRE, d.y + k * 16, S));
          const y = d.y + (f.nombre.length - 1) * 16;
          d.texto(f.nota, NOMBRE + (f.cabe ? f.fin : 0), f.cabe ? y : y + 16, 11.5, { p: f.p, col: f.bajo ? COL.alerta : COL.gris });
          const cuando = I.dia(i.cambio_el);
          d.texto(C.rango(cuando, cuando, cuando.slice(0, 4) !== C.hoy().slice(0, 4)).replace(/ de (\d{4})$/, " $1"), MR, d.y, 11.5, { fin: true, col: COL.gris });
          d.y += f.alto;
        });
        d.y -= 10;
        if (d.p === hoja) d.y = Math.max(d.y, arriba + 72);   // que no se monte en el dibujo del que sigue
      }
    }
    d.firmar();
    return { bytes: await d.bytes(), nombre: `${d.titulo.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()} ${C.hoy()}.pdf` };
  }

  window.InventarioPDF = { hacer };
})();
