/* ============================================================
   Vista previa de un PDF, para verlo antes de bajarlo o mandarlo

   VistaPDF.abrir({ titulo, opciones, crear, alEnviar })
     opciones: HTML con lo que se puede escoger (puede ir vacío)
     crear(form): arma el PDF → { bytes, nombre, aviso }
     alEnviar(): se llama cuando se mandó desde el menú del teléfono

   Las hojas se dibujan con pdf.js, que se baja la primera vez. No
   se usa un <iframe> porque en los teléfonos Android sale en blanco.
   ============================================================ */
(function () {
  const $ = (id) => document.getElementById(id);
  const ui = () => window.PortalUI;

  const CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/";
  const PARTES = [
    ["pdf.min.mjs", "sha384-z/XbAtvhBXJoK+yvYimnFuTCF6/2wTCDSIFD09/HtIfwFtvDKOMdAe5Z3wOChkmW"],
    ["pdf.worker.min.mjs", "sha384-vbNBYP03jHFPlgtK4qSXtazEmGfmpTWlSsfq9OiU20MroW/Q9TbaEXiM7PpeWg+6"],
  ];

  /* Un módulo no acepta integrity al importarlo: se baja revisando que sea
     el archivo de siempre y se importa esa copia. */
  let lector = null;
  function cargarLector() {
    lector = lector || (async () => {
      const [principal, aparte] = await Promise.all(PARTES.map(async ([nombre, integrity]) => {
        const r = await fetch(CDN + nombre, { integrity });
        if (!r.ok) throw new Error(`${nombre}: HTTP ${r.status}`);
        return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: "text/javascript" }));
      }));
      const pdfjs = await import(principal);
      pdfjs.GlobalWorkerOptions.workerSrc = aparte;
      return pdfjs;
    })().catch((e) => { lector = null; throw e; });
    return lector;
  }

  let crear = null;      // cómo armar el PDF que se está viendo
  let alEnviar = null;
  let listo = null;      // { bytes, nombre, aviso } del último armado
  let turno = 0;         // si se cambia algo mientras arma, solo vale lo último
  let volverA = null;

  function montar() {
    const m = document.createElement("div");
    m.id = "vista-pdf";
    m.className = "modal-overlay conta-overlay hidden";
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "vp-titulo");
    m.innerHTML = `
      <div class="modal cf-modal vp-modal">
        <div class="cf-head">
          <h3 id="vp-titulo" tabindex="-1"></h3>
          <button type="button" class="icon-btn" id="vp-cerrar" aria-label="Cerrar">${window.ICONS.close}</button>
        </div>
        <div class="vp-cuerpo">
          <form id="vp-opciones" class="vp-opciones"></form>
          <p id="vp-estado" class="vp-estado" role="status"></p>
          <div id="vp-hojas" class="vp-hojas"></div>
        </div>
        <div class="cf-pie vp-pie">
          <button type="button" class="btn btn-ghost" id="vp-bajar">${window.ICONS.download} Descargar</button>
          <button type="button" class="btn btn-primary" id="vp-enviar">Enviar</button>
        </div>
      </div>`;
    document.body.appendChild(m);
    $("vp-cerrar").onclick = cerrar;
    $("vp-bajar").onclick = bajar;
    $("vp-enviar").onclick = enviar;
    $("vp-opciones").onchange = armar;
    $("vp-opciones").onsubmit = (e) => e.preventDefault();
    m.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
  }

  const archivo = () => new File([listo.bytes], listo.nombre, { type: "application/pdf" });
  /* el menú de compartir del teléfono, donde está WhatsApp. No todos los navegadores lo tienen */
  const puedeEnviar = () => !!navigator.canShare && navigator.canShare({ files: [archivo()] });

  function abrir({ titulo, opciones = "", crear: f, alEnviar: g }) {
    if (!$("vista-pdf")) montar();
    crear = f;
    alEnviar = g;
    volverA = document.activeElement;
    $("vp-titulo").textContent = titulo;
    $("vp-opciones").innerHTML = opciones;
    $("vp-opciones").classList.toggle("hidden", !opciones);
    $("vp-hojas").replaceChildren();
    $("vp-enviar").classList.add("hidden");
    $("vista-pdf").classList.remove("hidden");
    $("app").inert = true;            // el foco no se sale del cuadro
    $("vp-titulo").focus();
    armar();
  }

  function cerrar() {
    turno++;
    crear = listo = null;
    $("vista-pdf").classList.add("hidden");
    $("vp-hojas").replaceChildren();
    $("app").inert = false;
    if (volverA?.isConnected) volverA.focus();
  }

  function estado(texto, error = false) {
    $("vp-estado").textContent = texto;
    $("vp-estado").classList.toggle("error", error);
  }

  async function armar() {
    const mio = ++turno;
    listo = null;
    $("vp-bajar").disabled = $("vp-enviar").disabled = true;
    $("vp-hojas").classList.add("armando");
    estado("Armando el PDF…");
    try {
      const pdf = await crear($("vp-opciones"));
      if (mio !== turno) return;
      listo = pdf;
      $("vp-bajar").disabled = $("vp-enviar").disabled = false;
      $("vp-enviar").classList.toggle("hidden", !puedeEnviar());
    } catch (e) {
      if (mio !== turno) return;
      $("vp-hojas").replaceChildren();
      estado(e.message || "No se pudo armar el PDF.", true);
      return;
    }
    try {
      const hojas = await dibujar(listo.bytes, () => mio === turno);
      if (mio !== turno) return;
      $("vp-hojas").replaceChildren(...hojas);
      $("vp-hojas").classList.remove("armando");
      estado(listo.aviso || "", !!listo.aviso);
    } catch (e) {
      if (mio !== turno) return;
      console.warn("Vista previa:", e);
      $("vp-hojas").replaceChildren();
      estado("El PDF está listo, pero aquí no se pudo mostrar. Descárgalo para verlo.", true);
    }
  }

  async function dibujar(bytes, vigente) {
    const pdfjs = await cargarLector();
    // pdf.js se queda con los bytes que recibe: va una copia
    const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    const puntos = Math.min($("vp-hojas").clientWidth || 600, 760) * Math.min(window.devicePixelRatio || 1, 2);
    const hojas = [];
    for (let n = 1; n <= doc.numPages && vigente(); n++) {
      const pag = await doc.getPage(n);
      const viewport = pag.getViewport({ scale: puntos / pag.getViewport({ scale: 1 }).width });
      const c = document.createElement("canvas");
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      c.setAttribute("role", "img");
      c.setAttribute("aria-label", `Hoja ${n} de ${doc.numPages}`);
      await pag.render({ canvasContext: c.getContext("2d"), viewport }).promise;
      hojas.push(c);
    }
    doc.destroy();
    return hojas;
  }

  function bajar() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(archivo());
    a.download = listo.nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async function enviar() {
    try {
      const avisar = alEnviar;
      await navigator.share({ files: [archivo()] });
      avisar?.();
    } catch (e) {
      if (e.name !== "AbortError") ui().toast("No se pudo abrir el menú para enviar. Descárgalo y mándalo desde WhatsApp.", "error");
    }
  }

  window.VistaPDF = { abrir };
})();
