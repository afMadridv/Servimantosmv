/* ============================================================
   Hoja de la marca para los PDF del Planeador y las Reclamaciones (pdf-lib)

   Lo que comparten el plan de cada trabajador, el informe del jefe
   y la reclamación: logo, letra Barlow, la cumbrera del logo al pie, gotas,
   párrafos, fotos y la firma ya puesta. Medidas en puntos; «y»
   se cuenta desde arriba y es la línea donde se apoya el texto.

   El Reporte de Obra tiene su propio formato y no pasa por aquí.
   Depende de: pdf-lib, PDFGen (logo, firma e imágenes) y Store.
   ============================================================ */
(function (root) {
  const L = root.PDFLib;

  const W = 595.28, H = 841.89;               // A4
  const ML = 50, MR = 545.28, CW = MR - ML;   // márgenes y ancho útil
  const TOPE_RECIBIDO = 738;                  // hasta dónde baja la firma cuando lleva «Recibido por»
  const INICIO = 104, FIN = 742;              // dónde empieza (desde la 2.ª hoja) y termina el contenido

  const color = (hex) => L.rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
  const COL = {
    tinta: color("#16243a"), marino: color("#0c2440"), gris: color("#51637a"), libre: color("#9aa8b8"),
    linea: color("#d9e1ea"), naranja: color("#ff6a1a"), alerta: color("#c24400"), crema: color("#fff1e7"),
    cielo: color("#4196f0"), hecho: color("#0f7a55"), blanco: L.rgb(1, 1, 1), negro: L.rgb(0, 0, 0),
  };

  const GOTA = "M0 -1.95C0 -1.95 -1 -.72 -1 0A1 1 0 0 0 1 0C1 -.72 0 -1.95 0 -1.95Z";
  const redondo = (w, h, r) => {
    r = Math.min(r, w / 2, h / 2);
    return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
  };

  /* ---------- la letra ----------
     Solo se baja al hacer el primer PDF. integrity: si el CDN cambia
     el archivo, no corre. */
  const PESOS = [400, 500, 600, 700, 800];
  const FONTKIT = {
    url: "https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js",
    sri: "sha384-2p6U+1mmqF10USehFeRiyG2ESG9FwIqN+jxULn5w9jjQIihSn9Pt13dVCn/Hawjn",
  };
  const cargarFontkit = () => root.fontkit || new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = FONTKIT.url;
    s.integrity = FONTKIT.sri;
    s.crossOrigin = "anonymous";
    s.onload = () => res(root.fontkit);
    s.onerror = () => { s.remove(); rej(new Error("fontkit")); };
    document.head.appendChild(s);
  });
  const cargarPeso = async (p) => {
    const r = await fetch(`fonts/barlow-${p}.ttf`);
    if (!r.ok) throw new Error(`Barlow ${p}: HTTP ${r.status}`);
    return r.arrayBuffer();
  };
  let letra = null;   // promesa: [fontkit, …un archivo por peso]
  function cargarLetra() {
    letra = letra || Promise.all([cargarFontkit(), ...PESOS.map(cargarPeso)]).catch((e) => {
      letra = null;
      console.warn("Letra del PDF:", e.message);
      throw new Error("No se pudo cargar la letra del PDF. Revisa el internet e inténtalo de nuevo.");
    });
    return letra;
  }

  /* lo que Barlow no trae y tiene un equivalente; lo demás (emojis) se quita */
  const PARECIDOS = [[/[\t\u2000-\u200a\u202f]/g, " "], [/[\u2010\u2011\u2212]/g, "-"], [/≥/g, ">="], [/≤/g, "<="], [/→/g, "-"]];

  class Documento {
    static async nuevo(titulo) {
      const [[fontkit, ...archivos], logo, firma] = await Promise.all([
        cargarLetra(),
        root.PDFGen.rasterizar(APP_CONFIG.COMPANY.logo, 480, true),
        root.PDFGen.rasterizar(APP_CONFIG.REPORTE.firma, 500),
      ]);
      const d = new Documento();
      d.titulo = titulo;
      d.hojas = [];
      d.pdf = await L.PDFDocument.create();
      d.pdf.registerFontkit(fontkit);
      d.pdf.setTitle(titulo, { showInWindowTitleBar: true });
      d.pdf.setAuthor(APP_CONFIG.COMPANY.name);
      d.pdf.setLanguage("es-CO");
      d.f = {};
      for (const [i, p] of PESOS.entries()) d.f[p] = await d.pdf.embedFont(archivos[i], { subset: true });
      d.trae = new Set(d.f[400].getCharacterSet());
      d.anchos = new Map();
      d.logo = logo && await root.PDFGen.imagen(d.pdf, logo);
      d.firma = firma && await root.PDFGen.imagen(d.pdf, firma);
      return d;
    }

    /* ---------- texto ---------- */
    limpio(t) {
      const s = PARECIDOS.reduce((x, [de, a]) => x.replace(de, a), String(t ?? "").normalize("NFC"));
      return [...s].filter((c) => c === "\n" || this.trae.has(c.codePointAt(0))).join("");
    }

    ancho(t, s, p = 400) {
      const k = p + t;
      if (!this.anchos.has(k)) this.anchos.set(k, this.f[p].widthOfTextAtSize(t, 1));
      return this.anchos.get(k) * s;
    }

    /* un renglón. o: { p: peso, col, fin: pegado a la derecha, centro } → devuelve el ancho */
    texto(t, x, y, s, { p = 400, col = COL.tinta, fin, centro } = {}) {
      t = this.limpio(t);
      const a = this.ancho(t, s, p);
      this.p.drawText(t, { x: x - (fin ? a : centro ? a / 2 : 0), y: H - y, size: s, font: this.f[p], color: col });
      return a;
    }

    /* un renglón que no puede pasar de «an»: termina en «…» */
    cortar(t, s, p, an) {
      t = this.limpio(t);
      if (this.ancho(t, s, p) <= an) return t;
      while (t && this.ancho(`${t}…`, s, p) > an) t = t.slice(0, -1).trimEnd();
      return `${t}…`;
    }

    /* la letra más grande (hasta s) con la que cabe en «an», con un pelo de holgura */
    ajustar(t, s, minimo, p, an) {
      return Math.max(minimo, Math.min(s, .985 * s * an / this.ancho(this.limpio(t), s, p)));
    }

    /* Reparte en renglones. partes: "texto" o [["texto", { p, col }], …]
       para la negrita y el color. Respeta los renglones que escribió la
       persona y parte la palabra que no cabe. */
    renglones(partes, s, an) {
      const pals = [];        // cada palabra son sus pedazos; null = renglón nuevo
      let pal = [];
      const cerrar = () => { if (pal.length) pals.push(pal); pal = []; };
      for (const [t, o = {}] of typeof partes === "string" ? [[partes]] : partes) {
        for (const v of this.limpio(t).split(/(\n| +)/)) {
          if (v === "\n") { cerrar(); pals.push(null); }
          else if (v[0] === " ") cerrar();
          else if (v) pal.push([v, o]);
        }
      }
      cerrar();

      const esp = this.ancho(" ", s);
      const acomodar = (an) => {
        const out = [{ n: 0, f: [] }];
        let cx = 0;
        const bajar = () => { out.push({ n: 0, f: [] }); cx = 0; };
        const poner = (v, o) => { out[out.length - 1].f.push([v, cx, o]); cx += this.ancho(v, s, o.p); };
        for (const w of pals) {
          if (!w) { bajar(); continue; }
          const a = w.reduce((x, [v, o]) => x + this.ancho(v, s, o.p), 0);
          if (cx && cx + esp + a > an) bajar(); else if (cx) cx += esp;
          out[out.length - 1].n++;
          for (const [v, o] of w) {
            let trozo = "";
            for (const c of a > an ? v : [v]) {   // más larga que el renglón: letra por letra
              if (trozo && cx + this.ancho(trozo + c, s, o.p) > an) { poner(trozo, o); bajar(); trozo = ""; }
              trozo += c;
            }
            poner(trozo, o);
          }
        }
        return out;
      };
      const sola = (r) => r.length > 1 && r[r.length - 1].n === 1;

      let r = acomodar(an);
      // que no quede una palabra sola en el último renglón
      for (const k of sola(r) ? [.93, .87, .8] : []) {
        const otra = acomodar(an * k);
        if (otra.length === r.length && !sola(otra)) { r = otra; break; }
      }
      return r;
    }

    /* dibuja un renglón de los que devuelve renglones() */
    renglon(l, x, y, s) { l.f.forEach(([v, dx, o]) => this.texto(v, x + dx, y, s, o)); }

    /* dibuja el párrafo y devuelve su alto */
    parrafo(partes, x, y, s, an, lh = s * 1.42) {
      const r = this.renglones(partes, s, an);
      r.forEach((l, i) => this.renglon(l, x, y + i * lh, s));
      return r.length * lh;
    }

    /* hasta «max» renglones de texto; si no cabe todo, termina en «…» */
    resumido(t, s, p, an, max) {
      const r = this.renglones([[t, { p }]], s, an).map((l) => l.f.map((f) => f[0]).join(" "));
      return r.length <= max ? r : [...r.slice(0, max - 1), this.cortar(r.slice(max - 1).join(" "), s, p, an)];
    }

    /* ---------- figuras ---------- */
    trazo(d, x, y, escala, o) {
      this.p.pushOperators(L.pushGraphicsState(), L.setLineJoin(L.LineJoinStyle.Round), L.setLineCap(L.LineCapStyle.Round));
      this.p.drawSvgPath(d, { x, y: H - y, scale: escala, ...o });
      this.p.pushOperators(L.popGraphicsState());
    }
    gota(x, y, r, col, hueca) {
      this.trazo(GOTA, x, y, r, hueca ? { color: COL.blanco, borderColor: col, borderWidth: 1.6 / r } : { color: col });
    }
    pastilla(x, y, w, h, r, col) { this.trazo(redondo(w, h, r), x, y, 1, { color: col }); }
    circulo(x, y, r) { this.p.drawCircle({ x, y: H - y, size: r, borderColor: COL.tinta, borderWidth: 1.1 }); }
    linea(x1, y1, x2, y2, grosor = .7, col = COL.linea) {
      this.p.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: grosor, color: col, lineCap: L.LineCapStyle.Round });
    }

    /* la cumbrera del logo cruza el pie de la hoja */
    cumbrera() {
      const e = .64, x0 = 366, y0 = 696;
      const P = [[34, 156], [84, 114], [134, 148], [196, 100], [256, 148], [306, 110], [346, 140]].map(([a, b]) => [x0 + a * e, y0 + b * e]);
      const techo = (dy) => `M-20 ${P[0][1] + dy}L${P.map(([a, b]) => `${a} ${b + dy}`).join("L")}L${W + 20} ${P[6][1] + dy + 8}`;
      this.trazo(`${techo(3)}L${W + 20} ${H + 20}L-20 ${H + 20}Z`, 0, 0, 1, { color: color("#eef6fd") });
      this.trazo(techo(5), 0, 0, 1, { borderColor: color("#d58336"), borderWidth: 5 });
      this.trazo(techo(0), 0, 0, 1, { borderColor: COL.marino, borderWidth: 3 });
      for (const [a, b, r] of [[134, 112, 4], [196, 76, 3.6], [256, 112, 4]]) this.gota(x0 + a * e, y0 + b * e, r, COL.cielo);
    }

    /* ---------- hojas ---------- */
    hoja() {
      this.p = this.pdf.addPage([W, H]);
      this.hojas.push(this.p);
      this.cumbrera();
      const primera = this.hojas.length === 1;
      if (this.logo) {
        const an = primera ? 117.5 : 69;
        this.p.drawImage(this.logo, { x: ML - (primera ? 9 : 5), y: H - (primera ? 104 : 68), width: an, height: an * this.logo.height / this.logo.width });
      }
      if (!primera) this.texto(this.cortar(this.titulo, 10.5, 500, CW - 90), MR, 54, 10.5, { fin: true, p: 500, col: COL.gris });
      this.y = primera ? 122 : INICIO;
    }

    /* pasa de hoja si no caben «h» puntos más → dice si pasó */
    cabe(h) {
      if (this.y + h <= FIN) return false;
      this.hoja();
      return true;
    }

    /* primera hoja: título grande, una frase (o null) y, a la derecha, qué documento es */
    portada(titulo, frase, [que, cuando]) {
      this.hoja();
      this.texto(que, MR, 62, 15, { fin: true, p: 700, col: COL.marino });
      this.texto(cuando, MR, 79, 11, { fin: true, col: COL.gris });
      const s = this.ajustar(titulo, 30, 23, 800, CW), lh = s * 1.12;
      this.y = 140;
      this.y += this.parrafo([[titulo, { p: 800, col: COL.marino }]], ML - 1, this.y, s, CW, lh) - lh + 26;
      if (frase) this.y += this.parrafo(frase, ML, this.y, 13.5, 440, 19.5) + 4;
    }

    /* «falta»: lo que tiene que caber debajo para no dejarlo solo al final de la hoja */
    subtitulo(t, falta) {
      this.cabe(falta + 30);
      this.y += 22;
      this.texto(t, ML, this.y, 17, { p: 700, col: COL.marino });
      this.y += 12;
    }

    /* La misma firma del Reporte de Obra, ya puesta. recibido: al lado,
       el espacio para que firme quien la recibe; va más arriba porque
       de ese lado está la cumbrera. */
    firmar(recibido = false) {
      const R = APP_CONFIG.REPORTE, AN = 196;
      const otra = this.y + 107 > (recibido ? TOPE_RECIBIDO : 772);
      if (otra) this.hoja();
      const y = otra ? this.y + 24 : Math.max(this.y + 24, recibido ? 636 : 689);
      const espacio = (x, t) => {
        this.texto(t, x, y, 11, { col: COL.gris });
        this.linea(x, y + 54, x + AN, y + 54, .8, color("#8c9bad"));
      };
      espacio(ML, "Realizado por");
      if (recibido) {
        espacio(MR - AN, "Recibido por");
        this.texto("Nombre, cargo y fecha", MR - AN, y + 69, 10, { col: COL.gris });
      }
      if (this.firma) {
        const e = Math.min(150 / this.firma.width, 50 / this.firma.height);
        this.p.drawImage(this.firma, { x: ML + 14, y: H - (y + 58), width: this.firma.width * e, height: this.firma.height * e });
      }
      this.texto(R.firmante, ML, y + 69, 12, { p: 700 });
      this.texto(`${R.cargo}, ${R.empresaFirma}`, ML, y + 83, 10, { col: COL.gris });
      this.y = y + 90;
    }

    /* ---------- fotos ----------
       Se achican a lo que se ve en la hoja: con 30 fotos el PDF tiene que
       poder mandarse por WhatsApp. null = no se pudo traer. */
    async foto(src) {
      try {
        const r = await fetch(await Store.imageUrl(src));
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await root.PDFGen.imagen(this.pdf, await Store.compressImage(await r.blob(), 1000, .8));
      } catch (e) {
        console.warn("Foto fuera del PDF:", e.message || e);
        return null;
      }
    }

    /* recorta con esquinas redondas y un filo negro suave */
    pintarFoto(img, x, y, w, h, r = 11) {
      const e = Math.max(w / img.width, h / img.height), iw = img.width * e, ih = img.height * e;
      const k = .5523 * r, Y = H - y - h, a = x + w, b = Y + h;
      this.p.pushOperators(L.pushGraphicsState(),
        L.moveTo(x + r, Y), L.lineTo(a - r, Y), L.appendBezierCurve(a - r + k, Y, a, Y + r - k, a, Y + r),
        L.lineTo(a, b - r), L.appendBezierCurve(a, b - r + k, a - r + k, b, a - r, b),
        L.lineTo(x + r, b), L.appendBezierCurve(x + r - k, b, x, b - r + k, x, b - r),
        L.lineTo(x, Y + r), L.appendBezierCurve(x, Y + r - k, x + r - k, Y, x + r, Y),
        L.closePath(), L.clip(), L.endPath());
      this.p.drawImage(img, { x: x - (iw - w) / 2, y: Y - (ih - h) / 2, width: iw, height: ih });
      this.p.pushOperators(L.popGraphicsState());
      this.trazo(redondo(w - 1, h - 1, r - .5), x + .5, y + .5, 1, { borderColor: COL.negro, borderWidth: 1, borderOpacity: .1 });
    }

    /* Filas de fotos con su forma real, sin recortarlas. Cada una:
       { img, titulo, detalle }. cierra: después solo va la firma. */
    mosaico(fotos, cierra = true) {
      const G = 14, TOPE = 218;
      const alto = (fila) => Math.min(TOPE, (CW - G * (fila.length - 1)) / fila.reduce((s, f) => s + f.img.width / f.img.height, 0));
      const filas = [[]];
      for (const f of fotos) {
        const ultima = filas[filas.length - 1];
        if (ultima.length && alto(ultima) < TOPE) filas.push([f]); else ultima.push(f);
      }
      for (const [n, fila] of filas.entries()) {
        let h = alto(fila);
        // la última fila deja sitio a la firma, para que no quede sola en otra
        // hoja: se encoge un poco o, si no alcanza, se pasa con ella
        const hueco = 772 - 107 - 74 - this.y;
        if (cierra && n === filas.length - 1 && h > hueco) {
          if (hueco >= 140) h = hueco; else if (n) this.hoja();
        }
        const pies = fila.map((f) => {
          const an = h * f.img.width / f.img.height - 2;
          return [...this.resumido(f.titulo, 11, 600, an, 2).map((t) => [t, 11, { p: 600 }]),
            ...this.resumido(f.detalle, 10, 400, an, 2).map((t) => [t, 10, { col: COL.gris }])].filter(([t]) => t);
        });
        const altoPie = Math.max(...pies.map((p) => p.length)) * 13 + 22;
        this.cabe(h + altoPie - 10);
        let x = ML;
        fila.forEach((f, i) => {
          const w = h * f.img.width / f.img.height;
          this.pintarFoto(f.img, x, this.y, w, h);
          pies[i].forEach(([t, s, o], r) => this.texto(t, x + 1, this.y + h + 16 + r * 13, s, o));
          x += w + G;
        });
        this.y += h + altoPie;
      }
    }

    /* ---------- cierre ---------- */
    async bytes() {
      const { phone, email } = APP_CONFIG.COMPANY;
      this.hojas.forEach((p, i) => {
        this.p = p;
        const a = this.texto("Servimantos MV", ML, 818, 10.5, { p: 700, col: COL.marino });
        this.texto(`${phone.replace(/^\+57\s*/, "")}, ${email}`, ML + a + 8, 818, 10.5, { col: COL.gris });
        if (this.hojas.length > 1) this.texto(`Hoja ${i + 1} de ${this.hojas.length}`, MR, 818, 10.5, { fin: true, p: 500, col: COL.gris });
      });
      return this.pdf.save();
    }
  }

  root.PdfBase = { nuevo: Documento.nuevo, color, COL, ML, MR, CW, ALTO: FIN - INICIO, TOPE_RECIBIDO };
})(window);
