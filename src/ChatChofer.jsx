// El bot de choferes dentro de la app (23-dic-2026): los mismos menús y preguntas que por WhatsApp, sin depender de Meta.
// La plática la guarda y la contesta el bot (bot/chofer_app.py); aquí solo se pinta y se manda lo que el chofer toca.
import { useCallback, useEffect, useRef, useState } from "react";
import { pedir } from "./Timbrar.jsx";

const hora = t => new Date(t * 1000).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
const otroDia = t => new Date(t * 1000).toDateString() !== new Date().toDateString();
const dia = t => new Date(t * 1000).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** *negritas* como en WhatsApp y ligas que se pueden tocar. */
function Texto({ x }) {
  return x.split(/(\*[^*\n]+\*|https?:\/\/\S+)/g).map((p, i) =>
    /^\*[^*]+\*$/.test(p) ? <b key={i}>{p.slice(1, -1)}</b>
      : /^https?:/.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer">Abrir mapa o liga</a> : p);
}

const leer = f => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = mal; r.readAsDataURL(f); });
/** La foto se achica en el celular: así sube aunque haya poca señal. */
async function preparar(f) {
  if (f.type === "application/pdf") return { mime: f.type, datos: await leer(f) };
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return { mime: "image/jpeg", datos: c.toDataURL("image/jpeg", 0.8).split(",")[1] };
  } finally { URL.revokeObjectURL(url); }
}
const ubicar = () => new Promise((ok, mal) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition(p => ok(p.coords), e => mal(e.code === 1 ? "Tu celular no le da permiso de ubicación a TransControl. Actívalo en los ajustes e intenta de nuevo." : "No pude obtener tu ubicación. Activa el GPS e intenta de nuevo."),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 })
  : mal("Este celular no da ubicación."));

export default function ChatChofer({ token, onFormulario }) {
  const [msgs, setMsgs] = useState(null);
  const [ocupado, setOcupado] = useState("");
  const [error, setError] = useState("");
  const [falto, setFalto] = useState(null);     // lo que no salió por falta de señal: se repite con el mismo id
  const [txt, setTxt] = useState("");
  const fin = useRef(null), foto = useRef(null), trabajando = useRef(false);
  const tk = useRef(token); tk.current = token;

  const mandar = useCallback(async (d, aviso = "Enviando…") => {
    // Al volver de la cámara la app se está refrescando: la foto espera su turno, no se pierde
    if (trabajando.current && d.modo) return false;
    setOcupado(aviso); setError(""); setFalto(null);
    while (trabajando.current) await new Promise(r => setTimeout(r, 80));
    trabajando.current = true;
    setOcupado(aviso);
    const listo = d.modo || d.mid ? d : { ...d, mid: nuevoId() };
    let r;
    try { r = await pedir(() => tk.current(), "chofer", listo); }
    catch { r = { ok: false, error: "No hay conexión. Intenta de nuevo." }; }
    trabajando.current = false;
    setOcupado("");
    if (r.ok) { setMsgs(r.mensajes); return true; }
    setError(r.error || "No se pudo enviar."); setFalto(listo);
    return false;
  }, []);

  useEffect(() => {
    mandar({ modo: "abrir" }, "Abriendo…");
    const volver = () => document.visibilityState === "visible" && mandar({ modo: "abrir" }, "");
    document.addEventListener("visibilitychange", volver);
    const llego = e => e.data?.tipo === "llego" && volver();      // aviso nuevo con la app abierta
    navigator.serviceWorker?.addEventListener("message", llego);
    return () => { document.removeEventListener("visibilitychange", volver); navigator.serviceWorker?.removeEventListener("message", llego); };
  }, [mandar]);
  useEffect(() => { fin.current?.scrollIntoView({ block: "end" }); }, [msgs, ocupado, error]);

  const mandarUbicacion = async () => {
    setError(""); setFalto(null); setOcupado("Buscando tu ubicación…");
    try { const c = await ubicar(); await mandar({ tipo: "ubicacion", lat: c.latitude, lon: c.longitude }); }
    catch (e) { setOcupado(""); setError(String(e?.message || e)); }
  };
  const mandarFotos = async e => {
    const fs = [...e.target.files]; e.target.value = "";
    for (const [i, f] of fs.entries()) {
      let d;
      setError("");
      try { d = await preparar(f); } catch { setError("No pude abrir esa foto. Prueba con otra."); return; }
      if (!(await mandar({ tipo: "foto", ...d }, fs.length > 1 ? `Subiendo foto ${i + 1} de ${fs.length}…` : "Subiendo la foto…"))) return;
    }
  };
  const mandarTexto = async e => {
    e.preventDefault();
    const x = txt.trim();
    if (!x || ocupado) return;
    setTxt("");
    if (!(await mandar({ tipo: "texto", texto: x }))) setTxt(x);
  };

  // Solo se tocan las opciones que llegaron después de la última respuesta del chofer
  const ultima = (msgs || []).map(m => !!m.yo).lastIndexOf(true);
  return (
    <div className="cch">
      <div className="cch-lista" aria-live="polite">
        {(msgs || []).map((m, i) => (
          <div key={i} className={"cch-m" + (m.yo ? " yo" : "")}>
            <div className="cch-g"><Texto x={m.x} /><small>{otroDia(m.t) ? dia(m.t) + ", " : ""}{hora(m.t)}</small></div>
            {i > ultima && m.op && <div className="cch-op">{m.op.map(o => (
              <button key={o.id} type="button" disabled={!!ocupado} onClick={() => mandar({ tipo: "boton", boton: o.id, texto: o.t })}>
                {o.t}{o.d && <span>{o.d}</span>}
              </button>))}</div>}
            {i > ultima && m.ubic && <button type="button" className="cch-ubic" disabled={!!ocupado} onClick={mandarUbicacion}>📍 Mandar mi ubicación</button>}
          </div>
        ))}
        {ocupado && <div className="cch-esp" role="status">{ocupado}</div>}
        {error && <div className="cch-err" role="alert">{error}
          <div>
            {falto && <button type="button" onClick={() => mandar(falto)}>Intentar de nuevo</button>}
            {msgs === null && onFormulario && <button type="button" onClick={onFormulario}>Usar el formulario</button>}
          </div></div>}
        <div ref={fin} />
      </div>
      <form className="cch-pie" onSubmit={mandarTexto}>
        <button type="button" disabled={!!ocupado} onClick={() => mandar({ tipo: "texto", texto: "Menú" })}>Menú</button>
        <button type="button" disabled={!!ocupado} aria-label="Mandar foto" onClick={() => foto.current.click()}>📷</button>
        <input ref={foto} type="file" accept="image/*,application/pdf" multiple hidden onChange={mandarFotos} />
        <input className="cch-txt" value={txt} onChange={e => setTxt(e.target.value)} placeholder="Escribe aquí" aria-label="Mensaje" enterKeyHint="send" />
        <button type="submit" className="cch-env" disabled={!!ocupado || !txt.trim()}>Enviar</button>
      </form>
    </div>
  );
}
