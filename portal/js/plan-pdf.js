/* ============================================================
   Plan semanal · los dos PDF

   trabajador: lo que le toca a una persona, toda la semana o un
   solo día, en letra que se lee bien en el celular.
   jefe: el informe de la semana, con lo hecho, lo pendiente y las
   fotos.
   Devuelven { bytes, nombre, aviso }. Quien los pide decide si se
   ven, se bajan o se mandan.

   Depende de: PdfBase (la hoja de la marca) y PlanCalculos.
   ============================================================ */
(function () {
  const C = window.PlanCalculos;
  const { nuevo, color, COL, ML, MR, CW, ALTO } = window.PdfBase;

  const fuerte = (col) => ({ p: 700, col });
  const MARCAS = { hecho: fuerte(COL.hecho), pendiente: fuerte(COL.alerta) };
  /* las frases de PlanCalculos ([texto, marca]) con su letra y su color */
  const conLetra = (partes) => partes.map(([t, m]) => [t, m ? MARCAS[m] || fuerte(color(m)) : {}]);

  /* sin los signos que Windows no deja poner en un archivo */
  const archivo = (t) => `${t.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()}.pdf`;

  /* ============================================================
     PLAN DE UN TRABAJADOR
     A la izquierda el día, en el medio su gota con el número y a la
     derecha lo que toca. Los días seguidos en lo mismo van juntos.
     ============================================================ */
  const RIEL = 158, X = 194, AN = MR - X, R = 12, AN_DIA = 84;
  const FIRMA = 77;   // lo que tiene que quedar libre debajo para que la firma quepa en la hoja

  async function trabajador({ semana, trabajador: { id, nombre }, obras, dia }) {
    const { lunes } = semana;
    const suyos = semana.trabajos.filter((t) => t.trabajador_id === id);
    const dias = dia ? [dia] : C.diasDe(semana.domingo);
    const fechas = (ds, conAnio) => C.rango(C.fechaDe(lunes, ds[0]), C.fechaDe(lunes, ds[ds.length - 1]), conAnio);
    const titulo = `Plan de ${nombre}, ${dia ? `${C.DIAS[dia]} ` : ""}${fechas(dias)}`;
    const d = await nuevo(titulo);

    if (dia) {
      const l = C.lugarDe(suyos.find((t) => t.dias.includes(dia)), obras);
      d.portada(`${nombre}, tu trabajo del ${C.DIAS[dia]}`, conLetra([["Ese día estás en "], [l.nombre, l.color], ["."]]),
        ["Plan del día", fechas(dias, true)]);
    } else {
      d.portada(`${nombre}, esta es tu semana`, conLetra(C.fraseTrabajador(suyos, semana.domingo, obras)),
        ["Plan de trabajo", fechas(dias, true)]);
    }

    d.y += 29;
    const bloques = C.bloques(suyos, dias).map(({ t, dias: ds }) => {
      const l = t && C.lugarDe(t, obras), filas = t ? contenido(d, t, l) : [];
      const alto = ds.length * 40;
      return { t, ds, l, filas, alto: t ? Math.max(filas.reduce((s, f) => s + f[0], 3), alto) + 16 : alto };
    });
    // para que la firma no quede sola en otra hoja, lo último va con ella:
    // desde el último trabajo o, si no cabe todo, desde los días que siguen
    const cola = (i) => bloques.slice(i).reduce((s, b) => s + b.alto + 7, FIRMA + (semana.aviso ? 30 : 0));
    let junto = Math.max(1, bloques.findLastIndex((b) => b.t));
    while (junto < bloques.length && cola(junto) > ALTO) junto++;

    let ant = null;   // la última gota: si sigue en la misma obra, se unen
    for (const [num, { t, ds, l, filas, alto }] of bloques.entries()) {
      const col = t ? color(l.color) : COL.libre, n = ds.length;
      const entero = alto <= ALTO;                       // si no cabe ni en una hoja sola, sigue en la otra
      const paso = !t || !entero ? 40 : n > 1 ? Math.min(72, (alto - 46) / (n - 1)) : 0;
      if (d.cabe(num === junto ? cola(num) : entero ? alto : Math.max(120, n * 40))) ant = null;
      const y = d.y;

      if (t && ant && ant.clave === l.clave) d.linea(RIEL, ant.y + R + 5, RIEL, y - 5 - R * 2.2, 3, col);
      ds.forEach((x, i) => {
        const gy = y - 5 + i * paso;
        if (i && paso > 56) d.linea(RIEL, gy - paso + R + 5, RIEL, gy - R * 2.2, 3, col);
        d.gota(RIEL, gy, R, col, !t);
        d.texto(String(C.numero(lunes, x)), RIEL, gy + 4.6, 13, { centro: true, p: 700, col: t ? COL.blanco : COL.gris });
        ant = { clave: l?.clave, y: gy };
      });

      const nombres = C.mayuscula(C.DIAS[ds[0]]) + (n > 1 ? `${n > 2 ? " a " : " y "}${C.DIAS[ds[n - 1]]}` : "");
      const h = d.parrafo([[nombres, { p: 700 }]], ML, y, 13.5, AN_DIA, 16);
      d.parrafo([[fechas(ds), { col: COL.gris }]], ML, y + h - 1, 11, AN_DIA, 14);

      if (!t) d.texto("Libre", X, y, 15, { p: 600, col: COL.gris });
      for (const [alto1, pintar] of filas) {
        if (!entero && d.cabe(4)) ant = null;
        pintar(d.y);
        d.y += alto1;
      }
      d.y = entero ? y + alto + 7 : d.y + 26;
    }

    if (semana.aviso) {
      const ojo = [["Ojo: ", fuerte(COL.alerta)], ["puede haber un cambio de obra en la mañana o en la tarde. Te avisamos antes."]];
      d.cabe(30 + FIRMA);
      d.y += 8;
      d.pastilla(ML - 4, d.y - 5, ojo.reduce((s, [v, o = {}]) => s + d.ancho(v, 12, o.p), 32), 29, 14.5, COL.crema);
      d.parrafo(ojo, ML + 12, d.y + 13.8, 12, CW);
      d.y += 22;
    }
    d.firmar();
    return { bytes: await d.bytes(), nombre: archivo(titulo) };
  }

  /* Lo que va a la derecha del día, renglón por renglón: [alto, pintar(y)].
     Así se sabe cuánto ocupa antes de dibujarlo. */
  function contenido(d, t, l) {
    const out = [], col = color(l.color);
    const parrafo = (partes, s, lh, hasta) => {          // hasta: aire antes de lo que sigue
      const r = d.renglones(partes, s, AN);
      r.forEach((x, i) => out.push([i < r.length - 1 ? lh : hasta, (y) => d.renglon(x, X, y, s)]));
    };

    // la obra en grande y las torres al lado; si no caben, debajo
    const s = d.ajustar(l.nombre, 20, 15, 800, AN), a = d.ancho(d.limpio(l.nombre), s, 800) + 8;
    if (!l.torres || a + d.ancho(l.torres, 14, 500) > AN) {
      parrafo([[l.nombre, { p: 800, col }]], s, s * 1.15, l.torres ? 19 : 22);
      if (l.torres) parrafo([[l.torres, { p: 500 }]], 14, 18, 21);
    } else {
      out.push([22, (y) => {
        d.texto(l.nombre, X, y, s, { p: 800, col });
        d.texto(l.torres, X + a, y, 14, { p: 500 });
      }]);
    }

    parrafo(t.tarea, 13, 18.5, 22.5);

    // cada cosa por revisar lleva un círculo para marcarla a mano
    if (t.revisar.length) {
      const x0 = X + d.ancho("Revisar:", 11.5, 700) + 10, filas = [[]];
      let x = x0;
      for (const r of t.revisar) {
        const an = 16 + d.ancho(d.limpio(r), 11.5);
        if (x > x0 && x + an > MR) { filas.push([]); x = x0; }
        filas[filas.length - 1].push([r, x]);
        x += an + 16;
      }
      filas.forEach((f, i) => out.push([i < filas.length - 1 ? 17 : 19, (y) => {
        if (!i) d.texto("Revisar:", X, y, 11.5, { p: 700 });
        for (const [r, rx] of f) { d.circulo(rx + 5.5, y - 4, 5.5); d.texto(r, rx + 16, y, 11.5); }
      }]));
    }
    if (t.materiales) parrafo([["Materiales: ", { p: 700 }], [t.materiales]], 11.5, 16, 19);
    if (t.notas) parrafo([["Nota: ", { p: 700 }], [t.notas]], 11.5, 16, 19);
    return out;
  }

  /* ============================================================
     INFORME PARA EL JEFE
     ============================================================ */
  async function jefe({ semana, trabajadores, obras }) {
    const { lunes, trabajos, siguientes } = semana;
    const dias = C.diasDe(semana.domingo);
    const cuando = C.rango(C.fechaDe(lunes, 1), C.fechaDe(lunes, dias.length));
    const titulo = `Informe de la semana del ${cuando}`;
    const d = await nuevo(titulo);

    // «Faltó: la prueba de agua»: en minúscula, salvo que empiece por el nombre de alguien
    const propios = [...obras, ...trabajadores].map((x) => x.nombre.split(" ")[0]);
    const minuscula = (t) => (/^.[a-záéíóúñü ]/.test(t) && !propios.includes(t.split(/[ ,.]/)[0]) ? t.charAt(0).toLowerCase() + t.slice(1) : t);

    // tres personas en lo mismo son un solo trabajo
    const grupos = C.agrupar(trabajos, siguientes).sort((a, b) => a.dias[0] - b.dias[0]);
    const nombres = new Map(trabajadores.map((p) => [p.id, p.nombre]));
    const quienes = (g) => C.juntar(g.quienes.map((q) => nombres.get(q) || "Alguien que ya no está"));

    d.portada(`Semana del ${cuando}`, conLetra(C.fraseJefe(grupos, siguientes, obras)),
      ["Informe semanal", C.rango(C.hoy(), C.hoy(), true)]);

    quienDonde(d, { lunes, dias, trabajos, obras,
      personas: trabajadores.filter((p) => trabajos.some((t) => t.trabajador_id === p.id)) });

    /* ---------- qué se hizo en cada obra ---------- */
    const sitios = new Map();
    for (const g of grupos) {
      const l = C.lugarDe(g, obras);
      if (!sitios.has(l.clave)) sitios.set(l.clave, { l, filas: [] });
      sitios.get(l.clave).filas.push(filaJefe(d, { ...g, falta: minuscula(g.falta) }, [quienes(g), l.torres, C.textoDias(lunes, g.dias)]));
    }
    // sin fotos, el último trabajo va en la misma hoja que la firma
    const ultimo = !grupos.some((g) => g.fotos.length) && [...sitios.values()].at(-1)?.filas.at(-1);
    const pide = (f) => (f === ultimo ? f.alto + FIRMA : f.alto - 16);
    d.subtitulo("Qué se hizo en cada obra", 130);
    for (const { l, filas } of sitios.values()) {
      const col = color(l.color), s = d.ajustar(l.nombre, 18, 14, 800, CW - 100);
      d.cabe(45 + Math.max(filas[0].alto, pide(filas[0])));
      d.y += 20;
      d.texto(`${filas.filter((f) => f.hecho).length} de ${filas.length} ${filas.length === 1 ? "hecho" : "hechos"}`, MR, d.y, 12, { fin: true, p: 500, col: COL.gris });
      d.y += d.parrafo([[l.nombre, { p: 800, col }]], ML, d.y, s, CW - 100, s * 1.15) - s * 1.15 + 25;
      filas.forEach((f, i) => {
        if (!d.cabe(pide(f)) && i) d.linea(ML + 26, d.y - 15.5, MR, d.y - 15.5);
        d.gota(ML + 7, d.y - 2, 6, f.hecho ? col : COL.naranja, !f.hecho);
        d.texto(f.hecho ? "Hecho" : "Pendiente", MR, d.y, 12, { fin: true, ...MARCAS[f.hecho ? "hecho" : "pendiente"] });
        f.pintar(d.y);
        d.y += f.alto;
      });
    }

    /* ---------- fotos ---------- */
    const todas = await Promise.all(grupos.flatMap((g) => {
      const l = C.lugarDe(g, obras);
      const detalle = `${[l.nombre, l.torres].filter(Boolean).join(", ")}. ${quienes(g)}, ${C.textoDias(lunes, g.dias)}`;
      return g.fotos.map(async (f) => ({ img: await d.foto(f.src), titulo: f.pie || seguido(g.tarea), detalle }));
    }));
    const fotos = todas.filter((f) => f.img), sin = todas.length - fotos.length;
    if (fotos.length) {
      d.subtitulo("Fotos de la semana", fotos.length > 3 ? 240 : 360);   // con pocas, que quepa también la firma
      d.y += 6;
      d.mosaico(fotos);
    }
    d.firmar();
    return {
      bytes: await d.bytes(), nombre: archivo(titulo),
      aviso: sin && `${sin === 1 ? "Una foto no cargó y no salió" : `${sin} fotos no cargaron y no salieron`} en el PDF. Cierra y vuelve a abrirlo.`,
    };
  }

  /* lo escrito en varios renglones, de corrido: «Limpiar. Poner el manto» */
  const seguido = (t) => t.split("\n").map((r, i, m) => (i < m.length - 1 ? r.replace(/[.,;]$/, "") : r)).join(". ");

  /* un trabajo del informe: se mide antes, para saber si cabe en la hoja */
  function filaJefe(d, g, detalle) {
    const AN = CW - 26 - 74;   // a la derecha va «Pendiente»
    const falta = [!g.hecho && g.falta && `Faltó: ${seguido(g.falta).replace(/\.$/, "")}.`, !g.hecho && g.pasa && `Pasa al ${g.pasa}.`].filter(Boolean).join(" ");
    const partes = [
      [d.renglones([[seguido(g.tarea), { p: 500 }]], 12.5, AN), 12.5, 16],
      [d.renglones([[detalle.filter(Boolean).join(", "), { col: COL.gris }]], 11, AN), 11, 14.5],
      [falta ? d.renglones([[falta, { p: 600, col: COL.alerta }]], 11, AN) : [], 11, 14.5],
    ];
    const pasos = partes.flatMap(([r, s, lh]) => r.map((l) => [l, s, lh]));
    return {
      hecho: g.hecho,
      alto: pasos.slice(1).reduce((y, p) => y + p[2], 0) + 23.5,
      pintar: (y0) => pasos.reduce((y, [l, s, lh], i) => { const yy = i ? y + lh : y; d.renglon(l, ML + 26, yy, s); return yy; }, y0),
    };
  }

  /* ---------- dónde estuvo cada uno ----------
     Una barra por cada tramo en la misma obra, del largo de sus días */
  function quienDonde(d, { lunes, dias, trabajos, obras, personas }) {
    const X0 = 118, col = (MR - X0) / dias.length, AN_NOMBRE = X0 - ML - 6;
    const cabecera = () => {
      d.y += 14;
      dias.forEach((n, i) => d.texto(`${C.CORTOS[n]} ${C.numero(lunes, n)}`, X0 + col * (i + .5), d.y, 11, { centro: true, col: COL.gris }));
      d.y += 12;
    };
    d.subtitulo("Dónde estuvo cada uno", 90);
    cabecera();

    for (const p of personas) {
      const tramos = C.recorrido(trabajos.filter((t) => t.trabajador_id === p.id), dias, obras).map(({ t, dias: ds }) => {
        if (!t) return { ds };
        const l = C.lugarDe(t, obras), w = ds.length * col - 4;
        const an = d.ancho(d.limpio(l.nombre), 12, 700) + (l.torres ? 9 + d.ancho(l.torres, 11.5) : 0);
        return { ds, l, w, dos: an + 18 > w };
      });
      const alto = tramos.some((b) => b.dos) ? 38 : 29, r = 14.5;
      if (d.cabe(alto)) cabecera();

      const base = d.y + alto / 2;   // la mitad de la barra
      if (d.ancho(d.limpio(p.nombre), 12, 700) <= AN_NOMBRE)
        d.texto(p.nombre, ML, base + 4.5, d.ajustar(p.nombre, 14, 12, 700, AN_NOMBRE), { p: 700 });
      else d.resumido(p.nombre, 11, 700, AN_NOMBRE, 2).forEach((v, i, m) => d.texto(v, ML, base + (m.length > 1 ? -2 + i * 12.5 : 4), 11, { p: 700 }));

      for (const { ds, l, w, dos } of tramos) {
        const x = X0 + (ds[0] - 1) * col + 2;
        if (!l) {
          ds.forEach((n) => d.texto("libre", X0 + col * (n - .5), base + 4.1, 11, { centro: true, col: COL.gris }));
          continue;
        }
        d.pastilla(x, d.y, w, alto, r, color(l.color));
        const blanco = { col: COL.blanco }, cx = x + w / 2;
        if (dos && !l.torres) {
          d.resumido(l.nombre, 10.5, 700, w - 8, 2).forEach((v, i, m) =>
            d.texto(v, cx, base + (m.length > 1 ? -2.5 + i * 12.5 : 4), 10.5, { centro: true, p: 700, ...blanco }));
        } else if (dos) {
          const s = d.ajustar(l.nombre, 11.5, 9, 700, w - 6);
          d.texto(d.cortar(l.nombre, s, 700, w - 6), cx, base - 2.5, s, { centro: true, p: 700, ...blanco });
          // en un solo día casi no hay campo: si hace falta, las torres van abreviadas
          const corto = l.torres.replace(/^todas.*/, "todas").replace(/^torres? /, "t. ");
          const v = d.ancho(l.torres, 9, 400) <= w - 8 ? l.torres : corto, sv = d.ajustar(v, 10.5, 9, 400, w - 8);
          d.texto(d.cortar(v, sv, 400, w - 8), cx, base + 10, sv, { centro: true, ...blanco });
        } else {
          const an = d.ancho(d.limpio(l.nombre), 12, 700);
          const x0 = cx - (l.torres ? an + 5 + d.ancho(l.torres, 11.5) : an) / 2;
          d.texto(l.nombre, x0, base + 4.1, 12, { p: 700, ...blanco });
          if (l.torres) d.texto(l.torres, x0 + an + 5, base + 4.1, 11.5, blanco);
        }
      }
      d.y += alto + 8;
    }
  }

  window.PlanPDF = { trabajador, jefe };
})();
