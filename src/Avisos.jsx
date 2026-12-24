// Avisos en el celular y pagos por confirmar (22-dic-2026). Los manda el bot (bot/avisos_app.py); aquí se activan,
// se vuelven a leer y quien ve el banco contesta si un pago ya cayó. Nada se timbra desde aquí.
import { useCallback, useEffect, useRef, useState } from "react";
import { pedir, Ventana, pesos, fecha } from "./Timbrar.jsx";

const b64 = s => Uint8Array.from(atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const esAndroid = () => /android/i.test(navigator.userAgent);
const instalada = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const equipo = () => (esIOS() ? "iPhone o iPad" : esAndroid() ? "Android" : "Computadora");
const cuando = t => new Date(t * 1000).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const registro = async () => { await navigator.serviceWorker.register("/sw.js", { scope: "/" }); return navigator.serviceWorker.ready; };

/** A dónde lleva la notificación que se acaba de tocar (lo dejó escrito sw.js). Se lee una sola vez. */
export async function irPendiente() {
  try {
    const c = await caches.open("ir"), r = await c.match("/__ir");
    if (!r) return "";
    const d = await r.json();
    await c.delete("/__ir");
    return Date.now() - d.t < 120000 ? String(d.ir) : "";
  } catch { return ""; }
}
const FRASE = x => x.replace(/https?:\/\/\S+/g, "").trim();
const LIGA = x => (x.match(/https:\/\/business\.facebook\.com\/\S+/) || [])[0];

// En Android, Chrome ofrece instalar la app con un botón nuestro; el permiso llega al cargar la página
let instalador = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); instalador = e; window.dispatchEvent(new Event("se-puede-instalar")); });

/** Estado de los avisos en este equipo + lo que manda el bot. El chofer entra por su propia ruta. */
export function useAvisos(token, chofer = false, prendido = true) {
  const [estado, setEstado] = useState("cargando"); // cargando | sin-soporte | iphone-sin-app | bloqueado | apagado | activo
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const tk = useRef(token); tk.current = token;
  const llamar = useCallback((modo, extra = {}) => (chofer ? pedir(tk.current, "chofer", { modo: "avisos", accion: modo, ...extra }) : pedir(tk.current, "avisos", { modo, ...extra })), [chofer]);

  const recargar = useCallback(async () => {
    const r = await llamar("estado");
    if (r.ok) { setDatos(r); setError(""); } else setError(r.error || "No pude leer los avisos.");
    return r;
  }, [llamar]);

  useEffect(() => {
    if (!prendido) return;   // Cristian en modo chofer: sus avisos ya van por la otra ruta
    let vivo = true;
    (async () => {
      const r = await recargar();
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") return esIOS() && !instalada() ? "iphone-sin-app" : "sin-soporte";
      if (Notification.permission === "denied") return "bloqueado";
      const sub = await (await registro()).pushManager.getSubscription();
      if (!sub || Notification.permission !== "granted") return "apagado";
      // Se vuelve a guardar en cada entrada: así el bot sabe que la app sigue en uso y de quién es este equipo
      if (r.ok) { const g = await llamar("guardar", { suscripcion: sub.toJSON(), equipo: equipo() }); if (!g.ok) return "apagado"; }
      return "activo";
    })().catch(() => "sin-soporte").then(e => vivo && setEstado(e));
    const alLlegar = e => e.data?.tipo === "llego" && recargar();
    const alVolver = () => document.visibilityState === "visible" && recargar();
    navigator.serviceWorker?.addEventListener("message", alLlegar);
    document.addEventListener("visibilitychange", alVolver);
    return () => { vivo = false; navigator.serviceWorker?.removeEventListener("message", alLlegar); document.removeEventListener("visibilitychange", alVolver); };
  }, [llamar, recargar, prendido]);

  const activar = async () => {
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== "granted") { setEstado(permiso === "denied" ? "bloqueado" : "apagado"); return "No diste permiso para los avisos."; }
      const publica = datos?.publica || (await recargar()).publica;
      if (!publica) return "Los avisos todavía no están listos en el bot. Intenta más tarde.";
      const reg = await registro();
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publica) });
      const r = await llamar("guardar", { suscripcion: sub.toJSON(), equipo: equipo() });
      if (!r.ok) return r.error;
      setEstado("activo");
      const p = await llamar("probar");
      recargar();
      return p.ok ? "Listo. Te debe llegar un aviso de prueba." : p.error;
    } catch (e) { return "No se pudieron activar: " + (e?.message || "intenta de nuevo."); }
  };
  const quitar = async () => {
    try {
      const sub = await (await registro()).pushManager.getSubscription();
      if (sub) {
        const r = await llamar("quitar", { endpoint: sub.endpoint });
        if (!r.ok) return r.error;
        await sub.unsubscribe();
      }
      setEstado("apagado"); recargar();
      return "Apagados en este equipo. Todo te llega por WhatsApp.";
    } catch { return "No se pudieron apagar. Intenta de nuevo."; }
  };
  const probar = async () => { const r = await llamar("probar"); recargar(); return r.ok ? "Enviado. Debe llegar en unos segundos." : r.error; };
  // Al salir de la sesión este equipo deja de recibir los avisos de esa persona
  const alSalir = async () => {
    try {
      if (estado !== "activo") return;
      const sub = await (await registro()).pushManager.getSubscription();
      if (sub) await Promise.race([llamar("quitar", { endpoint: sub.endpoint }), new Promise(r => setTimeout(r, 3000))]);
    } catch { /* salir no depende de esto */ }
  };
  return { estado, datos, error, recargar, activar, quitar, probar, alSalir };
}

function Pasos() {
  return esIOS()
    ? <ol className="av-pasos"><li>Abre esta página en <b>Safari</b>.</li><li>Toca <b>Compartir</b> (el cuadro con la flecha).</li><li>Toca <b>Agregar a inicio</b> y luego <b>Agregar</b>.</li><li>Abre TransControl desde el ícono nuevo y activa los avisos ahí.</li></ol>
    : <ol className="av-pasos"><li>Abre esta página en <b>Chrome</b>.</li><li>Toca los <b>tres puntos</b> de arriba.</li><li>Toca <b>Instalar app</b> o <b>Agregar a pantalla principal</b>.</li><li>Abre TransControl desde el ícono nuevo.</li></ol>;
}

/** Para el chofer: instalar la app y activar sus avisos, arriba de Registrar. */
export function AvisosChofer({ avisos }) {
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [puede, setPuede] = useState(!!instalador);
  useEffect(() => {
    const si = () => setPuede(true);
    window.addEventListener("se-puede-instalar", si);
    return () => window.removeEventListener("se-puede-instalar", si);
  }, []);
  if (!esIOS() && !esAndroid()) return null;
  const e = avisos.estado;
  const activar = async () => { setOcupado(true); setMsg(await avisos.activar()); setOcupado(false); };
  const instalar = async () => {
    if (!instalador) return;
    instalador.prompt();
    const r = await instalador.userChoice;
    instalador = null; setPuede(false);
    if (r.outcome === "accepted") setMsg("Listo. Cierra esta página y abre TransControl desde su ícono nuevo.");
  };
  const caja = (titulo, dentro) => <section className="av-chofer" aria-label="Avisos"><b>{titulo}</b>{dentro}{msg && <p role="status">{msg}</p>}</section>;
  if (e === "iphone-sin-app") return caja("Instala TransControl para recibir avisos", <Pasos />);
  if (!instalada() && esAndroid() && (puede || msg.startsWith("Listo. Cierra"))) return caja("Instala TransControl en tu celular", puede && <button type="button" className="btn btn-a" onClick={instalar}>Instalar</button>);
  if (e === "apagado") return caja("Activa los avisos", <><p>Te avisan cuando tengas algo pendiente.</p><button type="button" className="btn btn-a" disabled={ocupado} onClick={activar}>{ocupado ? "Activando…" : "Activar avisos"}</button></>);
  if (e === "bloqueado") return caja("Los avisos están bloqueados", <p>{esIOS() ? "Entra a Ajustes → Notificaciones → TransControl y permite las notificaciones." : "Entra a Ajustes → Aplicaciones → TransControl (o Chrome) → Notificaciones y actívalas."}</p>);
  return msg ? caja("Avisos activados", null) : null;
}

/** Tira de arriba en «Hoy»: pagos por confirmar y, si faltan, activar los avisos. */
export function TiraAvisos({ avisos, verAvisos }) {
  const [oculta, setOculta] = useState(() => { try { return localStorage.getItem("avisos-despues") === new Date().toDateString(); } catch { return false; } });
  const n = avisos.datos?.porConfirmar || 0;
  const falta = !oculta && ["apagado", "iphone-sin-app"].includes(avisos.estado) && (esIOS() || esAndroid());
  const despues = () => { setOculta(true); try { localStorage.setItem("avisos-despues", new Date().toDateString()); } catch { /* sin memoria: vuelve a salir */ } };
  return (<>
    {n > 0 && <div className="av-tira imp"><p><b>{n === 1 ? "Te preguntan si ya cayó un pago" : `Te preguntan si ya cayeron ${n} pagos`}</b></p><button className="btn btn-a btn-sm" onClick={verAvisos}>Ver</button></div>}
    {falta && <div className="av-tira"><p>Recibe los avisos de TransControl en este celular.</p><button className="btn btn-g btn-sm" onClick={despues}>Después</button><button className="btn btn-a btn-sm" onClick={verAvisos}>Activar</button></div>}
  </>);
}

const ETIQUETA = { pendiente: ["Falta confirmar en el banco", "ba"], preguntado: ["Esperando respuesta", "ba"], banco: ["Ya cayó, falta el complemento", "bg"], revisar: ["Revisar en Facturama", "br"] };

function Pago({ p, confirma, quien, token, alCambiar }) {
  const [ocupado, setOcupado] = useState("");
  const [msg, setMsg] = useState("");
  const [dia, setDia] = useState("");
  const [foto, setFoto] = useState(null);
  const abierto = ["pendiente", "preguntado"].includes(p.estado);
  const hacer = async modo => {
    setOcupado(modo); setMsg("");
    const r = await pedir(token, "pagos", { modo, id: p.id, fecha: dia || undefined });
    setOcupado("");
    if (r.ok) alCambiar(r.mensaje || "Listo."); else setMsg(r.error);
  };
  const ver = async () => {
    setOcupado("ver"); setMsg("");
    const r = await pedir(token, "pagos", { modo: "archivo", id: p.id });
    setOcupado("");
    if (r.ok) setFoto(r); else setMsg(r.error);
  };
  const [et, color] = ETIQUETA[p.estado] || ["", "bgr"];
  return (
    <article className="av-pago" data-ir={p.id}>
      <div className="av-cab"><b>{pesos(p.monto)}</b><span className={`badge ${color}`}>{et}</span></div>
      <div>{p.paga || "Sin nombre de quien paga"}</div>
      <div className="txt2">{p.fecha ? `Pagado el ${fecha(p.fecha)}` : "No se lee la fecha"}{p.operacion && ` · operación ${p.operacion}`}</div>
      {p.facturas.length ? <ul>{p.facturas.map(f => <li key={f.folio}>Factura <b>{f.folio}</b> de {f.receptor} · {f.total ? pesos(f.total) : "sin importe"}</li>)}</ul>
        : <p className="av-ojo">No sé a qué factura va. Escríbele <b>comprobantes</b> al bot en WhatsApp para escogerla.</p>}
      {p.falta > 1 && <div className="txt2">Quedarían {pesos(p.falta)} por cobrar.</div>}
      {p.falta < -1 && <p className="av-ojo">Pagaron {pesos(-p.falta)} de más.</p>}
      {p.ajeno && <p className="av-ojo">El depósito está a nombre de {p.ajeno}. Revisa que sea una cuenta de GACS.</p>}
      {p.preguntoPor && p.estado === "preguntado" && <div className="txt2">{confirma ? `Pregunta ${p.preguntoPor}` : `Ya se le preguntó a ${quien}`}</div>}
      {p.noCayoPor && p.estado === "pendiente" && <div className="txt2">{p.noCayoPor} dijo que todavía no cae.</div>}
      {p.estado === "banco" && <div className="txt2">Confirmó {p.bancoPor}. Para el complemento, escribe <b>comprobantes</b> al bot en WhatsApp.</div>}
      {abierto && confirma && !p.fecha && p.facturas.length > 0 && <label className="av-dia">¿Qué día cayó?<input type="date" value={dia} max={new Date().toLocaleDateString("en-CA")} onChange={e => setDia(e.target.value)} /></label>}
      <div className="av-bots">
        {p.archivo && <button className="btn btn-g" disabled={!!ocupado} onClick={ver}>{ocupado === "ver" ? "Abriendo…" : "Ver comprobante"}</button>}
        {abierto && p.facturas.length > 0 && (confirma ? <>
          <button className="btn btn-g" disabled={!!ocupado} onClick={() => hacer("no")}>{ocupado === "no" ? "Avisando…" : "No ha caído"}</button>
          <button className="btn btn-a" disabled={!!ocupado || (!p.fecha && !dia)} onClick={() => hacer("ok")}>{ocupado === "ok" ? "Guardando…" : "Ya cayó"}</button>
        </> : <button className="btn btn-a" disabled={!!ocupado} onClick={() => hacer("preguntar")}>{ocupado === "preguntar" ? "Preguntando…" : p.estado === "preguntado" ? "Recordárselo" : `Preguntarle a ${quien}`}</button>)}
      </div>
      {msg && <p className="av-ojo" role="status">{msg}</p>}
      {foto && <Ventana titulo={`Comprobante por ${pesos(p.monto)}`} cerrar={() => setFoto(null)}>
        {foto.mime === "application/pdf" ? <VerPdf datos={foto.datos} /> : <img className="av-foto" alt={`Comprobante por ${pesos(p.monto)}`} src={`data:${/^image\/(jpeg|png|webp|gif)$/.test(foto.mime) ? foto.mime : "image/jpeg"};base64,${foto.datos}`} />}
      </Ventana>}
    </article>
  );
}

function VerPdf({ datos }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(datos), c => c.charCodeAt(0))], { type: "application/pdf" }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [datos]);
  return <a className="btn btn-a" href={url} target="_blank" rel="noreferrer">Abrir el PDF</a>;
}

const PANTALLA = { servicio: "Abrir el servicio", pagos: "", aprobar: "Ir a Por aprobar", cfdi: "Ir a las que faltan por ligar", captura: "Ir a los que les falta algo" };

export function PantallaAvisos({ avisos, token, ir, foco = "" }) {
  const { estado, datos, error } = avisos;
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [pagos, setPagos] = useState(null);
  const [errPagos, setErrPagos] = useState("");
  const [hecho, setHecho] = useState(""); // va arriba de la lista: al contestar, el pago puede salir de ella
  const [todos, setTodos] = useState(foco.startsWith("aviso:"));
  const tk = useRef(token); tk.current = token;
  const cargar = useCallback(async () => {
    const r = await pedir(tk.current, "pagos", { modo: "lista" });
    if (r.ok) { setPagos(r); setErrPagos(""); } else setErrPagos(r.error || "No pude leer los pagos.");
  }, []);
  useEffect(() => { cargar(); }, [cargar, datos]);
  const hacer = fn => async () => { setOcupado(true); setMsg(""); setMsg(await fn()); setOcupado(false); };
  const historial = datos?.historial || [];
  // Primero lo que espera respuesta de quien está viendo
  const lista = pagos ? [...pagos.pagos].sort((a, b) => (b.estado === "preguntado") - (a.estado === "preguntado")) : [];
  return (
    <div className="ap av">
      <div className="stitle">Avisos y pagos</div>

      <section className={"card" + (estado === "activo" ? " av-activo" : "")}>
        <h3>Avisos en este equipo</h3>
        {estado === "cargando" && <p className="txt2">Revisando…</p>}
        {estado === "activo" && <><p>Están activados.</p><div className="av-bots"><button className="btn btn-g" disabled={ocupado} onClick={hacer(avisos.quitar)}>Apagar</button><button className="btn btn-g" disabled={ocupado} onClick={hacer(avisos.probar)}>Mandar uno de prueba</button></div></>}
        {estado === "apagado" && <><p>Actívalos para enterarte al momento, aunque tengas la app cerrada.</p><div className="av-bots"><button className="btn btn-a" disabled={ocupado} onClick={hacer(avisos.activar)}>{ocupado ? "Activando…" : "Activar avisos"}</button></div>
          {!instalada() && esAndroid() && <details><summary>Cómo ponerla como app en tu celular</summary><Pasos /></details>}</>}
        {estado === "iphone-sin-app" && <><p>En el iPhone los avisos solo llegan si la app está en tu pantalla de inicio:</p><Pasos /></>}
        {estado === "bloqueado" && <p>Los avisos están bloqueados. {esIOS() ? "Entra a Ajustes, Notificaciones, TransControl y permítelos." : "Ábrelos en los ajustes del navegador, en Notificaciones, y vuelve a entrar aquí."}</p>}
        {estado === "sin-soporte" && <p>Este navegador no recibe avisos. Usa Chrome, o Safari en el iPhone.</p>}
        {msg && <p role="status" className="txt2">{msg}</p>}
      </section>

      <section>
        <h3>Comprobantes de clientes</h3>
        {errPagos && <p className="av-ojo">{errPagos} <button className="btn btn-g btn-sm" onClick={cargar}>Reintentar</button></p>}
        {hecho && <p className="av-ok mb8" role="status">{hecho}</p>}
        {!pagos && !errPagos && <p className="txt2">Cargando…</p>}
        {pagos && !lista.length && <div className="card txt2">No hay comprobantes pendientes.</div>}
        <div className="av-pagos">{lista.map(p => <Pago key={p.id} p={p} confirma={pagos.confirma} quien={pagos.quien} token={token} alCambiar={t => { setHecho(t); avisos.recargar(); cargar(); }} />)}</div>
      </section>

      <section>
        <h3>Últimos avisos</h3>
        {error && <p className="av-ojo">{error} <button className="btn btn-g btn-sm" onClick={avisos.recargar}>Reintentar</button></p>}
        {datos && !historial.length && <div className="card txt2">Aquí van a quedar los avisos que te lleguen por la app.</div>}
        {historial.length > 0 && <div className="pa-lista">{historial.slice(0, todos ? 60 : 10).map((a, i) => (
          <div className="av-aviso" data-ir={a.t} key={a.t + "-" + i}><div className="av-cab"><b>{a.titulo}</b><time>{cuando(a.t)}</time></div>{a.x && <p>{FRASE(a.x)}</p>}
            {LIGA(a.x || "") && <a className="btn btn-a btn-sm" href={LIGA(a.x)} target="_blank" rel="noreferrer">Abrir la página de Meta</a>}
            {PANTALLA[a.ir.split(":")[0]] && <button className="btn btn-g btn-sm" onClick={() => ir(a.ir)}>{PANTALLA[a.ir.split(":")[0]]}</button>}</div>))}
          {!todos && historial.length > 10 && <div className="av-aviso"><button className="btn btn-g btn-sm" onClick={() => setTodos(true)}>Ver {historial.length - 10} más</button></div>}</div>}
      </section>

      {datos && <section>
        <h3>Quién ya los activó</h3>
        <div className="pa-lista">{datos.equipo.map(x => <div className="av-aviso av-cab" key={x.nombre}><b>{x.nombre}</b><span className="txt2">{x.celulares.length ? x.celulares.map(c => `${c.equipo || "Equipo"}, entró ${cuando(c.visto)}`).join(" · ") : "Todavía no; le llega todo por WhatsApp"}</span></div>)}</div>
      </section>}
    </div>
  );
}
