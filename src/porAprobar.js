// «Por aprobar» (22-dic-2026): de los datos de TransControl saca lo administrativo que ya está casi resuelto y solo
// espera el visto bueno de una persona. Es puro cálculo: aquí no se guarda, no se timbra y no se le escribe a nadie.
//   ligar        CFDI de Facturama que corresponde a un servicio (seguro = el folio ya está escrito en el servicio)
//   monto        servicio sin monto cuya ruta ya se cobró antes (tarifario o último cobro igual)
//   facturar     servicios con monto y sin factura, juntos por cliente
//   complemento  PPD que ya pagaron y no tienen complemento, juntos por cliente
//   vencida      clientes con más de 30 días sin pagar
// `h` trae las funciones de App.tsx, para que las reglas vivan en un solo lugar.
const dias = (a, b) => (a && b ? Math.abs((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 864e5) : 99);
const num = x => Number(x) || 0;

export function porAprobar({ trips, cartasPorte, tarifario, vehicles, desde }, h) {
  const recientes = trips.filter(t => String(t.date || "") >= desde);
  const tareas = [];
  const conFactura = new Set(); // su monto llega solo al ligar la factura

  // 1) Facturas y cartas porte sin ligar
  const usados = new Set();
  for (const r of cartasPorte || []) {
    const fecha = String(r.fecha_servicio || r.fecha || "").slice(0, 10);
    const incompleta = h.facturaIncompleta(r, trips);
    if (((r.tc_trip_id || r.tc_out_id) && !incompleta) || fecha < desde) continue;
    const esFact = r.tipo === "I";
    const folio = h.folioCP(r.folio);
    const ya = new Set(h.viajesDeCfdi(r));
    const mismoCliente = t => { const c = h.normTxt(t.client), x = h.normTxt(r.receptor); return !!c && !!x && (x.includes(c) || c.includes(x.split(" ")[0])); };
    const conFolio = !folio ? [] : recientes.filter(t => !ya.has(t.id)
      && (esFact ? h.folioCP(t.invoiceNumber) === folio : h.foliosDe(t.docNum).includes(folio)));
    const suma = conFolio.reduce((s, t) => s + num(t.amount), 0);
    const cuadra = esFact && conFolio.length && Math.abs(suma - (h.amparo(r, trips).falta || num(r.subtotal))) <= 1;
    // Hay folios repetidos entre razones sociales: además del folio debe coincidir el cliente, el monto o la fecha
    const seguros = conFolio.filter(t => mismoCliente(t) || cuadra || (!esFact && dias(fecha, t.date) <= 2));
    let servicios = seguros, porque = "El folio ya está escrito en el servicio", seguro = true;
    if (!servicios.length && esFact) {
      const ids = h.serviciosParaFactura(r, trips).exacta;
      servicios = ids.map(id => trips.find(t => t.id === id)).filter(t => t && !usados.has(t.id));
      if (servicios.length !== ids.length) servicios = [];
      porque = ids.length > 1 ? "Mismo cliente y entre todos suman exacto" : "Mismo cliente y mismo monto"; seguro = false;
    }
    if (!servicios.length && !esFact) {
      const c = recientes.filter(t => !t.sinCartaPorte && !h.foliosDe(t.docNum).length).map(t => ({ t, ...h.puntajeCfdi(r, t, vehicles) })).sort((a, b) => b.s - a.s);
      if (c[0]?.s >= 7 && (c[1]?.s || 0) < c[0].s) { servicios = [c[0].t]; porque = `Coincide ${c[0].por.join(", ")}`; seguro = false; }
    }
    if (!servicios.length) continue;
    if (esFact) servicios.forEach(t => { usados.add(t.id); conFactura.add(t.id); });
    tareas.push({ id: "l" + r.id, tipo: "ligar", seguro, cfdi: r, servicios, porque, fecha, cliente: servicios[0].client || r.receptor, monto: esFact ? num(r.subtotal) : 0 });
  }

  // Factura ya ligada pero el servicio se quedó «sin facturar»: ligarla de nuevo lo marca, no se factura otra vez
  for (const r of cartasPorte || []) {
    if (r.tipo !== "I") continue;
    const servicios = recientes.filter(t => h.viajesDeCfdi(r).includes(t.id) && (t.billingStatus || "sin_facturar") === "sin_facturar");
    if (!servicios.length) continue;
    servicios.forEach(t => conFactura.add(t.id));
    tareas.push({ id: "k" + r.id, tipo: "ligar", seguro: true, cfdi: r, servicios, porque: "Ya está ligada; falta marcarlo como facturado", fecha: servicios[0].date, cliente: servicios[0].client || r.receptor, monto: num(r.subtotal) });
  }

  // 2) Servicios sin monto con un precio ya conocido
  for (const t of recientes) {
    if (num(t.amount) > 0 || !h.normTxt(t.client) || !h.normTxt(t.origin) || !h.normTxt(t.destination) || conFactura.has(t.id) || ["en_ruta", "en_curso"].includes(t.tripStatus)) continue;
    const { suya } = h.tarifasDe(tarifario, t, vehicles);
    const unidad = h.normTxt(h.modeloUnidad(t, vehicles));
    const previo = trips.filter(x => x.id !== t.id && num(x.amount) > 0 && h.mismaRuta(x, t) && unidad && h.normTxt(h.modeloUnidad(x, vehicles)) === unidad)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    let base = 0, extras = [], porque = "";
    if (suya && h.totalTarifa(suya) > 0) { base = num(suya.base); extras = suya.extras || []; porque = `Tarifario${suya.unidad ? " · " + suya.unidad : ""}`; }
    // Del último cobro solo el precio base: las demoras o maniobras de aquel viaje no son de este
    else if (previo) { base = num(previo.amountBase) || num(previo.amount); porque = "Último cobro de esta ruta y unidad"; }
    if (!(base > 0)) continue;
    tareas.push({ id: "m" + t.id, tipo: "monto", viaje: t, base, extras, monto: base + extras.reduce((s, e) => s + num(e.amount), 0), porque,
      previo: suya ? null : previo?.date, fecha: t.date, cliente: t.client });
  }

  // 3–5) Juntos por cliente
  const juntar = (lista, tipo, total) => {
    const g = new Map();
    for (const t of lista) {
      const k = h.normTxt(t.client);
      const x = g.get(k) || { id: tipo + k, tipo, cliente: t.client || "(sin cliente)", servicios: [], monto: 0, fecha: t.date };
      x.servicios.push(t); x.monto += total(t); if (String(t.date) < String(x.fecha)) x.fecha = t.date;
      g.set(k, x);
    }
    tareas.push(...[...g.values()].sort((a, b) => b.monto - a.monto));
  };
  juntar(trips.filter(t => ["facturado", "sin_factura"].includes(t.billingStatus) && num(t.amount) > 0 && (h.daysSince(t.date) || 0) > 30), "vencida", h.totalTrip);
  juntar(recientes.filter(t => t.billingStatus === "pagado" && t.metodoPago === "PPD" && !t.complementoSubido), "complemento", h.totalTrip);
  juntar(recientes.filter(t => num(t.amount) > 0 && (t.billingStatus || "sin_facturar") === "sin_facturar" && !h.esSinFactura(t) && !conFactura.has(t.id)), "facturar", t => num(t.amount));

  const ORDEN = ["ligar", "monto", "facturar", "complemento", "vencida"];
  return tareas.sort((a, b) => ORDEN.indexOf(a.tipo) - ORDEN.indexOf(b.tipo) || (b.seguro ? 1 : 0) - (a.seguro ? 1 : 0));
}
