/* ============================================================
   Plan semanal · cuentas y textos (sin pantalla ni base de datos)

   Fechas, días libres, qué se copia de una semana a otra y las
   frases que salen iguales en el portal y en los PDF.
   Cada semana se nombra por su lunes («2027-01-04») y los días
   van de 1 (lunes) a 7 (domingo).
   ============================================================ */
(function (root) {
  const DIAS = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  const CORTOS = ["", "lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
    "septiembre", "octubre", "noviembre", "diciembre"];

  /* «Otro lugar» no es una obra: va en gris. El naranja es de «pendiente». */
  const COLOR_OTRO = "#51637a";

  /* ---------- fechas ----------
     Al mediodía, para que un cambio de hora no las corra de día. */
  const aFecha = (s) => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d, 12); };
  const aTexto = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const sumar = (s, n) => { const d = aFecha(s); d.setDate(d.getDate() + n); return aTexto(d); };
  const hoy = () => aTexto(new Date());
  const lunesDe = (s) => sumar(s, -((aFecha(s).getDay() + 6) % 7));
  const fechaDe = (lunes, dia) => sumar(lunes, dia - 1);
  const numero = (lunes, dia) => aFecha(fechaDe(lunes, dia)).getDate();

  /* «4 de enero», «4 y 5 de enero», «4 al 9 de enero», «28 de diciembre al 2 de enero» */
  function rango(desde, hasta, conAnio = false) {
    const a = aFecha(desde), b = aFecha(hasta);
    const mes = (d) => ` de ${MESES[d.getMonth()]}`;
    const anio = (d) => (conAnio ? ` de ${d.getFullYear()}` : "");
    const fin = b.getDate() + mes(b) + anio(b);
    if (desde === hasta) return fin;
    const union = sumar(desde, 1) === hasta ? " y " : " al ";
    if (a.getMonth() === b.getMonth()) return a.getDate() + union + fin;
    return a.getDate() + mes(a) + (a.getFullYear() === b.getFullYear() ? "" : anio(a)) + union + fin;
  }

  /* ---------- textos ---------- */
  const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  /* «a, b y c». Delante de «i» la «y» suena mal: «Natura e Isla» */
  function juntar(lista) {
    if (lista.length < 2) return lista[0] || "";
    const fin = lista[lista.length - 1];
    return `${lista.slice(0, -1).join(", ")} ${/^h?i(?![aeiou])/i.test(fin) ? "e" : "y"} ${fin}`;
  }

  /* [1,2,3,5] → [[1,2,3],[5]]: los seguidos van juntos */
  function tramos(nums) {
    const out = [];
    for (const n of [...new Set(nums)].sort((a, b) => a - b)) {
      const ultimo = out[out.length - 1];
      if (ultimo && ultimo[ultimo.length - 1] === n - 1) ultimo.push(n); else out.push([n]);
    }
    return out;
  }

  /* los seguidos se resumen desde tres: «1 a 4»; dos se dicen uno por uno */
  const resumir = (nums, decir) => juntar(tramos(nums).flatMap((t) =>
    (t.length > 2 ? [`${decir(t[0])} a ${decir(t[t.length - 1])}`] : t.map(decir))));

  /* «lunes 4 y martes 5», «miércoles 6 a viernes 8» */
  const textoDias = (lunes, dias, nombres = DIAS) => resumir(dias, (d) => `${nombres[d]} ${numero(lunes, d)}`);

  /* «torre 4», «torres 1 a 3 y 7», «todas las torres» */
  function textoTorres(torres, total = 0) {
    if (!torres.length) return "";
    if (torres.length > 2 && torres.length === total) return "todas las torres";
    return `${torres.length === 1 ? "torre" : "torres"} ${resumir(torres, String)}`;
  }

  /* A dónde va un trabajo: la obra con su color, o el lugar escrito a mano */
  function lugarDe(t, obras) {
    const o = t.obra_id && obras.find((x) => x.id === t.obra_id);
    if (o) return { clave: o.id, nombre: o.nombre, color: o.color, torres: textoTorres(t.torres, o.torres) };
    const nombre = t.lugar || "Obra eliminada";
    return { clave: nombre.toLowerCase(), nombre, color: COLOR_OTRO, torres: "" };
  }

  /* ---------- días libres ---------- */
  const diasDe = (conDomingo) => (conDomingo ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6]);

  /* día → trabajo que tiene esa persona. «menos»: el que se está editando no cuenta */
  function ocupados(trabajos, trabajadorId, menos) {
    const dias = new Map();
    for (const t of trabajos)
      if (t.trabajador_id === trabajadorId && t.id !== menos) t.dias.forEach((d) => dias.set(d, t));
    return dias;
  }

  /* ---------- de una semana a otra ---------- */
  const contenido = ({ trabajador_id, obra_id, lugar, torres, tarea, revisar, materiales, notas }) =>
    ({ trabajador_id, obra_id, lugar, torres, tarea, revisar, materiales, notas });

  /* Los trabajos de otra semana, listos para crear en esta. Se queda por
     fuera lo que no cabe (día ocupado, o domingo si no se trabaja) y lo
     que ya está inactivo. Todo llega otra vez como pendiente y sin fotos. */
  function copiar(de, { lunes, conDomingo, trabajos, obras, trabajadores }) {
    const activos = new Set(trabajadores.filter((t) => t.activo).map((t) => t.id));
    const abiertas = new Map(obras.filter((o) => o.activa).map((o) => [o.id, o]));
    const posibles = diasDe(conDomingo);
    const filas = [];
    for (const t of de) {
      if (!activos.has(t.trabajador_id) || (t.obra_id && !abiertas.has(t.obra_id))) continue;
      const lleno = ocupados(trabajos, t.trabajador_id);
      const dias = t.dias.filter((d) => posibles.includes(d) && !lleno.has(d));
      if (!dias.length) continue;
      const torres = t.obra_id ? t.torres.filter((n) => n <= abiertas.get(t.obra_id).torres) : [];
      filas.push({ ...contenido(t), semana: lunes, dias, torres });
    }
    return filas;
  }

  /* El pendiente pasa al primer día libre de la semana siguiente, y lo que
     toca hacer es lo que faltó. null = esa persona ya no tiene días. */
  function pasar(t, siguientes) {
    const lleno = ocupados(siguientes, t.trabajador_id);
    const dia = diasDe(false).find((d) => !lleno.has(d));
    if (!dia) return null;
    return { ...contenido(t), semana: sumar(t.semana, 7), dias: [dia], tarea: mayuscula(t.falta || t.tarea), viene_de: t.id };
  }

  /* «lunes 11»: a qué día se pasó, o "" si no se ha pasado */
  function pasoA(t, siguientes) {
    const s = siguientes.find((x) => x.viene_de === t.id);
    return s ? textoDias(s.semana, s.dias.slice(0, 1)) : "";
  }

  /* ---------- varias personas en lo mismo ---------- */
  const mismo = (t) => JSON.stringify([t.semana, t.obra_id, t.lugar, t.torres, t.dias, t.tarea]);
  const iguales = (t, trabajos) => trabajos.filter((x) => x.trabajador_id !== t.trabajador_id && mismo(x) === mismo(t));

  /* Para el informe, tres personas en lo mismo son un solo trabajo:
     se juntan si además quedó igual para todas. */
  function agrupar(trabajos, siguientes) {
    const por = new Map();
    for (const t of trabajos) {
      const pasa = pasoA(t, siguientes);
      const clave = mismo(t) + JSON.stringify([t.hecho, t.falta, pasa]);
      const g = por.get(clave);
      if (g) { g.quienes.push(t.trabajador_id); g.fotos = g.fotos.concat(t.fotos); }
      else por.set(clave, { ...t, quienes: [t.trabajador_id], pasa });
    }
    return [...por.values()];
  }

  /* ---------- los días de una persona, en orden ----------
     [{ t, dias }]: los seguidos del mismo trabajo van juntos, y los
     libres también (con t = null). */
  function bloques(trabajos, dias) {
    const out = [];
    for (const d of dias) {
      const t = trabajos.find((x) => x.dias.includes(d)) || null;
      const u = out[out.length - 1];
      if (u && u.t === t) u.dias.push(d); else out.push({ t, dias: [d] });
    }
    return out;
  }

  /* Lo mismo, pero juntando por sitio: lunes en la torre 3 y martes en la
     torre 4 de una obra son un solo tramo con las dos torres. */
  function recorrido(trabajos, dias, obras) {
    const clave = (t) => t && lugarDe(t, obras).clave;
    const out = [];
    for (const { t, dias: ds } of bloques(trabajos, dias)) {
      const u = out[out.length - 1];
      if (t && u && clave(u.t) === clave(t)) {
        u.dias.push(...ds);
        u.t = { ...u.t, torres: [...new Set([...u.t.torres, ...t.torres])].sort((a, b) => a - b) };
      } else out.push({ t, dias: ds });
    }
    return out;
  }

  /* ---------- frases de los PDF ----------
     Partes [texto, marca]: la marca es un color, «hecho» o «pendiente». */
  function fraseTrabajador(trabajos, conDomingo, obras) {
    const dias = diasDe(conDomingo), por = new Map();
    trabajos.forEach((t) => t.dias.forEach((d) => por.set(d, lugarDe(t, obras))));
    const L = [];                                  // por dónde pasa, en orden
    for (const d of dias) {
      const l = por.get(d);
      if (l && L[L.length - 1]?.clave !== l.clave) L.push(l);
    }
    const libres = dias.filter((d) => !por.has(d));
    const en = (l) => [l.nombre, l.color];
    let f;
    if (L.length === 1) f = [[libres.length ? "Esta semana trabajas en " : "Toda la semana estás en "], en(L[0])];
    else if (L.length === 2) f = [["Empiezas en "], en(L[0]), [" y sigues en "], en(L[1])];
    else {
      const medio = L.slice(1, -1).flatMap((l, i, m) => [[i === 0 ? ", sigues en " : i === m.length - 1 ? " y " : ", "], en(l)]);
      f = [["Empiezas en "], en(L[0]), ...medio, [L.length > 3 ? ", y terminas en " : " y terminas en "], en(L[L.length - 1])];
    }
    const resto = libres.length === 0 ? "."
      : libres.length === 1 ? `. El ${DIAS[libres[0]]} lo tienes libre.`
      : libres.length === 2 ? `. El ${DIAS[libres[0]]} y el ${DIAS[libres[1]]} los tienes libres.`
      : ". Los demás días los tienes libres.";
    return [...f, [resto]];
  }

  function fraseJefe(trabajos, siguientes, obras) {
    const total = trabajos.length;
    const pend = trabajos.filter((t) => !t.hecho);
    const hechos = total - pend.length, n = pend.length;
    const pasan = pend.filter((t) => pasoA(t, siguientes)).length;
    const nombres = [...new Set(trabajos.slice().sort((a, b) => a.dias[0] - b.dias[0]).map((t) => lugarDe(t, obras).nombre))];
    const donde = nombres.length > 5 ? `${nombres.length} lugares` : juntar(nombres);

    const aOtra = !pasan ? "."
      : pasan === n ? ` que ${n === 1 ? "pasa" : "pasan"} a la semana siguiente.`
      : `. ${pasan === 1 ? "Uno pasa" : `${pasan} pasan`} a la semana siguiente.`;
    if (!n) return total === 1
      ? [["Se hizo "], ["el único trabajo", "hecho"], [` de la semana, en ${donde}.`]]
      : [["Se hicieron "], [`los ${total} trabajos`, "hecho"], [` en ${donde}.`]];
    const quedan = [`${n}\u00a0${n === 1 ? "pendiente" : "pendientes"}`, "pendiente"];
    if (!hechos) return [[`${total === 1 ? "Hay un trabajo" : `Hay ${total} trabajos`} en ${donde}. Por ahora hay `], quedan, [aOtra]];
    return [[hechos === 1 ? "Se hizo " : "Se hicieron "], [`${hechos} de los ${total} trabajos`, "hecho"],
      [` en ${donde}. ${n === 1 ? "Quedó" : "Quedaron"} `], quedan, [aOtra]];
  }

  root.PlanCalculos = {
    DIAS, CORTOS, COLOR_OTRO,
    hoy, sumar, lunesDe, fechaDe, numero, rango,
    mayuscula, juntar, tramos, textoDias, textoTorres, lugarDe,
    diasDe, ocupados, copiar, pasar, pasoA,
    iguales, agrupar, bloques, recorrido,
    fraseTrabajador, fraseJefe,
  };
})(window);
