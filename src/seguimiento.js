// «Seguimiento» (22-dic-2026): un renglón por viaje con su carta porte, su factura, su pago y lo que sigue.
// Puro cálculo, como porAprobar.js: aquí no se guarda nada. `h` trae las funciones de App.tsx y `aprobar` las
// tareas de porAprobar (de ahí salen los documentos ya encontrados y los montos sugeridos).
//   carta.estado    ligada | en_factura (la factura trae la carta porte) | escrita | no_lleva | falta
//   factura.estado  ligada | escrita | efectivo | falta
//   pago.estado     pagado | por_cobrar | nada
//   falta           ["carta","ligar","monto","factura","pago","complemento","datos"] — vacío = completo
const num = x => Number(x) || 0;
const AJUSTE = /^ingreso por factura/i; // renglón del cierre: cobro de una factura sin viaje
const ABIERTOS = ["en_ruta", "en_curso", "en_patio"];

export function seguimiento({ trips, cartasPorte, aprobar, desde }, h) {
  const ligados = new Map(), porFolio = new Map(), tareas = new Map();
  const meter = (m, k, v) => { if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(v)) m.get(k).push(v); };
  for (const r of cartasPorte || []) h.viajesDeCfdi(r).forEach(id => meter(ligados, id, r));
  for (const x of aprobar || []) (x.servicios || [x.viaje]).filter(Boolean).forEach(t => meter(tareas, t.id, x));
  const lista = (trips || []).filter(t => String(t.date || "") >= desde);
  // Folio de carta porte → viajes que lo tienen, escrito o ligado (uno solo debería tenerlo)
  for (const t of lista) {
    h.foliosDe(t.docNum).forEach(f => meter(porFolio, f, t));
    (ligados.get(t.id) || []).filter(r => r.tipo !== "I").forEach(r => { const f = h.folioCP(r.folio); if (f) meter(porFolio, f, t); });
  }
  return lista.map(t => {
    const regs = ligados.get(t.id) || [], cps = regs.filter(r => r.tipo !== "I"), facs = regs.filter(r => r.tipo === "I");
    const suyas = tareas.get(t.id) || [], ligar = suyas.filter(x => x.tipo === "ligar");
    const escritos = h.foliosDe(t.docNum), foliosFac = String(t.invoiceNumber || "").split(/[,/;]/).map(h.folioCP).filter(Boolean);
    const abierto = ABIERTOS.includes(t.tripStatus), bs = t.billingStatus || "sin_facturar";

    const foliosCp = [...new Set([...cps.map(r => h.folioCP(r.folio)), ...escritos].filter(Boolean))];
    // La factura ligada que trae unidad u operador es un ingreso con carta porte adentro
    if (!foliosCp.length) facs.filter(r => r.placa || r.operador).forEach(r => { const f = h.folioCP(r.folio); if (f) foliosCp.push(f); });
    const deFactura = foliosCp.length > 0 && !cps.length && foliosCp.every(f => foliosFac.includes(f) || facs.some(r => h.folioCP(r.folio) === f));
    const carta = { folios: foliosCp, regs: cps,
      estado: cps.length ? "ligada" : deFactura ? "en_factura" : foliosCp.length ? "escrita" : t.sinCartaPorte || AJUSTE.test(t.origin || "") ? "no_lleva" : "falta" };

    const efectivo = h.esSinFactura(t) || (bs === "pagado" && !foliosFac.length && !facs.length && t.paymentMethod === "efectivo");
    const folios = [...new Set([...foliosFac, ...facs.map(r => h.folioCP(r.folio))].filter(Boolean))];
    const facturado = folios.length > 0 || bs === "facturado";
    const factura = { folios, regs: facs, estado: facs.length ? "ligada" : facturado ? "escrita" : efectivo ? "efectivo" : "falta" };

    const debe = num(t.amount) > 0 && ["facturado", "sin_factura"].includes(bs);
    const pago = { estado: bs === "pagado" ? "pagado" : debe ? "por_cobrar" : "nada", dias: debe ? h.daysSince(t.date) || 0 : 0, total: num(t.amount) > 0 ? h.totalTrip(t) : 0 };

    const falta = [];
    if (!String(t.client || "").trim() || !t.razonSocialId) falta.push("datos");
    if (ligar.length) falta.push("ligar");
    if (carta.estado === "falta" && !abierto) falta.push("carta");
    if (!(num(t.amount) > 0) && !abierto) falta.push("monto");
    if (factura.estado === "falta" && !abierto) falta.push("factura");
    if (pago.estado !== "pagado" && !abierto) falta.push("pago");
    if (bs === "pagado" && t.metodoPago === "PPD" && !t.complementoSubido) falta.push("complemento");

    const avisos = foliosCp.flatMap(f => (porFolio.get(f) || []).filter(x => x.id !== t.id).map(x => ({ folio: f, otro: x })));
    // Lo primero que hay que resolver. La carta porte va antes de facturar; si ya se facturó, ya no detiene nada.
    const cobrable = facturado || efectivo;
    const sigue = !String(t.client || "").trim() ? { que: "datos", l: "Poner cliente" }
      : ligar.length ? { que: "ligar", tarea: ligar[0] }
      : abierto && !cobrable ? { que: "abierto" }
      : falta.includes("datos") ? { que: "datos", l: "Poner razón social" }
      : falta.includes("carta") && !cobrable && bs !== "pagado" ? { que: "carta" }
      : falta.includes("monto") ? { que: "monto", tarea: suyas.find(x => x.tipo === "monto") }
      : falta.includes("complemento") ? { que: "complemento" }
      : falta.includes("factura") && bs !== "pagado" ? { que: "facturar", tarea: suyas.find(x => x.tipo === "facturar") }
      : pago.estado === "por_cobrar" ? { que: "cobrar" }
      : falta.includes("factura") ? { que: "buscar" }
      : falta.includes("carta") ? { que: "carta" }
      : abierto ? { que: "abierto" }
      : falta.length ? { que: "cobrar" }
      : { que: "listo" };
    return { t, carta, factura, pago, falta, avisos, sigue, abierto };
  }).sort((a, b) => String(b.t.date).localeCompare(String(a.t.date)) || String(b.t.departTime || "").localeCompare(String(a.t.departTime || "")));
}

// Documentos que llegaron de Facturama y no son de ningún viaje ni tercerizado
export const sinViaje = (cartasPorte, desde, h) => (cartasPorte || []).filter(r => !h.viajesDeCfdi(r).length && !r.tc_out_id && String(r.fecha_servicio || r.fecha || "") >= desde);

export const FILTROS = [
  ["", "Todos", () => true],
  ["carta", "Falta carta porte", x => x.falta.includes("carta")],
  ["monto", "Falta monto", x => x.falta.includes("monto")],
  ["factura", "Falta factura", x => x.falta.includes("factura")],
  ["ligar", "Falta ligar", x => x.falta.includes("ligar")],
  ["pago", "Por cobrar", x => x.pago.estado === "por_cobrar"],
  ["complemento", "Falta complemento", x => x.falta.includes("complemento")],
  ["listo", "Completos", x => !x.falta.length && !x.abierto],
];
