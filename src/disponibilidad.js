// Quién está ocupado AHORA, para la pestaña Disponibilidad. Junta lo que ya
// existe: servicios en ruta (WhatsApp o app), lo que cada chofer contestó en
// WhatsApp (tr:chofer_estado, lo escribe el bot), checadas y GPS (tr:gps_pos).
// Sin React para poder probarlo solo: node src/disponibilidad.test.mjs
const placa = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const ultimoTramo = (t, campo) => [...(t.legs || [])].reverse().find(l => l[campo]);
export const unidadActual = t => ultimoTramo(t, "vehicleId")?.vehicleId || t.vehicleId;
export const choferActual = t => ultimoTramo(t, "driverId")?.driverId || t.driverId;
const ultimaFecha = t => [t.date, ...(t.legs || []).map(l => l.date)].map(x => String(x || "").slice(0, 10)).sort().pop();
const restaDias = (hoy, n) => { const d = new Date(hoy + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

export const DIAS_VIGENTE = 2; // igual que en el bot: más viejo es uno que se olvidó cerrar
const FUERA_SEG = 3 * 3600;

// Momento en que empezó el servicio (epoch seg), para saber si un "Liberar" es posterior
const inicio = t => {
  const l = [...(t.legs || [])].reverse().find(x => x.date);
  if (l) return Date.parse(`${l.date}T${/^\d\d:\d\d$/.test(l.startTime || "") ? l.startTime : "00:00"}:00-06:00`) / 1000 || 0;
  return (Date.parse(t.createdAt) || 0) / 1000;
};
const ruta = t => `${t.client ? t.client + " · " : ""}${t.origin || "?"} → ${t.destination || "?"}`;

export function calcularDisponibilidad({ vehicles, drivers, trips, estados, gpsPos, checadas, freeAt, hoy, ahora }) {
  const lim = restaDias(hoy, DIAS_VIGENTE);
  const reales = (trips || []).filter(t => !t.prueba);
  const enRuta = reales.filter(t => t.tripStatus === "en_ruta").sort((a, b) => inicio(a) - inicio(b));
  const vigentes = enRuta.filter(t => ultimaFecha(t) >= lim);
  const viejos = enRuta.filter(t => ultimaFecha(t) < lim);
  const libre = (id, desde) => (freeAt || {})[id] && (Date.parse(freeAt[id]) / 1000) >= desde;
  const deHoy = id => { const e = (estados || {})[id]; return e && e.fecha === hoy ? e : null; };
  const nombreV = id => vehicles.find(v => v.id === id)?.plates || "?";
  const nombreD = id => { const p = (drivers.find(d => d.id === id)?.name || "?").split(" ")[0]; return p[0] + p.slice(1).toLowerCase(); };

  const unidades = {}, choferes = {};
  for (const v of vehicles) {
    const viaje = vigentes.filter(t => unidadActual(t) === v.id).pop();
    const conChofer = drivers.filter(d => { const e = deHoy(d.id); return e?.estado === "unidad" && e.vehicleId === v.id
      && !vigentes.some(t => choferActual(t) === d.id && unidadActual(t) !== v.id); });
    const pos = (gpsPos?.v || []).find(p => placa(v.plates) && placa(p.unidad).includes(placa(v.plates)));
    const lugar = pos ? { txt: pos.lugarNombre || pos.lugar || "", hora: String(pos.hora || "").slice(11, 16), fecha: String(pos.hora || "").slice(0, 10), enBase: pos.enBase } : null;
    let r = { estado: "libre", detalle: "" };
    if (viaje && !libre(v.id, inicio(viaje))) {
      r = { estado: "servicio", detalle: `${nombreD(choferActual(viaje))} · ${ruta(viaje)}${viaje.departTime ? ` · salió ${viaje.departTime}` : ""}` };
    } else if (conChofer.length && !libre(v.id, Math.max(...conChofer.map(d => deHoy(d.id).confirmado || 0)))) {
      r = { estado: "chofer", detalle: `La trae ${conChofer.map(d => nombreD(d.id)).join(" y ")}, sin servicio registrado` };
    } else if (pos && pos.enBase === false && ahora - (pos.movio || 0) < FUERA_SEG && !libre(v.id, pos.movio)) {
      r = { estado: "fuera", detalle: "Salió de la base y nadie registró servicio" };
    }
    const pausada = reales.filter(t => t.tripStatus === "en_curso" && unidadActual(t) === v.id && ultimaFecha(t) >= lim).pop();
    unidades[v.id] = { ...r, lugar,
      aMedias: !viaje && pausada ? `Carga a medias: ${ruta(pausada)}${pausada.leftAt ? ` · quedó en ${pausada.leftAt}` : ""}` : "",
      sinCerrar: viejos.filter(t => unidadActual(t) === v.id).map(t => ({ fecha: ultimaFecha(t), txt: `${nombreD(choferActual(t))} · ${ruta(t)}` })) };
  }
  for (const d of drivers) {
    const viaje = vigentes.filter(t => choferActual(t) === d.id).pop();
    const e = deHoy(d.id);
    const chk = (checadas || []).filter(c => c.driverId === d.id && c.fecha === hoy).sort((a, b) => String(a.hora).localeCompare(String(b.hora))).pop();
    let r;
    if (viaje && !libre(d.id, inicio(viaje))) r = { estado: "servicio", detalle: `${nombreV(unidadActual(viaje))} · ${ruta(viaje)}${viaje.departTime ? ` · salió ${viaje.departTime}` : ""}` };
    else if (e?.estado === "unidad" && !libre(d.id, e.confirmado || 0)) r = { estado: "chofer", detalle: `En la ${nombreV(e.vehicleId)}, sin servicio registrado`, desde: e.desde, confirmado: e.confirmado };
    else if (e?.estado === "taller" && !libre(d.id, e.confirmado || 0)) r = { estado: "taller", detalle: "Taller / oficina", desde: e.desde, confirmado: e.confirmado };
    else if (e?.estado === "fin" || (chk?.tipo === "salida" && e?.estado !== "espera")) r = { estado: "fin", detalle: "Ya terminó por hoy", desde: e?.estado === "fin" ? e.desde : null };
    else if (e?.estado === "espera") r = { estado: "espera", detalle: "Esperando que le asignen", desde: e.desde, confirmado: e.confirmado };
    else if (e?.estado === "termino") r = { estado: "libre", detalle: `Terminó un servicio en la ${nombreV(e.vehicleId)}`, desde: e.desde };
    else if (e?.estado === "unidad" || e?.estado === "taller") r = { estado: "libre", detalle: "Liberado a mano" };
    else if (chk) r = { estado: "libre", detalle: `Checó entrada ${String(chk.hora || "").slice(11, 16)}, no ha dicho en qué unidad está` };
    else r = d.sinChecador ? { estado: "libre", detalle: "" } : { estado: "sinchecar", detalle: "Hoy no ha checado entrada" };
    choferes[d.id] = { ...r, visto: e?.visto || null };
  }
  return { unidades, choferes };
}
