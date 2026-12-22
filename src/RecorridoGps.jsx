import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const dur = m => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`);
const seg = h => { const [a, b] = String(h).split(":").map(Number); return a * 60 + b; };
const escapa = t => String(t || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Detalle de un recorrido del GPS: resumen de horas, paradas y mapa con el trazo.
// `leer` trae tr:gps_ruta:<clave> (lo guarda el bot en la noche con Webfleet).
export default function RecorridoGps({ clave, leer }) {
  const [r, setR] = useState(undefined);
  const caja = useRef(null);
  useEffect(() => { let vivo = true; leer(clave).then(x => vivo && setR(x || null)); return () => { vivo = false; }; }, [clave]);
  useEffect(() => {
    if (!r || !caja.current) return;
    const pts = JSON.parse(r.puntos || "[]");
    if (pts.length < 2) return;
    const map = L.map(caja.current, { scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
    const linea = L.polyline(pts.map(p => [p[0], p[1]]), { color: "#2563eb", weight: 5, opacity: .85 }).addTo(map);
    // Tocar la línea dice a qué hora pasó por ahí y a qué velocidad
    linea.on("click", e => {
      const p = pts.reduce((a, b) => (Math.hypot(b[0] - e.latlng.lat, b[1] - e.latlng.lng) < Math.hypot(a[0] - e.latlng.lat, a[1] - e.latlng.lng) ? b : a));
      L.popup().setLatLng([p[0], p[1]]).setContent(`Pasó a las ${p[2]} · ${p[3]} km/h`).openOn(map);
    });
    const pin = (lat, lon, txt, color, info) => L.marker([lat, lon], { icon: L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13],
      html: `<div style="width:26px;height:26px;border-radius:99px;background:${color};color:#fff;border:2px solid #fff;box-shadow:0 1px 4px #0008;display:flex;align-items:center;justify-content:center;font:700 12px sans-serif">${txt}</div>` }) }).addTo(map).bindPopup(info);
    (r.tramos || []).forEach((t, i) => pin(t.lat, t.lon, i + 1, i === r.tramos.length - 1 ? "#dc2626" : "#d97706",
      `<b>${escapa(t.hasta)}</b><br>Llegó ${t.llega}${t.parado_min ? ` · estuvo ${dur(t.parado_min)}` : ""}`));
    pin(pts[0][0], pts[0][1], "S", "#16a34a", `<b>Salida</b>${r.tramos?.[0]?.desde ? ` de ${escapa(r.tramos[0].desde)}` : ""}<br>${r.inicio}`).setZIndexOffset(500);
    map.fitBounds(linea.getBounds(), { padding: [28, 28] });
    return () => map.remove();
  }, [r]);

  if (r === undefined) return <div className="tsm txt2 mt8">Cargando recorrido…</div>;
  if (r === null) return <div className="tsm txt2 mt8">Este recorrido todavía no tiene mapa. El bot los guarda cada noche, a las 8:40 y a las 10:00 p.m.</div>;
  const dato = (l, v) => <div key={l} style={{ background: "var(--bg3)", borderRadius: 8, padding: "6px 10px", flex: "1 1 90px" }}><div className="tsm txt2">{l}</div><div style={{ fontWeight: 700 }}>{v}</div></div>;
  return (
    <div className="mt8" style={{ width: "100%" }}>
      <div className="flex gap8 wrap mb8">
        {[["Salió", r.inicio], ["Terminó", r.fin + (seg(r.fin) < seg(r.inicio) ? " (otro día)" : "")], ["Tiempo total", dur(r.total_min)], ["En movimiento", dur(r.manejo_min)],
          ["Detenida", dur(r.parado_min)], ["Distancia", `${r.km} km`], ["Vel. máxima", `${r.vel_max} km/h`]].map(([l, v]) => dato(l, v))}
      </div>
      <div className="fcol gap4 mb8">
        <div className="tsm"><b style={{ color: "#16a34a" }}>S</b> · {r.inicio} salió{r.tramos?.[0]?.desde ? ` de ${r.tramos[0].desde}` : ""}</div>
        {(r.tramos || []).map((t, i) => (
          <div key={i} className="tsm"><b style={{ color: i === r.tramos.length - 1 ? "#dc2626" : "#d97706" }}>{i + 1}</b> · {t.llega} llegó a {t.hasta || "?"} <span className="txt2">({t.km} km){t.parado_min ? ` · estuvo ${dur(t.parado_min)}, salió ${r.tramos[i + 1]?.sale || "?"}` : ""}</span></div>
        ))}
      </div>
      <div ref={caja} style={{ height: 340, borderRadius: 10, overflow: "hidden", border: "1px solid var(--border)", position: "relative", zIndex: 0 }} />
      <div className="tsm txt2 mt4">Toca la línea para ver a qué hora pasó por ahí.</div>
    </div>
  );
}
