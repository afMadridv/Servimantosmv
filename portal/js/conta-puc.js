/* ============================================================
   Contabilidad · lista base del plan de cuentas (PUC, Decreto
   2650 de 1993) para SERVIMANTOS MV S.A.S.

   Es solo el punto de partida: se edita en Contabilidad → Ajustes
   o se reemplaza con el plan que exporta Siigo. Los códigos de la
   hoja «Importar a Siigo» deben ser los mismos que tiene Siigo.

   uso:   gasto / costo → lo que se compra · iva → IVA descontable
          pago → contrapartida (caja, bancos, por pagar)
   claves: palabras de la factura que la sugieren sola.
   ============================================================ */
(function () {
  const C = (codigo, nombre, uso, claves = "") => ({ codigo, nombre, uso, claves, activa: true });

  const BASE = [
    /* contrapartidas */
    C("110505", "Caja general", "pago"),
    C("111005", "Bancos nacionales", "pago"),
    C("220505", "Proveedores nacionales", "pago"),
    C("233595", "Costos y gastos por pagar - otros", "pago"),
    /* impuestos */
    C("240810", "IVA descontable en compras y servicios", "iva"),

    /* costo de las obras: lo que se gasta en cada trabajo (directo al costo, sin inventario) */
    C("613015", "Costo obras - materiales de impermeabilización", "costo",
      "manto, impermeabiliz, imprimante, asfalt, emulsion, membrana, sellador, sellante, silicona, poliuretano, acrilic, pintura, sika, cemento, mortero, arena, malla, geotextil, fibra, cinta, flashing, masilla, resina, epox, solvente, thinner, brocha, rodillo, soplete, gas propano"),
    C("613025", "Costo obras - alquiler de equipos y andamios", "costo",
      "alquiler de andamio, andamio, alquiler de equipo, alquiler herramienta, alquiler de escalera, alquiler planta, alquiler compresor"),
    C("613095", "Costo obras - mano de obra y subcontratos", "costo",
      "mano de obra, subcontrat, contratista, instalacion, cuenta de cobro, jornal, ayudante, servicio de impermeabilizacion, maestro de obra"),
    C("510551", "Dotación y elementos de seguridad", "costo",
      "dotacion, botas, casco, guantes, overol, arnes, uniforme, gafas, tapabocas, eslinga, linea de vida, epp, seguridad industrial"),

    /* gastos de administración */
    C("511025", "Honorarios - asesoría jurídica", "gasto", "abogado, juridic, legal"),
    C("511035", "Honorarios - asesoría técnica", "gasto", "asesoria tecnica, ingeniero, consultoria, interventoria"),
    C("511095", "Honorarios - otros (contador)", "gasto", "contador, contabilidad, honorario, revisoria"),
    C("512010", "Arrendamiento de oficina o bodega", "gasto", "arriendo, arrendamiento, canon, bodega, local, oficina"),
    C("513010", "Seguros de cumplimiento (pólizas)", "gasto", "poliza de cumplimiento, cumplimiento, garantia, poliza, aseguradora"),
    C("513040", "Seguros de vehículos y SOAT", "gasto", "soat, seguro vehiculo, seguro de auto, todo riesgo"),
    C("513505", "Aseo y vigilancia", "gasto", "vigilancia, servicio de aseo, seguridad privada"),
    C("513520", "Software y servicios en la nube", "gasto", "software, licencia, siigo, hosting, dominio, nube, suscripcion, microsoft, google workspace, adobe"),
    C("513525", "Acueducto y alcantarillado", "gasto", "acueducto, alcantarillado, triple a, aaa, essmar"),
    C("513530", "Energía eléctrica", "gasto", "energia electrica, electricaribe, air-e, electrificadora, afinia, kwh"),
    C("513535", "Teléfono e internet", "gasto", "telefono, internet, celular, claro, movistar, tigo, wom, etb, plan de datos, recarga"),
    C("513540", "Correo y mensajería", "gasto", "mensajeria, envio, servientrega, interrapidisimo, coordinadora, deprisa, domicilio"),
    C("513550", "Transporte, fletes y acarreos", "gasto", "flete, acarreo, transporte de material, trasteo, carga"),
    C("513595", "Otros servicios", "gasto", "servicio"),
    C("514005", "Gastos notariales", "gasto", "notaria, notarial, autenticacion"),
    C("514010", "Registro mercantil (Cámara de Comercio)", "gasto", "camara de comercio, registro mercantil, matricula mercantil, renovacion"),
    C("514015", "Trámites y licencias", "gasto", "tramite, licencia, permiso, certificado"),
    C("514510", "Mantenimiento de oficina y bodega", "gasto", "mantenimiento locativo, reparacion locativa"),
    C("514515", "Mantenimiento de herramientas y equipos", "gasto", "reparacion de equipo, mantenimiento de equipo, reparacion herramienta"),
    C("514525", "Mantenimiento de computadores", "gasto", "computador, portatil, impresora, toner, reparacion de computador"),
    C("514540", "Mantenimiento de vehículos", "gasto", "taller, repuesto, llanta, mecanico, lavado, alineacion, mantenimiento vehiculo, frenos, bateria"),
    C("515505", "Viajes - alojamiento y manutención", "gasto", "hotel, hospedaje, alojamiento"),
    C("515515", "Viajes - pasajes aéreos", "gasto", "avianca, latam, wingo, vuelo, tiquete aereo, pasaje aereo"),
    C("515520", "Viajes - pasajes terrestres", "gasto", "pasaje, terminal, bus intermunicipal, brasilia, expreso"),
    C("519520", "Gastos de representación", "gasto", "atencion a clientes, representacion, obsequio"),
    C("519525", "Elementos de aseo y cafetería", "gasto", "aseo, cafeteria, cafe, azucar, detergente, jabon, papel higienico, desinfectante"),
    C("519530", "Útiles, papelería y fotocopias", "gasto", "papeleria, fotocopia, resma, lapicero, cuaderno, impresion, tinta, sobre, carpeta"),
    C("519535", "Combustibles y lubricantes", "gasto", "gasolina, acpm, diesel, combustible, terpel, primax, biomax, texaco, mobil, lubricante, aceite de motor, estacion de servicio, eds"),
    C("519545", "Taxis y buses", "gasto", "taxi, uber, didi, cabify, indrive, bus, transmetro"),
    C("519560", "Restaurante y alimentación", "gasto", "restaurante, almuerzo, comida, alimentacion, refrigerio, desayuno, cena, corrientazo, bebida, gaseosa"),
    C("519565", "Parqueaderos y peajes", "gasto", "parqueadero, parking, peaje"),
    C("519595", "Otros gastos diversos", "gasto"),
    /* financieros */
    C("530505", "Gastos bancarios", "gasto", "cuota de manejo, comision bancaria, gasto bancario"),
    C("530515", "Comisiones", "gasto", "comision"),
  ];

  /* Ajustes por defecto (se cambian en Contabilidad → Ajustes) */
  const CONFIG = {
    cuenta_iva: "240810",
    cuenta_contado: "111005",
    cuenta_credito: "220505",
    cuenta_defecto: "519595",
    siigo_formato: "nube",       // nube = Siigo Nube / Contador Nube · pyme = Siigo Pyme / Contador (Windows)
    comprobante_tipo: "",        // Nube: código numérico del comprobante · Pyme: la letra
    comprobante_codigo: "",      // solo Pyme
    siigo_impuesto_iva: "",      // Nube, opcional: código del impuesto IVA en Siigo
    iva_base: "utilidad",        // utilidad = la venta cobra IVA sobre la utilidad (AIU): el IVA de los costos no se
                                 // descuenta · total = IVA sobre todo el valor: todo el IVA de compras se descuenta
    empresa_nit: "",
    empresa_nombre: "SERVIMANTOS MV S.A.S.",
  };

  /* ---------- sugerir cuenta por palabras ---------- */
  const normalizar = (s) => String(s || "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

  /* Devuelve el código de la cuenta (gasto/costo) cuyas palabras más
     aparecen en el texto, o "" si ninguna. Cada clave debe empezar
     palabra («bus» no cuenta dentro de «búsqueda») y las frases
     largas pesan más. */
  function sugerirCuenta(texto, cuentas) {
    const t = " " + normalizar(texto).replace(/[^a-z0-9ñ\- ]/g, " ") + " ";
    let mejor = "", puntos = 0;
    for (const c of cuentas) {
      if (!c.activa || (c.uso !== "gasto" && c.uso !== "costo")) continue;
      let p = 0;
      for (const clave of String(c.claves || "").split(",")) {
        const k = normalizar(clave).trim();
        if (k.length >= 3 && t.includes(" " + k)) p += k.split(" ").length + k.length / 20;
      }
      if (p > puntos) { puntos = p; mejor = c.codigo; }
    }
    return mejor;
  }

  /* ¿La cuenta es de cosas o de servicios? Solo decide la casilla del
     formulario 300; se puede cambiar en cada factura. */
  const BIENES = /^(613015|510551|514525|519520|519525|519530|519535|1[2-5])/;
  const claseDe = (codigo) => (BIENES.test(String(codigo || "")) ? "bien" : "servicio");

  /* ¿El IVA de esta cuenta se descuenta o se suma al costo? */
  function tratamientoIva(codigo, cuentas, config) {
    if (config.iva_base === "total") return "descontable";
    const uso = (cuentas.find((c) => c.codigo === codigo) || {}).uso;
    return uso === "costo" ? "costo" : "descontable";
  }

  window.ContaPUC = { BASE, CONFIG, sugerirCuenta, normalizar, claseDe, tratamientoIva };
})();
