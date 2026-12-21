/* ============================================================
   Contabilidad · «escáner» de fotos de facturas

   1. Propone las 4 esquinas del papel (lo más claro de la foto).
   2. El usuario las ajusta arrastrando.
   3. Endereza la perspectiva, corrige la luz pareja y sube el
      contraste: queda como una fotocopia nítida, mejor para leer.

   ContaEscaner.abrir(file) → Promise<Blob JPEG | null (canceló)>
   Todo corre en el teléfono: la foto no sale hasta que se usa.
   ============================================================ */
(function () {
  const MAX_TRABAJO = 2000;   // lado máximo de la foto con la que se trabaja
  const MAX_SALIDA = 1800;    // lado máximo del resultado

  /* ---------- carga ---------- */
  async function cargarImagen(file) {
    // createImageBitmap ya respeta la orientación EXIF del celular
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_TRABAJO / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    return c;
  }

  /* ---------- 1. esquinas propuestas ----------
     Foto reducida → gris → umbral de Otsu → la mancha clara más
     grande (el papel) → sus extremos en las diagonales. */
  function proponerEsquinas(canvas) {
    const W = 220;
    const k = W / canvas.width;
    const H = Math.max(1, Math.round(canvas.height * k));
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    ctx.drawImage(canvas, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;

    const gris = new Uint8Array(W * H);
    const hist = new Array(256).fill(0);
    for (let i = 0; i < W * H; i++) {
      const g = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) | 0;
      gris[i] = g;
      hist[g]++;
    }
    // Otsu
    const total = W * H;
    let suma = 0;
    for (let t = 0; t < 256; t++) suma += t * hist[t];
    let sumB = 0, wB = 0, mejor = 0, umbral = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (suma - sumB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > mejor) { mejor = v; umbral = t; }
    }

    // mancha clara más grande (4-vecinos)
    const marca = new Int32Array(W * H);
    let mayor = 0, idMayor = 0, id = 0;
    const pila = [];
    for (let i = 0; i < W * H; i++) {
      if (marca[i] || gris[i] <= umbral) continue;
      id++;
      let n = 0;
      pila.push(i);
      marca[i] = id;
      while (pila.length) {
        const p = pila.pop();
        n++;
        const x = p % W, y = (p / W) | 0;
        const vecinos = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
        for (const q of vecinos) {
          if (q >= 0 && !marca[q] && gris[q] > umbral) { marca[q] = id; pila.push(q); }
        }
      }
      if (n > mayor) { mayor = n; idMayor = id; }
    }

    const margen = () => {
      const mx = canvas.width * 0.05, my = canvas.height * 0.05;
      return [{ x: mx, y: my }, { x: canvas.width - mx, y: my },
        { x: canvas.width - mx, y: canvas.height - my }, { x: mx, y: canvas.height - my }];
    };
    // si «el papel» es casi nada o casi todo, mejor un recuadro con margen
    if (mayor < total * 0.15 || mayor > total * 0.97) return margen();

    let tl = null, tr = null, br = null, bl = null;
    let sTl = Infinity, sTr = -Infinity, sBr = -Infinity, sBl = Infinity;
    for (let i = 0; i < W * H; i++) {
      if (marca[i] !== idMayor) continue;
      const x = i % W, y = (i / W) | 0;
      if (x + y < sTl) { sTl = x + y; tl = { x, y }; }
      if (x + y > sBr) { sBr = x + y; br = { x, y }; }
      if (x - y > sTr) { sTr = x - y; tr = { x, y }; }
      if (x - y < sBl) { sBl = x - y; bl = { x, y }; }
    }
    return [tl, tr, br, bl].map((p) => ({ x: (p.x + 0.5) / k, y: (p.y + 0.5) / k }));
  }

  /* ---------- 3a. enderezar: homografía ----------
     Matriz que lleva el rectángulo de salida al cuadrilátero de la
     foto; cada píxel de salida busca su color en la foto. */
  function homografia(origen, destino) {
    // resuelve H (8 incógnitas) con 4 pares de puntos: destino = H · origen
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = origen[i], { x: u, y: v } = destino[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    // Gauss con pivoteo
    const n = 8;
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      [A[c], A[piv]] = [A[piv], A[c]];
      [b[c], b[piv]] = [b[piv], b[c]];
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const h = new Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < n; k++) s -= A[r][k] * h[k];
      h[r] = s / A[r][r];
    }
    return [...h, 1];
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function enderezar(canvas, esq) {
    const [tl, tr, br, bl] = esq;
    let w = Math.max(dist(tl, tr), dist(bl, br));
    let h = Math.max(dist(tl, bl), dist(tr, br));
    const k = Math.min(1, MAX_SALIDA / Math.max(w, h));
    w = Math.max(10, Math.round(w * k));
    h = Math.max(10, Math.round(h * k));

    const H = homografia(
      [{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }],
      esq,
    );
    const sw = canvas.width, sh = canvas.height;
    const src = canvas.getContext("2d").getImageData(0, 0, sw, sh).data;
    const out = new ImageData(w, h);
    const d = out.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const den = H[6] * x + H[7] * y + H[8];
        const sx = (H[0] * x + H[1] * y + H[2]) / den;
        const sy = (H[3] * x + H[4] * y + H[5]) / den;
        const o = (y * w + x) * 4;
        // bilineal
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) {
          d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = 255;
          continue;
        }
        const fx = sx - x0, fy = sy - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        for (let c = 0; c < 3; c++) {
          const a = src[i00 + c] * (1 - fx) + src[i10 + c] * fx;
          const bb = src[i01 + c] * (1 - fx) + src[i11 + c] * fx;
          d[o + c] = a * (1 - fy) + bb * fy;
        }
        d[o + 3] = 255;
      }
    }
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").putImageData(out, 0, 0);
    return c;
  }

  /* ---------- 3b. realce tipo fotocopia ----------
     Divide por la luz de fondo (sombras y luz dispareja se van),
     estira los niveles y deja gris nítido. No pasa a blanco y negro
     puro: los números pequeños se perderían. */
  function realzar(canvas) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext("2d");
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;

    // fondo: la foto chiquita y borrosa
    const fw = Math.max(8, Math.round(w / 24)), fh = Math.max(8, Math.round(h / 24));
    const f = document.createElement("canvas");
    f.width = fw; f.height = fh;
    const fctx = f.getContext("2d");
    fctx.filter = "blur(2px)";
    fctx.drawImage(canvas, 0, 0, fw, fh);
    const g = document.createElement("canvas");
    g.width = w; g.height = h;
    const gctx = g.getContext("2d");
    gctx.imageSmoothingQuality = "high";
    gctx.drawImage(f, 0, 0, w, h);
    const fondo = gctx.getImageData(0, 0, w, h).data;

    const lum = new Float32Array(w * h);
    const hist = new Uint32Array(256);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const y = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      const bgY = Math.max(40, fondo[i] * 0.299 + fondo[i + 1] * 0.587 + fondo[i + 2] * 0.114);
      const v = Math.min(255, (y / bgY) * 235);
      lum[p] = v;
      hist[v | 0]++;
    }
    // niveles: 1 % más oscuro → negro, 82 % → blanco (el papel queda
    // blanco parejo y se borran los halos alrededor de las letras)
    const n = w * h;
    let acum = 0, bajo = 0, alto = 255;
    for (let t = 0; t < 256; t++) { acum += hist[t]; if (acum >= n * 0.01) { bajo = t; break; } }
    acum = 0;
    for (let t = 0; t < 256; t++) { acum += hist[t]; if (acum >= n * 0.82) { alto = t; break; } }
    const rango = Math.max(20, alto - bajo);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      let v = (lum[p] - bajo) / rango;
      v = v <= 0 ? 0 : v >= 1 ? 1 : Math.pow(v, 1.25);   // gamma: el texto más oscuro
      const o = v * 255;
      d[i] = d[i + 1] = d[i + 2] = o;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  function rotar90(canvas) {
    const c = document.createElement("canvas");
    c.width = canvas.height; c.height = canvas.width;
    const ctx = c.getContext("2d");
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(canvas, 0, 0);
    return c;
  }

  const aBlob = (canvas) => new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error("No se pudo guardar la imagen."))), "image/jpeg", 0.86));

  /* ---------- interfaz ---------- */
  function crearModal() {
    let m = document.getElementById("esc-modal");
    if (m) return m;
    m = document.createElement("div");
    m.id = "esc-modal";
    m.className = "modal-overlay esc-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "esc-titulo");
    m.innerHTML = `
      <div class="modal esc-modal">
        <header class="esc-head">
          <h3 id="esc-titulo">Ajusta las esquinas de la factura</h3>
          <p class="field-hint" id="esc-ayuda">Arrastra los 4 puntos naranja hasta las esquinas del papel.</p>
        </header>
        <div class="esc-lienzo" id="esc-lienzo">
          <canvas id="esc-canvas"></canvas>
          <svg class="esc-marco" id="esc-marco" aria-hidden="true"><polygon /></svg>
        </div>
        <div class="esc-acciones">
          <button type="button" class="btn btn-ghost" id="esc-cancelar">Cancelar</button>
          <button type="button" class="btn btn-ghost" id="esc-girar">Girar</button>
          <button type="button" class="btn btn-ghost hidden" id="esc-color">Color original</button>
          <button type="button" class="btn btn-ghost hidden" id="esc-volver">Ajustar esquinas</button>
          <button type="button" class="btn btn-primary" id="esc-ok">Recortar y mejorar</button>
        </div>
      </div>`;
    document.body.appendChild(m);
    return m;
  }

  function abrir(file) {
    return new Promise(async (resolve, reject) => {
      const modal = crearModal();
      const lienzo = modal.querySelector("#esc-lienzo");
      const canvasVista = modal.querySelector("#esc-canvas");
      const marco = modal.querySelector("#esc-marco");
      const poly = marco.querySelector("polygon");
      const bOk = modal.querySelector("#esc-ok");
      const bGirar = modal.querySelector("#esc-girar");
      const bVolver = modal.querySelector("#esc-volver");
      const bColor = modal.querySelector("#esc-color");
      const titulo = modal.querySelector("#esc-titulo");
      const ayuda = modal.querySelector("#esc-ayuda");

      let foto;
      try { foto = await cargarImagen(file); }
      catch { reject(new Error("No se pudo abrir la foto. Usa JPG o PNG (las HEIC del iPhone no abren en todos los navegadores).")); return; }
      let esquinas = proponerEsquinas(foto);
      let resultado = null;     // canvas recortado y realzado
      let recortado = null;     // recortado a color, sin realce
      let enColor = false;
      let escala = 1;
      const asas = [];

      function dibujar(canvas) {
        canvasVista.width = canvas.width;
        canvasVista.height = canvas.height;
        canvasVista.getContext("2d").drawImage(canvas, 0, 0);
      }

      function medir() {
        escala = canvasVista.clientWidth / canvasVista.width || 1;
        marco.setAttribute("viewBox", `0 0 ${canvasVista.clientWidth} ${canvasVista.clientHeight}`);
        marco.style.width = canvasVista.clientWidth + "px";
        marco.style.height = canvasVista.clientHeight + "px";
      }

      function pintarMarco() {
        medir();
        poly.setAttribute("points", esquinas.map((p) => `${p.x * escala},${p.y * escala}`).join(" "));
        asas.forEach((a, i) => {
          a.style.left = esquinas[i].x * escala + "px";
          a.style.top = esquinas[i].y * escala + "px";
        });
      }

      function modoEsquinas() {
        resultado = recortado = null;
        enColor = false;
        dibujar(foto);
        marco.classList.remove("hidden");
        asas.forEach((a) => a.classList.remove("hidden"));
        titulo.textContent = "Ajusta las esquinas de la factura";
        ayuda.textContent = "Arrastra los 4 puntos naranja hasta las esquinas del papel.";
        bOk.textContent = "Recortar y mejorar";
        bVolver.classList.add("hidden");
        bColor.classList.add("hidden");
        bGirar.classList.remove("hidden");
        requestAnimationFrame(pintarMarco);
      }

      function modoResultado() {
        marco.classList.add("hidden");
        asas.forEach((a) => a.classList.add("hidden"));
        titulo.textContent = "Así queda la factura";
        ayuda.textContent = "Revisa que se lean los números. Si no, ajusta las esquinas otra vez.";
        bOk.textContent = "Usar esta foto";
        bVolver.classList.remove("hidden");
        bColor.classList.remove("hidden");
        bColor.textContent = enColor ? "Mejorada" : "Color original";
        bGirar.classList.add("hidden");
        dibujar(enColor ? recortado : resultado);
      }

      // asas arrastrables (dedo o ratón)
      lienzo.querySelectorAll(".esc-asa").forEach((a) => a.remove());
      for (let i = 0; i < 4; i++) {
        const a = document.createElement("button");
        a.type = "button";
        a.className = "esc-asa";
        a.setAttribute("aria-label", ["Esquina superior izquierda", "Esquina superior derecha",
          "Esquina inferior derecha", "Esquina inferior izquierda"][i]);
        a.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          a.setPointerCapture(e.pointerId);
          const caja = canvasVista.getBoundingClientRect();
          const mover = (ev) => {
            const x = Math.min(Math.max(ev.clientX - caja.left, 0), caja.width) / escala;
            const y = Math.min(Math.max(ev.clientY - caja.top, 0), caja.height) / escala;
            esquinas[i] = { x, y };
            pintarMarco();
          };
          const soltar = () => {
            a.removeEventListener("pointermove", mover);
            a.removeEventListener("pointerup", soltar);
            a.removeEventListener("pointercancel", soltar);
          };
          a.addEventListener("pointermove", mover);
          a.addEventListener("pointerup", soltar);
          a.addEventListener("pointercancel", soltar);
        });
        // teclado: flechas mueven la esquina enfocada
        a.addEventListener("keydown", (e) => {
          const paso = (e.shiftKey ? 20 : 4) / escala;
          const dx = { ArrowLeft: -paso, ArrowRight: paso }[e.key] || 0;
          const dy = { ArrowUp: -paso, ArrowDown: paso }[e.key] || 0;
          if (!dx && !dy) return;
          e.preventDefault();
          esquinas[i] = {
            x: Math.min(Math.max(esquinas[i].x + dx, 0), foto.width),
            y: Math.min(Math.max(esquinas[i].y + dy, 0), foto.height),
          };
          pintarMarco();
        });
        lienzo.appendChild(a);
        asas.push(a);
      }

      const alCambiarTamano = () => { if (!resultado) pintarMarco(); };
      window.addEventListener("resize", alCambiarTamano);

      function cerrar(valor) {
        window.removeEventListener("resize", alCambiarTamano);
        modal.classList.add("hidden");
        bOk.onclick = bGirar.onclick = bVolver.onclick = bColor.onclick = null;
        modal.querySelector("#esc-cancelar").onclick = null;
        resolve(valor);
      }

      bGirar.onclick = () => {
        // gira la foto y sus esquinas propuestas
        foto = rotar90(foto);
        esquinas = proponerEsquinas(foto);
        modoEsquinas();
      };
      bVolver.onclick = modoEsquinas;
      bColor.onclick = () => { enColor = !enColor; modoResultado(); };
      modal.querySelector("#esc-cancelar").onclick = () => cerrar(null);
      bOk.onclick = async () => {
        if (!resultado) {
          bOk.disabled = true;
          bOk.textContent = "Mejorando…";
          await new Promise((r) => setTimeout(r, 30));   // que se pinte el «Mejorando…»
          try {
            recortado = enderezar(foto, esquinas);
            const copia = document.createElement("canvas");
            copia.width = recortado.width; copia.height = recortado.height;
            copia.getContext("2d").drawImage(recortado, 0, 0);
            resultado = realzar(copia);
            modoResultado();
          } finally { bOk.disabled = false; }
          return;
        }
        try { cerrar(await aBlob(enColor ? recortado : resultado)); }
        catch { cerrar(null); }
      };

      modal.classList.remove("hidden");
      modoEsquinas();
    });
  }

  window.ContaEscaner = { abrir, _proponerEsquinas: proponerEsquinas, _enderezar: enderezar, _realzar: realzar };
})();
