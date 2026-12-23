// Ventana para timbrar una factura o un complemento desde «Por aprobar» (22-dic-2026).
// Nada se timbra al abrirla: pide la vista previa al bot, enseña lo que saldría y solo el botón final timbra.
// El bot vuelve a calcular todo y compara el total que se vio aquí antes de timbrar (facturacion_app.py).
import { useEffect, useMemo, useRef, useState } from "react";

const BOT = import.meta.env.VITE_BOT_URL || "https://web-production-e473f.up.railway.app";
export const pesos = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fecha = s => (s ? new Date(String(s).slice(0, 10) + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "—");
const folios = t => String(t.invoiceNumber || "").split(/[,/;]/).map(x => x.trim()).filter(Boolean);
const digitos = x => String(x).replace(/\D/g, "");
const redondo = n => Math.round(n * 100) / 100;

export async function pedir(token, ruta, datos) {
  let r;
  try {
    r = await fetch(`${BOT}/admin/tc/${ruta}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await token()) }, body: JSON.stringify(datos) });
  } catch {
    return { ok: false, error: datos.modo === "timbrar" ? "Se cortó la conexión. Pudo haberse timbrado: revisa en unos minutos antes de volver a intentar." : "No hay conexión con el bot. Intenta de nuevo.", dudoso: datos.modo === "timbrar" };
  }
  return r.json().catch(() => ({ ok: false, error: "El bot no contestó bien. Revisa en Facturama antes de volver a intentar.", dudoso: datos.modo === "timbrar" }));
}

export function Ventana({ titulo, ocupado, cerrar, children, pie }) {
  const caja = useRef(null);
  useEffect(() => {
    const antes = document.activeElement;
    caja.current?.focus();
    return () => antes?.focus?.();
  }, []);
  const tecla = e => {
    if (e.key === "Escape" && !ocupado) cerrar();
    if (e.key !== "Tab") return;
    const l = [...caja.current.querySelectorAll("button,input,select")].filter(x => !x.disabled);
    if (!l.length) return;
    if (e.shiftKey && [l[0], caja.current].includes(document.activeElement)) { e.preventDefault(); l[l.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === l[l.length - 1]) { e.preventDefault(); l[0].focus(); }
  };
  return (
    <div className="tv-fondo" onMouseDown={e => e.target === e.currentTarget && !ocupado && cerrar()}>
      <div className="tv" role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1} ref={caja} onKeyDown={tecla}>
        <div className="tv-cab"><h2>{titulo}</h2><button type="button" className="tv-x" aria-label="Cerrar" disabled={ocupado} onClick={cerrar}>×</button></div>
        <div className="tv-cuerpo">{children}</div>
        {pie && <div className="tv-pie">{pie}</div>}
      </div>
    </div>
  );
}
const Campo = ({ l, children }) => <label className="tv-campo"><span>{l}</span>{children}</label>;
const Aviso = ({ mal, children }) => <div className={"tv-aviso" + (mal ? " mal" : "")} role={mal ? "alert" : undefined}>{children}</div>;

export function TimbrarFactura({ tarea, token, cartasPorte, onUpdate, ligar, irA, cerrar }) {
  const [hechos, setHechos] = useState([]);
  const quedan = tarea.servicios.filter(t => !hechos.includes(t.id));
  const [sel, setSel] = useState(tarea.servicios[0].id);
  const [f, setF] = useState({});               // lo que la persona cambió; lo demás lo pone el bot
  const [p, setP] = useState(null);             // vista previa
  const [err, setErr] = useState(null);
  const [estado, setEstado] = useState("leyendo");
  const [deTodos, setDeTodos] = useState(false);
  const [listo, setListo] = useState(null);
  const turno = useRef(0);
  const leer = async (id, cambios) => {
    const n = ++turno.current;
    setEstado("leyendo"); setErr(null); setDeTodos(false);
    const r = await pedir(token, "factura", { modo: "previa", trip_id: id, ...cambios });
    if (n !== turno.current) return;
    setP(r.ok ? r.previa : null); setErr(r.ok ? null : r); setEstado("");
  };
  useEffect(() => { leer(sel, {}); return () => { turno.current++; }; }, []); // eslint-disable-line
  const elegir = id => { setSel(id); setF({}); setP(null); setListo(null); leer(id, {}); };
  const poner = x => { const y = { ...f, ...x }; setF(y); leer(sel, sinCorreo(y)); };
  const sinCorreo = ({ correo, ...y }) => y;    // eslint-disable-line no-unused-vars
  const servicio = tarea.servicios.find(t => t.id === sel);
  const repetidas = p?.repetidas || [];
  const registro = repetidas.map(r => (cartasPorte || []).find(c => c.tipo === "I" && digitos(c.folio) === digitos(r.folio) && !c.tc_trip_id && !c.tc_out_id)).find(Boolean);
  const timbrar = async () => {
    setEstado("timbrando"); setErr(null);
    const r = await pedir(token, "factura", { modo: "timbrar", trip_id: sel, rfc: p.rfc, metodo: p.metodo, descripcion: p.descripcion, referencia: p.referencia, correo: f.correo || "", total_visto: p.total, aunque_exista: deTodos });
    setEstado("");
    if (r.ok) { setListo(r); setHechos(h => [...h, sel]); } else setErr(r);
  };
  const sinFactura = async () => {
    if (!confirm("¿Marcar este servicio como sin factura? Pasa a pendiente de pago en efectivo.")) return;
    if ((await onUpdate(sel, { billingStatus: "sin_factura", sinFactura: true, ivaRetention: false })) === false) return;
    const l = quedan.filter(t => t.id !== sel);
    setHechos(h => [...h, sel]);
    if (l.length) elegir(l[0].id); else cerrar();
  };
  const ocupado = estado === "timbrando";
  if (listo) {
    const l = quedan.filter(t => t.id !== sel);
    return (
      <Ventana titulo="Factura timbrada" cerrar={cerrar} pie={<><button className="btn btn-g" onClick={cerrar}>Cerrar</button>{l.length > 0 && <button className="btn btn-a" onClick={() => elegir(l[0].id)}>Siguiente servicio</button>}</>}>
        <p className="tv-listo">Factura {listo.folio} por {pesos(p.total)}</p>
        <p>El servicio quedó facturado, con su PDF guardado. {listo.correo ? `Se envió a ${f.correo}.` : "No se le mandó a nadie."}</p>
        {(listo.avisos || []).map(a => <Aviso key={a} mal>{a}</Aviso>)}
      </Ventana>
    );
  }
  const puede = p && p.rfc && p.metodo && !estado && (!repetidas.length || deTodos) && !err?.dudoso;
  return (
    <Ventana titulo={`Facturar a ${tarea.cliente}`} ocupado={ocupado} cerrar={cerrar} pie={<>
      <button className="btn btn-g" disabled={ocupado} onClick={cerrar}>Cancelar</button>
      <button className="btn btn-a" disabled={!puede} onClick={timbrar}>{ocupado ? "Timbrando…" : p?.total ? `Timbrar ${pesos(p.total)}` : "Timbrar"}</button></>}>
      <fieldset disabled={ocupado}>
        {quedan.length > 1
          ? <Campo l={`Servicio (${quedan.length} por facturar, cada uno lleva su factura)`}><select value={sel} onChange={e => elegir(e.target.value)}>
            {quedan.map(t => <option key={t.id} value={t.id}>{fecha(t.date)} · {t.origin} → {t.destination} · {pesos(t.amount)}</option>)}</select></Campo>
          : <p>{fecha(servicio.date)} · {servicio.origin} → {servicio.destination}</p>}
        {estado === "leyendo" && <p className="tv-gris" role="status">Preparando la vista previa…</p>}
        {err && <Aviso mal>{err.error}</Aviso>}
        {err && !p && !estado && <div className="tv-fila">
          {err.falta === "fiscales" && <button className="btn btn-a btn-sm" onClick={() => { cerrar(); irA("fiscales"); }}>Dar de alta sus datos</button>}
          {err.falta === "fiscales" && <button className="btn btn-g btn-sm" onClick={sinFactura}>Este no lleva factura</button>}
          {!err.falta && <button className="btn btn-g btn-sm" onClick={() => leer(sel, sinCorreo(f))}>Intentar de nuevo</button>}</div>}
        {p && p.razones.length > 1 && <Campo l="A qué razón social"><select value={p.rfc || ""} onChange={e => poner({ rfc: e.target.value, metodo: undefined, descripcion: undefined })}>
          <option value="" disabled>Escoge una</option>{p.razones.map(r => <option key={r.rfc} value={r.rfc}>{r.nombre} · {r.rfc}</option>)}</select></Campo>}
        {p?.rfc && <>
          <dl className="tv-datos">
            <dt>La emite</dt><dd>{p.emisor}</dd>
            <dt>A nombre de</dt><dd>{p.receptor.nombre}<small>{p.receptor.rfc} · CP {p.receptor.cp} · régimen {p.receptor.regimen} · uso {p.receptor.uso}</small></dd>
            <dt>Carta porte</dt><dd>{p.carta_porte ? `Aparte, folio ${p.carta_porte}` : "El servicio no tiene. Esta factura sale sin carta porte."}</dd>
          </dl>
          <div className="tv-campo"><span id="tv-met">Método de pago</span><div className="tv-dos" role="group" aria-labelledby="tv-met">
            {[["PPD", "Paga después"], ["PUE", "Ya pagó o paga este mes"]].map(([v, l]) => <button key={v} type="button" aria-pressed={p.metodo === v} className={p.metodo === v ? "act" : ""} onClick={() => p.metodo !== v && poner({ metodo: v })}><b>{v}</b>{l}</button>)}</div></div>
          <div className="tv-par">
            <Campo l="Concepto"><input key={"d" + sel + p.descripcion} defaultValue={p.descripcion} maxLength={200} onBlur={e => e.target.value.trim() && e.target.value !== p.descripcion && poner({ descripcion: e.target.value })} /></Campo>
            <Campo l="Referencia (opcional)"><input key={"r" + sel + p.referencia} defaultValue={p.referencia} maxLength={60} onBlur={e => e.target.value !== p.referencia && poner({ referencia: e.target.value })} /></Campo>
          </div>
          <table className="tv-tabla"><tbody>
            {p.conceptos.map((c, i) => <tr key={i}><td>{c.desc}<small>{c.retencion ? "con retención 4%" : "sin retención"}</small></td><td>{pesos(c.monto)}</td></tr>)}
            <tr><td>IVA 16%</td><td>{pesos(p.iva)}</td></tr>
            {p.retencion > 0 && <tr><td>Retención 4%</td><td>−{pesos(p.retencion)}</td></tr>}
            <tr className="tot"><td>Total</td><td>{pesos(p.total)}</td></tr>
          </tbody></table>
          <Campo l="Enviarla a este correo (vacío: no se manda)"><input type="email" value={f.correo || ""} onChange={e => setF({ ...f, correo: e.target.value })} /></Campo>
          {(p.avisos || []).map(a => <Aviso key={a}>{a}</Aviso>)}
          {repetidas.length > 0 && <Aviso mal>
            Ya hay {repetidas.length === 1 ? "una factura" : "facturas"} a este cliente por el mismo total sin ligar: {repetidas.map(r => `${r.folio} del ${fecha(r.fecha)}`).join(", ")}. Lo más probable es que sea la de este servicio.
            <div className="tv-fila">{registro && <button className="btn btn-a btn-sm" onClick={async () => { if ((await ligar(registro, [servicio])) !== false) cerrar(); }}>Ligar la {registro.folio}</button>}
              <label className="tv-check"><input type="checkbox" checked={deTodos} onChange={e => setDeTodos(e.target.checked)} />Es de otro servicio, timbrar una nueva</label></div>
          </Aviso>}
          {!p.metodo && !estado && <p className="tv-gris">Escoge PPD o PUE para poder timbrar.</p>}
        </>}
      </fieldset>
    </Ventana>
  );
}

export function TimbrarComplemento({ tarea, token, hoy, onUpdate, cerrar }) {
  // Una línea por FACTURA (no por servicio): una factura puede amparar varios, y un servicio traer dos
  const lineas = useMemo(() => {
    const m = new Map();
    for (const t of tarea.servicios) for (const x of folios(t)) { const l = m.get(x) || { folio: x, servicios: [] }; l.servicios.push(t); m.set(x, l); }
    return [...m.values()];
  }, []); // eslint-disable-line
  const sinFolio = tarea.servicios.filter(t => !folios(t).length);
  const [res, setRes] = useState({});           // folio → respuesta de la vista previa
  const [sel, setSel] = useState([]);
  const [montos, setMontos] = useState({});
  const [d, setD] = useState({ fecha: "", forma: "03", operacion: "", correo: "" });
  const [estado, setEstado] = useState("");
  const [err, setErr] = useState(null);
  const [listo, setListo] = useState(null);
  const vivo = useRef(true);
  const leer = async lista => {
    const cola = [...lista];
    const uno = async () => {
      for (let l = cola.shift(); l && vivo.current; l = cola.shift()) {
        const r = await pedir(token, "complemento", { modo: "previa", folio: l.folio, trip_ids: l.servicios.map(t => t.id) });
        if (vivo.current) setRes(x => ({ ...x, [l.folio]: r }));
      }
    };
    await Promise.all([uno(), uno(), uno()]);
  };
  useEffect(() => { vivo.current = true; leer(lineas); return () => { vivo.current = false; }; }, []); // eslint-disable-line
  const faltantes = lineas.filter(l => res[l.folio]?.ok);
  const yaTienen = lineas.filter(l => res[l.folio]?.ya);
  const leyendo = lineas.filter(l => !res[l.folio]).length;
  const montoDe = l => montos[l.folio] ?? String(res[l.folio].previa.saldo);
  const escogidas = faltantes.filter(l => sel.includes(l.folio));
  const total = redondo(escogidas.reduce((s, l) => s + (Number(montoDe(l)) || 0), 0));
  const fechaPago = d.fecha || escogidas[0]?.servicios[0].paidDate || "";
  const marcar = async () => {
    setEstado("marcando");
    const con = new Set(yaTienen.map(l => digitos(l.folio)));
    for (const t of tarea.servicios) {
      const suyos = folios(t).map(digitos), hechos = [...new Set([...(t.complementosFolios || []).map(digitos), ...suyos.filter(x => con.has(x))])];
      if (!suyos.some(x => con.has(x))) continue;
      const patch = suyos.every(x => hechos.includes(x)) ? { complementoSubido: true } : { complementosFolios: hechos };
      if ((await onUpdate(t.id, patch)) === false) { setEstado(""); setErr({ error: "Uno no se pudo guardar. Los anteriores sí quedaron." }); return; }
    }
    setEstado("");
    if (faltantes.length || leyendo || lineas.some(l => res[l.folio] && !res[l.folio].ok && !res[l.folio].ya)) setRes(x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v.ya ? { ...v, marcada: true } : v])));
    else cerrar();
  };
  const timbrar = async () => {
    setEstado("timbrando"); setErr(null);
    const r = await pedir(token, "complemento", {
      modo: "timbrar", cliente: tarea.cliente, fecha_pago: fechaPago, forma: d.forma, operacion: d.operacion, correo: d.correo, total_visto: total,
      facturas: escogidas.map(l => ({ folio: l.folio, trip_ids: l.servicios.map(t => t.id), uuid: res[l.folio].previa.uuid, fecha_factura: res[l.folio].previa.fecha_factura, monto: Number(montoDe(l)) || 0 })),
    });
    setEstado("");
    if (r.ok) setListo({ ...r, total, facturas: escogidas.map(l => l.folio) }); else setErr(r);
  };
  const ocupado = !!estado;
  const porMarcar = yaTienen.filter(l => !res[l.folio].marcada);
  if (listo) return (
    <Ventana titulo="Complemento timbrado" cerrar={cerrar} pie={<button className="btn btn-a" onClick={cerrar}>Cerrar</button>}>
      <p className="tv-listo">Complemento {listo.folio} por {pesos(listo.total)}</p>
      <p>Ampara {listo.facturas.length === 1 ? "la factura" : "las facturas"} {listo.facturas.join(", ")}. {listo.correo ? `Se envió a ${d.correo}.` : "No se le mandó a nadie."}</p>
      {(listo.avisos || []).map(a => <Aviso key={a}>{a}</Aviso>)}
    </Ventana>
  );
  const malMonto = escogidas.some(l => !(Number(montoDe(l)) > 0) || Number(montoDe(l)) > res[l.folio].previa.saldo + 0.004);
  const puede = escogidas.length && !malMonto && fechaPago && fechaPago <= hoy && !ocupado && !err?.dudoso;
  return (
    <Ventana titulo={`Complementos de ${tarea.cliente}`} ocupado={ocupado} cerrar={cerrar} pie={<>
      <button className="btn btn-g" disabled={ocupado} onClick={cerrar}>Cancelar</button>
      {(faltantes.length > 0 || leyendo > 0) && <button className="btn btn-a" disabled={!puede} onClick={timbrar}>{estado === "timbrando" ? "Timbrando…" : total ? `Timbrar ${pesos(total)}` : "Timbrar"}</button>}</>}>
      <fieldset disabled={ocupado}>
        {leyendo > 0 && <p className="tv-gris" role="status">Revisando en Facturama… {leyendo === 1 ? "falta 1 factura" : `faltan ${leyendo} facturas`}</p>}
        {porMarcar.length > 0 && <Aviso>
          {porMarcar.length === 1 ? "Esta factura ya tiene" : "Estas facturas ya tienen"} su complemento en Facturama: {porMarcar.map(l => `${l.folio} (complemento ${res[l.folio].ya})`).join(", ")}. Solo falta marcarlo aquí.
          <div className="tv-fila"><button className="btn btn-a btn-sm" disabled={ocupado || leyendo > 0} onClick={marcar}>{estado === "marcando" ? "Marcando…" : "Marcar como emitido"}</button></div>
        </Aviso>}
        {lineas.filter(l => res[l.folio] && !res[l.folio].ok && !res[l.folio].ya).map(l => <Aviso key={l.folio} mal>{String(res[l.folio].error).includes(l.folio) ? "" : `Factura ${l.folio}: `}{res[l.folio].error}</Aviso>)}
        {sinFolio.length > 0 && <Aviso mal>{sinFolio.length === 1 ? "Un servicio no tiene" : `${sinFolio.length} servicios no tienen`} folio de factura ({sinFolio.map(t => fecha(t.date)).join(", ")}). Escríbelo en el servicio para poder sacar su complemento.</Aviso>}
        {faltantes.length > 0 && <>
          <p>{faltantes.length > 1 ? "Marca juntas solo las que pagaron en un mismo depósito." : "A esta factura le falta su complemento."}</p>
          <div className="tv-lista">{faltantes.map(l => { const p = res[l.folio].previa; const si = sel.includes(l.folio); return (
            <div key={l.folio}><label className="tv-check"><input type="checkbox" checked={si} onChange={() => { setErr(null); setSel(s => (si ? s.filter(x => x !== l.folio) : [...s, l.folio])); }} />
              <span><b>Factura {p.folio}</b> · {p.emisor}<small>{p.receptor.nombre} · {p.receptor.rfc}<br />Del {fecha(p.fecha_factura)}, debe {pesos(p.saldo)}{p.parcialidad > 1 ? ` de ${pesos(p.total)} (pago ${p.parcialidad})` : ""}{l.servicios[0].paidDate ? ` · pagada el ${fecha(l.servicios[0].paidDate)}` : ""}</small></span></label>
              {si && <Campo l="Cuánto pagaron"><input inputMode="decimal" value={montoDe(l)} onChange={e => setMontos(m => ({ ...m, [l.folio]: e.target.value.replace(/[^0-9.]/g, "") }))} /></Campo>}</div>); })}</div>
          {escogidas.length > 0 && <>
            {malMonto && <Aviso mal>El monto debe ser mayor a cero y no pasar de lo que debe la factura.</Aviso>}
            <div className="tv-par">
              <Campo l="Fecha del pago"><input type="date" max={hoy} value={fechaPago} onChange={e => setD({ ...d, fecha: e.target.value })} /></Campo>
              <Campo l="Forma de pago"><select value={d.forma} onChange={e => setD({ ...d, forma: e.target.value })}><option value="03">Transferencia</option><option value="02">Cheque</option><option value="01">Efectivo</option></select></Campo>
              <Campo l="Número de operación (opcional)"><input value={d.operacion} maxLength={100} onChange={e => setD({ ...d, operacion: e.target.value })} /></Campo>
              <Campo l="Enviarlo a este correo (vacío: no se manda)"><input type="email" value={d.correo} onChange={e => setD({ ...d, correo: e.target.value })} /></Campo>
            </div></>}
        </>}
        {err && <Aviso mal>{err.error}</Aviso>}
      </fieldset>
    </Ventana>
  );
}
