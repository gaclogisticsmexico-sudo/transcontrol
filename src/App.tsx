import { useState, useEffect, useRef, useMemo, Fragment, lazy, Suspense } from "react";
import { calcularDisponibilidad } from "./disponibilidad.js";
import { porAprobar } from "./porAprobar.js";
import { seguimiento, sinViaje, FILTROS } from "./seguimiento.js";
import { TEMA_ADMIN } from "./temaAdmin.js";
import { TimbrarFactura, TimbrarComplemento } from "./Timbrar.jsx";
import ChatChofer from "./ChatChofer.jsx";
import { useAvisos, AvisosChofer, TiraAvisos, PantallaAvisos, irPendiente } from "./Avisos.jsx";
const RecorridoGps = lazy(() => import("./RecorridoGps.jsx")); // trae el mapa: solo se baja al abrirlo
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { initializeApp } from "firebase/app";
import { initializeFirestore, doc, getDoc, setDoc, deleteDoc, onSnapshot, runTransaction } from "firebase/firestore";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";

const genId = () => Math.random().toString(36).slice(2, 10);
const ADMIN_PASS = "admin123";
const COORD_PASS = "coord123";

const CARGO = [
  { v: "general", l: "General" }, { v: "refrigerado", l: "Refrigerado" }, { v: "peligroso", l: "Peligroso" },
];
const BILLING = [
  { v: "sin_facturar", l: "Sin facturar", c: "bgr" },
  { v: "sin_factura", l: "Pendiente de pago (efectivo)", c: "bc" },
  { v: "facturado", l: "Facturado", c: "ba" },
  { v: "pagado", l: "Pagado", c: "bg" },
  { v: "complemento", l: "Complemento emitido", c: "bb" },
];
const EXP_CATS = ["Combustible", "Mantenimiento", "Peajes", "Viáticos", "Seguro", "Comisión", "Sueldos", "Patios reguladores", "Renta", "Estacionamiento", "Pago de crédito", "Otro"];
const TRIP_EXP_CATS = ["Comisión", "Combustible", "Casetas", "Llantas / Mecánico", "Pensión / Estadía", "Patios reguladores", "Estacionamiento", "Viáticos", "Seguro", "Otro"];
const CHECKLIST = [
  { id: "luces_del", l: "Luces delanteras" }, { id: "luces_tra", l: "Luces traseras/stop" },
  { id: "frenos", l: "Frenos" }, { id: "neum", l: "Neumáticos/presión" },
  { id: "aceite", l: "Nivel de aceite" }, { id: "agua", l: "Nivel de agua/refrigerante" },
  { id: "bateria", l: "Batería" }, { id: "esp_iz", l: "Espejo izquierdo" },
  { id: "esp_de", l: "Espejo derecho" }, { id: "esp_re", l: "Espejo retrovisor" },
  { id: "limp", l: "Limpiaparabrisas" }, { id: "cintu", l: "Cinturón de seguridad" },
  { id: "extin", l: "Extintor" }, { id: "botiq", l: "Botiquín" },
  { id: "docs", l: "Documentación vigente" }, { id: "clean", l: "Limpieza general" },
];
const DEF_VEHICLES = [
  { id: "v1", plates: "ABC-123-A", model: "Kenworth T680", year: "2021", active: true },
  { id: "v2", plates: "XYZ-456-B", model: "Freightliner Cascadia", year: "2019", active: true },
  { id: "v3", plates: "LMN-789-C", model: "International LT", year: "2022", active: true },
];
const DEF_DRIVERS = [
  { id: "d1", name: "Juan Pérez", license: "L-001", active: true },
  { id: "d2", name: "Carlos Gómez", license: "L-002", active: true },
  { id: "d3", name: "Roberto Sánchez", license: "L-003", active: true },
];
const DEF_RS = [
  { id: "rs1", name: "Transportes Norte S.A. de C.V.", rfc: "TNO123456AAA", short: "Trans. Norte", active: true },
  { id: "rs2", name: "Logística Express S.A. de C.V.", rfc: "LEX987654BBB", short: "Log. Express", active: true },
];

const fmt$ = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = s => s ? new Date(s + "T12:00:00").toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" }) : "-";
// Fechas SIEMPRE en hora de la Ciudad de México. toISOString() es UTC: después
// de las 18:00 ya marcaba el día siguiente.
const FMT_MX = (() => { try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }); } catch { return null; } })();
const ymdMX = (d = new Date()) => {
  if (FMT_MX) { const p = {}; for (const x of FMT_MX.formatToParts(d)) p[x.type] = x.value; return `${p.year}-${p.month}-${p.day}`; }
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};
const today = () => ymdMX();
const nowMon = () => ymdMX().slice(0, 7);
const haceDias = n => ymdMX(new Date(Date.now() - n * 864e5));   // n<0 = días hacia adelante
// Mes "YYYY-MM" de hace n meses. Se ancla al día 1: con setMonth sobre el día 31
// se repetían meses (31-oct menos 1 mes = 1-oct).
const mesMenos = n => { const [y, m] = nowMon().split("-").map(Number); const d = new Date(y, m - 1 - n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const daysSince = s => s ? Math.floor((Date.now() - new Date(s + "T12:00:00").getTime()) / 864e5) : null;
const readB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
// ═══════════════════════════════════════════════════════════════
// CONFIGURACIÓN — SOLO EDITA ESTE BLOQUE
// ═══════════════════════════════════════════════════════════════
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyACRDH0D8NhfR3wQKqCKUDbMEBE9RPIG9g",
  authDomain: "transcontrol-98e42.firebaseapp.com",
  projectId: "transcontrol-98e42",
  storageBucket: "transcontrol-98e42.firebasestorage.app",
  messagingSenderId: "136222746567",
  appId: "1:136222746567:web:d045051138d79918545be2"
};
// email (minúsculas) → rol + nombre
// "modos": usuarios con varios papeles (Cristian es socio y también maneja):
// entran como el primer modo y cambian con la barra "Modo" de arriba. Para el
// modo chofer se usa su registro de conductor (driverId, o el nombre si no está).
const USUARIOS = {
  "alan@transcontrol.com":         { rol: "admin",  nombre: "Alan Garcia" },
  "cris@transcontrol.com":         { rol: "admin",  nombre: "Cristian Ramos", modos: ["admin", "coord", "chofer"], driverId: "krjrdhdx", driverName: "CRISTIAN RAMOS GARCIA" },
  "javier@transcontrol.com":       { rol: "chofer", nombre: "Javier Ramos Roman",              id: "d1" },
  "edgar@transcontrol.com":        { rol: "chofer", nombre: "Edgar Sebastian Garcia Hernandez", id: "d2" },
  "tonatiuh@transcontrol.com":     { rol: "chofer", nombre: "Tonatiuh Sanchez Lopez",           id: "d3" },
  "crisoperador@transcontrol.com": { rol: "chofer", nombre: "Cristian Ramos Garcia",            id: "d4" },
  // Operaciones (rol="operaciones": flujo de servicios sin utilidades, socios ni
  // gastos generales). Franco tuvo este rol del 28-oct al 18-dic-2026; se le quito
  // al terminar su relacion con GACS (su correo ya no entra: se cierra la sesion).
  "lulu@transcontrol.com":         { rol: "operaciones", nombre: "Lourdes González" },
};
// Lo que el rol de operaciones NO lee (ni se descarga): reparto de socios,
// gastos generales y cargas de diesel (con ellas se calcula el margen por viaje)
const NO_OPERACIONES = new Set(["tr:expenses", "tr:socios", "tr:distributions", "tr:cargas_combustible"]);
// ═══════════════════════════════════════════════════════════════

// Firebase — solo Firestore y Auth (no se necesita Storage)
const fbApp = initializeApp(FIREBASE_CONFIG);
// ignoreUndefinedProperties: un campo "undefined" (p. ej. placa sin unidad) ya no
// tumba la escritura completa; simplemente no se guarda ese campo.
const db = initializeFirestore(fbApp, { ignoreUndefinedProperties: true });
const auth = getAuth(fbApp);
const sk = k => k.replace(/[:.]/g, "_");

// Comprime imágenes antes de guardar en Firestore (mantiene archivos bajo 800KB)
async function compressImg(dataUrl, maxDim = 1200, quality = 0.75) {
  if (!dataUrl.startsWith("data:image")) return dataUrl; // PDFs: no comprimir
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
        else { w = Math.round(w * maxDim / h); h = maxDim; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      res(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => res(dataUrl);
    img.src = dataUrl;
  });
}

async function ld(k, d) {
  try { const s = await getDoc(doc(db, "tc", sk(k))); return s.exists() ? s.data().v : d; } catch { return d; }
}
// ─── Escritura segura ─────────────────────────────────────────────────────
// Antes cada guardado hacía setDoc del arreglo COMPLETO que tenía el teléfono:
// si esa copia estaba vieja (teléfono dormido, sin señal) borraba lo que había
// escrito el bot u otra persona. Ahora TODA escritura va en una transacción:
// se lee el documento fresco, se aplica el cambio por id sobre esa copia y se
// escribe. Si falla, se avisa en pantalla (antes solo quedaba en la consola).
const avisoError = (k, e) => {
  console.error("tx:", k, e?.message || e);
  alert(`⚠️ NO SE GUARDÓ el cambio (${String(k).replace("tr:", "")}).\n${e?.message || e}\n\nRevisa tu conexión y vuelve a intentarlo.`);
};
async function txDoc(k, fn, def) {
  const ref = doc(db, "tc", sk(k));
  try {
    return await runTransaction(db, async tx => {
      const s = await tx.get(ref);
      const cur = s.exists() && s.data().v != null ? s.data().v : def;
      const next = fn(cur);
      tx.set(ref, { v: next, t: Date.now() });
      return next;
    });
  } catch (e) { avisoError(k, e); return null; }
}
// Solo la ÚLTIMA escritura propia de cada clave actualiza el estado local con su
// resultado (si dos respuestas llegan en desorden, la vieja no pisa a la nueva;
// el onSnapshot trae lo demás). Devuelve true si se guardó.
const SEQ = {};
const escrito = (setter, k, my) => r => { if (r == null) return false; if (my === SEQ[k]) setter(r); return true; };
// Cambio por id sobre la copia fresca. El patch puede ser una función
// (item fresco → campos) para cosas como agregar un tramo sin pisar los del bot.
const upd = (arr, id, p) => {
  if (!(arr || []).some(x => x.id === id)) throw new Error("Ese registro ya no existe (alguien más lo borró).");
  return arr.map(x => x.id === id ? { ...x, ...(typeof p === "function" ? p(x) : p) } : x);
};
const J = x => JSON.stringify(x);
// Mezcla de 3 vías: sobre lo fresco del servidor aplica SOLO lo que cambió el
// usuario respecto a lo que veía (base → next).
function merge3(base, next, fresh) {
  const isObj = x => x && typeof x === "object" && !Array.isArray(x);
  if (Array.isArray(base) && Array.isArray(next) && Array.isArray(fresh) && [...base, ...next].every(x => x === null || typeof x !== "object")) {
    const add = next.filter(x => !base.includes(x)), rem = base.filter(x => !next.includes(x));
    return [...fresh.filter(x => !rem.includes(x)), ...add.filter(x => !fresh.includes(x))];
  }
  if (isObj(base) && isObj(next) && isObj(fresh)) {
    const out = { ...fresh };
    for (const k of new Set([...Object.keys(base), ...Object.keys(next)])) {
      if (J(base[k]) === J(next[k])) continue;
      if (!(k in next)) delete out[k]; else out[k] = merge3(base[k], next[k], fresh[k]);
    }
    return out;
  }
  return next;
}
// Guardar un catálogo completo (vehículos, clientes...): se mezcla por id. Lo que
// no venga en la copia local NO se borra; solo se borran los ids pedidos.
function mergeById(base, next, fresh, removeIds = []) {
  const rm = new Set(removeIds || []);
  const b = new Map((base || []).map(x => [x.id, x]));
  const out = (fresh || []).filter(x => !rm.has(x.id));
  for (const n of next || []) {
    if (rm.has(n.id)) continue;
    const old = b.get(n.id);
    if (old && J(old) === J(n)) continue;               // sin cambio local: manda el servidor
    const i = out.findIndex(x => x.id === n.id);
    if (i >= 0) out[i] = old ? merge3(old, n, out[i]) : n;
    else if (!old) out.push(n);                          // nuevo (si otro lo borró, no se revive)
  }
  return out;
}
async function ldPh(id, t) {
  try { const s = await getDoc(doc(db, "ph", `${sk(id)}_${t}`)); return s.exists() ? s.data().v : null; } catch { return null; }
}
// Borra un archivo subido por error (29-oct-2026). true si se borró.
async function dlPh(id, t) {
  try { await deleteDoc(doc(db, "ph", `${sk(id)}_${t}`)); return true; } catch (e) { avisoError("borrar archivo " + t, e); return false; }
}
// Devuelve true solo si el archivo quedó guardado.
async function svPh(id, t, b64) {
  try {
    const compressed = await compressImg(b64);
    // Firestore doc limit ~1MB — warn if PDF is too large
    if (compressed.length > 900000) {
      alert(`El archivo es demasiado grande (${Math.round(compressed.length/1024)}KB). El límite es ~700KB. Intenta comprimir el PDF antes de subirlo.`);
      return false;
    }
    await setDoc(doc(db, "ph", `${sk(id)}_${t}`), { v: compressed, t: Date.now() });
    return true;
  } catch(e) { avisoError("archivo " + t, e); return false; }
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:wght@600;700;800&display=swap');
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{--bg:#0d1117;--bg2:#161b22;--bg3:#1c2333;--border:#30363d;--txt:#e6edf3;--txt2:#8b949e;--amber:#f59e0b;--amber2:#fbbf24;--red:#ef4444;--green:#22c55e;--blue:#3b82f6;--cyan:#06b6d4;--purple:#a855f7;--r:8px}
body{background:var(--bg);color:var(--txt);font-family:'Barlow',sans-serif;font-size:15px}#root{min-height:100vh}
.btn{display:inline-flex;align-items:center;gap:6px;padding:9px 16px;border-radius:var(--r);border:none;cursor:pointer;font-family:'Barlow',sans-serif;font-size:14px;font-weight:600;transition:all .15s;white-space:nowrap}
.btn-a{background:var(--amber);color:#0d1117}.btn-a:hover{background:var(--amber2)}
.btn-g{background:transparent;color:var(--txt2);border:1px solid var(--border)}.btn-g:hover{border-color:var(--amber);color:var(--amber)}
.btn-r{background:var(--red);color:#fff}.btn-r:hover{opacity:.85}
.btn-gr{background:var(--green);color:#0d1117}.btn-gr:hover{opacity:.85}
.btn-b{background:var(--blue);color:#fff}.btn-b:hover{opacity:.85}
.btn-sm{padding:5px 10px;font-size:13px}
.field{display:flex;flex-direction:column;gap:4px}
.field label{font-size:12px;color:var(--txt2);font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.field input,.field select,.field textarea{background:var(--bg3);border:1px solid var(--border);border-radius:var(--r);color:var(--txt);font-family:'Barlow',sans-serif;font-size:14px;padding:9px 12px;outline:none;transition:border-color .15s;width:100%}
.field input:focus,.field select:focus,.field textarea:focus{border-color:var(--amber)}
.field textarea{resize:vertical;min-height:80px}.field select option{background:var(--bg3)}
.card{background:var(--bg2);border:1px solid var(--border);border-radius:var(--r);padding:16px}
.card-click{cursor:pointer;transition:border-color .15s}.card-click:hover{border-color:var(--amber)}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.g3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}
.g4{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
@media(max-width:640px){.g2,.g3,.g4{grid-template-columns:1fr}}
.badge{display:inline-block;padding:2px 8px;border-radius:99px;font-size:12px;font-weight:700;letter-spacing:.03em}
.ba{background:#f59e0b22;color:var(--amber);border:1px solid #f59e0b44}
.br{background:#ef444422;color:var(--red);border:1px solid #ef444444}
.bg{background:#22c55e22;color:var(--green);border:1px solid #22c55e44}
.bb{background:#3b82f622;color:var(--blue);border:1px solid #3b82f644}
.bc{background:#06b6d422;color:var(--cyan);border:1px solid #06b6d444}
.bgr{background:#8b949e22;color:var(--txt2);border:1px solid #8b949e44}
.bpu{background:#a855f722;color:var(--purple);border:1px solid #a855f744}
.nav-bot{position:fixed;bottom:0;left:0;right:0;background:var(--bg2);border-top:1px solid var(--border);display:flex;z-index:100}
.nb-item{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 4px;cursor:pointer;border:none;background:none;color:var(--txt2);font-size:11px;font-family:'Barlow',sans-serif;transition:color .15s}
.nb-item.act{color:var(--amber)}
.nav-tabs{display:flex;gap:2px;overflow-x:auto;padding:0 16px;border-bottom:1px solid var(--border);background:var(--bg2);scrollbar-width:none}
.nav-tabs::-webkit-scrollbar{display:none}
.ntab{padding:10px 14px;border:none;background:none;color:var(--txt2);cursor:pointer;font-family:'Barlow',sans-serif;font-size:14px;font-weight:600;border-bottom:2px solid transparent;white-space:nowrap;transition:all .15s}
.ntab.act{color:var(--amber);border-bottom-color:var(--amber)}.ntab:hover:not(.act){color:var(--txt)}
.page{padding:16px;padding-bottom:80px;max-width:900px;margin:0 auto}
.ap{padding:16px;max-width:1100px;margin:0 auto}
.chk-row{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border);cursor:pointer}
.chk-row:last-child{border-bottom:none}
.chk-box{width:20px;height:20px;border-radius:4px;border:2px solid var(--border);display:flex;align-items:center;justify-content:flex-start;padding-left:2px;flex-shrink:0;transition:all .15s}
.chk-box.on{background:var(--green);border-color:var(--green)}
.kpi{text-align:center}
.kv{font-family:'Barlow Condensed',sans-serif;font-size:32px;font-weight:800;color:var(--amber)}
.kl{font-size:11px;color:var(--txt2);text-transform:uppercase;letter-spacing:.05em;margin-top:2px}
.av-chofer{margin:12px;padding:12px 14px;border:1px solid var(--amber);border-radius:12px;background:#f59e0b14;font-size:16px;line-height:1.4}.av-chofer p{margin:4px 0 0;color:#c5ccd4;font-size:15px}.av-chofer .btn{margin-top:10px;width:100%;min-height:48px;justify-content:center;font-size:16px}.av-chofer ol{margin:6px 0 0;padding-left:22px}
.cch{max-width:900px;margin:0 auto}.cch-lista{padding:12px 12px 136px;display:flex;flex-direction:column;gap:10px}
.cch-lista>:last-child{scroll-margin-bottom:136px}
.cch-m{display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:88%}.cch-m.yo{align-self:flex-end;align-items:flex-end}
.cch-g{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:9px 12px;font-size:16px;line-height:1.4;white-space:pre-line;overflow-wrap:anywhere}
.cch-m.yo .cch-g{background:#14532d;border-color:#166534}.cch-g a{color:#7cb7ff}.cch-g small{display:block;font-size:11px;color:#a3adb8;margin-top:3px;text-align:right}
.cch-op{display:flex;flex-direction:column;gap:6px;width:100%;min-width:min(300px,80vw)}
.cch button{font-family:'Barlow',sans-serif;font-size:16px;font-weight:600;color:var(--txt);background:var(--bg3);border:1px solid var(--border);border-radius:10px;min-height:48px;padding:9px 14px;cursor:pointer}
.cch-op button{text-align:left;border-color:#f59e0b77}.cch-op span{display:block;font-size:13px;font-weight:400;color:#a3adb8}
.cch button:disabled{opacity:.5}.cch button:focus-visible,.cch-txt:focus-visible{outline:2px solid var(--amber2);outline-offset:1px}
.cch .cch-ubic,.cch .cch-env{background:var(--amber);color:#000;border-color:var(--amber)}
.cch-esp{color:#a3adb8;font-size:14px}.cch-err{background:#ef444422;border:1px solid var(--red);border-radius:10px;padding:10px 12px;font-size:15px}.cch-err>div{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.cch-pie{position:fixed;left:0;right:0;bottom:56px;display:flex;gap:6px;padding:8px;background:var(--bg2);border-top:1px solid var(--border);z-index:90}
.cch .cch-pie button{padding:0 11px;min-height:44px;font-size:14px}.cch-txt{flex:1;min-width:0;background:var(--bg3);border:1px solid var(--border);border-radius:10px;color:var(--txt);font:16px 'Barlow',sans-serif;padding:0 12px}
.hdr{background:var(--bg2);border-bottom:1px solid var(--border);padding:12px 16px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:50}
.logo{font-family:'Barlow Condensed',sans-serif;font-size:22px;font-weight:800;color:var(--amber);letter-spacing:.05em}
.stitle{font-family:'Barlow Condensed',sans-serif;font-size:18px;font-weight:700;letter-spacing:.04em;color:var(--txt);margin-bottom:12px}
.txt2{color:var(--txt2)}.tsm{font-size:13px}
.mt4{margin-top:4px}.mt8{margin-top:8px}.mt12{margin-top:12px}.mt16{margin-top:16px}
.mb4{margin-bottom:4px}.mb8{margin-bottom:8px}.mb12{margin-bottom:12px}.mb16{margin-bottom:16px}
.flex{display:flex}.fcol{display:flex;flex-direction:column}
.aic{align-items:center}.jb{justify-content:space-between}.wrap{flex-wrap:wrap}
.gap4{gap:4px}.gap8{gap:8px}.gap12{gap:12px}.gap16{gap:16px}
.tbl{width:100%;border-collapse:collapse;font-size:13px}
.tbl th{text-align:left;padding:8px 10px;color:var(--txt2);text-transform:uppercase;font-size:11px;letter-spacing:.05em;border-bottom:1px solid var(--border);font-weight:700}
.tbl td{padding:8px 10px;border-bottom:1px solid var(--border)}.tbl tr:hover td{background:#ffffff06}
.prog{background:var(--border);border-radius:99px;height:8px;overflow:hidden}
.progf{height:100%;border-radius:99px;background:var(--amber);transition:width .3s}
.inp-in{background:var(--bg3);border:1px solid var(--border);border-radius:4px;color:var(--txt);font-family:'Barlow',sans-serif;font-size:13px;padding:4px 8px;width:110px;outline:none}
.inp-in:focus{border-color:var(--amber)}
.empty{text-align:center;padding:48px 16px;color:var(--txt2)}
.toast{background:var(--green);color:#0d1117;padding:8px 16px;text-align:center;font-weight:700;font-size:14px}
.alert-box{border:1px solid #ef444444;background:#ef444411;border-radius:var(--r);padding:10px 12px}
.warn-box{border:1px solid #f59e0b44;background:#f59e0b11;border-radius:var(--r);padding:10px 12px}
.ok-box{border:1px solid #22c55e44;background:#22c55e11;border-radius:var(--r);padding:10px 12px}
.rs-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 10px;border-radius:99px;font-size:11px;font-weight:700;background:#a855f722;color:var(--purple);border:1px solid #a855f744}
.sec-card{background:var(--bg2);border:1px solid var(--border);border-radius:var(--r);overflow:hidden}
.sec-hdr{padding:12px 16px;border-bottom:1px solid var(--border);font-weight:700;display:flex;align-items:center;justify-content:space-between}
.sec-body{padding:16px}
.pill-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.pill-tab{padding:5px 14px;border-radius:99px;border:1px solid var(--border);background:transparent;color:var(--txt2);cursor:pointer;font-family:'Barlow',sans-serif;font-size:13px;font-weight:600;transition:all .15s}
.pill-tab.act{background:var(--amber);border-color:var(--amber);color:#0d1117}
.instr-card{border:2px solid var(--amber);background:#f59e0b08;border-radius:var(--r);padding:14px}
.avail-row{display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)}
.avail-row:last-child{border-bottom:none}
.tercerizado-split{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}
@media(max-width:640px){.tercerizado-split{grid-template-columns:1fr}}
.split-box{background:var(--bg3);border:1px solid var(--border);border-radius:var(--r);padding:12px}
/* ═══ Admin en el celular (17-dic-2026). Alan: "llevar los paneles desde el celular es un relajo".
   Las 23 pestañas de arriba se cambian por una barra abajo (4 de diario + "Más" con cuadrícula).
   Todo en @media: en la PC no cambia nada. */
.nm-barra,.nm-fondo{display:none}
@media(max-width:760px){
.adm-cont{padding-bottom:calc(84px + env(safe-area-inset-bottom))}
.adm-raiz .hdr{padding-top:calc(10px + env(safe-area-inset-top));gap:8px}
.adm-raiz .hdr .logo{font-size:18px}
.adm-raiz .hdr .btn-sm{min-height:36px}
.nm-barra{display:grid;grid-template-columns:repeat(5,1fr);position:fixed;left:0;right:0;bottom:0;z-index:120;background:var(--bg2);border-top:1px solid var(--border);padding:4px 4px calc(4px + env(safe-area-inset-bottom))}
.nm-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:54px;border:0;background:none;border-radius:12px;padding:4px 0;color:var(--txt2);font-family:'Barlow',sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent;position:relative}
.nm-tab .nm-ico{font-size:21px;line-height:1;filter:grayscale(1);opacity:.7}
.nm-tab .nm-txt{font-size:11px;font-weight:600;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 2px}
.nm-tab.act{color:var(--amber)}.nm-tab.act .nm-ico{filter:none;opacity:1}.nm-tab.act .nm-txt{font-weight:800}
.nm-num{position:absolute;top:2px;right:calc(50% - 22px);background:var(--red);color:#fff;border-radius:99px;font-size:10px;font-weight:800;padding:0 5px;line-height:16px}
.nm-fondo{display:block;position:fixed;inset:0;z-index:130;background:rgba(0,0,0,.55)}
.nm-hoja{position:absolute;left:0;right:0;bottom:0;max-height:85dvh;overflow:auto;overscroll-behavior:contain;background:var(--bg2);border-top:1px solid var(--border);border-radius:20px 20px 0 0;padding:8px 14px calc(18px + env(safe-area-inset-bottom))}
.nm-asa{width:42px;height:5px;border-radius:9px;background:var(--border);margin:2px auto 12px}
.nm-rejilla{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.nm-cuadro{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;min-height:78px;padding:10px 6px;border-radius:14px;border:1px solid var(--border);background:var(--bg3);color:var(--txt);font-family:'Barlow',sans-serif;font-size:13px;font-weight:600;cursor:pointer}
.nm-cuadro .nm-ico{font-size:24px;line-height:1}.nm-cuadro.act{border-color:var(--amber);color:var(--amber)}
/* Lo que se escribe a 16 px (si no, el iPhone hace zoom) y botones dedo-amigables */
.adm-raiz input:not([type=checkbox]):not([type=radio]),.adm-raiz select,.adm-raiz textarea{font-size:16px!important}
.adm-raiz .btn{min-height:38px}.adm-raiz .btn-sm{min-height:36px}
/* Filtros: una sola tira que se desliza */
.adm-raiz .pill-tabs{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.adm-raiz .pill-tabs::-webkit-scrollbar{display:none}
.adm-raiz .pill-tab{flex:0 0 auto;white-space:nowrap;min-height:36px}
/* Tablas: se deslizan a lo ancho con la primera columna fija */
.adm-raiz table{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}
.adm-raiz table th,.adm-raiz table td{white-space:nowrap}
.adm-raiz table tr>:first-child{position:sticky;left:0;z-index:1;background:var(--bg2);box-shadow:1px 0 0 var(--border);white-space:normal;min-width:110px}
.adm-raiz .ap{padding:12px}
}
/* ═══ Viajes compactos (18-dic-2026). Alan: "que los pedidos nazcan contraídos y al darles clic se expandan".
   Cerrado: ruta, fecha, total, cliente, chofer, estado y cobranza, y el botón del siguiente paso (el mismo de la
   tarjeta: poner subtotal o abrir la cobranza). Abierto: la tarjeta de siempre con el resumen pegado abajo de la
   cabecera. En la PC no existe. */
.tc-pp-res,.tc-pp-sig{display:none}
@media(max-width:760px){
.tc-pp{padding:0!important}
.tc-pp-res{display:grid;grid-template-columns:48px minmax(0,1fr) 16px;gap:10px;align-items:center;width:100%;padding:12px;border:0;background:var(--bg2);border-radius:var(--r);text-align:left;font-family:'Barlow',sans-serif;color:var(--txt);cursor:pointer;-webkit-tap-highlight-color:transparent}
.tc-pp-mini{width:48px;height:48px;border-radius:10px;background:var(--bg3);border:1px solid var(--border);display:grid;place-items:center;font-size:22px}
.tc-pp-datos{display:flex;flex-direction:column;gap:3px;min-width:0}
.tc-pp-fila1{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:12px;color:var(--txt2)}
.tc-pp-fila1 b{font-size:16px;font-weight:800;color:var(--green);white-space:nowrap}
.tc-pp-ruta{font-weight:700;font-size:15px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tc-pp-quien{font-size:13px;color:var(--txt2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc-pp-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}
.tc-pp-chips .badge{font-size:10.5px}
.tc-pp-flecha{font-size:11px;color:var(--txt2);text-align:center}
.tc-pp-sig{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 12px 12px 70px}
.tc-pp-sig .btn{min-height:42px;font-size:15px}
.tc-pp-sig span{font-size:13.5px;color:var(--txt2)}
.tc-pp:not(.abierto)>:not(.tc-pp-res):not(.tc-pp-sig){display:none!important}
.tc-pp.abierto>.tc-pp-sig{display:none}
.tc-pp.abierto>.tc-pp-res{position:sticky;top:calc(59px + env(safe-area-inset-top));z-index:5;border-bottom:1px solid var(--border);border-radius:var(--r) var(--r) 0 0}
.tc-pp.abierto>:not(.tc-pp-res):not(.tc-pp-sig){margin-left:12px;margin-right:12px}
.tc-pp.abierto>:nth-child(3){margin-top:10px}
.tc-pp.abierto>:last-child{margin-bottom:12px}
.tc-pp.abierto .tc-rep{display:none!important}
}
`;

const IC = {
  cal:["M4 5h16v16H4z","M4 10h16M9 3v4M15 3v4"],doc:["M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z","M14 3v5h5M9 13h6M9 17h4"],mas:"M4 7h16M4 12h16M4 17h16",
  bell:["M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9","M13.7 21a2 2 0 01-3.4 0"],
  home:"M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z",
  plus:"M12 5v14M5 12h14",list:"M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  check:"M20 6L9 17l-5-5",
  truck:["M1 3h15v13H1z","M16 8h4l3 3v5h-7V8z","M5.5 21a1.5 1.5 0 100-3 1.5 1.5 0 000 3z","M18.5 21a1.5 1.5 0 100-3 1.5 1.5 0 000 3z"],
  wrench:"M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z",
  eye:["M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z","M12 9a3 3 0 100 6 3 3 0 000-6z"],
  logout:["M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4","M16 17l5-5-5-5","M21 12H9"],
  trash:["M3 6h18","M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6","M10 11v6M14 11v6M9 6V4h6v2"],
  send:["M22 2L11 13","M22 2L15 22l-4-9-9-4 20-7z"],
  img:["M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4","M17 8l-5-5-5 5","M12 3v12"],
  x:"M18 6L6 18M6 6l12 12",
  money:"M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6",
  bar:"M18 20V10M12 20V4M6 20v-6",
  user:["M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2","M12 11a4 4 0 100-8 4 4 0 000 8"],
  settings:["M12 15a3 3 0 100-6 3 3 0 000 6z","M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"],
};

function Ico({ path, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {Array.isArray(path) ? path.map((p, i) => <path key={i} d={p} />) : <path d={path} />}
    </svg>
  );
}
function Field({ label, children }) { return <div className="field">{label && <label>{label}</label>}{children}</div>; }
function CargoBadge({ v }) { const cls = v === "general" ? "bb" : v === "refrigerado" ? "bc" : "br"; return <span className={`badge ${cls}`}>{CARGO.find(c => c.v === v)?.l || v}</span>; }
function BillingBadge({ v, mp }) {
  if (v === "pagado" && mp === "PPD") return <span className="badge bg">✓ Pagado c/Complemento</span>;
  if (v === "pagado") return <span className="badge bg">✓ Pagado</span>;
  if (v === "facturado" && mp === "PPD") return <span className="badge ba">📋 PPD — Pdte. complemento</span>;
  if (v === "facturado" && mp === "PUE") return <span className="badge ba">💳 PUE — Pdte. pago</span>;
  if (v === "facturado") return <span className="badge ba">Facturado</span>;
  if (v === "sin_factura") return <span className="badge bc">💵 Pendiente de pago</span>;
  return <span className="badge bgr">Sin facturar</span>;
}
function RSBadge({ id, razones }) { const rs = razones?.find(r => r.id === id); return rs ? <span className="rs-pill">🏢 {rs.short}</span> : null; }
function Empty({ title, sub }) { return <div className="empty"><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>{title}</div><div className="tsm">{sub}</div></div>; }
function ChkBox({ checked, onChange }) {
  return <div className={`chk-box ${checked ? "on" : ""}`} style={{ cursor: "pointer" }} onClick={onChange}>{checked && <Ico path={IC.check} size={13} />}</div>;
}

function PhotoBtn({ label, photoKey, compact = false, onLoad, onDelete }) {
  const [ph, setPh] = useState(null);
  const [show, setShow] = useState(false);
  const ref = useRef();
  // Al montar solo se MUESTRA lo que ya existe. onLoad NO se dispara aquí: antes
  // volvía a marcar pagado (y movía paidDate) cada vez que se abría la tarjeta,
  // e impedía "Revertir pago". onLoad = el usuario acaba de subir un archivo.
  useEffect(() => {
    (async () => { const r = await ldPh(photoKey[0], photoKey[1]); if (r) setPh(r); })();
  }, []);
  const [drag, setDrag] = useState(false);
  const doUpload = async f => {
    if (!f) return;
    try {
      const b64 = await readB64(f);
      if (!(await svPh(photoKey[0], photoKey[1], b64))) return;   // no se guardó: no se marca nada
      setPh(b64); if (onLoad) onLoad(b64);
    } catch (e) { alert("No se pudo leer el archivo: " + (e?.message || e)); }
  };
  const upload = e => doUpload(e.target.files[0]);
  const onDrop = e => { e.preventDefault(); setDrag(false); doUpload(e.dataTransfer.files[0]); };
  return (
    <div>
      <input type="file" accept="image/*,application/pdf" ref={ref} style={{ display: "none" }} onChange={upload} />
      {show && ph && (
        <div style={{ position: "fixed", inset: 0, background: "#000000cc", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => setShow(false)}>
          {ph.startsWith("data:image") ? <img src={ph} style={{ maxWidth: "100%", maxHeight: "80vh", borderRadius: 8 }} onClick={e => e.stopPropagation()} />
            : <div className="card" style={{ padding: 24, textAlign: "center" }} onClick={e => e.stopPropagation()}><div style={{ fontSize: 48, marginBottom: 12 }}>📄</div><div style={{ marginBottom: 16 }}>Archivo PDF cargado</div><a href={ph} download="doc.pdf" className="btn btn-a">Descargar</a></div>}
        </div>
      )}
      <div className="flex gap4 wrap"
        onDragOver={e => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        style={drag ? { outline: "2px dashed var(--blue)", outlineOffset: 2, borderRadius: 6 } : undefined}>
        <button className={`btn btn-g ${compact ? "btn-sm" : ""}`} onClick={() => ref.current.click()} title="Clic para elegir, o arrastra el archivo aquí"><Ico path={IC.img} size={14} /> {ph ? "Cambiar" : `📎 ${label}`}</button>
        {ph && <button className={`btn btn-b ${compact ? "btn-sm" : ""}`} onClick={() => setShow(true)}><Ico path={IC.eye} size={14} /> Ver</button>}
        {ph && <button className={`btn btn-g ${compact ? "btn-sm" : ""}`} title="Borrar este archivo (para subir el correcto)" style={{ color: "var(--red)" }}
          onClick={async () => {
            if (!confirm(`¿Borrar este archivo (${label})? Después puedes subir el correcto.`)) return;
            if (await dlPh(photoKey[0], photoKey[1])) { setPh(null); if (onDelete) onDelete(); }
          }}>🗑</button>}
      </div>
    </div>
  );
}

// TripForm — RS hidden when chofer (isChofer=true), shown for admin/coord
const loadJSZip = () => new Promise(res => {
  if (window.JSZip) return res(window.JSZip);
  const s = document.createElement("script");
  s.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
  s.onload = () => res(window.JSZip);
  document.head.appendChild(s);
});

async function downloadClientZip(client, month, clientTrips) {
  const JSZip = await loadJSZip();
  const zip = new JSZip();
  const folder = zip.folder(`${client.replace(/[^a-zA-Z0-9]/g, "_")}_${month}`);
  for (const t of clientTrips) {
    const name = `${t.date}_${(t.origin || "").slice(0,8)}-${(t.destination || "").slice(0,8)}`.replace(/[^a-zA-Z0-9-_]/g, "_");
    const sub = folder.folder(name);
    for (const [type, label] of [["delivery","comprobante_entrega"],["patio","patio_regulador"],["invoice","factura"],["payment","comprobante_pago"]]) {
      const ph = await ldPh(t.id, type);
      if (ph && ph.includes(",")) {
        const [hdr, data] = ph.split(",");
        const ext = hdr.includes("pdf") ? "pdf" : hdr.includes("png") ? "png" : "jpg";
        sub.file(`${label}.${ext}`, data, { base64: true });
      }
    }
  }
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url;
  a.download = `${client.replace(/[^a-zA-Z0-9]/g, "_")}_${month}.zip`;
  a.click(); URL.revokeObjectURL(url);
}


// Mercancia que se retira un dia y se entrega otro. El retiro queda ABIERTO
// hasta que alguien dice "ya salio todo": de UN retiro pueden salir VARIAS
// entregas (cada partida a su destino), y quien sabe como se parte es el
// coordinador, no el chofer. Por eso el chofer solo marca que la dejo en el
// patio y el reparto se arma despues.
const PATIOS = ["MÉRIDA 43", "CHALINO", "CARRILLO PUERTO", "SUR 75 A",
                "CASA CRIS", "CASA EDGAR", "DEPA URIEL", "OFICINA SINATEL"];
const retirosAbiertos = trips => (trips || []).filter(t => t.retiro && !t.retiro.cerrado);
const entregasDe = (trips, id) => (trips || []).filter(t => t.retiroId === id);
const diasDesde = f => { try { return Math.max(0, Math.floor((new Date(today()) - new Date(f)) / 86400000)); } catch { return 0; } };
const rotulo = t => `${fmtDate(t.date)} · ${t.client || "sin cliente"} · ${t.origin || "?"}`;
// Orden seguro (lo más nuevo primero) aunque falte createdAt: antes un registro
// sin createdAt hacía b.createdAt.localeCompare → TypeError → pantalla en blanco.
const porFechaDesc = (a, b) => String(b?.createdAt || b?.date || "").localeCompare(String(a?.createdAt || a?.date || ""));

// Quién / con qué unidad va el servicio AHORA: el del último tramo (igual que el
// bot: un relevo o un cambio de unidad por WhatsApp agrega un tramo).
const conductorActual = t => { const l = (t?.legs || []).filter(x => x.driverId); return l.length ? l[l.length - 1].driverId : t?.driverId; };
const unidadActual = t => { const l = (t?.legs || []).filter(x => x.vehicleId); return l.length ? l[l.length - 1].vehicleId : t?.vehicleId; };
const participa = (t, driverId) => t.driverId === driverId || (t.legs || []).some(l => l.driverId === driverId);
const usaUnidad = (t, vehicleId) => t.vehicleId === vehicleId || (t.legs || []).some(l => l.vehicleId === vehicleId);
const patioAbierto = t => !!(t.retiro && !t.retiro.cerrado);
// Abierto = todavía no se entrega: en ruta (WhatsApp), a medias o mercancía en patio.
const tripAbierto = t => t.tripStatus === "en_ruta" || t.tripStatus === "en_curso" || patioAbierto(t);
const normTxt = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
const limpiaNombre = x => String(x || "").trim().replace(/\s+/g, " ");
// Un cliente por nombre aunque varíe en acentos, mayúsculas o espacios ("SERMAR "
// y "SERMAR" salían como dos): se queda la forma más usada en esos servicios.
const clientesUnicos = lista => {
  const g = {};
  lista.forEach(t => { const k = normTxt(t.client); if (!k) return; const v = limpiaNombre(t.client); g[k] = g[k] || {}; g[k][v] = (g[k][v] || 0) + 1; });
  return Object.values(g).map(c => Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]);
};
// El nombre con el que se guarda: el del catálogo (nombre u otros nombres), si no
// la forma ya usada en servicios, si no el texto limpio. Igual que tc.nombre_cliente del bot.
const nombreCliente = (nombre, clients, trips) => {
  const k = normTxt(nombre);
  const c = (clients || []).find(x => [x.name, ...(x.aliases || [])].some(n => n && normTxt(n) === k));
  if (c) return limpiaNombre(c.name);
  return clientesUnicos(trips || []).find(n => normTxt(n) === k) || limpiaNombre(nombre);
};
// ── Clientes repetidos ("KADIKA", "Kadica", "Kadika SA de CV") ──
// Para comparar: sin acentos, puntos ni "S.A. de C.V." (igual que el bot).
const SUF_CLI = /\b(s ?a ?p ?i|s ?a ?b|s ?de ?r ?l|s ?a|de ?c ?v|c ?v|s ?c|de|y|cia)\b/g;
const llaveCli = s => {
  const t = normTxt(s).replace(/[^a-z0-9ñ ]/g, " ");
  return t.replace(SUF_CLI, " ").split(/\s+/).filter(Boolean).join(" ") || t.split(/\s+/).filter(Boolean).join(" ");
};
const distLev = (a, b) => {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
};
// ¿Dos nombres de cliente parecen el mismo? (mismo nombre con otra letra, junto/separado, o uno es el otro con algo más al final)
const mismoCliente = (a, b) => {
  const ka = llaveCli(a), kb = llaveCli(b), ca = ka.replace(/ /g, ""), cb = kb.replace(/ /g, "");
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const L = Math.max(ca.length, cb.length);
  if (L >= 5 && 1 - distLev(ca, cb) / L >= 0.8) return true;
  const [wc, wl] = ka.split(" ").length <= kb.split(" ").length ? [ka.split(" "), kb.split(" ")] : [kb.split(" "), ka.split(" ")];
  return wc.join("").length >= 4 && wc.every((w, i) => wl[i] === w);
};
// Todos los nombres con los que aparece un cliente: catálogo, servicios, tercerizados y tarifario.
function nombresDeClientes({ trips, outsourced, tarifario, clients }) {
  const m = new Map();
  const ent = n => { const k = limpiaNombre(n); if (!k) return null; if (!m.has(k)) m.set(k, { name: k, viajes: 0, terc: 0, tarifas: 0, cli: null }); return m.get(k); };
  (clients || []).forEach(c => { const e = ent(c.name); if (e) e.cli = c; });
  (trips || []).forEach(t => { const e = ent(t.client); if (e) e.viajes++; });
  (outsourced || []).forEach(o => { const e = ent(o.client); if (e) e.terc++; });
  (tarifario || []).forEach(t => { const e = ent(t.clientName); if (e) e.tarifas++; });
  // Un nombre que ya es "otro nombre" de un cliente del catálogo es de ese cliente
  for (const e of m.values()) if (!e.cli) e.cli = (clients || []).find(c => (c.aliases || []).some(a => normTxt(a) === normTxt(e.name))) || null;
  return [...m.values()];
}
const firmaGrupo = nombres => nombres.map(normTxt).sort().join("|");
// Grupos de nombres que parecen el mismo cliente (los que se descartaron con "No son el mismo" no vuelven).
function gruposParecidos(lista, descartados) {
  const padre = lista.map((_, i) => i);
  const raiz = i => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
  for (let i = 0; i < lista.length; i++) for (let j = i + 1; j < lista.length; j++) {
    const a = lista[i], b = lista[j];
    const mismoCat = a.cli && b.cli && a.cli.id === b.cli.id;
    if (mismoCat || mismoCliente(a.name, b.name)) padre[raiz(i)] = raiz(j);
  }
  const g = {};
  lista.forEach((e, i) => { (g[raiz(i)] = g[raiz(i)] || []).push(e); });
  const no = new Set(descartados || []);
  return Object.values(g).filter(x => x.length > 1 && !no.has(firmaGrupo(x.map(e => e.name))))
    .map(x => x.sort((a, b) => (b.cli ? 1 : 0) - (a.cli ? 1 : 0) || (b.viajes + b.terc) - (a.viajes + a.terc)))
    .sort((a, b) => b.reduce((s, e) => s + e.viajes, 0) - a.reduce((s, e) => s + e.viajes, 0));
}

// Juntar: el catálogo queda con UN cliente llamado `canon`; los demás nombres
// (y los "otros nombres" de los que se juntan) quedan como sus aliases. Toma
// RFC y razón social de cualquiera si el que se queda no los tiene.
// Devuelve { next, n } o null si no cambia nada.
function unirEnCatalogo(lista, nombres, canon) {
  const vars = new Set([...nombres, canon].map(normTxt));
  const es = x => !!x && vars.has(normTxt(x));
  const del = lista.filter(c => es(c.name) || (c.aliases || []).some(es));
  const base = del.find(c => normTxt(c.name) === normTxt(canon)) || del.find(c => c.rfc) || del[0];
  const vistos = new Set([normTxt(canon)]);
  const aliases = [];
  for (const n of [...del.flatMap(c => [c.name, ...(c.aliases || [])]), ...nombres].map(limpiaNombre))
    if (n && !vistos.has(normTxt(n))) { vistos.add(normTxt(n)); aliases.push(n); }
  const otros = del.filter(c => c !== base);
  const unido = { ...Object.assign({}, ...[...otros].reverse()), ...(base || { id: genId(), source: "app", createdAt: new Date().toISOString() }),
    name: canon, aliases, active: true,
    rfc: base?.rfc || otros.find(c => c.rfc)?.rfc || "",
    razonSocialId: base?.razonSocialId || otros.find(c => c.razonSocialId)?.razonSocialId || "" };
  if (base && !otros.length && J(base) === J(unido)) return null;
  const fuera = new Set(otros.map(c => c.id));
  const next = lista.filter(c => !fuera.has(c.id)).map(c => (base && c.id === base.id ? unido : c));
  return { next: base ? next : [...next, unido], n: 1 };
}
// Cambia a `canon` el cliente de cada registro que tenga alguno de esos nombres
// (y ya no queda "por confirmar").
function renombrarCliente(lista, campo, nombres, canon) {
  const vars = new Set([...nombres, canon].map(normTxt));
  let n = 0;
  const next = lista.map(x => {
    if (!x || !x[campo] || !vars.has(normTxt(x[campo]))) return x;
    if (x[campo] === canon && !x.clientePorConfirmar) return x;
    n++;
    const y = { ...x, [campo]: canon };
    if (y.clientePorConfirmar) y.clientePorConfirmar = false;
    return y;
  });
  return { next, n };
}
// Tarifario: si dos nombres tenían la misma ruta y unidad, se queda la tarifa más reciente.
function renombrarTarifas(lista, nombres, canon) {
  const r = renombrarCliente(lista, "clientName", nombres, canon);
  if (!r.n) return r;
  const llave = t => [t.clientName, t.origin, t.destination, t.unidad].map(normTxt).join("|");
  const mejor = {};
  r.next.forEach(t => { if (normTxt(t.clientName) !== normTxt(canon)) return; const k = llave(t); if (!mejor[k] || String(t.lastUpdated || "") > String(mejor[k].lastUpdated || "")) mejor[k] = t; });
  return { next: r.next.filter(t => normTxt(t.clientName) !== normTxt(canon) || mejor[llave(t)] === t), n: r.n };
}

// El tarifario va por ruta y unidad. La unidad es el modelo: las dos NP300 cobran igual.
const modeloUnidad = (t, vehicles) => limpiaNombre((vehicles || []).find(v => v.id === t.vehicleId)?.model);
const mismaRuta = (a, b) => normTxt(a.clientName ?? a.client) === normTxt(b.clientName ?? b.client) && normTxt(a.origin) === normTxt(b.origin) && normTxt(a.destination) === normTxt(b.destination);
// De un servicio: la tarifa de su unidad (o la de cualquier unidad) y las de otras unidades.
const tarifasDe = (tarifario, t, vehicles) => {
  const ruta = (tarifario || []).filter(x => mismaRuta(x, t));
  const u = normTxt(modeloUnidad(t, vehicles));
  const suya = ruta.find(x => u && normTxt(x.unidad) === u) || ruta.find(x => !x.unidad);
  return { suya, otras: ruta.filter(x => x !== suya && x.unidad) };
};
const totalTarifa = x => x.base + (x.extras || []).reduce((s, e) => s + (Number(e.amount) || 0), 0);
// Folio de carta porte normalizado igual que el bot (folio_cp_norm): sin "CP-",
// mayúsculas; vacío o "0" no cuentan. Un docNum puede traer varios ("1341, 1404").
const folioCP = f => { const x = String(f || "").replace(/^\s*(cp|c\.p\.|carta\s*porte)\s*[-#:]?\s*/i, "").trim().toUpperCase(); return ["", "0", "N/A", "NA", "-"].includes(x) ? "" : x; };
const foliosDe = docNum => String(docNum || "").split(/[,/;]| y /i).map(folioCP).filter(Boolean);
const tripsConFolio = (trips, docNum, excluirId) => {
  const fs = foliosDe(docNum);
  return fs.length ? (trips || []).filter(t => t.id !== excluirId && foliosDe(t.docNum).some(x => fs.includes(x))) : [];
};
// sinCartaPorte: se marco que el servicio NO llevo carta porte (29-oct-2026): no es pendiente
const cpPendiente = t => !t.sinCartaPorte && !foliosDe(t.docNum).length && (t.cpPendiente || (t.tripStatus || "completado") === "completado");
const hhmm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const ESTADO_VIAJE = {
  completado: ["bg", "✅ Completado"], en_ruta: ["bb", "🚚 En ruta"], en_curso: ["br", "🔄 A medias"],
  en_patio: ["ba", "📦 En patio"], cancelado: ["bgr", "✖ Cancelado"],
};
function TripStatusBadge({ t }) {
  const e = ESTADO_VIAJE[t.tripStatus];
  if (!e || t.tripStatus === "completado") return null;
  if (t.tripStatus === "en_patio" && t.retiro) return null;   // el retiro trae su propio badge
  return <span className={`badge ${e[0]}`}>{e[1]}</span>;
}
// Banderitas de captura: lo que falta arreglar antes del cierre.
function TripFlags({ t, razones }) {
  const sinRS = !t.razonSocialId || (razones && razones.length > 0 && !razones.some(r => r.id === t.razonSocialId));
  const st = { fontSize: 10 };
  return (
    <>
      {cpPendiente(t) && <span className="badge br" style={st} title="Sin folio de carta porte">📄 CP pendiente</span>}
      {t.sinCartaPorte && !foliosDe(t.docNum).length && <span className="badge bg" style={st} title="Se marcó que este servicio no llevó carta porte">🚫 Sin CP (no llevó)</span>}
      {sinRS && <span className="badge ba" style={st} title="Sin razón social">🏢 Sin RS</span>}
      {t.canal === "whatsapp" && <span className="badge bg" style={st} title="Capturado por WhatsApp">💬 WhatsApp</span>}
      {t.folioWeb && <span className="badge bb" style={st} title="Folio de cotización web">🌐 {t.folioWeb}</span>}
      {t.clientePorConfirmar && <span className="badge ba" style={st} title="El chofer lo escribió y no está en el catálogo: confírmalo o corrígelo">❓ Cliente por confirmar</span>}
      {t.prueba && <span className="badge bpu" style={st}>🧪 Prueba</span>}
    </>
  );
}

function TripForm({ drivers, vehicles, razones, clients, currentDriver, isChofer, gpsOrigin, gpsDestination, gpsVehicleId, trips, onSave, onCancel }) {
  const [f, setF] = useState({
    date: today(), origin: gpsOrigin || "", destination: gpsDestination || "", departTime: "", arriveTime: "",
    cargo: "general", vehicleId: gpsVehicleId || vehicles[0]?.id || "", driverId: currentDriver?.id || drivers[0]?.id || "",
    client: "", docNum: "", notes: "", razonSocialId: isChofer ? "" : (razones[0]?.id || ""), patioReg: false,
    endKm: "", tripStatus: "completado", leftAt: "",
    partidas: "", retiroId: "",
    originModified: false, destinationModified: false,
  });
  const [tmpId] = useState(genId);
  const [tripExps, setTripExps] = useState([]);
  const [newExp, setNewExp] = useState({ desc: "", amount: "" });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const setGPS = k => e => setF(p => ({ ...p, [k]: e.target.value, [`${k}Modified`]: !!(gpsOrigin || gpsDestination) }));
  const addExp = () => {
    const a = parseFloat(newExp.amount);
    if (!newExp.desc || isNaN(a) || a <= 0) return;
    setTripExps(p => [...p, { id: genId(), desc: newExp.desc, amount: a }]);
    setNewExp({ desc: "", amount: "" });
  };
  const submit = () => {
    if (!f.origin || !f.destination || !f.client || !f.vehicleId) { alert("Completa: Origen, Destino, Cliente y Unidad"); return; }
    if (f.tripStatus === "en_curso" && !f.leftAt.trim()) { alert("Dinos dónde dejaste la carga o la unidad, para que quien lo continúe sepa de dónde seguir."); return; }
    if (f.tripStatus === "en_patio" && !f.leftAt.trim()) { alert("Dinos en qué patio dejaste la mercancía."); return; }
    // Anti-duplicados. La carta porte es única: si ya está en otro viaje, NO se guarda.
    const dupFolio = tripsConFolio(trips, f.docNum);
    if (dupFolio.length) {
      alert(`La carta porte ${foliosDe(f.docNum).join(", ")} ya está registrada en otro viaje:\n${dupFolio.map(t => `${rotulo(t)} → ${t.destination || "?"}`).join("\n")}\n\nNo se guardó. Revisa el folio; si es el mismo servicio no lo registres dos veces.`);
      return;
    }
    // Mismo día + cliente + origen + destino: puede ser legítimo (dos vueltas), se pregunta.
    const llave = x => [x.date, normTxt(x.client), normTxt(x.origin), normTxt(x.destination)].join("|");
    const iguales = (trips || []).filter(t => llave(t) === llave(f));
    if (iguales.length && !confirm(`Ya hay ${iguales.length} viaje(s) igual(es) registrado(s):\n${iguales.map(t => `${rotulo(t)} → ${t.destination || "?"} (${t.driverName || "sin chofer"})`).join("\n")}\n\n¿Seguro que es OTRO viaje y quieres registrarlo?`)) return;
    const viaje = { ...f, id: tmpId, amount: 0, billingStatus: "sin_facturar", paymentMethod: "", driverName: (currentDriver?.name || drivers.find(d => d.id === f.driverId)?.name || ""), tripExpenses: tripExps, gpsMode: !!(gpsOrigin || gpsDestination), createdAt: new Date().toISOString() };
    if (f.tripStatus === "en_patio") {
      viaje.retiro = { patio: f.leftAt.trim(), partidas: f.partidas ? Number(f.partidas) : null, cerrado: false };
    }
    onSave(viaje);
  };

  // Rutas frecuentes: minadas de los viajes históricos (cliente+origen+destino
  // repetidos). Un toque llena cliente, ruta, mercancía y razón social.
  const rutasFrec = useMemo(() => {
    const norm = x => String(x || "").trim().toLowerCase();
    const agg = {};
    for (const t of trips || []) {
      if (!t.client || !t.origin || !t.destination) continue;
      const k = norm(t.client) + "|" + norm(t.origin) + "|" + norm(t.destination);
      const a = agg[k] ||= { client: t.client, origin: t.origin, destination: t.destination,
                             cargo: t.cargo || "general", razonSocialId: t.razonSocialId || "", veces: 0, ultima: "" };
      a.veces++;
      if ((t.date || "") > a.ultima) { a.ultima = t.date || ""; a.cargo = t.cargo || a.cargo; a.razonSocialId = t.razonSocialId || a.razonSocialId; }
    }
    return Object.values(agg).filter(r => r.veces >= 2)
      .sort((x, y) => y.veces - x.veces || (y.ultima > x.ultima ? 1 : -1)).slice(0, 10);
  }, [trips]);
  const usarRuta = r => setF(p => ({ ...p, client: r.client, origin: r.origin, destination: r.destination,
    cargo: r.cargo || p.cargo, razonSocialId: r.razonSocialId || p.razonSocialId,
    originModified: false, destinationModified: false }));
  const rutaActiva = r => f.client === r.client && f.origin === r.origin && f.destination === r.destination;

  return (
    <div>
      {rutasFrec.length > 0 && !gpsOrigin && (
        <div className="mb12">
          <div className="tsm txt2" style={{ marginBottom: 6 }}>⭐ Rutas frecuentes — un toque y se llena solo:</div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
            {rutasFrec.map((r, i) => (
              <button key={i} type="button" onClick={() => usarRuta(r)}
                className="btn btn-sm"
                style={{ whiteSpace: "nowrap", flexShrink: 0, textAlign: "left", lineHeight: 1.25,
                         background: rutaActiva(r) ? "var(--blue)" : "var(--bg3)",
                         border: "1px solid " + (rutaActiva(r) ? "var(--blue)" : "var(--border)"),
                         color: rutaActiva(r) ? "#fff" : "var(--txt)" }}>
                <div style={{ fontWeight: 700, fontSize: 12 }}>{r.client}</div>
                <div className="tsm" style={{ fontSize: 11, opacity: .85 }}>{r.origin} → {r.destination}</div>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="g2 mb12">
        <Field label="Fecha *"><input type="date" value={f.date} onChange={set("date")} /></Field>
        {!isChofer && <Field label="Razón Social"><select value={f.razonSocialId} onChange={set("razonSocialId")}>{razones.filter(r => r.active).map(r => <option key={r.id} value={r.id}>{r.short}</option>)}</select></Field>}
        <Field label="Conductor *">
          {currentDriver ? <input readOnly value={currentDriver.name} style={{ opacity: .7 }} />
            : <select value={f.driverId} onChange={set("driverId")}>{drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
        </Field>
        <Field label="Unidad *"><select value={f.vehicleId} onChange={set("vehicleId")}>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plates} — {v.model}</option>)}</select></Field>
        <div>
          <Field label="Origen *">
            <input placeholder="Ciudad de salida" value={f.origin} onChange={gpsOrigin ? setGPS("origin") : set("origin")} />
          </Field>
          {gpsOrigin && f.origin !== gpsOrigin && <span className="tsm" style={{ color: "var(--amber)" }}>✏️ Modificado</span>}
          {gpsOrigin && f.origin === gpsOrigin && <span className="tsm" style={{ color: "var(--green)" }}>📍 GPS</span>}
        </div>
        <div>
          <Field label="Destino *">
            <input placeholder="Ciudad de llegada" value={f.destination} onChange={gpsDestination ? setGPS("destination") : set("destination")} />
          </Field>
          {gpsDestination && f.destination !== gpsDestination && <span className="tsm" style={{ color: "var(--amber)" }}>✏️ Modificado</span>}
          {gpsDestination && f.destination === gpsDestination && <span className="tsm" style={{ color: "var(--green)" }}>📍 GPS</span>}
        </div>
        <Field label="Hora de salida"><input type="time" value={f.departTime} onChange={set("departTime")} /></Field>
        <Field label="Hora de llegada"><input type="time" value={f.arriveTime} onChange={set("arriveTime")} /></Field>
        <Field label="Tipo de mercancía"><select value={f.cargo} onChange={set("cargo")}>{CARGO.map(c => <option key={c.v} value={c.v}>{c.l}</option>)}</select></Field>
        <Field label="Cliente *">
          {clients && clients.filter(c => c.active !== false).length > 0 ? (
            <select value={f.client} onChange={e => {
              const name = e.target.value;
              const sel = (clients||[]).find(c => c.name === name);
              setF(p => ({ ...p, client: name, razonSocialId: sel?.razonSocialId || p.razonSocialId }));
            }}>
              <option value="">-- Seleccionar cliente --</option>
              {clients.filter(c => c.active !== false).map(c => <option key={c.id} value={c.name}>{c.name}{c.rfc ? ` · ${c.rfc}` : ""}</option>)}
            </select>
          ) : (
            <input placeholder="Sin clientes dados de alta (ver Configuración)" value={f.client} onChange={set("client")} />
          )}
        </Field>
        <Field label="No. Carta Porte / Factura"><input placeholder="CP-2025-001" value={f.docNum} onChange={set("docNum")} /></Field>
        <Field label="Odómetro al llegar (km)"><input type="number" placeholder="Ej: 125430" value={f.endKm} onChange={set("endKm")} /></Field>
      </div>
      <Field label="Observaciones"><textarea placeholder="Incidencias, demoras..." value={f.notes} onChange={set("notes")} /></Field>
      {/* Pregunta directa en vez de una casilla escondida: es donde se hacían
          bolas los choferes. Si quedó a medias, se pide DÓNDE lo dejó — sin eso
          el que lo retoma no sabe de dónde seguir. */}
      <div className="card" style={{ background: "var(--bg3)", marginBottom: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>¿Terminaste este viaje?</div>
        <div className="fcol gap8">
          <button type="button" className="btn" style={{ justifyContent: "center", padding: 12,
            background: f.tripStatus === "completado" ? "var(--green)" : "var(--bg2)",
            color: f.tripStatus === "completado" ? "#fff" : "var(--txt)",
            border: "1px solid " + (f.tripStatus === "completado" ? "var(--green)" : "var(--border)"), fontWeight: 700 }}
            onClick={() => setF(p => ({ ...p, tripStatus: "completado", leftAt: "" }))}>
            ✅ Sí, ya la entregué
          </button>
          <button type="button" className="btn" style={{ justifyContent: "center", padding: 12,
            background: f.tripStatus === "en_patio" ? "var(--amber)" : "var(--bg2)",
            color: f.tripStatus === "en_patio" ? "#000" : "var(--txt)",
            border: "1px solid " + (f.tripStatus === "en_patio" ? "var(--amber)" : "var(--border)"), fontWeight: 700 }}
            onClick={() => setF(p => ({ ...p, tripStatus: "en_patio" }))}>
            📦 La dejé en el patio — falta entregarla
          </button>
          <button type="button" className="btn" style={{ justifyContent: "center", padding: 12,
            background: f.tripStatus === "en_curso" ? "var(--amber)" : "var(--bg2)",
            color: f.tripStatus === "en_curso" ? "#000" : "var(--txt)",
            border: "1px solid " + (f.tripStatus === "en_curso" ? "var(--amber)" : "var(--border)"), fontWeight: 700 }}
            onClick={() => setF(p => ({ ...p, tripStatus: "en_curso" }))}>
            🔄 No, quedó a medias — otro lo continúa
          </button>
        </div>
        {f.tripStatus === "en_patio" && (
          <div className="mt8">
            <div className="tsm txt2 mb6">¿En qué patio la dejaste? *</div>
            <div className="flex gap4 wrap mb8">
              {PATIOS.map(x => (
                <button key={x} type="button" className="btn btn-sm"
                  style={{ background: f.leftAt === x ? "var(--blue)" : "var(--bg2)",
                           color: f.leftAt === x ? "#fff" : "var(--txt)",
                           border: "1px solid " + (f.leftAt === x ? "var(--blue)" : "var(--border)") }}
                  onClick={() => setF(p => ({ ...p, leftAt: x }))}>{x}</button>
              ))}
            </div>
            <Field label="Otro lugar">
              <input placeholder="Ej: bodega del cliente" value={f.leftAt} onChange={set("leftAt")} />
            </Field>
            <Field label="¿Cuántas partidas dejaste? (si lo sabes)">
              <input type="number" inputMode="numeric" placeholder="Opcional" value={f.partidas} onChange={set("partidas")} />
            </Field>
            <div className="tsm txt2">No te preocupes por a dónde va cada una: eso lo arma el coordinador. La mercancía queda en la lista de "falta entregar" hasta que salga toda.</div>
          </div>
        )}
        {f.tripStatus === "en_curso" && (
          <div className="mt8">
            <Field label="¿Dónde dejaste la carga o la unidad? *">
              <input placeholder="Ej: en el patio de Tizayuca / bodega del cliente" value={f.leftAt} onChange={set("leftAt")} />
            </Field>
            <div className="tsm txt2">Esto es lo que verá quien lo continúe. El viaje queda en la lista de "a medias" hasta que alguien lo cierre.</div>
          </div>
        )}
        {f.tripStatus !== "en_patio" && retirosAbiertos(trips).length > 0 && (
          <div className="mt8">
            <Field label="¿Esta entrega sale de mercancía que ya estaba en el patio?">
              <select value={f.retiroId} onChange={set("retiroId")}>
                <option value="">No, es un viaje normal</option>
                {retirosAbiertos(trips).map(r => (
                  <option key={r.id} value={r.id}>{rotulo(r)} → dejada en {r.retiro.patio}</option>
                ))}
              </select>
            </Field>
            <div className="tsm txt2">Si la escoges, este viaje queda enlazado con ese retiro. De un mismo retiro pueden salir varias entregas.</div>
          </div>
        )}
      </div>
      <div className="card mt12 mb12">
        <div style={{ fontWeight: 700, marginBottom: 12 }}>📷 Comprobantes</div>
        <div className="g2 gap8">
          <div><div className="tsm txt2 mb4">Comprobante de entrega</div><PhotoBtn label="Subir comprobante" photoKey={[tmpId, "delivery"]} /></div>
          <div>
            <div className="flex aic gap8 mb8">
              <ChkBox checked={f.patioReg} onChange={() => setF(p => ({ ...p, patioReg: !p.patioReg }))} />
              <span className="tsm txt2">Aplica patio regulador</span>
            </div>
            {f.patioReg && <PhotoBtn label="Comprobante patio" photoKey={[tmpId, "patio"]} />}
          </div>
        </div>
      </div>
      <div className="card mb12">
        <div style={{ fontWeight: 700, marginBottom: 12 }}>💸 Gastos del viaje (comisiones, extras)</div>
        <div className="flex gap8 mb8 wrap">
          <div style={{ flex: 2, minWidth: 140 }}><Field label="Descripción"><input placeholder="Comisión, caseta extra..." value={newExp.desc} onChange={e => setNewExp(p => ({ ...p, desc: e.target.value }))} /></Field></div>
          <div style={{ flex: 1, minWidth: 90 }}><Field label="Monto $"><input type="number" placeholder="0.00" value={newExp.amount} onChange={e => setNewExp(p => ({ ...p, amount: e.target.value }))} onKeyDown={e => e.key === "Enter" && addExp()} /></Field></div>
          <div style={{ display: "flex", alignItems: "flex-end" }}><button className="btn btn-a btn-sm" onClick={addExp}><Ico path={IC.plus} size={14} /></button></div>
        </div>
        {tripExps.length > 0 && (
          <div className="fcol gap4">
            {tripExps.map(e => (
              <div key={e.id} className="flex aic jb tsm" style={{ padding: "4px 0", borderBottom: "1px solid var(--border)" }}>
                <span>{e.desc}</span>
                <div className="flex gap8 aic"><span style={{ color: "var(--red)", fontWeight: 700 }}>{fmt$(e.amount)}</span><button className="btn btn-g btn-sm" onClick={() => setTripExps(p => p.filter(x => x.id !== e.id))}><Ico path={IC.x} size={12} /></button></div>
              </div>
            ))}
            <div className="flex jb tsm mt4"><span className="txt2">Total gastos:</span><span style={{ color: "var(--red)", fontWeight: 700 }}>{fmt$(tripExps.reduce((s, e) => s + (Number(e.amount) || 0), 0))}</span></div>
          </div>
        )}
      </div>
      <div className="flex gap8"><button className="btn btn-a" onClick={submit}><Ico path={IC.check} size={16} /> Registrar Viaje</button>{onCancel && <button className="btn btn-g" onClick={onCancel}>Cancelar</button>}</div>
    </div>
  );
}

function InspectionForm({ vehicles, currentDriver, onSave, onCancel }) {
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id || "");
  const [checks, setChecks] = useState({});
  const [issues, setIssues] = useState("");
  const [date, setDate] = useState(today());
  const toggle = id => setChecks(p => ({ ...p, [id]: !p[id] }));
  const cnt = CHECKLIST.filter(i => checks[i.id]).length;
  const submit = () => onSave({ id: genId(), vehicleId, driverId: currentDriver?.id || "", driverName: currentDriver?.name || "", date, checks, issues, passedCount: cnt, totalCount: CHECKLIST.length, resolved: false, createdAt: new Date().toISOString() });
  return (
    <div>
      <div className="g2 mb12">
        <Field label="Fecha"><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="Unidad"><select value={vehicleId} onChange={e => setVehicleId(e.target.value)}>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plates} — {v.model}</option>)}</select></Field>
      </div>
      <div className="card mb12">
        <div className="flex aic jb mb8"><span style={{ fontWeight: 700 }}>Checklist</span><span className="tsm txt2">{cnt}/{CHECKLIST.length}</span></div>
        <div className="prog mb12"><div className="progf" style={{ width: `${(cnt / CHECKLIST.length) * 100}%` }} /></div>
        {CHECKLIST.map(item => (
          <div key={item.id} className="chk-row" onClick={() => toggle(item.id)}>
            <ChkBox checked={!!checks[item.id]} onChange={() => toggle(item.id)} /><span>{item.l}</span>
          </div>
        ))}
      </div>
      <Field label="Fallas, ruidos o anomalías"><textarea placeholder="Describe fallas o condiciones anormales..." value={issues} onChange={e => setIssues(e.target.value)} style={{ minHeight: 90 }} /></Field>
      <div className="flex gap8 mt16">
        <button className="btn btn-a" onClick={submit}><Ico path={IC.check} size={16} /> Guardar Inspección</button>
        {onCancel && <button className="btn btn-g" onClick={onCancel}>Cancelar</button>}
      </div>
    </div>
  );
}

// Outsourced: two sides — CLIENT (income) + PROVIDER (expense)
function OutsourcedForm({ razones, clients, providers, onSave, onCancel }) {
  const [f, setF] = useState({
    date: today(), origin: "", destination: "", cargo: "general", notes: "", razonSocialId: razones[0]?.id || "",
    client: "", clientAmount: "", clientPaymentMethod: "transferencia", clientInvoiceNum: "", clientBillingStatus: "sin_facturar",
    provider: "", providerAmount: "", providerPaymentMethod: "transferencia", providerInvoiceNum: "", dueDate: "",
  });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const submit = () => {
    if (!f.provider || !f.client || !f.origin || !f.destination) { alert("Completa: Proveedor, Cliente, Origen y Destino"); return; }
    onSave({ ...f, id: genId(), clientAmount: parseFloat(f.clientAmount) || 0, providerAmount: parseFloat(f.providerAmount) || 0, paid: false, paidDate: null, createdAt: new Date().toISOString() });
  };
  return (
    <div>
      <div className="g2 mb12">
        <Field label="Fecha *"><input type="date" value={f.date} onChange={set("date")} /></Field>
        <Field label="Razón Social"><select value={f.razonSocialId} onChange={set("razonSocialId")}>{razones.filter(r => r.active).map(r => <option key={r.id} value={r.id}>{r.short}</option>)}</select></Field>
        <Field label="Origen *"><input placeholder="Ciudad de origen" value={f.origin} onChange={set("origin")} /></Field>
        <Field label="Destino *"><input placeholder="Ciudad de destino" value={f.destination} onChange={set("destination")} /></Field>
        <Field label="Tipo de mercancía"><select value={f.cargo} onChange={set("cargo")}>{CARGO.map(c => <option key={c.v} value={c.v}>{c.l}</option>)}</select></Field>
      </div>
      <div className="tercerizado-split mb12">
        <div className="split-box" style={{ borderTop: "2px solid var(--green)" }}>
          <div style={{ fontWeight: 700, color: "var(--green)", marginBottom: 10 }}>💚 Lo que cobramos al cliente</div>
          <div className="fcol gap8">
            <Field label="Cliente *">
              {clients && clients.filter(c => c.active !== false).length > 0 ? (
                <select value={f.client} onChange={set("client")}>
                  <option value="">-- Seleccionar cliente --</option>
                  {clients.filter(c => c.active !== false).map(c => <option key={c.id} value={c.name}>{c.name}{c.rfc ? ` · ${c.rfc}` : ""}</option>)}
                </select>
              ) : (
                <input placeholder="Nombre del cliente" value={f.client} onChange={set("client")} />
              )}
            </Field>
            <Field label="Precio al cliente ($)"><input type="number" placeholder="0.00" value={f.clientAmount} onChange={set("clientAmount")} /></Field>
            <Field label="Forma de pago del cliente">
              <select value={f.clientPaymentMethod} onChange={set("clientPaymentMethod")}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="cheque">Cheque</option></select>
            </Field>
            <Field label="No. de nuestra factura al cliente"><input placeholder="F-2025-001" value={f.clientInvoiceNum} onChange={set("clientInvoiceNum")} /></Field>
          </div>
        </div>
        <div className="split-box" style={{ borderTop: "2px solid var(--red)" }}>
          <div style={{ fontWeight: 700, color: "var(--red)", marginBottom: 10 }}>🔴 Lo que nos cobra el proveedor</div>
          <div className="fcol gap8">
            <Field label="Proveedor / Transportista *">
              {providers && providers.filter(p => p.active !== false).length > 0 ? (
                <select value={f.provider} onChange={set("provider")}>
                  <option value="">-- Seleccionar proveedor --</option>
                  {providers.filter(p => p.active !== false).map(p => <option key={p.id} value={p.name}>{p.name}{p.rfc ? ` · ${p.rfc}` : ""}</option>)}
                </select>
              ) : (
                <input placeholder="Nombre del proveedor (o agrégalo en Configuración)" value={f.provider} onChange={set("provider")} />
              )}
            </Field>
            <Field label="Costo del proveedor ($)"><input type="number" placeholder="0.00" value={f.providerAmount} onChange={set("providerAmount")} /></Field>
            <Field label="Forma de pago al proveedor">
              <select value={f.providerPaymentMethod} onChange={set("providerPaymentMethod")}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="cheque">Cheque</option></select>
            </Field>
            <Field label="No. factura del proveedor"><input placeholder="FAC-2025-001" value={f.providerInvoiceNum} onChange={set("providerInvoiceNum")} /></Field>
            <Field label="Fecha límite de pago al proveedor"><input type="date" value={f.dueDate} onChange={set("dueDate")} /></Field>
          </div>
        </div>
      </div>
      <Field label="Notas"><textarea placeholder="Condiciones, detalles del servicio..." value={f.notes} onChange={set("notes")} /></Field>
      <div className="flex gap8 mt16">
        <button className="btn btn-a" onClick={submit}><Ico path={IC.check} size={16} /> Registrar Tercerizado</button>
        {onCancel && <button className="btn btn-g" onClick={onCancel}>Cancelar</button>}
      </div>
    </div>
  );
}

function ModeBar({ modos, actual, onChange }) {
  const L = { admin: "🛠 Admin", coord: "📅 Coordinador", chofer: "🚛 Chofer" };
  return (
    <div style={{ background: "var(--bg3)", borderBottom: "1px solid var(--border)", padding: "6px 16px", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <span className="tsm txt2">Modo:</span>
      {modos.map(m => <button key={m} className={`pill-tab ${actual === m ? "act" : ""}`} style={{ padding: "3px 12px" }} onClick={() => onChange(m)}>{L[m] || m}</button>)}
    </div>
  );
}

function DriverSelector({ info, onSelect }) {
  const [sel, setSel] = useState("");
  return (
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <div style={{width:"100%",maxWidth:380}}>
        <div style={{textAlign:"center",marginBottom:24}}>
          <div className="logo" style={{fontSize:38,marginBottom:6}}>⬡ TRANSCONTROL</div>
          <div className="txt2 tsm">Sistema Integral de Gestión de Transporte</div>
        </div>
        <div className="card">
          <div className="stitle mb4">Selecciona tu perfil</div>
          <div className="tsm txt2 mb16">Hola <strong>{info.userInfo.nombre}</strong>. Elige tu nombre de la lista para que tus viajes queden registrados correctamente. Solo se pide una vez.</div>
          <Field label="¿Cuál es tu nombre en el sistema?">
            <select value={sel} onChange={e => setSel(e.target.value)}>
              <option value="">-- Selecciona tu nombre --</option>
              {info.availableDrivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <button className="btn btn-a mt16" style={{justifyContent:"center",width:"100%"}}
            onClick={() => { const d = info.availableDrivers.find(x => x.id === sel); if (d) onSelect(d); }}
            disabled={!sel}>
            Continuar →
          </button>
        </div>
      </div>
    </div>
  );
}

function LoginScreen() {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const login = async () => {
    if (!email || !pass) { setErr("Ingresa tu correo y contraseña"); return; }
    setLoading(true); setErr("");
    try { await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), pass); }
    catch { setErr("Correo o contraseña incorrectos"); setLoading(false); }
  };
  return (
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <div style={{width:"100%",maxWidth:380}}>
        <div style={{textAlign:"center",marginBottom:32}}>
          <div className="logo" style={{fontSize:38,marginBottom:6}}>⬡ TRANSCONTROL</div>
          <div className="txt2 tsm">Sistema Integral de Gestión de Transporte</div>
        </div>
        <div className="card">
          <div className="fcol gap8">
            <Field label="Correo electrónico">
              <input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="correo@empresa.com" onKeyDown={e=>e.key==="Enter"&&login()}/>
            </Field>
            <Field label="Contraseña">
              <input type="password" value={pass} onChange={e=>{setPass(e.target.value);setErr("");}} placeholder="••••••••" onKeyDown={e=>e.key==="Enter"&&login()}/>
            </Field>
            {err&&<div style={{color:"var(--red)",fontSize:13}}>{err}</div>}
            <button className="btn btn-a mt8" style={{justifyContent:"center"}} onClick={login} disabled={loading}>
              {loading?"Entrando...":"Iniciar sesión"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DriverStatusPanel({ driver, instant, vehicles, onUpdateInstant, onGPSTripEnd }) {
  const [showSelect, setShowSelect] = useState(false);
  const [selV, setSelV] = useState(vehicles[0]?.id || "");
  const [locating, setLocating] = useState(false);
  const isBusy = (instant.drivers || []).includes(driver.id) && !(instant.freeD || []).includes(driver.id);
  const curVId = (instant.currentVehicle || {})[driver.id];
  const curV = vehicles.find(v => v.id === curVId);
  const startData = (instant.tripStart || {})[driver.id];

  const getLocation = () => new Promise(resolve => {
    if (!navigator.geolocation) { resolve(null); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const { latitude: lat, longitude: lng } = pos.coords;
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&zoom=18&addressdetails=1&accept-language=es`);
          const d = await r.json();
          const a = d.address || {};
          const colonia   = a.suburb || a.neighbourhood || a.quarter || a.residential || "";
          const delegacion = a.city_district || a.borough || a.municipality || a.county || "";
          const ciudad    = a.city || a.town || a.village || a.state_district || "";
          const parts = [colonia, delegacion, ciudad].filter(Boolean);
          const address = parts.length ? parts.join(", ") : `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
          setLocating(false);
          resolve({ lat, lng, address });
        } catch {
          setLocating(false);
          resolve({ lat, lng, address: `${lat.toFixed(4)}, ${lng.toFixed(4)}` });
        }
      },
      () => { setLocating(false); resolve(null); },
      { timeout: 8000, maximumAge: 60000 }
    );
  });

  const startTrip = async () => {
    if (!selV) return;
    setLocating(true);
    const loc = await getLocation();
    onUpdateInstant({
      ...instant,
      vehicles: [...new Set([...(instant.vehicles||[]), selV])],
      drivers: [...new Set([...(instant.drivers||[]), driver.id])],
      freeV: (instant.freeV||[]).filter(id => id !== selV),
      freeD: (instant.freeD||[]).filter(id => id !== driver.id),
      currentVehicle: { ...(instant.currentVehicle||{}), [driver.id]: selV },
      tripStart: { ...(instant.tripStart||{}), [driver.id]: { ...(loc||{}), vehicleId: selV, timestamp: new Date().toISOString() } }
    });
    setShowSelect(false);
  };

  const endTrip = async () => {
    setLocating(true);
    const endLoc = await getLocation();
    onUpdateInstant({
      ...instant,
      vehicles: (instant.vehicles||[]).filter(id => id !== curVId),
      drivers: (instant.drivers||[]).filter(id => id !== driver.id),
      freeD: (instant.freeD||[]).filter(id => id !== driver.id),
      freeV: (instant.freeV||[]).filter(id => id !== curVId),
      currentVehicle: { ...(instant.currentVehicle||{}), [driver.id]: null },
    });
    // Offer GPS trip creation
    if (onGPSTripEnd) onGPSTripEnd({ startData, endLoc, vehicleId: curVId });
  };

  return (
    <div className="card mb16" style={{ borderLeft: `4px solid ${isBusy ? "var(--red)" : "var(--green)"}`, background: isBusy ? "#ef444408" : "#22c55e08" }}>
      <div className="flex aic jb">
        <div>
          <div className="tsm txt2 mb4">Mi estado actual</div>
          <span className={`badge ${isBusy ? "br" : "bg"}`} style={{ fontSize: 14, padding: "6px 12px" }}>
            {isBusy ? "🔴 En viaje" : "🟢 Disponible"}
          </span>
          {isBusy && curV && <div className="tsm txt2 mt6">🚛 {curV.plates} — {curV.model}</div>}
          {isBusy && startData?.address && <div className="tsm txt2">📍 Inicio: {startData.address}</div>}
        </div>
        {locating ? <div className="tsm txt2">📍 Obteniendo ubicación...</div>
          : !isBusy
            ? <button className="btn btn-r" style={{ padding: "10px 16px", fontWeight: 700 }} onClick={() => setShowSelect(!showSelect)}>🚛 Iniciar viaje</button>
            : <button className="btn btn-gr" style={{ padding: "10px 16px", fontWeight: 700 }} onClick={endTrip}>✅ Finalizar viaje</button>
        }
      </div>
      {showSelect && !isBusy && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
          <div className="tsm txt2 mb8">📍 Se registrará tu ubicación actual como punto de inicio.</div>
          <div className="flex gap8 aic">
            <div style={{ flex: 1 }}>
              <div className="tsm txt2 mb4">Selecciona la unidad:</div>
              <select value={selV} onChange={e => setSelV(e.target.value)} style={{ width: "100%" }}>
                {vehicles.map(v => <option key={v.id} value={v.id}>{v.plates} — {v.model}</option>)}
              </select>
            </div>
            <div className="flex gap4 aic" style={{ marginTop: 20 }}>
              <button className="btn btn-r" onClick={startTrip}>Confirmar</button>
              <button className="btn btn-g" onClick={() => setShowSelect(false)}>✕</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ChoferHome({ checadas, gpsPos, onChecar, driver, trips, inspections, instructions, availableRelays, vehicles, instant, statusRequests, onNav, onAck, onRelay, onUpdateInstant, onUpdStatusRequest, onGPSTripEnd, onCloseTrip }) {
  const td = today(); const mk = nowMon();
  const my = trips.filter(t => participa(t, driver.id));
  // Servicios que este chofer lleva AHORA (iniciados por WhatsApp, sin cerrar)
  const enRuta = trips.filter(t => t.tripStatus === "en_ruta" && conductorActual(t) === driver.id);
  const pending = instructions.filter(i => i.driverId === driver.id && !i.ack);
  const lastIns = [...inspections.filter(i => i.driverId === driver.id)].sort(porFechaDesc)[0];

  // ── Checador: entrada/salida con ubicación del teléfono. El bot la verifica
  // contra el GPS de las unidades (debe estar a <250 m de una) en minutos.
  const [checando, setChecando] = useState(false);
  // Verificacion EN EL MOMENTO: la app compara la ubicacion del telefono contra
  // la posicion de las unidades (el bot la publica en tr:gps_pos). Si no hay
  // unidad cerca NO se bloquea la checada: se pide el motivo.
  const [pidiendoMotivo, setPidiendoMotivo] = useState(null);
  const [motivoTxt, setMotivoTxt] = useState("");
  const RADIO_OK = 250;
  const MOTIVOS = ["Voy a recoger la unidad", "Estoy esperando la unidad",
                   "Dia de oficina / taller", "La unidad la trae otro chofer",
                   "Estoy en ruta con otra unidad"];
  const metros = (lat1, lon1, lat2, lon2) => {
    if (!lat1 || !lat2) return Infinity;
    const la1 = lat1 / 1e6, lo1 = lon1 / 1e6, la2 = lat2 / 1e6, lo2 = lon2 / 1e6;
    const dx = (lo2 - lo1) * 111320 * Math.cos((la1 + la2) / 2 * Math.PI / 180);
    const dy = (la2 - la1) * 110540;
    return Math.sqrt(dx * dx + dy * dy);
  };
  const unidadMasCerca = (lat, lon) => {
    let mejor = null, dm = Infinity;
    for (const u of (gpsPos?.v || [])) {
      const d = metros(lat, lon, u.lat, u.lon);
      if (d < dm) { mejor = u; dm = d; }
    }
    return mejor ? { unidad: mejor.unidad, dist: Math.round(dm), lugar: mejor.lugar } : null;
  };
  const misChecadas = (checadas || []).filter(c => c.driverId === driver.id && c.fecha === td)
    .sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
  const ultEntrada = [...misChecadas].reverse().find(c => c.tipo === "entrada");
  const ultSalida = [...misChecadas].reverse().find(c => c.tipo === "salida");
  const turnoAbierto = ultEntrada && (!ultSalida || String(ultSalida.hora) < String(ultEntrada.hora));
  const guardarChecada = (base, cerca, motivo) => {
    onChecar({
      ...base,
      unidad: cerca && cerca.dist <= RADIO_OK ? cerca.unidad : "",
      distancia_m: cerca ? cerca.dist : null,
      unidad_cercana: cerca ? cerca.unidad : "",
      motivo: motivo || "",
      estado: "pendiente",
    });
    setPidiendoMotivo(null);
    setMotivoTxt("");
  };
  const checar = (tipo) => {
    if (checando) return;
    if (!navigator.geolocation) { alert("Este teléfono no da ubicación; avisa a Alan."); return; }
    setChecando(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        const ahora = new Date();
        const hora = `${td} ${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`;
        const lat = Math.round(pos.coords.latitude * 1e6);
        const lon = Math.round(pos.coords.longitude * 1e6);
        const base = {
          id: genId(), driverId: driver.id, driverName: driver.name,
          tipo, fecha: td, hora, lat, lon,
          precision_m: Math.round(pos.coords.accuracy || 0),
          createdAt: ahora.toISOString(),
        };
        const cerca = unidadMasCerca(lat, lon);
        setChecando(false);
        if (cerca && cerca.dist <= RADIO_OK) {
          guardarChecada(base, cerca, "");           // junto a la unidad: directo
        } else {
          setPidiendoMotivo({ base, cerca });        // sin unidad: pedir motivo
        }
      },
      err => { alert("No pude obtener tu ubicación (" + err.message + "). Activa el GPS del teléfono e intenta de nuevo."); setChecando(false); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  };
  const badgeChecada = c => c.estado === "justificada"
    ? <span className="badge ba" style={{ fontSize: 10 }}>justificada</span>
    : c.estado === "verificada"
    ? <span className="badge bg" style={{ fontSize: 10 }}>✓ {c.unidad ? `con ${String(c.unidad).split(" ").pop()}` : "verificada"}</span>
    : c.estado === "sin_unidad" ? <span className="badge br" style={{ fontSize: 10 }}>⚠ sin unidad cerca</span>
    : c.estado === "sin_ubicacion" ? <span className="badge br" style={{ fontSize: 10 }}>⚠ sin ubicación</span>
    : <span className="badge ba" style={{ fontSize: 10 }}>verificando…</span>;

  return (
    <div className="page">
      <div className="card mb16">
        <div className="flex aic jb mb8">
          <div style={{ fontWeight: 800 }}>⏱️ Checador</div>
          {turnoAbierto && ultEntrada && <span className="tsm txt2">entrada {String(ultEntrada.hora).slice(11)}</span>}
        </div>
        {!turnoAbierto ? (
          <button className="btn btn-a" style={{ width: "100%", padding: 14, fontSize: 16 }} disabled={checando} onClick={() => checar("entrada")}>
            {checando ? "Obteniendo ubicación…" : "✅ CHECAR ENTRADA"}
          </button>
        ) : (
          <button className="btn" style={{ width: "100%", padding: 14, fontSize: 16, background: "var(--amber)", color: "#000", fontWeight: 700 }} disabled={checando} onClick={() => checar("salida")}>
            {checando ? "Obteniendo ubicación…" : "🏁 CHECAR SALIDA"}
          </button>
        )}
        {pidiendoMotivo && (
          <div className="card mt8" style={{ background: "#f59e0b11", border: "1px solid var(--amber)" }}>
            <div style={{ fontWeight: 800, marginBottom: 4 }}>⚠️ No hay ninguna unidad cerca de ti</div>
            <div className="tsm txt2 mb8">
              {pidiendoMotivo.cerca
                ? `La más cercana (${pidiendoMotivo.cerca.unidad}) está a ${pidiendoMotivo.cerca.dist >= 1000 ? (pidiendoMotivo.cerca.dist / 1000).toFixed(1) + " km" : pidiendoMotivo.cerca.dist + " m"}.`
                : "El sistema no tiene la posición de las unidades en este momento."}
              {" "}Sí puedes checar — solo dinos por qué, para que quede claro.
            </div>
            <div className="fcol gap4 mb8">
              {MOTIVOS.map(m => (
                <button key={m} type="button" className="btn btn-g btn-sm"
                  style={{ justifyContent: "flex-start", textAlign: "left" }}
                  onClick={() => guardarChecada(pidiendoMotivo.base, pidiendoMotivo.cerca, m)}>
                  {m}
                </button>
              ))}
            </div>
            <Field label="Otro motivo">
              <input placeholder="Escribe por qué estás checando sin unidad" value={motivoTxt}
                onChange={e => setMotivoTxt(e.target.value)} />
            </Field>
            <div className="flex gap8 mt8">
              <button className="btn btn-a" style={{ flex: 1, justifyContent: "center" }}
                disabled={!motivoTxt.trim()}
                onClick={() => guardarChecada(pidiendoMotivo.base, pidiendoMotivo.cerca, motivoTxt.trim())}>
                Checar con este motivo
              </button>
              <button className="btn btn-g" onClick={() => { setPidiendoMotivo(null); setMotivoTxt(""); }}>
                Cancelar
              </button>
            </div>
          </div>
        )}
        {misChecadas.length > 0 && (
          <div className="fcol gap4 mt8">
            {misChecadas.map(c => (
              <div key={c.id} className="fcol gap2">
                <div className="flex aic jb tsm">
                  <span>{c.tipo === "entrada" ? "✅ Entrada" : "🏁 Salida"} · {String(c.hora).slice(11)}</span>
                  {badgeChecada(c)}
                </div>
                {c.motivo && <div className="tsm txt2" style={{ paddingLeft: 4 }}>↳ {c.motivo}</div>}
              </div>
            ))}
          </div>
        )}
        <div className="tsm txt2 mt8">Checa junto a tu unidad: se confirma con el GPS de la camioneta.</div>
      </div>
      {pending.length > 0 && (
        <div className="mb16">
          <div className="stitle" style={{ color: "var(--amber)" }}>📋 Instrucciones pendientes ({pending.length})</div>
          {pending.map(ins => (
            <div key={ins.id} className="instr-card mb8">
              <div className="flex aic jb mb8">
                <span style={{ fontWeight: 700, color: "var(--amber)" }}>{fmtDate(ins.date)}{ins.startTime ? ` · ${ins.startTime}` : ""}</span>
                <button className="btn btn-a btn-sm" onClick={() => onAck(ins.id)}>✓ Enterado</button>
              </div>
              {(ins.pickup || ins.destination) && <div style={{ fontWeight: 700, marginBottom: 6 }}>{ins.pickup || "?"} → {ins.destination || "?"}</div>}
              {ins.text && <div className="tsm mb4" style={{ whiteSpace: "pre-line" }}>{ins.text}</div>}
              {ins.vehiclePlate && <div className="tsm txt2 mb4">🚛 Unidad: {ins.vehiclePlate}</div>}
              {ins.client && <div className="tsm txt2 mb4">👤 Cliente: {ins.client}</div>}
              {ins.cargo && <div className="tsm txt2 mb4">📦 {CARGO.find(c => c.v === ins.cargo)?.l}</div>}
              {ins.notes && <div className="tsm mt8">{ins.notes}</div>}
            </div>
          ))}
        </div>
      )}
      <div className="mb16">
        <div style={{ fontFamily: "'Barlow Condensed'", fontSize: 26, fontWeight: 800 }}>¡Hola, {driver.name.split(" ")[0]}! 👋</div>
        <div className="txt2 tsm">{new Date().toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })}</div>
      </div>
      <div className="g3 mb16">
        <div className="card kpi"><div className="kv">{my.filter(t => t.date === td).length}</div><div className="kl">Hoy</div></div>
        <div className="card kpi"><div className="kv">{my.filter(t => (t.date || "").startsWith(mk)).length}</div><div className="kl">Este mes</div></div>
        <div className="card kpi"><div className="kv">{my.length}</div><div className="kl">Total</div></div>
      </div>
      {/* Pending status requests from coordinator */}
      {(statusRequests||[]).filter(r => r.driverId === driver.id && r.status === "pending").map(req => (
        <div key={req.id} className="card mb12" style={{ borderLeft: "4px solid var(--amber)", background: "#f59e0b0a" }}>
          <div className="flex gap8 mb8">
            <span style={{ fontSize: 24 }}>📩</span>
            <div>
              <div style={{ fontWeight: 700 }}>Solicitud del coordinador</div>
              <div className="tsm txt2">{req.message}</div>
            </div>
          </div>
          <div className="flex gap8">
            <button className="btn btn-gr" style={{ flex: 1, justifyContent: "center" }}
              onClick={() => onUpdStatusRequest(req.id, { status: "confirmed", respondedAt: new Date().toISOString() })}>
              ✅ Confirmar
            </button>
            <button className="btn btn-g" style={{ flex: 1, justifyContent: "center", color: "var(--red)", borderColor: "var(--red)" }}
              onClick={() => onUpdStatusRequest(req.id, { status: "rejected", respondedAt: new Date().toISOString() })}>
              ❌ No, sigo ocupado
            </button>
          </div>
        </div>
      ))}
      {enRuta.length > 0 && (
        <div className="mb16">
          <div className="stitle" style={{ color: "var(--blue)" }}>🚚 Tus servicios en ruta ({enRuta.length})</div>
          {enRuta.map(t => {
            const v = vehicles.find(x => x.id === unidadActual(t));
            return (
              <div key={t.id} className="card mb8" style={{ borderLeft: "3px solid var(--blue)" }}>
                <div className="flex aic jb mb4 wrap gap4">
                  <div style={{ fontWeight: 700 }}>{t.origin || "?"} → {t.destination || "?"}</div>
                  <span className="tsm txt2">{fmtDate(t.date)}{t.departTime ? ` · salió ${t.departTime}` : ""}</span>
                </div>
                <div className="tsm txt2 mb8">
                  {t.client && <span>🤝 {t.client} · </span>}{v && <span>🚛 {v.plates}</span>}
                  {t.canal === "whatsapp" && <span> · 💬 iniciado por WhatsApp</span>}
                </div>
                {onCloseTrip && <button className="btn btn-gr btn-sm" style={{ width: "100%", justifyContent: "center" }} onClick={() => onCloseTrip(t)}>✅ Ya lo entregué — cerrar</button>}
                <div className="tsm txt2 mt4">Si quedó a medias o en patio, avísalo en Registrar → Pausar servicio.</div>
              </div>
            );
          })}
        </div>
      )}
      {/* Driver status panel */}
      {instant && onUpdateInstant && (
        <DriverStatusPanel driver={driver} instant={instant} vehicles={vehicles} onUpdateInstant={onUpdateInstant} onGPSTripEnd={onGPSTripEnd} />
      )}
      {/* Mercancia esperando en el patio: la ve CUALQUIER chofer, porque la
          entrega no siempre la hace el que la retiro. */}
      {retirosAbiertos(trips).length > 0 && (
        <div className="card mb12" style={{ borderLeft: "3px solid var(--amber)" }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>📦 Mercancía en el patio ({retirosAbiertos(trips).length})</div>
          {retirosAbiertos(trips).map(r => {
            const ent = entregasDe(trips, r.id);
            const d = diasDesde(r.date);
            return (
              <div key={r.id} className="card mb8" style={{ background: "var(--bg3)", padding: 10 }}>
                <div className="flex aic jb mb4">
                  <div style={{ fontWeight: 700 }}>{r.client || "sin cliente"}</div>
                  {d > 0 && <span className={`badge ${d > 2 ? "br" : "ba"}`} style={{ fontSize: 10 }}>{d} día{d > 1 ? "s" : ""}</span>}
                </div>
                <div className="tsm txt2">Se retiró de {r.origin || "?"} el {fmtDate(r.date)}</div>
                <div className="tsm txt2">Está en {r.retiro.patio}{r.retiro.partidas ? ` · ${r.retiro.partidas} partidas` : ""}</div>
                {ent.length > 0 && <div className="tsm" style={{ color: "var(--green)" }}>Ya salieron {ent.length}: {ent.map(x => x.destination).join(", ")}</div>}
              </div>
            );
          })}
          <div className="tsm txt2">Cuando entregues una, captúrala como viaje normal y escógela en "¿esta entrega sale del patio?".</div>
        </div>
      )}
      {/* A medias: primero LOS TUYOS (los que tú dejaste sin cerrar) y aparte
          los de otros. Cada tarjeta dice DÓNDE quedó y desde cuándo. */}
      {availableRelays && availableRelays.length > 0 && (() => {
        const dias = f => { try { return Math.floor((new Date(today()) - new Date(f)) / 86400000); } catch { return 0; } };
        const ultimoLugar = t => {
          const legs = t.legs || [];
          const ult = [...legs].reverse().find(l => l.leftAt);
          return ult?.leftAt || t.leftAt || "";
        };
        const quienDejo = t => {
          const legs = t.legs || [];
          return legs.length ? (legs[legs.length - 1].driverName || "otro chofer") : (t.driverName || "el chofer inicial");
        };
        const tarjeta = (t, isOwn) => {
          const v = vehicles.find(x => x.id === unidadActual(t));
          const d = dias(t.date);
          const lugar = ultimoLugar(t);
          return (
            <div key={t.id} className="card mb8" style={{ borderLeft: `3px solid ${isOwn ? "var(--green)" : "var(--amber)"}` }}>
              <div className="flex aic jb mb6">
                <div style={{ fontWeight: 700 }}>{t.origin} → {t.destination}</div>
                {d > 0 && <span className={`badge ${d > 2 ? "br" : "ba"}`} style={{ fontSize: 10 }}>{d} día{d > 1 ? "s" : ""}</span>}
              </div>
              <div className="tsm txt2 mb6">
                {t.client && <span>🤝 {t.client} · </span>}
                {v && <span>🚛 {v.plates}</span>}
              </div>
              <div className="card" style={{ background: "var(--bg3)", padding: 8, marginBottom: 8 }}>
                <div className="tsm"><strong>📍 Quedó en:</strong> {lugar || <span className="txt2">no lo anotaron — pregunta a {quienDejo(t)}</span>}</div>
                {!isOwn && <div className="tsm txt2 mt2">Lo dejó {quienDejo(t)}</div>}
                {(t.legs || []).length > 0 && <div className="tsm txt2 mt2">{t.legs.length} tramo(s) antes del tuyo</div>}
              </div>
              <button className="btn btn-a btn-sm" style={{ width: "100%", justifyContent: "center" }} onClick={() => onRelay(t)}>
                {isOwn ? "✅ Retomar y cerrar mi viaje" : "🔄 Yo lo continúo"}
              </button>
            </div>
          );
        };
        const mios = availableRelays.filter(t => conductorActual(t) === driver?.id);
        const otros = availableRelays.filter(t => conductorActual(t) !== driver?.id);
        return (
          <>
            {mios.length > 0 && (
              <div className="mb16">
                <div className="stitle" style={{ color: "var(--green)" }}>✋ Tus viajes a medias ({mios.length})</div>
                <div className="tsm txt2 mb8">Tú los dejaste sin cerrar. Ciérralos cuando los termines.</div>
                {mios.map(t => tarjeta(t, true))}
              </div>
            )}
            {otros.length > 0 && (
              <div className="mb16">
                <div className="stitle" style={{ color: "var(--amber)" }}>🔄 Viajes que puedes continuar ({otros.length})</div>
                <div className="tsm txt2 mb8">Otro chofer los dejó a medias. Toma el que vayas a seguir.</div>
                {otros.map(t => tarjeta(t, false))}
              </div>
            )}
          </>
        );
      })()}
      <div className="stitle">Acciones rápidas</div>
      <div className="g2 mb16">
        <div className="card card-click" style={{ borderColor: "#f59e0b44" }} onClick={() => onNav("chat")}>
          <div style={{ color: "var(--amber)", marginBottom: 6 }}><Ico path={IC.plus} size={28} /></div>
          <div style={{ fontWeight: 700 }}>Registrar viaje</div><div className="txt2 tsm">Iniciar, terminar o mandar evidencia</div>
        </div>
        <div className="card card-click" style={{ borderColor: "#22c55e44" }} onClick={() => onNav("inspeccion")}>
          <div style={{ color: "var(--green)", marginBottom: 6 }}><Ico path={IC.wrench} size={28} /></div>
          <div style={{ fontWeight: 700 }}>Inspección</div><div className="txt2 tsm">Revisión de unidad</div>
        </div>
      </div>
      {lastIns && (
        <>
          <div className="stitle">Última Inspección</div>
          <div className="card">
            <div className="flex aic jb mb8">
              <span className="tsm txt2">{fmtDate(lastIns.date)}</span>
              <span className={`badge ${lastIns.issues && !lastIns.resolved ? "ba" : "bg"}`}>{lastIns.issues && !lastIns.resolved ? "Con observaciones" : "Sin novedades"}</span>
            </div>
            <div className="prog mb4"><div className="progf" style={{ width: `${(lastIns.passedCount / lastIns.totalCount) * 100}%` }} /></div>
            <div className="tsm txt2">{lastIns.passedCount}/{lastIns.totalCount} puntos verificados</div>
          </div>
        </>
      )}
    </div>
  );
}

function ChoferMisViajes({ driver, trips, vehicles }) {
  const [expanded, setExpanded] = useState({});
  const toggle = id => setExpanded(p => ({ ...p, [id]: !p[id] }));
  const my = [...trips.filter(t =>
    t.driverId === driver.id || (t.legs || []).some(l => l.driverId === driver.id)
  )].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (!my.length) return <div className="page"><Empty title="Sin viajes registrados" sub="Tus viajes aparecerán aquí" /></div>;
  return (
    <div className="page">
      <div className="stitle">Mis Viajes ({my.length})</div>
      <div className="fcol gap8">
        {my.map(t => {
          const v = vehicles.find(x => x.id === t.vehicleId);
          const te = (t.tripExpenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0);
          const legs = t.legs || [];
          const isRelay = t.driverId !== driver.id;
          const isExp = expanded[t.id];
          return (
            <div key={t.id} className="card">
              {/* Header row — always visible */}
              <div className="flex aic jb mb6" onClick={() => toggle(t.id)} style={{ cursor: "pointer" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700 }}>{t.origin} → {t.destination}</div>
                  <div className="tsm txt2">{fmtDate(t.date)}{t.client ? ` · 🤝 ${t.client}` : ""}</div>
                </div>
                <div className="flex gap6 aic">
                  {isRelay && <span className="badge ba">🔄 Relevo</span>}
                  <TripStatusBadge t={t} />
                  {patioAbierto(t) && <span className="badge ba">📦 En patio</span>}
                  <CargoBadge v={t.cargo} />
                  <span style={{ color: "var(--txt2)", fontSize: 13 }}>{isExp ? "▲" : "▼"}</span>
                </div>
              </div>

              {/* Collapsed summary */}
              {!isExp && (
                <div className="flex gap8 wrap tsm txt2">
                  {v && <span>🚛 {v.plates}</span>}
                  {t.departTime && <span>🕐 {t.departTime}{t.arriveTime ? `–${t.arriveTime}` : ""}</span>}
                  {te > 0 && <span style={{ color: "var(--amber)" }}>💸 {fmt$(te)}</span>}
                </div>
              )}

              {/* Expanded panel */}
              {isExp && (
                <div style={{ paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                  {/* Legs */}
                  {legs.length > 0 && (
                    <div className="fcol gap3 mb10">
                      <div className="tsm txt2" style={{ fontWeight: 700 }}>Tramos:</div>
                      <div className="flex aic gap6 tsm">
                        <span>🧑‍✈️</span>
                        <span style={{ fontWeight: t.driverId === driver.id ? 700 : 400 }}>
                          {t.driverId === driver.id ? "Tú (inicio)" : "Chofer inicial"}{t.departTime ? ` · ${t.departTime}` : ""}{t.arriveTime ? `–${t.arriveTime}` : ""}
                        </span>
                        {v && <span className="txt2">· 🚛 {v.plates}</span>}
                      </div>
                      {legs.map(leg => {
                        const lv = vehicles.find(x => x.id === leg.vehicleId);
                        const isMe = leg.driverId === driver.id;
                        return (
                          <div key={leg.id} className="flex aic gap6 tsm">
                            <span>🔄</span>
                            <span style={{ fontWeight: isMe ? 700 : 400 }}>
                              {isMe ? "Tú (relevo)" : leg.driverName || "Otro chofer"}{leg.startTime ? ` · ${leg.startTime}` : ""}
                            </span>
                            {lv && <span className="txt2">· 🚛 {lv.plates}</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Vehicle and basic info */}
                  <div className="g2 mb10 tsm txt2">
                    {v && <span>🚛 {v.plates} — {v.model}</span>}
                    {t.departTime && <span>🕐 {t.departTime}{t.arriveTime ? ` → ${t.arriveTime}` : ""}</span>}
                    {t.docNum && <span>📄 {t.docNum}</span>}
                    {te > 0 && <span style={{ color: "var(--amber)" }}>💸 Gastos: {fmt$(te)}</span>}
                  </div>

                  {/* 📷 Photos */}
                  <div style={{ background: "var(--bg3)", borderRadius: 6, padding: "10px 12px", marginBottom: 8 }}>
                    <div className="tsm" style={{ fontWeight: 700, marginBottom: 8 }}>📷 Fotos del viaje</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 8 }}>
                      <div>
                        <div className="tsm txt2 mb4">Comprobante entrega</div>
                        <PhotoBtn label="Ver/subir" photoKey={[t.id, "delivery"]} compact />
                      </div>
                      <div>
                        <div className="tsm txt2 mb4">Patio regulador</div>
                        <PhotoBtn label="Ver/subir" photoKey={[t.id, "patio"]} compact />
                      </div>
                      <div>
                        <div className="tsm txt2 mb4">Carta porte</div>
                        <PhotoBtn label="Ver/subir" photoKey={[t.id, "cartaporte"]} compact />
                      </div>
                    </div>
                  </div>

                  {t.notes && <div className="tsm mt4" style={{ color: "var(--amber)", background: "#f59e0b11", padding: "6px 8px", borderRadius: 6 }}>⚠ {t.notes}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChoferMisInspecciones({ driver, inspections, vehicles }) {
  const mine = [...inspections.filter(i => i.driverId === driver.id)].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (!mine.length) return <div className="page"><Empty title="Sin inspecciones" sub="Aparecerán aquí" /></div>;
  return (
    <div className="page">
      <div className="stitle">Mis Inspecciones ({mine.length})</div>
      <div className="fcol gap8">
        {mine.map(ins => {
          const v = vehicles.find(x => x.id === ins.vehicleId);
          const pct = Math.round((ins.passedCount / ins.totalCount) * 100);
          const pc = pct === 100 ? "var(--green)" : pct >= 75 ? "var(--amber)" : "var(--red)";
          return (
            <div key={ins.id} className="card">
              <div className="flex aic jb mb8">
                <span className="tsm txt2">{fmtDate(ins.date)}</span>
                <div className="flex gap4 aic"><span className={`badge ${pct === 100 ? "bg" : pct >= 75 ? "ba" : "br"}`}>{pct}%</span>{ins.resolved && <span className="badge bg">✓ Resuelto</span>}</div>
              </div>
              {v && <div style={{ fontWeight: 700, marginBottom: 6 }}>{v.plates} — {v.model}</div>}
              <div className="prog mb8"><div className="progf" style={{ width: `${pct}%`, background: pc }} /></div>
              <div className="tsm txt2">{ins.passedCount}/{ins.totalCount} puntos OK</div>
              {ins.issues && <div className="tsm mt8" style={{ color: ins.resolved ? "var(--txt2)" : "var(--red)", background: ins.resolved ? "var(--bg3)" : "#ef444411", padding: "6px 8px", borderRadius: 6 }}>{ins.resolved ? "✓ Resuelto: " : "🔧 "}{ins.issues}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TripContinueForm({ trip, vehicles, currentDriver, onSave, onCancel }) {
  const av = vehicles.filter(v => v.active);
  const isOwn = conductorActual(trip) === currentDriver?.id;
  const [f, setF] = useState({
    vehicleId: av[0]?.id || "",
    date: today(),
    startTime: "",
    notes: "",
    endKm: "",
    markComplete: true,
    leftAt: "",
  });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const legs = trip.legs || [];
  const ultLeftAt = [...legs].reverse().find(l => l.leftAt)?.leftAt || trip.leftAt || "";
  const quienDejo = legs.length ? (legs[legs.length - 1].driverName || "otro chofer") : (trip.driverName || "el chofer inicial");
  return (
    <div className="card">
      <div className="stitle mb8">{isOwn ? "✅ Retomar mi viaje" : "🔄 Continuar viaje"}</div>
      <div className="card mb12" style={{ background: "var(--bg3)" }}>
        <div className="tsm txt2 mb2">{isOwn ? "Tu viaje incompleto:" : "Viaje original:"}</div>
        <div style={{ fontWeight: 700 }}>{trip.origin} → {trip.destination}</div>
        <div className="tsm txt2">{fmtDate(trip.date)} · {trip.client}</div>
        <div className="mt8" style={{ padding: 8, borderRadius: 6, background: ultLeftAt ? "#22c55e11" : "#ef444411", border: "1px solid " + (ultLeftAt ? "#22c55e44" : "#ef444444") }}>
          <div className="tsm"><strong>📍 Dónde quedó:</strong> {ultLeftAt || `no lo anotaron — pregúntale a ${quienDejo}`}</div>
        </div>
        {/* Quién ha hecho qué: para no repetir tramos ni perderse */}
        <div className="fcol gap2 mt8">
          <div className="tsm txt2" style={{ fontWeight: 700 }}>Lo que lleva el viaje:</div>
          <div className="tsm">1. {trip.driverName || "Chofer inicial"}{trip.departTime ? ` · ${trip.departTime}` : ""} — inició</div>
          {legs.map((l, i) => (
            <div key={l.id} className="tsm">{i + 2}. {l.driverName || "Otro chofer"}{l.startTime ? ` · ${l.startTime}` : ""} — {fmtDate(l.date)}{l.leftAt ? ` · dejó en ${l.leftAt}` : ""}</div>
          ))}
          <div className="tsm" style={{ color: "var(--amber)" }}>{legs.length + 2}. Tú — ahora</div>
        </div>
      </div>
      <div className="g2 mb8">
        <Field label="Mi unidad *"><select value={f.vehicleId} onChange={set("vehicleId")}>{av.map(v => <option key={v.id} value={v.id}>{v.plates} — {v.model}</option>)}</select></Field>
        <Field label="Fecha de mi tramo"><input type="date" value={f.date} onChange={set("date")} /></Field>
      </div>
      <Field label="Hora de inicio (opcional)"><input type="time" value={f.startTime} onChange={set("startTime")} /></Field>
      <Field label="Odómetro al entregar (km)"><input type="number" placeholder="Ej: 128450" value={f.endKm} onChange={set("endKm")} /></Field>
      <Field label="Notas del tramo"><textarea placeholder="Punto de entrega, incidencias..." value={f.notes} onChange={set("notes")} rows={2} /></Field>
      {/* Misma pregunta que al registrar: dos botones, sin casillas ambiguas */}
      <div className="card mb12" style={{ background: "var(--bg3)" }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>¿Con tu tramo ya quedó entregado?</div>
        <div className="g2 gap8">
          <button type="button" className="btn" style={{ justifyContent: "center", padding: 12, fontWeight: 700,
            background: f.markComplete ? "var(--green)" : "var(--bg2)", color: f.markComplete ? "#fff" : "var(--txt)",
            border: "1px solid " + (f.markComplete ? "var(--green)" : "var(--border)") }}
            onClick={() => setF(p => ({ ...p, markComplete: true }))}>
            ✅ Sí, ya se entregó
          </button>
          <button type="button" className="btn" style={{ justifyContent: "center", padding: 12, fontWeight: 700,
            background: !f.markComplete ? "var(--amber)" : "var(--bg2)", color: !f.markComplete ? "#000" : "var(--txt)",
            border: "1px solid " + (!f.markComplete ? "var(--amber)" : "var(--border)") }}
            onClick={() => setF(p => ({ ...p, markComplete: false }))}>
            🔄 No, sigue a medias
          </button>
        </div>
        {!f.markComplete && (
          <div className="mt8">
            <Field label="¿Dónde lo estás dejando tú? *">
              <input placeholder="Ej: patio de Tizayuca / bodega del cliente" value={f.leftAt} onChange={set("leftAt")} />
            </Field>
            <div className="tsm txt2">Sin esto, el siguiente chofer no sabe de dónde seguir.</div>
          </div>
        )}
      </div>
      <div className="flex gap8">
        <button className="btn btn-a" style={{ flex: 1, justifyContent: "center" }}
          onClick={() => {
            if (!f.vehicleId) return;
            if (!f.markComplete && !f.leftAt.trim()) { alert("Dinos dónde estás dejando la carga o la unidad."); return; }
            const leg = { id: genId(), driverId: currentDriver.id, driverName: currentDriver.name, vehicleId: f.vehicleId, date: f.date, startTime: f.startTime, endKm: f.endKm, notes: f.notes, leftAt: f.markComplete ? "" : f.leftAt.trim() };
            onSave(trip.id, cur => ({ legs: [...(cur.legs || []), leg], tripStatus: f.markComplete ? "completado" : "en_curso" }));
          }}>
          {f.markComplete ? "✅ Guardar y cerrar el viaje" : "🔄 Guardar mi tramo"}
        </button>
        <button className="btn btn-g" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}

function ChoferApp({ checadas, gpsPos, onChecar, driver, trips, inspections, vehicles, drivers, razones, clients, instructions, instant, statusRequests, onAdd, onUpdate, onAddIns, onAck, onUpdateInstant, onUpdStatusRequest, onLogout, conAvisos }) {
  const [view, setView] = useState("chat");   // lo primero que ve el chofer es dónde dar de alta su viaje
  const token = () => auth.currentUser?.getIdToken() ?? Promise.resolve("");
  const [toast, setToast] = useState("");
  const [relayTrip, setRelayTrip] = useState(null);
  const [gpsTrip, setGpsTrip] = useState(null); // Pre-filled GPS trip data
  const avisos = useAvisos(token, true, conAvisos);
  useEffect(() => {   // tocar un aviso lleva a donde se contesta
    const oir = e => { if (e.data?.tipo === "ir") { irPendiente(); setView("chat"); } };
    const leer = async () => { if (document.visibilityState === "visible" && (await irPendiente())) setView("chat"); };
    leer();
    navigator.serviceWorker?.addEventListener("message", oir);
    document.addEventListener("visibilitychange", leer);
    return () => { navigator.serviceWorker?.removeEventListener("message", oir); document.removeEventListener("visibilitychange", leer); };
  }, []);
  const salir = async () => { if (conAvisos) await avisos.alSalir(); onLogout(); };
  const showToast = msg => { setToast(msg); setTimeout(() => setToast(""), 3000); };
  const av = vehicles.filter(v => v.active);
  const pending = instructions.filter(i => i.driverId === driver.id && !i.ack).length;
  // Viajes a medias: TODOS los "en_curso". Si el último tramo es de este chofer
  // (él lo dejó a medias) sale como "tuyo"; si es de otro, como "puedes continuar".
  // Antes se excluían los viajes donde el chofer ya tenía un tramo, y su propio
  // viaje a medias desaparecía de su pantalla.
  // OJO: solo "en_curso" (relevo de chofer). Un retiro ("en_patio") NO se
  // continua con un tramo: se cierra con una o varias entregas aparte.
  const availableRelays = trips.filter(t => t.tripStatus === "en_curso");
  // Cerrar desde la app un servicio que el chofer inició por WhatsApp
  const cerrarServicio = async t => {
    if (!confirm(`¿Ya entregaste?\n${t.client || ""} · ${t.origin || "?"} → ${t.destination || "?"}\n\nSe marcará como ENTREGADO.`)) return false;
    const ok = await onUpdate(t.id, cur => {
      if (cur.tripStatus !== "en_ruta") throw new Error("Ese servicio ya no está en ruta (ya lo cerraron).");
      return { tripStatus: "completado", arriveTime: cur.arriveTime || hhmm() };
    });
    if (ok) showToast("Servicio cerrado");
    return ok;
  };
  const navTabs = [
    { id: "chat", icon: IC.plus, lbl: "Registrar" }, { id: "home", icon: IC.home, lbl: "Inicio" },
    { id: "inspeccion", icon: IC.wrench, lbl: "Inspección" }, { id: "viajes", icon: IC.list, lbl: "Mis Viajes" },
    { id: "mis-ins", icon: IC.eye, lbl: "Mis Insp." },
  ];
  return (
    <div>
      <div className="hdr">
        <div className="logo">⬡ TRANSCONTROL</div>
        <div className="flex aic gap8">
          {pending > 0 && <span className="badge ba">📋 {pending}</span>}
          {availableRelays.length > 0 && <span className="badge br">🔄 {availableRelays.length}</span>}
          <span className="tsm txt2">{driver.name}</span>
          <button className="btn btn-g btn-sm" aria-label="Salir" onClick={salir}><Ico path={IC.logout} size={14} /></button>
        </div>
      </div>
      {toast && <div className="toast">✓ {toast}</div>}
      {view === "chat" && conAvisos && <AvisosChofer avisos={avisos} />}
      {view === "chat" && <ChatChofer token={token} onFormulario={() => setView("nuevo")} />}
      {view === "home" && <ChoferHome checadas={checadas} gpsPos={gpsPos} onChecar={onChecar} driver={driver} trips={trips} inspections={inspections} instructions={instructions}
        availableRelays={availableRelays} vehicles={vehicles} instant={instant} statusRequests={statusRequests} onCloseTrip={cerrarServicio}
        onNav={setView} onAck={onAck} onRelay={t => { setRelayTrip(t); setView("relay"); }}
        onUpdateInstant={onUpdateInstant} onUpdStatusRequest={onUpdStatusRequest}
        onGPSTripEnd={async gpsData => {
          // Si ya lleva un servicio abierto hoy (iniciado por WhatsApp) no se abre un
          // formulario en blanco (duplicaría el viaje): se ofrece cerrar ese servicio.
          const abierto = trips.find(t => t.tripStatus === "en_ruta" && conductorActual(t) === driver.id &&
            (t.date === today() || (t.legs || []).some(l => l.driverId === driver.id && l.date === today())));
          if (abierto) {
            if (!(await cerrarServicio(abierto))) showToast("No se registró nada. Si fue OTRO viaje, usa Registrar Viaje.");
            return;
          }
          setGpsTrip(gpsData); setView("nuevo");
        }} />}
      {view === "relay" && relayTrip && (
        <div className="page">
          <TripContinueForm trip={relayTrip} vehicles={av} currentDriver={driver}
            onSave={async (id, patch) => { if (!(await onUpdate(id, patch))) return; showToast("Tramo guardado"); setRelayTrip(null); setView("home"); }}
            onCancel={() => { setRelayTrip(null); setView("home"); }} />
        </div>
      )}
      {view === "nuevo" && (
        <div className="page">
          {gpsTrip && (
            <div className="card mb12" style={{ borderLeft: "4px solid var(--green)", background: "#22c55e08" }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>📍 Viaje registrado por GPS</div>
              <div className="tsm txt2">Origen: {gpsTrip.startData?.address || "Sin GPS"}</div>
              <div className="tsm txt2">Destino: {gpsTrip.endLoc?.address || "Sin GPS"}</div>
              <div className="tsm txt2 mt4">Los campos de origen y destino están pre-llenados. Puedes editarlos — quedarán marcados como "Modificado".</div>
            </div>
          )}
          <div className="stitle mb12">Registrar Nuevo Viaje</div>
          <TripForm trips={trips} drivers={drivers} vehicles={av} razones={razones} clients={clients} currentDriver={driver} isChofer={true}
            gpsOrigin={gpsTrip?.startData?.address} gpsDestination={gpsTrip?.endLoc?.address} gpsVehicleId={gpsTrip?.vehicleId}
            onSave={async t => { if (!(await onAdd(t))) return; showToast("Viaje registrado"); setGpsTrip(null); setView("home"); }}
            onCancel={() => { setGpsTrip(null); setView("home"); }} />
        </div>
      )}
      {view === "inspeccion" && (
        <div className="page"><div className="stitle mb12">Inspección Físico-Mecánica</div>
          <InspectionForm vehicles={av} currentDriver={driver}
            onSave={async i => { if (!(await onAddIns(i))) return; showToast("Inspección guardada"); setView("home"); }}
            onCancel={() => setView("home")} />
        </div>
      )}
      {view === "viajes" && <ChoferMisViajes driver={driver} trips={trips} vehicles={vehicles} />}
      {view === "mis-ins" && <ChoferMisInspecciones driver={driver} inspections={inspections} vehicles={vehicles} />}
      <nav className="nav-bot">
        {navTabs.map(t => (
          <button key={t.id} className={`nb-item ${view === t.id ? "act" : ""}`} onClick={() => setView(t.id)}>
            <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {Array.isArray(t.icon) ? t.icon.map((p, i) => <path key={i} d={p} />) : <path d={t.icon} />}
            </svg>
            {t.lbl}
          </button>
        ))}
      </nav>
    </div>
  );
}

// Inspections view shared between admin and coordinator
function InspectionsView({ inspections, vehicles, drivers, onResolve, onDelete }) {
  const [fv, setFv] = useState(""); const [onlyI, setOnlyI] = useState(false);
  const [delId, setDelId] = useState(null);
  const filtered = inspections.filter(i => {
    if (fv && i.vehicleId !== fv) return false;
    if (onlyI && (!i.issues || i.resolved)) return false;
    return true;
  }).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const gv = id => vehicles.find(v => v.id === id); const gd = id => drivers.find(d => d.id === id);
  return (
    <div>
      <div className="card mb12">
        <div className="flex gap8 wrap aic">
          <div style={{ flex: 1, minWidth: 160 }}><Field label="Unidad"><select value={fv} onChange={e => setFv(e.target.value)}><option value="">Todas</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plates}</option>)}</select></Field></div>
          <div className="flex aic gap8" style={{ marginTop: 20 }}>
            <ChkBox checked={onlyI} onChange={() => setOnlyI(p => !p)} />
            <label className="tsm" style={{ cursor: "pointer" }} onClick={() => setOnlyI(p => !p)}>Solo con fallas activas</label>
          </div>
        </div>
        <div className="tsm txt2 mt8">{filtered.length} inspecciones</div>
      </div>
      {filtered.length === 0 ? <Empty title="Sin inspecciones" sub="Ajusta los filtros" /> : (
        <div className="fcol gap8">
          {filtered.map(ins => {
            const v = gv(ins.vehicleId); const d = gd(ins.driverId);
            const pct = Math.round((ins.passedCount / ins.totalCount) * 100);
            const pc = pct === 100 ? "var(--green)" : pct >= 75 ? "var(--amber)" : "var(--red)";
            const failed = CHECKLIST.filter(item => !(ins.checks || {})[item.id]);
            const hasActiveIssue = ins.issues && !ins.resolved;
            // Can delete: inspections without issues anytime, or with issues only after resolved
            const canDelete = !ins.issues || ins.resolved;
            return (
              <div key={ins.id} className="card" style={{ borderLeft: `3px solid ${hasActiveIssue ? "var(--red)" : ins.resolved ? "var(--green)" : "var(--border)"}` }}>
                <div className="flex aic jb mb8">
                  <div className="flex aic gap8 wrap">
                    <span style={{ fontWeight: 700 }}>{v?.plates || "—"}</span>
                    <span className="tsm txt2">{v?.model}</span>
                  </div>
                  <div className="flex gap8 aic">
                    <span className="tsm txt2">{fmtDate(ins.date)}</span>
                    <span className={`badge ${pct === 100 ? "bg" : pct >= 75 ? "ba" : "br"}`}>{pct}%</span>
                    {ins.resolved && <span className="badge bg">✓ Resuelto</span>}
                    {onDelete && (
                      delId === ins.id ? (
                        <div className="flex gap4 aic">
                          <span className="tsm" style={{ color: "var(--red)" }}>¿Eliminar?</span>
                          <button className="btn btn-r btn-sm" onClick={() => { onDelete(ins.id); setDelId(null); }}>Sí</button>
                          <button className="btn btn-g btn-sm" onClick={() => setDelId(null)}>No</button>
                        </div>
                      ) : (
                        <button className="btn btn-g btn-sm" title={canDelete ? "Eliminar inspección" : "Resuelve la falla primero"}
                          style={{ opacity: canDelete ? 1 : 0.4, cursor: canDelete ? "pointer" : "not-allowed" }}
                          onClick={() => canDelete && setDelId(ins.id)}>
                          <Ico path={IC.trash} size={14} />
                        </button>
                      )
                    )}
                  </div>
                </div>
                <div className="flex aic gap8 mb8">
                  <div className="prog" style={{ flex: 1 }}><div className="progf" style={{ width: `${pct}%`, background: pc }} /></div>
                  <span className="tsm txt2">{ins.passedCount}/{ins.totalCount}</span>
                </div>
                {d && <div className="tsm txt2 mb8">Conductor: {d.name}</div>}
                {failed.length > 0 && <div className="flex gap4 wrap mb8">{failed.map(item => <span key={item.id} className="badge br">{item.l}</span>)}</div>}
                {ins.issues && (
                  <div>
                    <div className="tsm mb8" style={{ color: ins.resolved ? "var(--txt2)" : "var(--red)", background: ins.resolved ? "var(--bg3)" : "#ef444411", padding: "6px 8px", borderRadius: 6 }}>
                      {ins.resolved ? "✓ Falla resuelta: " : "🔧 "}{ins.issues}
                    </div>
                    {!ins.resolved && onResolve && (
                      <button className="btn btn-gr btn-sm" onClick={() => onResolve(ins.id)}>✓ Marcar como resuelto</button>
                    )}
                    {ins.resolved && ins.resolvedAt && <div className="tsm txt2">Resuelto el {fmtDate(ins.resolvedAt)}</div>}
                    {hasActiveIssue && onDelete && <div className="tsm txt2 mt4">⚠ Marca como resuelto antes de poder eliminar</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Coordinator availability with INSTANT toggle
const DISP_BADGE = {
  servicio: ["br", "En servicio"], manual: ["br", "Ocupado"], horario: ["br", "Programado"],
  chofer: ["ba", "Con chofer"], fuera: ["ba", "Fuera de base"], taller: ["ba", "Taller / oficina"],
  espera: ["bg", "En espera"], libre: ["bg", "Libre"], fin: ["bb", "Terminó"], sinchecar: ["bb", "Sin checar"],
};
const DISP_OCUPADO = new Set(["servicio", "manual", "horario", "chofer", "fuera", "taller"]);

function CoordAvailability({ vehicles, drivers, schedule, instant, onUpdateInstant, onAddStatusRequest, trips, estados, gpsPos, checadas }) {
  const td = today();
  const vs = vehicles.filter(v => v.active), ds = drivers.filter(d => d.active && !d.prueba);
  const schedSlots = schedule.filter(s => s.date === td);
  const auto = calcularDisponibilidad({ vehicles: vs, drivers: ds, trips, estados, gpsPos, checadas, freeAt: instant.freeAt, hoy: td });
  const hhmm = seg => new Date(seg * 1000).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Mexico_City" });

  // Un servicio en ruta manda; luego lo puesto a mano, el horario y al final lo demás
  const estadoDe = (id, a, lista, libres, campo) => {
    if (a.estado === "servicio") return a;
    if ((instant[lista] || []).includes(id) && !(instant[libres] || []).includes(id)) return { ...a, estado: "manual", detalle: "Ocupado manualmente" };
    const slot = schedSlots.find(s => s[campo] === id);
    if (slot && !(instant[libres] || []).includes(id)) return { ...a, estado: "horario", detalle: `📅 ${slot.startTime}–${slot.endTime}${slot.client ? ` · ${slot.client}` : ""}` };
    return a;
  };
  // Liberar guarda la HORA: lo que empiece después vuelve a ocupar solo
  const cambiar = (id, ocupado, lista, libres, campo) => {
    const manual = instant[lista] || [], forz = instant[libres] || [];
    if (!ocupado) return onUpdateInstant({ ...instant, [lista]: [...new Set([...manual, id])], [libres]: forz.filter(x => x !== id) });
    onUpdateInstant({ ...instant, [lista]: manual.filter(x => x !== id),
      [libres]: schedSlots.some(s => s[campo] === id) ? [...new Set([...forz, id])] : forz.filter(x => x !== id),
      freeAt: { ...(instant.freeAt || {}), [id]: new Date().toISOString() } });
  };
  const fila = (id, titulo, sub, e, extra, args) => {
    const [cls, txt] = DISP_BADGE[e.estado], ocupado = DISP_OCUPADO.has(e.estado);
    return (
      <div key={id} className="avail-row" style={{ gap: 10, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>{titulo}</div>
          {sub && <div className="tsm txt2">{sub}</div>}
          {e.detalle && <div className="tsm" style={{ color: ocupado ? (cls === "br" ? "var(--red)" : "var(--amber)") : undefined }}>
            {e.detalle}{e.desde ? ` · desde ${hhmm(e.desde)}` : ""}{e.confirmado && e.confirmado - (e.desde || 0) > 900 ? ` · confirmó ${hhmm(e.confirmado)}` : ""}</div>}
          {extra}
        </div>
        <div className="flex gap4 aic wrap" style={{ justifyContent: "flex-end", flexShrink: 0 }}>
          <span className={`badge ${cls}`}>{txt}</span>
          <button className={`btn btn-sm ${ocupado ? "btn-gr" : "btn-r"}`} onClick={() => cambiar(id, ocupado, ...args)}>{ocupado ? "✓ Liberar" : "Ocupar"}</button>
          {args[2] === "driverId" && botonesChofer(ds.find(d => d.id === id), ocupado)}
        </div>
      </div>
    );
  };
  const botonesChofer = (d, busy) => {
    const msg = encodeURIComponent(`Hola ${d.name.split(" ")[0]}, ¿en qué unidad estás o estás en espera? Contéstale al WhatsApp de GACS: *mi unidad*.`);
    return <>
      {onAddStatusRequest && <button className="btn btn-g btn-sm" title="Solicitar confirmación al chofer en la app"
        onClick={() => onAddStatusRequest({
          id: genId(), driverId: d.id, vehicleId: (instant.currentVehicle || {})[d.id] || null,
          requestedAction: busy ? "free" : "busy",
          message: busy ? `El coordinador solicita que confirmes que ya terminaste tu viaje y estás disponible.` : `El coordinador solicita que confirmes que estás en servicio (ocupado).`,
          status: "pending", requestedAt: new Date().toISOString()
        })}>📩</button>}
      {d.phone && <a href={`https://wa.me/521${d.phone}?text=${msg}`} target="_blank" rel="noreferrer" className="btn btn-g btn-sm" title="Escribirle por WhatsApp" style={{ textDecoration: "none" }}>💬</a>}
    </>;
  };

  return (
    <div className="page">
      <div className="stitle">Disponibilidad de Hoy — {fmtDate(td)}</div>
      <div className="tsm txt2 mb16">Se llena sola con los servicios y respuestas de los choferes por WhatsApp. El GPS se actualiza cada 4 minutos.</div>
      <div className="g2 mb16">
        <div>
          <div className="stitle" style={{ fontSize: 15 }}>🚛 Unidades</div>
          <div className="card">
            {vs.map(v => {
              const a = auto.unidades[v.id], l = a.lugar;
              return fila(v.id, v.plates, v.model, estadoDe(v.id, a, "vehicles", "freeV", "vehicleId"), <>
                {l?.txt && <div className="tsm txt2">📍 {l.txt} · {l.fecha === td ? l.hora : `${fmtDate(l.fecha)} ${l.hora}`}</div>}
                {a.aMedias && <div className="tsm" style={{ color: "var(--amber)" }}>⏸️ {a.aMedias}</div>}
                {a.sinCerrar.map((x, i) => <div key={i} className="tsm" style={{ color: "var(--amber)" }}>⚠️ Sin cerrar desde {fmtDate(x.fecha)}: {x.txt}</div>)}
              </>, ["vehicles", "freeV", "vehicleId"]);
            })}
          </div>
        </div>
        <div>
          <div className="stitle" style={{ fontSize: 15 }}>👤 Conductores</div>
          <div className="card">
            {ds.map(d => {
              const a = auto.choferes[d.id];
              return fila(d.id, d.name, "", estadoDe(d.id, a, "drivers", "freeD", "driverId"),
                a.visto ? <div className="tsm txt2">💬 Último mensaje {hhmm(a.visto)}</div> : null, ["drivers", "freeD", "driverId"]);
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function CoordSchedule({ vehicles, drivers, razones, schedule, instructions, onSaveSchedule, onSaveInstructions }) {
  const [selDate, setSelDate] = useState(today());
  const [showForm, setShowForm] = useState(false);
  const [f, setF] = useState({ vehicleId: vehicles[0]?.id || "", driverId: drivers[0]?.id || "", startTime: "08:00", endTime: "18:00", client: "", origin: "", destination: "", cargo: "general", notes: "", razonSocialId: razones[0]?.id || "" });
  const slots = schedule.filter(s => s.date === selDate).sort((a, b) => String(a.startTime || "").localeCompare(String(b.startTime || "")));
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const addSlot = () => {
    if (!f.vehicleId || !f.driverId) return;
    const slot = { ...f, id: genId(), date: selDate, createdAt: new Date().toISOString() };
    onSaveSchedule([...schedule, slot]);
    // Auto-generate instruction to driver
    const v = vehicles.find(x => x.id === f.vehicleId);
    const lines = [
      `📋 Viaje programado para el ${fmtDate(selDate)}`,
      `🚛 Unidad: ${v?.plates || ""} ${v?.model ? `(${v.model})` : ""}`,
      f.origin || f.destination ? `📍 ${f.origin ? f.origin : ""}${f.origin && f.destination ? " → " : ""}${f.destination ? f.destination : ""}` : null,
      `🕐 Horario: ${f.startTime} – ${f.endTime}`,
      f.client ? `🤝 Cliente: ${f.client}` : null,
      f.notes ? `📝 ${f.notes}` : null,
    ].filter(Boolean).join("\n");
    if (onSaveInstructions) {
      // Mismo formato que una instrucción manual (pickup/destination/createdAt):
      // antes faltaba createdAt y la pestaña Instrucciones tronaba en blanco.
      onSaveInstructions([...(instructions || []), { id: genId(), driverId: f.driverId, vehicleId: f.vehicleId, vehiclePlate: v?.plates || "",
        pickup: f.origin || "", destination: f.destination || "", client: f.client || "", cargo: f.cargo, startTime: f.startTime,
        notes: f.notes || "", razonSocialId: f.razonSocialId, text: lines, date: selDate, ack: false, fromSchedule: true, createdAt: new Date().toISOString() }]);
    }
    setShowForm(false);
  };
  const delSlot = id => { if (!confirm("¿Eliminar esta asignación? (la instrucción ya enviada al chofer no se borra)")) return; onSaveSchedule(schedule.filter(s => s.id !== id), [id]); };
  return (
    <div className="page">
      <div className="flex aic jb mb12"><div className="stitle" style={{ margin: 0 }}>📅 Programar Unidades</div><button className="btn btn-a btn-sm" onClick={() => setShowForm(!showForm)}><Ico path={IC.plus} size={14} /> Asignar</button></div>
      <div className="card mb12"><Field label="Día"><input type="date" value={selDate} onChange={e => setSelDate(e.target.value)} /></Field></div>
      {showForm && (
        <div className="card mb12">
          <div className="flex aic jb mb12"><span style={{ fontWeight: 700 }}>Nueva Asignación</span><button className="btn btn-g btn-sm" onClick={() => setShowForm(false)}>✕</button></div>
          <div className="g2 mb8">
            <Field label="Unidad"><select value={f.vehicleId} onChange={set("vehicleId")}>{vehicles.filter(v => v.active).map(v => <option key={v.id} value={v.id}>{v.plates} — {v.model}</option>)}</select></Field>
            <Field label="Conductor"><select value={f.driverId} onChange={set("driverId")}>{drivers.filter(d => d.active).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field label="Inicio"><input type="time" value={f.startTime} onChange={set("startTime")} /></Field>
            <Field label="Fin"><input type="time" value={f.endTime} onChange={set("endTime")} /></Field>
            <Field label="Origen"><input placeholder="Ciudad de origen" value={f.origin || ""} onChange={set("origin")} /></Field>
            <Field label="Destino"><input placeholder="Ciudad destino" value={f.destination || ""} onChange={set("destination")} /></Field>
            <Field label="Cliente"><input placeholder="Cliente del servicio" value={f.client} onChange={set("client")} /></Field>
            <Field label="Tipo de servicio"><select value={f.cargo} onChange={set("cargo")}>{CARGO.map(c => <option key={c.v} value={c.v}>{c.l}</option>)}</select></Field>
            <Field label="Razón Social"><select value={f.razonSocialId} onChange={set("razonSocialId")}>{razones.map(r => <option key={r.id} value={r.id}>{r.short}</option>)}</select></Field>
          </div>
          <Field label="Notas / instrucciones adicionales"><textarea placeholder="Info del servicio, indicaciones especiales..." value={f.notes} onChange={set("notes")} /></Field>
          <div className="tsm txt2 mt8 mb12" style={{ background: "var(--bg3)", padding: "8px 10px", borderRadius: 6 }}>
            💡 Al guardar se enviará automáticamente una instrucción al conductor con todos estos datos.
          </div>
          <button className="btn btn-a mt4" onClick={addSlot}><Ico path={IC.check} size={14} /> Guardar y notificar al conductor</button>
          {(() => {
            const selDriver = drivers.find(d => d.id === f.driverId);
            if (!selDriver?.phone) return <div className="tsm txt2 mt6">💡 Agrega el número de WhatsApp del conductor en Configuración para enviarle el viaje también por WhatsApp.</div>;
            const msg = encodeURIComponent(`*TransControl* 🚛\nHola ${selDriver.name}, tienes un viaje asignado:\n📅 ${fmtDate(selDate)}\n🕐 ${f.startTime} – ${f.endTime}\n${f.origin ? `📍 ${f.origin} → ${f.destination}` : ""}\n${f.client ? `🤝 Cliente: ${f.client}` : ""}\n${f.notes ? `📝 ${f.notes}` : ""}\n\nAbre la app para ver los detalles y confirmar.`);
            return (
              <a href={`https://wa.me/521${selDriver.phone}?text=${msg}`} target="_blank" rel="noreferrer"
                className="btn btn-g mt6" style={{ textDecoration: "none", justifyContent: "center" }}>
                💬 Enviar también por WhatsApp
              </a>
            );
          })()}
        </div>
      )}
      {slots.length === 0 ? <div className="card"><Empty title="Sin asignaciones este día" sub="Agrega asignaciones de unidades" /></div> : (
        <div className="fcol gap8">
          {slots.map(s => {
            const v = vehicles.find(x => x.id === s.vehicleId); const d = drivers.find(x => x.id === s.driverId); const rs = razones.find(x => x.id === s.razonSocialId);
            return (
              <div key={s.id} className="card" style={{ borderLeft: "3px solid var(--amber)" }}>
                <div className="flex aic jb mb8">
                  <div className="flex aic gap8">
                    <span style={{ fontFamily: "'Barlow Condensed'", fontSize: 18, fontWeight: 800, color: "var(--amber)" }}>{s.startTime} — {s.endTime}</span>
                    {rs && <span className="rs-pill">{rs.short}</span>}
                    {s.cargo && <CargoBadge v={s.cargo} />}
                  </div>
                  <button className="btn btn-g btn-sm" onClick={() => delSlot(s.id)}><Ico path={IC.trash} size={14} /></button>
                </div>
                <div className="g2 tsm txt2">
                  <div>🚛 <strong style={{ color: "var(--txt)" }}>{v?.plates}</strong> {v?.model}</div>
                  <div>👤 <strong style={{ color: "var(--txt)" }}>{d?.name}</strong></div>
                </div>
                {s.client && <div className="tsm txt2 mt4">📦 {s.client}</div>}
                {s.notes && <div className="tsm mt8">{s.notes}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CoordInstructions({ vehicles, drivers, razones, instructions, onSaveInstructions }) {
  const [showForm, setShowForm] = useState(false);
  const [f, setF] = useState({ driverId: drivers[0]?.id || "", vehicleId: vehicles[0]?.id || "", date: today(), startTime: "08:00", pickup: "", destination: "", cargo: "general", client: "", notes: "", razonSocialId: razones[0]?.id || "" });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const addIns = () => {
    if (!f.driverId || !f.pickup || !f.destination) { alert("Completa: Conductor, Origen y Destino"); return; }
    const v = vehicles.find(x => x.id === f.vehicleId);
    onSaveInstructions([...instructions, { ...f, id: genId(), ack: false, vehiclePlate: v?.plates, createdAt: new Date().toISOString() }]);
    setShowForm(false);
  };
  const del = id => { if (!confirm("¿Eliminar esta instrucción? El chofer ya no la verá.")) return; onSaveInstructions(instructions.filter(i => i.id !== id), [id]); };
  const sorted = [...instructions].sort(porFechaDesc);
  return (
    <div className="page">
      <div className="flex aic jb mb12"><div className="stitle" style={{ margin: 0 }}>📨 Instrucciones a Conductores</div><button className="btn btn-a btn-sm" onClick={() => setShowForm(!showForm)}><Ico path={IC.plus} size={14} /> Nueva</button></div>
      {showForm && (
        <div className="card mb12">
          <div className="flex aic jb mb12"><span style={{ fontWeight: 700 }}>Nueva Instrucción</span><button className="btn btn-g btn-sm" onClick={() => setShowForm(false)}>✕</button></div>
          <div className="g2 mb8">
            <Field label="Conductor *"><select value={f.driverId} onChange={set("driverId")}>{drivers.filter(d => d.active).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field label="Unidad"><select value={f.vehicleId} onChange={set("vehicleId")}>{vehicles.filter(v => v.active).map(v => <option key={v.id} value={v.id}>{v.plates} — {v.model}</option>)}</select></Field>
            <Field label="Fecha *"><input type="date" value={f.date} onChange={set("date")} /></Field>
            <Field label="Hora de inicio"><input type="time" value={f.startTime} onChange={set("startTime")} /></Field>
            <Field label="Punto de inicio *"><input placeholder="¿Dónde presentarse?" value={f.pickup} onChange={set("pickup")} /></Field>
            <Field label="Destino *"><input placeholder="A dónde llevar la carga" value={f.destination} onChange={set("destination")} /></Field>
            <Field label="Cliente"><input placeholder="Nombre del cliente" value={f.client} onChange={set("client")} /></Field>
            <Field label="Tipo de servicio"><select value={f.cargo} onChange={set("cargo")}>{CARGO.map(c => <option key={c.v} value={c.v}>{c.l}</option>)}</select></Field>
          </div>
          <Field label="Instrucciones adicionales"><textarea placeholder="Contacto, especificaciones, requerimientos especiales..." value={f.notes} onChange={set("notes")} /></Field>
          <button className="btn btn-a mt12" onClick={addIns}><Ico path={IC.send} size={14} /> Enviar instrucción</button>
        </div>
      )}
      {!sorted.length ? <div className="card"><Empty title="Sin instrucciones" sub="Las instrucciones enviadas aparecerán aquí" /></div> : (
        <div className="fcol gap8">
          {sorted.map(ins => {
            const d = drivers.find(x => x.id === ins.driverId); const v = vehicles.find(x => x.id === ins.vehicleId);
            return (
              <div key={ins.id} className="card" style={{ borderLeft: `3px solid ${ins.ack ? "var(--green)" : "var(--amber)"}` }}>
                <div className="flex aic jb mb8">
                  <div className="flex aic gap8"><span style={{ fontWeight: 700 }}>{d?.name || "—"}</span><span className={`badge ${ins.ack ? "bg" : "ba"}`}>{ins.ack ? "✓ Enterado" : "Pendiente"}</span></div>
                  <div className="flex gap4 aic"><span className="tsm txt2">{fmtDate(ins.date)}</span><button className="btn btn-g btn-sm" onClick={() => del(ins.id)}><Ico path={IC.trash} size={14} /></button></div>
                </div>
                {(ins.pickup || ins.destination) && <div style={{ fontWeight: 700, marginBottom: 4 }}>{ins.pickup || "?"} → {ins.destination || "?"}</div>}
                {ins.text && <div className="tsm mb4" style={{ whiteSpace: "pre-line" }}>{ins.text}</div>}
                <div className="flex gap8 tsm txt2 wrap">
                  {v && <span>🚛 {v.plates}</span>}{ins.startTime && <span>🕐 {ins.startTime}</span>}
                  {ins.client && <span>👤 {ins.client}</span>}
                </div>
                {ins.notes && <div className="tsm mt8">{ins.notes}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CoordProviderForm({ providers, onSaveProviders }) {
  const [np, setNp] = useState({ name: "", rfc: "", paymentMethod: "transferencia" });
  const add = () => {
    if (!np.name.trim()) return;
    onSaveProviders([...(providers || []), { id: genId(), name: np.name.trim(), rfc: np.rfc.trim(), paymentMethod: np.paymentMethod, active: true }]);
    setNp({ name: "", rfc: "", paymentMethod: "transferencia" });
  };
  return (
    <div className="flex gap8 wrap">
      <div style={{ flex: 2, minWidth: 160 }}><Field label="Nombre *"><input value={np.name} onChange={e => setNp(p => ({ ...p, name: e.target.value }))} placeholder="Nombre del proveedor" onKeyDown={e => e.key === "Enter" && add()} /></Field></div>
      <div style={{ flex: 1, minWidth: 100 }}><Field label="RFC"><input value={np.rfc} onChange={e => setNp(p => ({ ...p, rfc: e.target.value }))} placeholder="RFC" /></Field></div>
      <div style={{ flex: 1, minWidth: 120 }}><Field label="Forma de pago"><select value={np.paymentMethod} onChange={e => setNp(p => ({ ...p, paymentMethod: e.target.value }))}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="cheque">Cheque</option></select></Field></div>
      <div style={{ display: "flex", alignItems: "flex-end" }}><button className="btn btn-a" onClick={add}><Ico path={IC.plus} size={14} /> Agregar</button></div>
    </div>
  );
}

function CoordClientForm({ clients, onSaveClients }) {
  const [nc, setNc] = useState({ name: "", rfc: "" });
  const add = () => {
    if (!nc.name.trim()) return;
    onSaveClients([...(clients || []), { id: genId(), name: nc.name.trim(), rfc: nc.rfc.trim(), active: true }]);
    setNc({ name: "", rfc: "" });
  };
  return (
    <div className="flex gap8 wrap">
      <div style={{ flex: 2, minWidth: 160 }}><Field label="Nombre del cliente *"><input value={nc.name} onChange={e => setNc(p => ({ ...p, name: e.target.value }))} placeholder="Nombre de la empresa" onKeyDown={e => e.key === "Enter" && add()} /></Field></div>
      <div style={{ flex: 1, minWidth: 130 }}><Field label="RFC (opcional)"><input value={nc.rfc} onChange={e => setNc(p => ({ ...p, rfc: e.target.value }))} placeholder="RFC" /></Field></div>
      <div style={{ display: "flex", alignItems: "flex-end" }}><button className="btn btn-a" onClick={add}><Ico path={IC.plus} size={14} /> Agregar</button></div>
    </div>
  );
}

function CoordGastosViaje({ trips, onUpdate }) {
  const [expandedTrips, setExpandedTrips] = useState({});
  const [showAll, setShowAll] = useState(false);
  const toggleTrip = id => setExpandedTrips(p => ({ ...p, [id]: !p[id] }));
  const sorted = [...trips].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const withPending = sorted.filter(t => {
    if (t.noExtraExpenses) return false;
    const exp = t.tripExpenses || [];
    return exp.some(e => e.paid !== true) || exp.length === 0;
  });
  const displayed = showAll ? sorted : withPending;
  return (
    <div>
      <div className="pill-tabs mb12" style={{ margin: 0 }}>
        <button className={`pill-tab ${!showAll ? "act" : ""}`} onClick={() => setShowAll(false)}>Pendientes ({withPending.length})</button>
        <button className={`pill-tab ${showAll ? "act" : ""}`} onClick={() => setShowAll(true)}>Todos ({sorted.length})</button>
      </div>
      <div className="fcol gap4">
        {displayed.slice(0, 50).map(t => {
          const expenses = t.tripExpenses || [];
          const pendCount = expenses.filter(e => e.paid !== true).length;
          const allPaid = expenses.length > 0 && expenses.every(e => e.paid === true);
          const isExp = expandedTrips[t.id];
          const status = t.noExtraExpenses ? "sin-extras" : allPaid ? "pagado" : pendCount > 0 ? "pendiente" : "sin-gastos";
          const statusColor = status === "sin-extras" || status === "pagado" ? "var(--green)" : status === "pendiente" ? "var(--amber)" : "var(--txt2)";
          const statusLabel = status === "sin-extras" ? "✓ Sin extras" : status === "pagado" ? "✓ Todo pagado" : status === "pendiente" ? `${pendCount} pendiente(s)` : "Sin gastos";
          return (
            <div key={t.id} className="card" style={{ padding: "10px 12px", borderLeft: `3px solid ${statusColor}` }}>
              <div className="flex aic jb" onClick={() => toggleTrip(t.id)} style={{ cursor: "pointer" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{t.origin} → {t.destination}</div>
                  <div className="tsm txt2">{fmtDate(t.date)}{t.client ? ` · 🤝 ${t.client}` : ""}</div>
                </div>
                <div className="flex gap6 aic">
                  <span className="tsm" style={{ color: statusColor, fontWeight: 600 }}>{statusLabel}</span>
                  {!t.noExtraExpenses && (
                    <button className="btn btn-g btn-sm" title="Marcar sin gastos extras"
                      onClick={e => { e.stopPropagation(); onUpdate(t.id, { noExtraExpenses: true }); }}
                      style={{ fontSize: 11 }}>✓ Sin extras</button>
                  )}
                  <span style={{ color: "var(--txt2)", fontSize: 12 }}>{isExp ? "▲" : "▼"}</span>
                </div>
              </div>
              {isExp && !t.noExtraExpenses && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                  <TripExpensesManager trip={t} onUpdate={onUpdate} />
                </div>
              )}
              {isExp && t.noExtraExpenses && (
                <div className="flex aic gap8 mt8">
                  <div className="tsm txt2">✓ Marcado sin gastos extras</div>
                  <button className="btn btn-g btn-sm" style={{ fontSize: 11 }} onClick={() => onUpdate(t.id, { noExtraExpenses: false })}>↩ Reactivar</button>
                </div>
              )}
            </div>
          );
        })}
        {displayed.length === 0 && <Empty title="Sin viajes pendientes" sub="Todos los viajes tienen sus gastos resueltos 🎉" />}
      </div>
    </div>
  );
}

function CoordApp({ estados, gpsPos, checadas, vehicles, drivers, razones, clients, providers, trips, outsourced, schedule, instructions, inspections, instant, onSaveSchedule, onSaveInstructions, onUpdateInstant, onResolveInspection, onDeleteInspection, onSaveVehicles, onSaveClients, onSaveProviders, onAddOut, onUpdateOut, onDeleteOut, onUpdate, onAddStatusRequest, onLogout }) {
  const [tab, setTab] = useState("avail");
  const pending = instructions.filter(i => !i.ack).length;
  const activeIssues = inspections.filter(i => i.issues && !i.resolved).length;
  const pendingExpenses = trips.reduce((s, t) => s + (t.tripExpenses || []).filter(e => e.paid !== true).length, 0);
  const tabs = [
    { id: "avail", l: "🟢 Disponibilidad" }, { id: "sched", l: "📅 Programar" },
    { id: "instrs", l: `📨 Instrucciones${pending > 0 ? ` (${pending})` : ""}` },
    { id: "inspect", l: `🔧 Inspecciones${activeIssues > 0 ? ` (${activeIssues})` : ""}` },
    { id: "tercerizados", l: "🔗 Tercerizados" },
    { id: "gastos-viaje", l: `💸 Gastos viajes${pendingExpenses > 0 ? ` (${pendingExpenses})` : ""}` },
    { id: "odometro", l: "🛣️ Odómetro" },
    { id: "clientes", l: "🤝 Clientes" },
    { id: "proveedores", l: "🚛 Proveedores" },
  ];
  return (
    <div>
      <div className="hdr">
        <div className="logo">⬡ TRANSCONTROL</div>
        <div className="flex aic gap8"><span className="badge bpu">Coordinador</span><button className="btn btn-g btn-sm" onClick={onLogout}><Ico path={IC.logout} size={14} /> Salir</button></div>
      </div>
      <div className="nav-tabs">{tabs.map(t => <button key={t.id} className={`ntab ${tab === t.id ? "act" : ""}`} onClick={() => setTab(t.id)}>{t.l}</button>)}</div>
      {tab === "avail" && <CoordAvailability vehicles={vehicles} drivers={drivers} schedule={schedule} instant={instant} onUpdateInstant={onUpdateInstant} onAddStatusRequest={onAddStatusRequest} trips={trips} estados={estados} gpsPos={gpsPos} checadas={checadas} />}
      {tab === "sched" && <CoordSchedule vehicles={vehicles} drivers={drivers} razones={razones} schedule={schedule} instructions={instructions} onSaveSchedule={onSaveSchedule} onSaveInstructions={onSaveInstructions} />}
      {tab === "instrs" && <CoordInstructions vehicles={vehicles} drivers={drivers} razones={razones} instructions={instructions} onSaveInstructions={onSaveInstructions} />}
      {tab === "inspect" && <div className="page"><div className="stitle">Inspecciones Físico-Mecánicas</div><InspectionsView inspections={inspections} vehicles={vehicles} drivers={drivers} onResolve={onResolveInspection} onDelete={onDeleteInspection} /></div>}
      {tab === "tercerizados" && <AdminTercerizados outsourced={outsourced} razones={razones} clients={clients} providers={providers} onAdd={onAddOut} onUpdate={onUpdateOut} onDelete={onDeleteOut} />}
      {tab === "gastos-viaje" && (
        <div className="page">
          <div className="flex aic jb mb12">
            <div className="stitle" style={{ margin: 0 }}>💸 Gastos de Viajes</div>
            <div className="tsm txt2">{pendingExpenses} pendiente(s)</div>
          </div>
          <CoordGastosViaje trips={trips} onUpdate={onUpdate} />
        </div>
      )}
      {tab === "odometro" && <AdminOdometro trips={trips} vehicles={vehicles} onSaveVehicles={onSaveVehicles} />}
      {tab === "clientes" && (
        <div className="page">
          <div className="stitle">🤝 Catálogo de Clientes</div>
          <div className="card mb12">
            <div className="tsm txt2 mb8">Agrega clientes para que los choferes los seleccionen al registrar un viaje.</div>
            <CoordClientForm clients={clients} onSaveClients={onSaveClients} />
          </div>
          <div className="fcol gap8">
            {(!clients || clients.length === 0) ? <div className="card"><Empty title="Sin clientes" sub="Agrega el primer cliente arriba" /></div> :
              (clients || []).map(c => (
                <div key={c.id} className="card flex aic jb">
                  <div><div style={{ fontWeight: 700 }}>{c.name}</div>{c.rfc && <div className="tsm txt2">RFC: {c.rfc}</div>}</div>
                  <button className={`btn btn-sm ${c.active !== false ? "btn-g" : "btn-a"}`}
                    onClick={() => onSaveClients((clients||[]).map(x => x.id === c.id ? { ...x, active: x.active === false } : x))}>
                    {c.active !== false ? "Desactivar" : "Activar"}
                  </button>
                </div>
              ))
            }
          </div>
        </div>
      )}
      {tab === "proveedores" && (
        <div className="page">
          <div className="stitle">🚛 Catálogo de Proveedores</div>
          <div className="card mb12">
            <div className="tsm txt2 mb8">Proveedores disponibles para seleccionar en Viajes Tercerizados.</div>
            <CoordProviderForm providers={providers} onSaveProviders={onSaveProviders} />
          </div>
          <div className="fcol gap8">
            {(!providers || providers.length === 0) ? <div className="card"><Empty title="Sin proveedores" sub="Agrega el primer proveedor arriba" /></div> :
              (providers || []).map(p => (
                <div key={p.id} className="card flex aic jb">
                  <div>
                    <div style={{ fontWeight: 700 }}>{p.name}</div>
                    <div className="tsm txt2">{[p.rfc && `RFC: ${p.rfc}`, p.paymentMethod && `Pago: ${p.paymentMethod}`].filter(Boolean).join(" · ")}</div>
                  </div>
                  <button className={`btn btn-sm ${p.active !== false ? "btn-g" : "btn-a"}`}
                    onClick={() => onSaveProviders((providers||[]).map(x => x.id === p.id ? { ...x, active: x.active === false } : x))}>
                    {p.active !== false ? "Desactivar" : "Activar"}
                  </button>
                </div>
              ))
            }
          </div>
        </div>
      )}
      {tab === "clientes" && (
        <div className="page">
          <div className="stitle">🤝 Catálogo de Clientes</div>
          <div className="card mb12">
            <div className="tsm txt2 mb8">Agrega clientes para que los choferes los seleccionen al registrar un viaje.</div>
            <CoordClientForm clients={clients} onSaveClients={onSaveClients} />
          </div>
          <div className="fcol gap8">
            {(!clients || clients.length === 0) ? <div className="card"><Empty title="Sin clientes" sub="Agrega el primer cliente arriba" /></div> :
              (clients || []).map(c => (
                <div key={c.id} className="card flex aic jb">
                  <div><div style={{ fontWeight: 700 }}>{c.name}</div>{c.rfc && <div className="tsm txt2">RFC: {c.rfc}</div>}</div>
                  <button className={`btn btn-sm ${c.active !== false ? "btn-g" : "btn-a"}`}
                    onClick={() => onSaveClients((clients||[]).map(x => x.id === c.id ? { ...x, active: x.active === false } : x))}>
                    {c.active !== false ? "Desactivar" : "Activar"}
                  </button>
                </div>
              ))
            }
          </div>
        </div>
      )}
    </div>
  );
}

// ─── DASHBOARD HELPERS ───────────────────────────────────────────────────────
function exportCSV(rows, filename) {
  const esc = v => String(v).replace(/"/g, '""');
  const csv = rows.map(r => r.map(v => `"${esc(v)}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function SmartAlerts({ trips, outsourced, inspections, vehicles, expenses }) {
  const alerts = [];
  const mk = nowMon();
  // Solo PPD pagados a los que les falta el complemento (PUE y efectivo no llevan)
  const sinCompl = trips.filter(t => t.billingStatus === "pagado" && t.metodoPago === "PPD" && !t.complementoSubido && t.paidDate && daysSince(t.paidDate) > 5);
  if (sinCompl.length) alerts.push({ type: "warn", msg: `${sinCompl.length} servicio(s) pagado(s) sin complemento SAT (>5 días)` });
  const clients60 = [...new Set(trips.filter(t => (t.billingStatus||"sin_facturar") !== "pagado" && (t.billingStatus||"sin_facturar") !== "complemento" && t.amount > 0 && daysSince(t.date) > 60).map(t => t.client))];
  if (clients60.length) alerts.push({ type: "red", msg: `${clients60.length} cliente(s) con adeudo >60 días: ${clients60.slice(0,3).join(", ")}${clients60.length>3?"...":""}` });
  const sinMonto = trips.filter(t => (t.date || "").startsWith(mk) && !t.amount);
  if (sinMonto.length) alerts.push({ type: "warn", msg: `${sinMonto.length} servicio(s) del mes sin monto asignado` });
  const tercVenc = outsourced.filter(o => !o.paid && o.dueDate && daysSince(o.dueDate) > 0);
  if (tercVenc.length) alerts.push({ type: "red", msg: `${tercVenc.length} pago(s) vencidos a proveedores — ${fmt$(tercVenc.reduce((s,o)=>s+(Number(o.providerAmount) || 0),0))}` });
  const tercProx = outsourced.filter(o => !o.paid && o.dueDate && daysSince(o.dueDate)<=0 && daysSince(o.dueDate)>-7);
  if (tercProx.length) alerts.push({ type: "warn", msg: `${tercProx.length} pago(s) a proveedores vencen esta semana` });
  const vFallas = vehicles.filter(v => { const li = inspections.filter(i=>i.vehicleId===v.id).sort((a,b)=>String(b.date || "").localeCompare(String(a.date || "")))[0]; return li && li.issues && !li.resolved; });
  if (vFallas.length) alerts.push({ type: "red", msg: `${vFallas.length} unidad(es) con falla activa: ${vFallas.map(v=>v.plates).join(", ")}` });
  const vSinIns = vehicles.filter(v=>v.active).filter(v => { const li = inspections.filter(i=>i.vehicleId===v.id).sort((a,b)=>String(b.date || "").localeCompare(String(a.date || "")))[0]; return !li || daysSince(li.date)>30; });
  if (vSinIns.length) alerts.push({ type: "warn", msg: `${vSinIns.length} unidad(es) sin inspección >30 días: ${vSinIns.map(v=>v.plates).join(", ")}` });
  const sinFactMes = trips.filter(t => (t.date || "").startsWith(mk) && (t.billingStatus||"sin_facturar")==="sin_facturar" && !t.sinFactura && t.amount > 0);
  if (sinFactMes.length) alerts.push({ type: "warn", msg: `${sinFactMes.length} servicio(s) del mes sin facturar` });

  // ── Anomaly detection: compare current month expenses to 3-month average ──
  if (expenses && expenses.length) {
    const avgBycat = {};
    for (let i = 1; i <= 3; i++) {
      const pm = mesMenos(i);
      expenses.filter(e => e.month === pm).forEach(e => {
        avgBycat[e.cat] = (avgBycat[e.cat] || 0) + (Number(e.amount) || 0) / 3;
      });
    }
    const curBycat = {};
    expenses.filter(e => e.month === mk).forEach(e => {
      curBycat[e.cat] = (curBycat[e.cat] || 0) + e.amount;
    });
    for (const [cat, avg] of Object.entries(avgBycat)) {
      const cur = curBycat[cat] || 0;
      if (avg > 500 && cur > avg * 1.3) {
        alerts.push({ type: "warn", msg: `⚠ Gasto inusual en "${cat}": ${fmt$(cur)} este mes vs promedio ${fmt$(Math.round(avg))} (+${Math.round((cur/avg-1)*100)}%)` });
      }
    }
  }

  // ── Odometer maintenance alerts ──
  vehicles.filter(v => v.active && v.maintenanceKm && Number(v.maintenanceKm) > 0).forEach(v => {
    const vTrips = trips.filter(t => t.vehicleId === v.id && t.endKm).sort((a, b) => Number(b.endKm) - Number(a.endKm));
    const curKm = vTrips[0] ? Number(vTrips[0].endKm) : 0;
    const lastMaintKm = Number(v.lastMaintenanceKm || 0);
    const interval = Number(v.maintenanceKm);
    const kmSince = curKm - lastMaintKm;
    if (curKm > 0 && kmSince >= interval) {
      alerts.push({ type: "red", msg: `🔧 ${v.plates}: mantenimiento VENCIDO — ${kmSince.toLocaleString()} km desde último servicio (intervalo: ${interval.toLocaleString()} km)` });
    } else if (curKm > 0 && kmSince >= interval * 0.85) {
      alerts.push({ type: "warn", msg: `🔧 ${v.plates}: mantenimiento próximo — ${kmSince.toLocaleString()} km / ${interval.toLocaleString()} km (${Math.round((kmSince/interval)*100)}%)` });
    }
  });

  if (!alerts.length) return <div className="ok-box mb12 flex aic gap8"><span style={{fontSize:20}}>✅</span><span style={{fontWeight:700}}>Todo en orden — sin alertas críticas</span></div>;
  return (
    <div className="mb12">
      <div className="stitle">🔔 Alertas Inteligentes</div>
      <div className="fcol" style={{gap:6}}>
        {alerts.map((a,i) => (
          <div key={i} className={a.type==="red"?"alert-box":"warn-box"} style={{display:"flex",alignItems:"center",gap:10}}>
            <span style={{fontSize:18,flexShrink:0}}>{a.type==="red"?"🔴":"⚠️"}</span>
            <span className="tsm">{a.msg}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TrendChart({ trips, expenses, outsourced, selRS }) {
  const data = [];
  for (let i=5; i>=0; i--) {
    const mk = mesMenos(i);
    const d = new Date(mk + "-15T12:00:00");
    const lbl = d.toLocaleDateString("es-MX",{month:"short",year:"2-digit"});
    const ft = trips.filter(t => (t.date || "").startsWith(mk) && (selRS==="all"||t.razonSocialId===selRS));
    const fo = outsourced.filter(o => (o.date || "").startsWith(mk) && (selRS==="all"||o.razonSocialId===selRS));
    const ing = ft.reduce((s,t)=>s+(Number(t.amount) || 0),0)+fo.reduce((s,o)=>s+(Number(o.clientAmount) || 0),0);
    const gas = expenses.filter(e=>e.month===mk&&(selRS==="all"||e.razonSocialId===selRS)).reduce((s,e)=>s + (Number(e.amount) || 0),0)
      +ft.reduce((s,t)=>s+(t.tripExpenses||[]).reduce((a,x)=>a + (Number(x.amount) || 0),0),0)
      +fo.reduce((s,o)=>s+(Number(o.providerAmount) || 0),0);
    data.push({mes:lbl,Ingresos:Math.round(ing),Gastos:Math.round(gas),Utilidad:Math.round(ing-gas)});
  }
  const fmtK = v => v>=1000?`$${(v/1000).toFixed(0)}k`:`$${v}`;
  return (
    <div className="card mb12">
      <div className="stitle" style={{fontSize:15,marginBottom:12}}>📈 Tendencia 6 meses</div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{top:0,right:8,left:0,bottom:0}}>
          <XAxis dataKey="mes" tick={{fill:"var(--txt2)",fontSize:11}} axisLine={false} tickLine={false}/>
          <YAxis tick={{fill:"var(--txt2)",fontSize:11}} axisLine={false} tickLine={false} tickFormatter={fmtK}/>
          <Tooltip formatter={v=>fmt$(v)} contentStyle={{background:"var(--bg2)",border:"1px solid var(--border)",borderRadius:6,fontSize:12}} labelStyle={{color:"var(--txt)",fontWeight:700}}/>
          <Legend wrapperStyle={{fontSize:12,color:"var(--txt2)"}}/>
          <Bar dataKey="Ingresos" fill="#22c55e" radius={[3,3,0,0]}/>
          <Bar dataKey="Gastos" fill="#ef4444" radius={[3,3,0,0]}/>
          <Bar dataKey="Utilidad" fill="#f59e0b" radius={[3,3,0,0]}/>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function AgingCartera({ trips, selRS }) {
  const ft = trips.filter(t => (t.billingStatus||"sin_facturar")!=="pagado" && (t.billingStatus||"sin_facturar")!=="complemento" && t.amount>0 && (selRS==="all"||t.razonSocialId===selRS));
  const buckets = [{l:"0–30d",min:0,max:30,c:"var(--green)"},{l:"31–60d",min:31,max:60,c:"var(--amber)"},{l:"61–90d",min:61,max:90,c:"#f97316"},{l:"+90d",min:91,max:9999,c:"var(--red)"}];
  const data = buckets.map(b => { const items=ft.filter(t=>{const d=daysSince(t.date);return d!==null&&d>=b.min&&d<=b.max;}); return {...b,count:items.length,total:items.reduce((s,t)=>s + (Number(t.amount) || 0),0)}; });
  const grand = data.reduce((s,b)=>s+b.total,0);
  if (!grand) return null;
  return (
    <div className="card mb12">
      <div className="flex aic jb mb12">
        <div className="stitle" style={{fontSize:15,margin:0}}>📋 Aging de cartera</div>
        <span style={{fontWeight:800,color:"var(--amber)",fontSize:18}}>{fmt$(grand)}</span>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8}}>
        {data.map(b=>(
          <div key={b.l} style={{background:"var(--bg3)",borderRadius:6,padding:10,borderTop:`3px solid ${b.c}`}}>
            <div style={{fontFamily:"'Barlow Condensed'",fontSize:22,fontWeight:800,color:b.c}}>{fmt$(b.total)}</div>
            <div className="tsm txt2">{b.l}</div>
            <div className="tsm txt2">{b.count} serv.</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AdminDashboard({ trips, vehicles, drivers, expenses, outsourced, razones, inspections }) {
  const [selRS, setSelRS] = useState("all");
  const mk = nowMon();
  const ft = trips.filter(t => selRS==="all"||t.razonSocialId===selRS);
  const mt = ft.filter(t => (t.date || "").startsWith(mk));
  const outFilt = outsourced.filter(o => (selRS==="all"||o.razonSocialId===selRS)&&(o.date || "").startsWith(mk));
  const income = mt.reduce((s,t)=>s+(Number(t.amount) || 0),0)+outFilt.reduce((s,o)=>s+(Number(o.clientAmount) || 0),0);
  const exps = expenses.filter(e=>e.month===mk&&(selRS==="all"||e.razonSocialId===selRS)).reduce((s,e)=>s + (Number(e.amount) || 0),0)
    +mt.reduce((s,t)=>s+(t.tripExpenses||[]).reduce((a,x)=>a + (Number(x.amount) || 0),0),0)
    +outFilt.reduce((s,o)=>s+(Number(o.providerAmount) || 0),0);
  const profit = income-exps;
  const collected = mt.filter(t=>(t.billingStatus||"sin_facturar")==="complemento"||(t.billingStatus||"sin_facturar")==="pagado").reduce((s,t)=>s+(Number(t.amount) || 0),0);
  const dStats = drivers.map(d=>({...d,cnt:ft.filter(t=>t.driverId===d.id&&(t.date || "").startsWith(mk)).length})).sort((a,b)=>b.cnt-a.cnt);
  const maxC = dStats[0]?.cnt||1;
  const clientStats = [...new Set(mt.map(t=>t.client).filter(Boolean))].map(c=>({c,total:mt.filter(t=>t.client===c).reduce((s,t)=>s+(Number(t.amount) || 0),0),count:mt.filter(t=>t.client===c).length})).sort((a,b)=>b.total-a.total).slice(0,5);

  // Driver activity
  const todayStr = today();
  const yest = haceDias(1);
  const driversToday = new Set(trips.filter(t=>t.date===todayStr).map(t=>t.driverId));
  const driversYest = new Set(trips.filter(t=>t.date===yest).map(t=>t.driverId));
  const lastTripDate = d => trips.filter(t=>t.driverId===d.id).sort((a,b)=>String(b.date || "").localeCompare(String(a.date || "")))[0]?.date || null;
  const daysSinceTrip = d => { const ld = lastTripDate(d); if (!ld) return null; const diff = (new Date(todayStr) - new Date(ld)) / 86400000; return Math.floor(diff); };
  const activeDrivers = drivers.filter(d => d.active !== false);
  const inactiveDrivers = activeDrivers.map(d => ({ ...d, days: daysSinceTrip(d) })).filter(d => d.days === null || d.days >= 1).sort((a,b) => (b.days??999) - (a.days??999));
  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{margin:0}}>Dashboard — {new Date().toLocaleDateString("es-MX",{month:"long",year:"numeric"})}</div>
        <div className="pill-tabs" style={{margin:0}}>
          <button className={`pill-tab ${selRS==="all"?"act":""}`} onClick={()=>setSelRS("all")}>Global</button>
          {razones.filter(r=>r.active).map(r=><button key={r.id} className={`pill-tab ${selRS===r.id?"act":""}`} onClick={()=>setSelRS(r.id)}>{r.short}</button>)}
        </div>
      </div>
      <SmartAlerts trips={trips} outsourced={outsourced} inspections={inspections} vehicles={vehicles} expenses={expenses}/>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10,marginBottom:12}}>
        <div className="card kpi"><div className="kv">{mt.length+outFilt.length}</div><div className="kl">Servicios</div></div>
        <div className="card kpi"><div className="kv">{fmt$(income)}</div><div className="kl">Ingresos</div></div>
        <div className="card kpi"><div className="kv" style={{color:"var(--green)"}}>{fmt$(collected)}</div><div className="kl">Cobrado</div></div>
        <div className="card kpi" style={{borderColor:income-collected>0?"#f59e0b44":"#22c55e44"}}><div className="kv" style={{color:income-collected>0?"var(--amber)":"var(--green)"}}>{fmt$(income-collected)}</div><div className="kl">Por cobrar</div></div>
        <div className="card kpi"><div className="kv" style={{color:"var(--red)"}}>{fmt$(exps)}</div><div className="kl">Gastos</div></div>
        <div className="card kpi" style={{borderColor:profit>=0?"#22c55e44":"#ef444444"}}><div className="kv" style={{color:profit>=0?"var(--green)":"var(--red)"}}>{fmt$(profit)}</div><div className="kl">Utilidad</div></div>
      </div>
      <TrendChart trips={trips} expenses={expenses} outsourced={outsourced} selRS={selRS}/>
      <AgingCartera trips={trips} selRS={selRS}/>

      {/* Driver activity */}
      <div className="card mb12">
        <div className="flex aic jb mb10">
          <div style={{ fontWeight: 700 }}>🧑‍✈️ Actividad de choferes hoy</div>
          <span className="tsm txt2">{todayStr}</span>
        </div>
        <div className="g2 mb10">
          <div style={{ textAlign: "center", padding: "10px 8px", background: "var(--bg3)", borderRadius: 6 }}>
            <div style={{ fontSize: 28, fontWeight: 800, color: "var(--green)" }}>{driversToday.size}</div>
            <div className="tsm txt2">Subieron viaje hoy</div>
            {[...driversToday].map(id => { const d = drivers.find(x=>x.id===id); return d ? <div key={id} className="tsm" style={{color:"var(--green)"}}>✓ {d.name}</div> : null; })}
          </div>
          <div style={{ textAlign: "center", padding: "10px 8px", background: "var(--bg3)", borderRadius: 6 }}>
            <div style={{ fontSize: 28, fontWeight: 800, color: "var(--amber)" }}>{driversYest.size}</div>
            <div className="tsm txt2">Subieron ayer</div>
            {[...driversYest].map(id => { const d = drivers.find(x=>x.id===id); return d ? <div key={id} className="tsm txt2">✓ {d.name}</div> : null; })}
          </div>
        </div>
        {inactiveDrivers.length > 0 && (
          <div>
            <div className="tsm txt2 mb6" style={{ fontWeight: 700, color: "var(--amber)" }}>⚠ Sin viaje registrado hoy:</div>
            {inactiveDrivers.map(d => (
              <div key={d.id} className="flex aic jb" style={{ padding: "6px 0", borderTop: "1px solid var(--border)" }}>
                <div>
                  <span style={{ fontWeight: 600 }}>{d.name}</span>
                  <span className="tsm txt2 ml8">
                    {d.days === null ? "Sin viajes registrados" : d.days === 1 ? "Último viaje ayer" : `Último viaje hace ${d.days} días`}
                  </span>
                  {d.days !== null && d.days >= 3 && <span className="badge br ml6">Inactivo {d.days}d</span>}
                </div>
                {d.phone && (
                  <a href={`https://wa.me/521${d.phone}?text=${encodeURIComponent(`Hola ${d.name.split(" ")[0]}, recuerda registrar tus viajes del día en la app TransControl.`)}`}
                    target="_blank" rel="noreferrer" className="btn btn-g btn-sm" style={{ textDecoration: "none" }}>
                    💬 Recordar
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
        {inactiveDrivers.length === 0 && <div className="tsm" style={{ color: "var(--green)" }}>✓ Todos los choferes registraron viaje hoy</div>}
      </div>

      <div className="g2" style={{gap:16}}>
        <div>
          <div className="stitle">Conductores este mes</div>
          <div className="card mb12">
            {dStats.map(d=>(
              <div key={d.id} style={{marginBottom:14}}>
                <div className="flex aic jb mb4"><span style={{fontWeight:600}}>{d.name}</span><span className="tsm txt2">{d.cnt} viajes</span></div>
                <div className="prog"><div className="progf" style={{width:`${(d.cnt/maxC)*100}%`}}/></div>
              </div>
            ))}
          </div>
          <div className="stitle">Top clientes del mes</div>
          <div className="card">
            {!clientStats.length?<div className="tsm txt2">Sin datos este mes</div>:clientStats.map((c,i)=>(
              <div key={c.c} className="flex aic jb" style={{padding:"8px 0",borderBottom:"1px solid var(--border)"}}>
                <div className="flex aic gap8">
                  <span style={{fontFamily:"'Barlow Condensed'",fontWeight:800,fontSize:18,color:"var(--amber)",width:24}}>{i+1}</span>
                  <div><div style={{fontWeight:600,fontSize:14}}>{c.c}</div><div className="tsm txt2">{c.count} servicio(s)</div></div>
                </div>
                <span style={{color:"var(--green)",fontWeight:700}}>{fmt$(c.total)}</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="stitle">Por Razón Social</div>
          {razones.filter(r=>r.active).map(r=>{
            const rT=trips.filter(t=>t.razonSocialId===r.id&&(t.date || "").startsWith(mk));
            const rO=outsourced.filter(o=>o.razonSocialId===r.id&&(o.date || "").startsWith(mk));
            const rI=rT.reduce((s,t)=>s+(Number(t.amount) || 0),0)+rO.reduce((s,o)=>s+(Number(o.clientAmount) || 0),0);
            const rE=expenses.filter(e=>e.razonSocialId===r.id&&e.month===mk).reduce((s,e)=>s + (Number(e.amount) || 0),0)+rT.reduce((s,t)=>s+(t.tripExpenses||[]).reduce((a,x)=>a + (Number(x.amount) || 0),0),0)+rO.reduce((s,o)=>s+(Number(o.providerAmount) || 0),0);
            const pct=rI>0?Math.round(((rI-rE)/rI)*100):0;
            return (
              <div key={r.id} className="card mb8">
                <div className="flex aic jb mb8"><span className="rs-pill">{r.short}</span><span className="tsm txt2">{rT.length+rO.length} servicios</span></div>
                <div className="g3 tsm mb8">
                  <div><div style={{color:"var(--green)",fontWeight:700}}>{fmt$(rI)}</div><div className="txt2">Ingresos</div></div>
                  <div><div style={{color:"var(--red)",fontWeight:700}}>{fmt$(rE)}</div><div className="txt2">Gastos</div></div>
                  <div><div style={{color:rI-rE>=0?"var(--green)":"var(--red)",fontWeight:700}}>{fmt$(rI-rE)}</div><div className="txt2">Utilidad</div></div>
                </div>
                <div className="flex aic jb tsm txt2 mb4"><span>Margen neto</span><span style={{fontWeight:700,color:pct>=15?"var(--green)":pct>=5?"var(--amber)":"var(--red)"}}>{pct}%</span></div>
                <div className="prog"><div className="progf" style={{width:`${Math.max(0,Math.min(100,pct))}%`,background:pct>=15?"var(--green)":pct>=5?"var(--amber)":"var(--red)"}}/></div>
              </div>
            );
          })}
          <div className="stitle mt12">Utilización de flota hoy</div>
          <div className="card">{(()=>{
            const td=today();const av=vehicles.filter(v=>v.active);
            const wk=[...new Set(trips.filter(t=>t.date===td).map(t=>t.vehicleId))].length;
            const pct=av.length>0?Math.round((wk/av.length)*100):0;
            return (<div>
              <div className="flex aic jb mb8"><span className="tsm txt2">{wk}/{av.length} unidades trabajando hoy</span><span style={{fontWeight:800,color:pct>=70?"var(--green)":pct>=40?"var(--amber)":"var(--red)"}}>{pct}%</span></div>
              <div className="prog"><div className="progf" style={{width:`${pct}%`,background:pct>=70?"var(--green)":pct>=40?"var(--amber)":"var(--red)"}}/></div>
              <div className="tsm txt2 mt8">Meta recomendada: &gt;70% de utilización</div>
            </div>);
          })()}</div>
        </div>
      </div>
    </div>
  );
}

function TripExpensesManager({ trip, onUpdate }) {
  const [newE, setNewE] = useState({ cat: "Comisión", desc: "", amount: "", paid: false, paymentMethod: "transferencia" });
  const [payingId, setPayingId] = useState(null);
  const [payMethod, setPayMethod] = useState("transferencia");
  const [delEId, setDelEId] = useState(null);
  const expenses = trip.tripExpenses || [];
  const save = patch => onUpdate(trip.id, patch);
  const addE = () => {
    const amt = parseFloat(newE.amount);
    if (!newE.desc || isNaN(amt) || amt <= 0) return;
    const item = { id: genId(), cat: newE.cat, desc: newE.desc, amount: amt, paid: newE.paid, paymentMethod: newE.paid ? newE.paymentMethod : "", paidDate: newE.paid ? today() : null };
    save(cur => ({ tripExpenses: [...(cur.tripExpenses || []), item] }));
    setNewE({ cat: "Comisión", desc: "", amount: "", paid: false, paymentMethod: "transferencia" });
  };
  const markPaid = id => { const pm = payMethod; save(cur => ({ tripExpenses: (cur.tripExpenses || []).map(e => e.id === id ? { ...e, paid: true, paidDate: today(), paymentMethod: pm } : e) })); setPayingId(null); };
  const delE = id => { save(cur => ({ tripExpenses: (cur.tripExpenses || []).filter(e => e.id !== id) })); setDelEId(null); };
  const total = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const pending = expenses.filter(e => e.paid !== true).reduce((s, e) => s + (Number(e.amount) || 0), 0);
  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
      <div className="flex aic jb mb8">
        <div style={{ fontWeight: 700, fontSize: 14 }}>💸 Gastos del viaje</div>
        {total > 0 && <span className="tsm txt2">{fmt$(total)} total{pending > 0 ? ` · ` : " · "}<span style={{ color: pending > 0 ? "var(--amber)" : "var(--green)" }}>{pending > 0 ? `${fmt$(pending)} pendiente` : "✓ todo pagado"}</span></span>}
      </div>
      {expenses.length === 0 && <div className="tsm txt2 mb8">Sin gastos registrados en este viaje.</div>}
      {expenses.map(e => (
        <div key={e.id} className="flex aic jb" style={{ padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600 }}>{e.desc}</div>
            <div className="tsm txt2">{e.cat} · <strong>{fmt$(e.amount)}</strong></div>
            {e.paid === true
              ? <div className="tsm" style={{ color: "var(--green)" }}>✓ Pagado{e.paidDate ? ` ${fmtDate(e.paidDate)}` : ""}{e.paymentMethod ? ` · ${e.paymentMethod}` : ""}</div>
              : payingId === e.id
                ? <div className="flex gap4 aic mt4">
                    <select value={payMethod} onChange={ev => setPayMethod(ev.target.value)} style={{ fontSize: 12, padding: "4px 6px" }}>
                      <option value="transferencia">🏦 Transferencia</option>
                      <option value="efectivo">💵 Efectivo</option>
                      <option value="cheque">📝 Cheque</option>
                    </select>
                    <button className="btn btn-gr btn-sm" onClick={() => markPaid(e.id)}>✓ Pagar</button>
                    <button className="btn btn-g btn-sm" onClick={() => setPayingId(null)}>✕</button>
                  </div>
                : <button className="btn btn-a btn-sm mt4" onClick={() => { setPayingId(e.id); setPayMethod("transferencia"); }}>Marcar pagado</button>
            }
          </div>
          <div className="flex gap4 aic ml8">
            <span className={`badge ${e.paid === true ? "bg" : "ba"}`}>{e.paid === true ? "✓ Pagado" : "Pendiente"}</span>
            {delEId === e.id
              ? <div className="flex gap4"><span className="tsm" style={{ color: "var(--red)" }}>¿Eliminar?</span><button className="btn btn-r btn-sm" onClick={() => delE(e.id)}>Sí</button><button className="btn btn-g btn-sm" onClick={() => setDelEId(null)}>No</button></div>
              : <button className="btn btn-g btn-sm" onClick={() => setDelEId(e.id)}>🗑</button>
            }
          </div>
        </div>
      ))}
      <div className="mt12" style={{ background: "var(--bg3)", borderRadius: 6, padding: 12 }}>
        <div className="tsm txt2 mb8" style={{ fontWeight: 700 }}>+ Agregar gasto al viaje</div>
        <div className="g2 mb6">
          <Field label="Categoría"><select value={newE.cat} onChange={e => setNewE(p => ({ ...p, cat: e.target.value }))}>{TRIP_EXP_CATS.map(c => <option key={c} value={c}>{c}</option>)}</select></Field>
          <Field label="Descripción *"><input placeholder="Ej: Comisión del flete" value={newE.desc} onChange={e => setNewE(p => ({ ...p, desc: e.target.value }))} onKeyDown={e => e.key === "Enter" && addE()} /></Field>
        </div>
        <div className="g2 mb8">
          <Field label="Monto ($) *"><input type="number" placeholder="0.00" value={newE.amount} onChange={e => setNewE(p => ({ ...p, amount: e.target.value }))} /></Field>
          <Field label="Forma de pago"><select value={newE.paymentMethod} onChange={e => setNewE(p => ({ ...p, paymentMethod: e.target.value }))}><option value="transferencia">🏦 Transferencia</option><option value="efectivo">💵 Efectivo</option><option value="cheque">📝 Cheque</option></select></Field>
        </div>
        <div className="flex aic gap8 mb10">
          <ChkBox checked={newE.paid} onChange={() => setNewE(p => ({ ...p, paid: !p.paid }))} />
          <span className="tsm">Ya fue pagado al registrar</span>
        </div>
        <button className="btn btn-a btn-sm" onClick={addE}><Ico path={IC.plus} size={14} /> Agregar gasto</button>
      </div>
    </div>
  );
}

// ─── IVA HELPERS ─────────────────────────────────────────────────────────────
function ivaTotal(base, sinFactura, retention) {
  if (!base || sinFactura) return base || 0;
  return base * (retention ? 1.12 : 1.16);
}

// Total a cobrar de un servicio. Si trae varias facturas con retención mixta,
// el total real viene de Facturama (invoiceTotal) y ese manda.
// Efectivo = sin factura: la bandera sinFactura o el estado "sin_factura" (el
// bot usa la misma regla). Así un viaje en efectivo nunca suma IVA.
const esSinFactura = t => !!(t?.sinFactura || t?.billingStatus === "sin_factura");
function totalTrip(t) {
  if (!t) return 0;
  const sf = esSinFactura(t);
  if (t.amount && !sf && t.invoiceTotal) return Number(t.invoiceTotal) || 0;
  return ivaTotal(Number(t.amount) || 0, sf, t.ivaRetention);
}

function IVACalc({ base, sinFactura, retention, label = "Total a cobrar" }) {
  if (!base || base <= 0) return null;
  if (sinFactura) return (
    <div className="tsm" style={{ color: "var(--txt2)", padding: "4px 0" }}>💵 Sin factura — sin IVA ni retención</div>
  );
  const iva = base * 0.16;
  const ret = retention ? base * 0.04 : 0;
  const total = base + iva - ret;
  return (
    <div style={{ background: "var(--bg3)", borderRadius: 6, padding: "10px 12px", fontSize: 13, marginTop: 6 }}>
      <div className="flex jb mb4"><span className="txt2">Subtotal (sin IVA):</span><span>{fmt$(base)}</span></div>
      <div className="flex jb mb4"><span className="txt2">+ IVA 16%:</span><span>{fmt$(iva)}</span></div>
      {retention && <div className="flex jb mb4"><span style={{ color: "var(--amber)" }}>− Retención IVA 4%:</span><span style={{ color: "var(--amber)" }}>({fmt$(ret)})</span></div>}
      <div className="flex jb" style={{ fontWeight: 800, borderTop: "1px solid var(--border)", paddingTop: 6, marginTop: 2 }}>
        <span>{label}:</span>
        <span style={{ color: "var(--green)", fontSize: 15 }}>{fmt$(total)}</span>
      </div>
    </div>
  );
}

function IVAToggles({ sinFactura, retention, onToggleSF, onToggleRet }) {
  return (
    <div className="fcol gap4 mt8">
      <div className="flex aic gap8 tsm">
        <ChkBox checked={!!sinFactura} onChange={onToggleSF} />
        <span>Sin factura / Efectivo (sin IVA)</span>
      </div>
      {!sinFactura && (
        <div className="flex aic gap8 tsm">
          <ChkBox checked={!!retention} onChange={onToggleRet} />
          <span>Retención de IVA 4% (cliente retiene)</span>
        </div>
      )}
    </div>
  );
}

function BillingPanel({ trip, onUpdate }) {
  const [invNum, setInvNum] = useState(trip.invoiceNumber || "");
  const [pendingMethod, setPendingMethod] = useState(false); // show PPD/PUE after PDF upload
  // Fecha en que el cliente pagó (19-nov-2026, Alan): antes todo pago quedaba
  // con la fecha del día en que se picaba el botón.
  const [fechaPago, setFechaPago] = useState(today());
  const fechaDePago = () => (/^\d{4}-\d{2}-\d{2}$/.test(fechaPago) && fechaPago <= today() ? fechaPago : today());
  const save = patch => onUpdate(trip.id, patch);
  const bs = trip.billingStatus || "sin_facturar";
  const mp = trip.metodoPago || "";
  const selectMethod = method => {
    save({ billingStatus: "facturado", metodoPago: method, sinFactura: false, ...(invNum ? { invoiceNumber: invNum } : {}) });
    setPendingMethod(false);
  };
  const sinFacturaAct = esSinFactura(trip);
  const noFacturado = bs === "sin_facturar" || bs === "sin_factura";
  // Revertir un pago: si era efectivo regresa a "pendiente de pago (efectivo)",
  // si no, a "facturado" (con su PPD/PUE si lo tenía).
  const eraEfectivo = !!trip.sinFactura || (!mp && trip.paymentMethod === "efectivo");
  // Comprobante de pago (29-oct-2026): se puede subir en cualquier estado; al
  // subirlo el servicio queda PAGADO (un PPD sigue pidiendo su complemento).
  const alSubirComprobante = () => {
    if (bs === "pagado") return;
    const aviso = bs === "sin_facturar" ? "\n(Ojo: todavía no está facturado.)" : mp === "PPD" ? "\n(Es PPD: después sube el complemento de pago.)" : "";
    if (confirm(`Comprobante guardado. ¿Marco el servicio como PAGADO con fecha ${fmtDate(fechaDePago())}?${aviso}`))
      save({ billingStatus: "pagado", paidDate: fechaDePago(), ...(bs === "sin_factura" ? { paymentMethod: trip.paymentMethod || "efectivo" } : {}) });
  };
  const alBorrarComprobante = () => {
    if (bs === "pagado" && confirm("¿También regreso el servicio a POR COBRAR?"))
      save(eraEfectivo ? { billingStatus: "sin_factura", sinFactura: true, paidDate: null } : { billingStatus: "facturado", paidDate: null });
  };
  const ppdSinComplemento = bs === "pagado" && mp === "PPD" && !trip.complementoSubido;
  return (
    <div style={{ background: "var(--bg3)", border: "1px solid var(--border)", borderRadius: 6, padding: 14, marginTop: 8 }}>
      <div className="stitle" style={{ fontSize: 15, marginBottom: 10 }}>💰 Cobranza y facturación SAT</div>

      {/* IVA breakdown */}
      {trip.amount > 0 && (
        <div className="mb12">
          <IVAToggles sinFactura={sinFacturaAct} retention={trip.ivaRetention}
            onToggleSF={() => save({ sinFactura: !sinFacturaAct, ivaRetention: false,
              // mientras no esté facturado, el estado sigue a la bandera (y al revés)
              ...(noFacturado ? { billingStatus: !sinFacturaAct ? "sin_factura" : "sin_facturar" } : {}) })}
            onToggleRet={() => save({ ivaRetention: !trip.ivaRetention })} />
          <IVACalc base={trip.amount} sinFactura={sinFacturaAct} retention={trip.ivaRetention} label="Total a cobrar" />
        </div>
      )}

      {/* Forma de pago operativa */}
      <Field label="Forma de pago" style={{ marginBottom: 12 }}>
        <select value={trip.paymentMethod || ""} onChange={e => {
          const pm = e.target.value;
          const patch = { paymentMethod: pm };
          // Efectivo => no se factura (pendiente de pago); otra forma => por facturar. Solo si aún no está facturado/pagado.
          if (bs === "sin_facturar" || bs === "sin_factura") {
            patch.billingStatus = pm === "efectivo" ? "sin_factura" : "sin_facturar";
            patch.sinFactura = pm === "efectivo";
            if (pm === "efectivo") patch.ivaRetention = false;
          }
          save(patch);
        }}>
          <option value="">Sin definir</option>
          <option value="efectivo">💵 Efectivo</option>
          <option value="transferencia">🏦 Transferencia</option>
          <option value="cheque">📝 Cheque</option>
        </select>
      </Field>

      {/* Estado actual */}
      <div className="flex aic gap8 mb12">
        <BillingBadge v={bs} mp={mp} />
        {mp && <span className="tsm txt2">Método SAT: <strong>{mp}</strong></span>}
      </div>

      {/* Fecha del pago: la usan todos los botones y comprobantes que marcan PAGADO */}
      {bs !== "pagado" && (
        <Field label="Fecha del pago" style={{ marginBottom: 12 }}>
          <input type="date" value={fechaPago} max={today()} onChange={e => setFechaPago(e.target.value)} style={{ maxWidth: 200 }} />
        </Field>
      )}

      {/* ── SIN FACTURAR: subir factura PDF dispara PPD/PUE ── */}
      {(bs === "sin_facturar" || bs === "sin_factura") && (
        <div className="fcol gap8">
          <Field label="No. Factura / Folio CFDI (opcional)">
            <input value={invNum} onChange={e => setInvNum(e.target.value)} placeholder="F-2025-001" />
          </Field>

          {/* Subir factura = paso 1 */}
          {!pendingMethod && (
            <div className="card" style={{ background: "var(--bg)" }}>
              <div className="tsm txt2 mb8" style={{ fontWeight: 700 }}>📎 Subir factura CFDI (PDF)</div>
              <PhotoBtn label="Subir factura PDF" photoKey={[trip.id, "invoice"]} compact
                onLoad={() => setPendingMethod(true)} />
              <div className="tsm txt2 mt6">Al subir el PDF se pedirá seleccionar PPD o PUE.</div>
              <button className="btn btn-g btn-sm mt6" onClick={() => setPendingMethod(true)}>Ya está facturado → elegir PPD/PUE</button>
            </div>
          )}

          {/* Seleccionar PPD/PUE = paso 2, aparece tras subir */}
          {pendingMethod && (
            <div className="card" style={{ background: "#22c55e0a", border: "1px solid var(--green)" }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>✓ Factura subida — ¿Método de pago SAT?</div>
              <div className="tsm txt2 mb12">Selecciona cómo va a pagar el cliente según el CFDI emitido:</div>
              <div className="flex gap8 wrap">
                <button className="btn btn-a" style={{ flex: 1, justifyContent: "center" }} onClick={() => selectMethod("PPD")}>
                  📋 PPD — Pago diferido<br/><span style={{ fontWeight: 400, fontSize: 11 }}>El cliente pagará después</span>
                </button>
                <button className="btn btn-b" style={{ flex: 1, justifyContent: "center" }} onClick={() => selectMethod("PUE")}>
                  💳 PUE — Una exhibición<br/><span style={{ fontWeight: 400, fontSize: 11 }}>Pago inmediato o ya pagó</span>
                </button>
              </div>
              <button className="btn btn-g btn-sm mt8" onClick={() => setPendingMethod(false)}>↩ Cancelar</button>
            </div>
          )}

          <div className="flex gap4 wrap">
            <button className="btn btn-g btn-sm" onClick={() => save({ billingStatus: "sin_factura", sinFactura: true, ivaRetention: false })}>💵 Sin factura / Efectivo</button>
            <button className="btn btn-gr btn-sm" onClick={() => save({ billingStatus: "pagado", paidDate: fechaDePago(), paymentMethod: "efectivo", sinFactura: true, ivaRetention: false })}>✓ Pagado en efectivo</button>
          </div>
        </div>
      )}

      {/* ── FACTURADO sin PPD/PUE: antes no mostraba ningún botón (callejón sin salida) ── */}
      {bs === "facturado" && !mp && (
        <div className="fcol gap8">
          <div className="card" style={{ background: "#f59e0b0a", border: "1px solid var(--amber)" }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>🧾 Facturado — falta el método de pago SAT</div>
            <div className="tsm txt2 mb8">Elige PPD o PUE según el CFDI emitido, o márcalo pagado si ya cobraste.</div>
            <div className="flex gap8 wrap">
              <button className="btn btn-a btn-sm" onClick={() => selectMethod("PPD")}>📋 PPD — pago diferido</button>
              <button className="btn btn-b btn-sm" onClick={() => selectMethod("PUE")}>💳 PUE — una exhibición</button>
            </div>
          </div>
          <div className="flex gap4 wrap">
            <button className="btn btn-gr btn-sm" onClick={() => save({ billingStatus: "pagado", paidDate: fechaDePago() })}>✓ Marcar pagado</button>
            <button className="btn btn-g btn-sm" onClick={() => save({ billingStatus: "sin_facturar", metodoPago: "" })}>↩ Revertir</button>
          </div>
        </div>
      )}

      {/* ── FACTURADO PPD: pendiente de complemento ── */}
      {bs === "facturado" && mp === "PPD" && (
        <div className="fcol gap8">
          <div className="card" style={{ background: "#f59e0b0a", border: "1px solid var(--amber)" }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>📋 Pendiente: Complemento de pago</div>
            <div className="tsm txt2 mb8">Sube el complemento SAT cuando el cliente realice el pago.</div>
            <div className="flex gap8 wrap">
              <div><div className="tsm txt2 mb4">Comprobante de pago del cliente</div>
                <PhotoBtn label="Subir comprobante" photoKey={[trip.id, "payment"]} compact onLoad={alSubirComprobante} onDelete={alBorrarComprobante} /></div>
              <div><div className="tsm txt2 mb4">Complemento de pago SAT</div>
                <PhotoBtn label="Subir complemento" photoKey={[trip.id, "complemento"]} compact
                  onLoad={() => save({ billingStatus: "pagado", paidDate: trip.paidDate || fechaDePago(), complementoSubido: true })} /></div>
            </div>
          </div>
          <div className="flex gap4 wrap">
            <button className="btn btn-gr btn-sm" onClick={() => save({ billingStatus: "pagado", paidDate: fechaDePago(), complementoSubido: true })}>
              ✓ Marcar pagado c/Complemento
            </button>
            <button className="btn btn-g btn-sm" onClick={() => save({ billingStatus: "sin_facturar", metodoPago: "" })}>↩ Revertir</button>
          </div>
        </div>
      )}

      {/* ── FACTURADO PUE: pendiente de comprobante ── */}
      {bs === "facturado" && mp === "PUE" && (
        <div className="fcol gap8">
          <div className="card" style={{ background: "#3b82f60a", border: "1px solid var(--blue)" }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>💳 Pendiente: Comprobante de pago</div>
            <div className="tsm txt2 mb4">Comprobante de pago del cliente</div>
            <PhotoBtn label="Subir comprobante" photoKey={[trip.id, "payment"]} compact
              onLoad={() => save({ billingStatus: "pagado", paidDate: fechaDePago() })} onDelete={alBorrarComprobante} />
          </div>
          <div className="flex gap4 wrap">
            <button className="btn btn-gr btn-sm" onClick={() => save({ billingStatus: "pagado", paidDate: fechaDePago() })}>✓ Marcar pagado</button>
            <button className="btn btn-g btn-sm" onClick={() => save({ billingStatus: "sin_facturar", metodoPago: "" })}>↩ Revertir</button>
          </div>
        </div>
      )}

      {/* ── PAGADO ── */}
      {bs === "pagado" && (
        <div className="fcol gap8">
          <div className="card" style={{ background: "#22c55e0a", border: "1px solid var(--green)" }}>
            <div style={{ fontWeight: 700, color: "var(--green)", marginBottom: 4 }}>
              ✓ {mp === "PPD" ? (ppdSinComplemento ? "Pagado — falta el complemento de pago" : "Pagado con complemento emitido") : "Pagado"}
            </div>
            <div className="flex aic gap8 tsm txt2">Fecha del pago:
              <input type="date" value={trip.paidDate || ""} max={today()} style={{ maxWidth: 170 }}
                onChange={e => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today()) save({ paidDate: v }); }} />
            </div>
            {ppdSinComplemento && (
              <div className="mt8"><div className="tsm txt2 mb4">Complemento de pago SAT</div>
                <PhotoBtn label="Subir complemento" photoKey={[trip.id, "complemento"]} compact onLoad={() => save({ complementoSubido: true })} />
                <button className="btn btn-gr btn-sm mt6" onClick={() => save({ complementoSubido: true })}>✓ Ya se emitió el complemento</button>
              </div>
            )}
          </div>
          <button className="btn btn-g btn-sm" style={{ color: "var(--amber)", borderColor: "var(--amber)" }}
            onClick={() => save(eraEfectivo ? { billingStatus: "sin_factura", sinFactura: true, paidDate: null } : { billingStatus: "facturado", paidDate: null })}>
            ↩ Revertir pago{eraEfectivo ? " (vuelve a efectivo pendiente)" : ""}
          </button>
        </div>
      )}

      {/* Folio CFDI editable */}
      {bs !== "sin_facturar" && bs !== "sin_factura" && (
        <div className="mt12">
          <Field label="No. Factura / Folio CFDI">
            <div className="flex gap4">
              <input value={invNum} onChange={e => setInvNum(e.target.value)} placeholder="F-2025-001" style={{ flex: 1 }} />
              <button className="btn btn-g btn-sm" onClick={() => save({ invoiceNumber: invNum })}>✓</button>
            </div>
          </Field>
        </div>
      )}

      {/* Documentos siempre disponibles */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 8, marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
        <div><div className="tsm txt2 mb4">Carta Porte</div><PhotoBtn label="Ver/subir" photoKey={[trip.id, "cartaporte"]} compact /></div>
        <div><div className="tsm txt2 mb4">Comprobante entrega</div><PhotoBtn label="Ver/subir" photoKey={[trip.id, "delivery"]} compact /></div>
        <div><div className="tsm txt2 mb4">Factura CFDI</div><PhotoBtn label="Ver/subir" photoKey={[trip.id, "invoice"]} compact /></div>
        {mp === "PPD" && <div><div className="tsm txt2 mb4">Complemento SAT</div><PhotoBtn label="Ver/subir" photoKey={[trip.id, "complemento"]} compact /></div>}
        <div><div className="tsm txt2 mb4">Comprobante pago</div><PhotoBtn label="Ver/subir" photoKey={[trip.id, "payment"]} compact onLoad={alSubirComprobante} onDelete={alBorrarComprobante} /></div>
      </div>

      {(trip.tripExpenses || []).length > 0 && (
        <div className="mt8 pt8" style={{ borderTop: "1px solid var(--border)" }}>
          <div className="tsm txt2 mb4">Gastos del viaje:</div>
          {trip.tripExpenses.map(e => <div key={e.id} className="flex aic jb tsm" style={{ padding: "2px 0" }}><span>{e.desc}</span><span style={{ color: "var(--red)" }}>{fmt$(e.amount)}</span></div>)}
        </div>
      )}
    </div>
  );
}

// Editor de monto con servicio base + extras (patio regulador, demoras, maniobras...) para la pestaña Viajes.
// Mismo modelo de datos que QuickAmountRow del Cierre (amountBase/amountExtras). Si se cambia uno, sincronizar el otro.
function TripAmountEditor({ t, vehicles, onUpdate, tarifario, onUpsertTarifa, onDone }) {
  const unidad = modeloUnidad(t, vehicles);
  const { suya: suggestion, otras } = tarifasDe(tarifario, t, vehicles);
  const [base, setBase] = useState(t.amountBase || t.amount || "");
  const [extras, setExtras] = useState(t.amountExtras || []);
  const [newDesc, setNewDesc] = useState("");
  const [newAmt, setNewAmt] = useState("");
  const [sinFact, setSinFact] = useState(esSinFactura(t));
  const [ret, setRet] = useState(!!t.ivaRetention);
  const [saveTar, setSaveTar] = useState(true);
  const baseNum = parseFloat(base) || 0;
  const extrasTotal = extras.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const total = baseNum + extrasTotal;
  const addExtra = () => {
    const a = parseFloat(newAmt);
    if (!newDesc || isNaN(a) || a <= 0) return;
    setExtras(p => [...p, { id: genId(), desc: newDesc, amount: a }]);
    setNewDesc(""); setNewAmt("");
  };
  const save = () => {
    if (total <= 0) return;
    const bs0 = t.billingStatus || "sin_facturar";
    onUpdate(t.id, { amount: total, amountBase: baseNum, amountExtras: extras, sinFactura: sinFact, ivaRetention: !sinFact && ret,
      ...((bs0 === "sin_facturar" || bs0 === "sin_factura") ? { billingStatus: sinFact ? "sin_factura" : "sin_facturar" } : {}) });
    if (saveTar && onUpsertTarifa && t.client && t.origin && t.destination)
      onUpsertTarifa(t.client, t.origin, t.destination, baseNum, extras, unidad);
    onDone && onDone();
  };
  return (
    <div className="fcol gap4" style={{ flex: 1 }}>
      {suggestion && (
        <div className="tsm" style={{ color: "var(--green)" }}>
          💡 Tarifario{suggestion.unidad ? ` ${suggestion.unidad}` : ""}: {fmt$(totalTarifa(suggestion))}
          <button className="btn btn-g btn-sm ml8" onClick={() => { setBase(suggestion.base); setExtras(suggestion.extras || []); }}>Usar</button>
        </div>
      )}
      {otras.length > 0 && <div className="tsm txt2">Otras unidades: {otras.map(x => `${x.unidad} ${fmt$(totalTarifa(x))}`).join(" · ")}</div>}
      <Field label="Servicio base ($) *">
        <input type="number" placeholder="0.00" value={base} onChange={e => setBase(e.target.value)} autoFocus />
      </Field>
      {extras.length > 0 && (
        <div className="fcol gap4 mb4">
          {extras.map(e => (
            <div key={e.id} className="flex aic gap4">
              <span className="tsm" style={{ flex: 1 }}>{e.desc}</span>
              <span className="tsm txt2">{fmt$(e.amount)}</span>
              <button className="btn btn-g btn-sm" style={{ fontSize: 11 }} onClick={() => setExtras(p => p.filter(x => x.id !== e.id))}>🗑</button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap4 mb4">
        <input placeholder="Extra: patio regulador, demora, maniobra..." value={newDesc} onChange={e => setNewDesc(e.target.value)} style={{ flex: 2 }} />
        <input type="number" placeholder="$0" value={newAmt} onChange={e => setNewAmt(e.target.value)} style={{ flex: 1, minWidth: 0 }} onKeyDown={e => e.key === "Enter" && addExtra()} />
        <button className="btn btn-g btn-sm" onClick={addExtra}><Ico path={IC.plus} size={14} /></button>
      </div>
      {total > 0 && (
        <div className="flex aic jb mb4 p8" style={{ background: "var(--bg)", borderRadius: 6 }}>
          <span className="tsm txt2">Total subtotal:</span>
          <span style={{ fontWeight: 800 }}>{fmt$(total)}
            {extras.length > 0 && <span className="tsm txt2"> ({fmt$(baseNum)} servicio + {fmt$(extrasTotal)} extras)</span>}
          </span>
        </div>
      )}
      <IVAToggles sinFactura={sinFact} retention={ret}
        onToggleSF={() => { setSinFact(p => !p); setRet(false); }}
        onToggleRet={() => setRet(p => !p)} />
      <IVACalc base={total} sinFactura={sinFact} retention={ret} />
      {t.client && t.origin && t.destination && (
        <div className="flex aic gap8">
          <ChkBox checked={saveTar} onChange={() => setSaveTar(p => !p)} />
          <span className="tsm txt2">Guardar en tarifario ({t.client} · {t.origin} → {t.destination}{unidad ? ` · ${unidad}` : ""})</span>
        </div>
      )}
      <div className="flex gap4">
        <button className="btn btn-gr btn-sm" onClick={save} disabled={total <= 0} style={{ flex: 1, justifyContent: "center" }}>✓ Guardar monto</button>
        <button className="btn btn-g btn-sm" onClick={onDone}>✕</button>
      </div>
    </div>
  );
}

// Panel del coordinador: un retiro puede repartirse en VARIAS entregas (cada
// partida a su destino) y solo el coordinador sabe como se parte. Aqui las
// enlaza y cierra el retiro cuando ya salio todo.
function PatioPanel({ trips, vehicles, onUpdate }) {
  const [enlazando, setEnlazando] = useState({});
  const abiertos = retirosAbiertos(trips);
  if (!abiertos.length) return null;
  const cerrar = r => onUpdate(r.id, cur => ({ retiro: { ...(cur.retiro || {}), cerrado: true, cerradoAt: new Date().toISOString() } }));
  const partidas = (r, n) => onUpdate(r.id, cur => ({ retiro: { ...(cur.retiro || {}), partidas: n ? Number(n) : null } }));
  return (
    <div className="card mb12" style={{ borderLeft: "3px solid var(--amber)" }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>📦 Mercancía en el patio ({abiertos.length})</div>
      <div className="tsm txt2 mb8">Retiros que todavía no salen completos. Enlaza cada entrega con su retiro para que el cruce contra el GPS cuadre.</div>
      {abiertos.map(r => {
        const ent = entregasDe(trips, r.id);
        const d = diasDesde(r.date);
        const v = (vehicles || []).find(x => x.id === r.vehicleId);
        // Candidatas: viajes posteriores, sin retiro asignado, que salen de ese patio
        // o son del mismo cliente. Se propone, decide el coordinador.
        const cand = (trips || []).filter(t => t.id !== r.id && !t.retiroId && !t.retiro &&
          t.date >= r.date &&
          (String(t.client || "").trim().toLowerCase() === String(r.client || "").trim().toLowerCase() ||
           String(t.origin || "").trim().toLowerCase().includes(String(r.retiro.patio || "").trim().toLowerCase())))
          .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 25);
        return (
          <div key={r.id} className="card mb8" style={{ background: "var(--bg3)", padding: 10 }}>
            <div className="flex aic jb mb4 wrap gap4">
              <div style={{ fontWeight: 700 }}>{r.client || "sin cliente"} · se retiró de {r.origin || "?"}</div>
              <span className={`badge ${d > 2 ? "br" : "ba"}`} style={{ fontSize: 10 }}>{d === 0 ? "hoy" : `${d} día${d > 1 ? "s" : ""} en patio`}</span>
            </div>
            <div className="tsm txt2 mb6">
              {fmtDate(r.date)} · en {r.retiro.patio}
              {v && <span> · 🚛 {v.plates}</span>}
              {r.driverName && <span> · 🧑‍✈️ {r.driverName}</span>}
            </div>
            <div className="flex aic gap8 mb6 wrap">
              <span className="tsm txt2">Partidas:</span>
              <input type="number" inputMode="numeric" placeholder="?" defaultValue={r.retiro.partidas || ""}
                style={{ width: 70 }} onBlur={e => partidas(r, e.target.value)} />
              <span className="tsm txt2">Entregadas: {ent.length}</span>
            </div>
            {ent.length > 0 && (
              <div className="fcol gap3 mb6">
                {ent.map(x => (
                  <div key={x.id} className="flex aic gap6 tsm">
                    <span>🏁</span>
                    <span style={{ fontWeight: 600 }}>{x.destination}</span>
                    <span className="txt2">· {fmtDate(x.date)}</span>
                    <button className="btn btn-g btn-sm" style={{ fontSize: 10 }}
                      onClick={() => onUpdate(x.id, { retiroId: "" })}>quitar</button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap8 wrap aic">
              <select value={enlazando[r.id] || ""} style={{ flex: 1, minWidth: 200 }}
                onChange={e => setEnlazando(p => ({ ...p, [r.id]: e.target.value }))}>
                <option value="">Enlazar una entrega de este retiro...</option>
                {cand.map(t => <option key={t.id} value={t.id}>{fmtDate(t.date)} · {t.origin} → {t.destination}</option>)}
              </select>
              <button className="btn btn-a btn-sm" disabled={!enlazando[r.id]}
                onClick={() => { onUpdate(enlazando[r.id], { retiroId: r.id }); setEnlazando(p => ({ ...p, [r.id]: "" })); }}>Enlazar</button>
              <button className="btn btn-gr btn-sm" onClick={() => { if (confirm(`¿Ya salió TODA la mercancía de ${r.client || "este retiro"} (${r.retiro.patio})?\nEl retiro se cierra y deja de aparecer como pendiente. Se puede reabrir desde Viajes.`)) cerrar(r); }}>✓ Ya salió todo</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Editor (admin) de los datos base de un viaje: corrige lo que capturó el chofer
// o el bot y permite cerrar un viaje que se quedó "en ruta" o "a medias".
function TripBaseEditor({ t, trips, drivers, vehicles, razones, clients, onUpdate, onDone }) {
  const [f, setF] = useState({
    client: t.client || "", date: t.date || "", origin: t.origin || "", destination: t.destination || "",
    driverId: t.driverId || "", vehicleId: t.vehicleId || "", razonSocialId: t.razonSocialId || "",
    docNum: t.docNum || "", tripStatus: t.tripStatus || "completado", leftAt: t.leftAt || "",
    sinCartaPorte: !!t.sinCartaPorte,
  });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const ETQ = { client: "Cliente", date: "Fecha", origin: "Origen", destination: "Destino", driverId: "Chofer (inicio)",
    vehicleId: "Unidad (inicio)", razonSocialId: "Razón social", docNum: "Carta porte", tripStatus: "Estado", leftAt: "Dónde quedó",
    sinCartaPorte: "No llevó carta porte" };
  const ver = (k, v) => k === "driverId" ? (drivers.find(d => d.id === v)?.name || v || "—")
    : k === "vehicleId" ? (vehicles.find(x => x.id === v)?.plates || v || "—")
    : k === "razonSocialId" ? (razones.find(r => r.id === v)?.short || (v ? v : "Sin RS"))
    : k === "tripStatus" ? (ESTADO_VIAJE[v]?.[1] || v) : k === "sinCartaPorte" ? (v ? "Sí" : "No") : (v || "—");
  const guardar = async () => {
    if (!f.date || !f.client.trim() || !f.origin.trim() || !f.destination.trim()) { alert("Fecha, cliente, origen y destino no pueden quedar vacíos."); return; }
    const dup = tripsConFolio(trips, f.docNum, t.id);
    if (dup.length) { alert(`La carta porte ${foliosDe(f.docNum).join(", ")} ya está en otro viaje:\n${dup.map(rotulo).join("\n")}\n\nNo se guardó: corrige el folio.`); return; }
    if ((f.tripStatus === "en_curso" || f.tripStatus === "en_patio") && !f.leftAt.trim()) { alert("Para dejarlo a medias o en patio anota dónde quedó."); return; }
    const patch = {};
    ["client", "date", "origin", "destination", "driverId", "vehicleId", "razonSocialId", "docNum", "tripStatus"].forEach(k => {
      const v = String(f[k] || "").trim();
      if (v !== String(t[k] || (k === "tripStatus" ? "completado" : "")).trim()) patch[k] = v;
    });
    if (f.tripStatus !== "completado" && f.leftAt.trim() !== (t.leftAt || "")) patch.leftAt = f.leftAt.trim();
    if (f.sinCartaPorte !== !!t.sinCartaPorte) patch.sinCartaPorte = f.sinCartaPorte;
    if (!Object.keys(patch).length) { onDone(); return; }
    const lista = Object.keys(patch).map(k => `• ${ETQ[k]}: ${ver(k, t[k])} → ${ver(k, patch[k])}`).join("\n");
    if (!confirm(`¿Guardar estos cambios en el viaje ${rotulo(t)}?\n\n${lista}`)) return;
    if (patch.driverId !== undefined) patch.driverName = drivers.find(d => d.id === patch.driverId)?.name || "";
    if (patch.docNum !== undefined && foliosDe(patch.docNum).length) { patch.cpPendiente = false; if (t.sinCartaPorte) patch.sinCartaPorte = false; }
    if (patch.sinCartaPorte) patch.cpPendiente = false;
    if (patch.tripStatus === "en_patio" && !patioAbierto(t)) patch.retiro = { ...(t.retiro || {}), patio: f.leftAt.trim(), partidas: t.retiro?.partidas ?? null, cerrado: false };
    if (patch.tripStatus === "completado" && !t.arriveTime && t.tripStatus === "en_ruta") patch.arriveTime = hhmm();
    if (await onUpdate(t.id, patch)) onDone();
  };
  const estados = Object.keys(ESTADO_VIAJE).filter(k => k !== "cancelado" || t.tripStatus === "cancelado");
  return (
    <div className="card mb8" style={{ background: "var(--bg3)", border: "1px solid var(--amber)" }}>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>✏️ Editar datos del viaje</div>
      <div className="g2 mb8">
        <Field label="Fecha"><input type="date" value={f.date} onChange={set("date")} /></Field>
        <Field label="Cliente">
          <input list={`cli-${t.id}`} value={f.client} onChange={set("client")} />
          <datalist id={`cli-${t.id}`}>{(clients || []).map(c => <option key={c.id} value={c.name} />)}</datalist>
        </Field>
        <Field label="Origen"><input value={f.origin} onChange={set("origin")} /></Field>
        <Field label="Destino"><input value={f.destination} onChange={set("destination")} /></Field>
        <Field label="Chofer (inicio)"><select value={f.driverId} onChange={set("driverId")}><option value="">—</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Unidad (inicio)"><select value={f.vehicleId} onChange={set("vehicleId")}><option value="">—</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plates}</option>)}</select></Field>
        <Field label="Razón social"><select value={f.razonSocialId} onChange={set("razonSocialId")}><option value="">Sin RS</option>{razones.map(r => <option key={r.id} value={r.id}>{r.short}</option>)}</select></Field>
        <Field label="No. carta porte">
          <input value={f.docNum} onChange={set("docNum")} placeholder="Ej: 1587" disabled={f.sinCartaPorte} />
          <label className="tsm flex aic gap4 mt4" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={f.sinCartaPorte} onChange={e => setF(p => ({ ...p, sinCartaPorte: e.target.checked, ...(e.target.checked ? { docNum: "" } : {}) }))} />
            🚫 Este servicio no llevó carta porte
          </label>
        </Field>
        <Field label="Estado del viaje"><select value={f.tripStatus} onChange={set("tripStatus")}>{estados.map(k => <option key={k} value={k}>{ESTADO_VIAJE[k][1]}</option>)}</select></Field>
        {(f.tripStatus === "en_curso" || f.tripStatus === "en_patio") && <Field label="¿Dónde quedó?"><input value={f.leftAt} onChange={set("leftAt")} placeholder="Patio / bodega" /></Field>}
      </div>
      {(t.legs || []).length > 0 && <div className="tsm txt2 mb8">Chofer y unidad son los del INICIO; los tramos (relevos) no se modifican aquí.</div>}
      {f.tripStatus === "completado" && patioAbierto(t) && <div className="tsm mb8" style={{ color: "var(--amber)" }}>Ojo: la mercancía sigue en patio; ciérrala con "Ya salió todo" en el panel del patio.</div>}
      <div className="flex gap8">
        <button className="btn btn-a btn-sm" onClick={guardar}>✓ Guardar cambios</button>
        <button className="btn btn-g btn-sm" onClick={onDone}>Cancelar</button>
      </div>
    </div>
  );
}

function AdminViajes({ trips, gpsKm, cargasComb, vehicles, drivers, razones, clients, onUpdate, onDelete, onAdd, tarifario, onUpsertTarifa }) {
  // $/km real por placa (cargas Edenred 30 dias / km GPS 30 dias); si una unidad
  // no tiene cargas, se usa el promedio de la flota. Sirve para estimar el
  // diesel de cada viaje con sus km reales (t.gpsKm, lo escribe el bot).
  const costoKm = useMemo(() => {
    const pn = x => String(x || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const hace30 = haceDias(30);
    const por = {};
    for (const e of gpsKm || []) {
      if (e.fecha < hace30) continue;
      const placa = (vehicles || []).find(v => pn(v.plates) && pn(e.unidad).includes(pn(v.plates)))?.plates;
      if (!placa) continue;
      (por[pn(placa)] ||= { km: 0, gasto: 0 }).km += Number(e.km) || 0;
    }
    for (const c of cargasComb || []) {
      if ((c.fecha || "") < hace30) continue;
      (por[pn(c.placa)] ||= { km: 0, gasto: 0 }).gasto += Number(c.monto) || 0;
    }
    const out = {}; let tk = 0, tg = 0;
    for (const [k, v] of Object.entries(por)) {
      tk += v.km; tg += v.gasto;
      if (v.km > 0 && v.gasto > 0) out[k] = v.gasto / v.km;
    }
    out._flota = tk > 0 && tg > 0 ? tg / tk : 0;
    return out;
  }, [gpsKm, cargasComb, vehicles]);

  const [filt, setFilt] = useState({ month: "", client: "", driverId: "", vehicleId: "", rsId: "", status: "", trip: "", q: "" });
  const [editAmt, setEditAmt] = useState({});
  const [editTripId, setEditTripId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [delTripId, setDelTripId] = useState(null);
  // Celular: cada viaje nace chico; lo que abriste sigue abierto al recargar (en la PC no cambia nada).
  const [plegAbiertos, setPlegAbiertos] = useState(() => { try { return new Set(JSON.parse(sessionStorage.getItem("tc-viajes-abiertos") || "[]")); } catch { return new Set(); } });
  const plegar = (id, abrir) => setPlegAbiertos(s => {
    const n = new Set(s);
    if (abrir ?? !n.has(id)) n.add(id); else n.delete(id);
    try { sessionStorage.setItem("tc-viajes-abiertos", JSON.stringify([...n])); } catch { /* nada */ }
    return n;
  });
  const setF = k => e => setFilt(p => ({ ...p, [k]: e.target.value }));
  const gd = id => drivers.find(d => d.id === id); const gv = id => vehicles.find(v => v.id === id);
  const clientList = [...new Set(trips.map(t => t.client).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const q = (filt.q || "").trim().toLowerCase();
  const filtered = trips.filter(t => {
    if (filt.month === "__past") { if ((t.date || "").slice(0,7) >= nowMon()) return false; }
    else if (filt.month && !(t.date || "").startsWith(filt.month)) return false;
    if (filt.client && t.client !== filt.client) return false;
    // Chofer/unidad: cuenta también si participó en un tramo (relevo / cambio de unidad)
    if (filt.driverId && !participa(t, filt.driverId)) return false;
    if (filt.vehicleId && !usaUnidad(t, filt.vehicleId)) return false;
    if (filt.rsId && t.razonSocialId !== filt.rsId) return false;
    if (filt.status && (t.billingStatus || "sin_facturar") !== filt.status) return false;
    if (filt.trip === "abiertos" && !tripAbierto(t)) return false;
    if ((filt.trip === "en_ruta" || filt.trip === "en_curso") && t.tripStatus !== filt.trip) return false;
    if (filt.trip === "en_patio" && !patioAbierto(t)) return false;
    if (filt.trip === "completado" && (t.tripStatus || "completado") !== "completado") return false;
    if (filt.trip === "cp_pend" && !cpPendiente(t)) return false;
    if (filt.trip === "sin_rs" && t.razonSocialId && razones.some(r => r.id === t.razonSocialId)) return false;
    if (q) {
      const hay = [t.client, t.origin, t.destination, t.docNum, t.invoiceNumber, t.notes, gd(t.driverId)?.name, gv(t.vehicleId)?.plates, String(t.amount || ""), t.amount ? totalTrip(t).toFixed(2) : "", (t.amountExtras || []).map(e => e.desc).join(" ")].map(x => (x || "").toLowerCase()).join(" ");
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const totalInc = filtered.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const abiertos = trips.filter(tripAbierto);
  return (
    <div className="ap">
      <div className="flex aic jb mb12"><div className="stitle" style={{ margin: 0 }}>Registro de Viajes</div><button className="btn btn-a btn-sm" onClick={() => setShowForm(!showForm)}><Ico path={IC.plus} size={14} /> Nuevo</button></div>
      {abiertos.length > 0 && (
        <div className="warn-box mb12 flex aic jb wrap gap8">
          <span className="tsm">🟠 <strong>{abiertos.length} viaje(s) abierto(s)</strong> · {abiertos.filter(t => t.tripStatus === "en_ruta").length} en ruta · {abiertos.filter(t => t.tripStatus === "en_curso").length} a medias · {abiertos.filter(patioAbierto).length} en patio</span>
          <button className="btn btn-g btn-sm" onClick={() => setFilt(p => ({ ...p, trip: "abiertos" }))}>Ver abiertos</button>
        </div>
      )}
      <PatioPanel trips={trips} vehicles={vehicles} onUpdate={onUpdate} />
      {showForm && (
        <div className="card mb16">
          <div className="flex aic jb mb12"><span style={{ fontWeight: 700 }}>Registrar Viaje</span><button className="btn btn-g btn-sm" onClick={() => setShowForm(false)}>✕</button></div>
          <TripForm trips={trips} drivers={drivers} vehicles={vehicles.filter(v => v.active)} razones={razones} clients={clients} currentDriver={null} isChofer={false}
            onSave={async t => { if (await onAdd(t)) setShowForm(false); }} onCancel={() => setShowForm(false)} />
        </div>
      )}
      <div className="card mb12">
        <div className="flex aic gap8 mb8">
          <input type="text" placeholder="🔎 Buscar viaje: cliente, ruta, monto, folio de factura, carta porte, chofer..." value={filt.q} onChange={setF("q")} style={{ flex: 1 }} />
          {filt.q && <button className="btn btn-g btn-sm" onClick={() => setFilt(p => ({ ...p, q: "" }))}>✕</button>}
        </div>
        <div className="flex gap8 wrap">
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Mes">
            <select value={filt.month} onChange={setF("month")}>
              <option value="">Todos los meses</option>
              <option value="__past">Solo meses anteriores</option>
              {[...new Set(trips.map(t => (t.date || "").slice(0,7)))].sort().reverse().map(m => (
                <option key={m} value={m}>{m === nowMon() ? m + " (actual)" : m}</option>
              ))}
            </select>
          </Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Cliente"><select value={filt.client} onChange={setF("client")}><option value="">Todos</option>{clientList.map(c => <option key={c} value={c}>{c}</option>)}</select></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Conductor"><select value={filt.driverId} onChange={setF("driverId")}><option value="">Todos</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Unidad"><select value={filt.vehicleId} onChange={setF("vehicleId")}><option value="">Todas</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.plates}</option>)}</select></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="R. Social"><select value={filt.rsId} onChange={setF("rsId")}><option value="">Todas</option>{razones.map(r => <option key={r.id} value={r.id}>{r.short}</option>)}</select></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Estado"><select value={filt.status} onChange={setF("status")}><option value="">Todos</option>{BILLING.map(b => <option key={b.v} value={b.v}>{b.l}</option>)}</select></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Viaje"><select value={filt.trip} onChange={setF("trip")}>
            <option value="">Todos</option>
            <option value="abiertos">🟠 Abiertos (sin entregar)</option>
            <option value="en_ruta">🚚 En ruta</option>
            <option value="en_curso">🔄 A medias</option>
            <option value="en_patio">📦 En patio</option>
            <option value="completado">✅ Completados</option>
            <option value="cp_pend">📄 CP pendiente</option>
            <option value="sin_rs">🏢 Sin razón social</option>
          </select></Field></div>
        </div>
        <div className="flex gap12 mt8 wrap tsm">
          <span className="txt2">{filtered.length} viajes</span>
          <span>Ingresos: <strong style={{ color: "var(--green)" }}>{fmt$(totalInc)}</strong></span>
          <span className="txt2">Sin facturar: {filtered.filter(t => (t.billingStatus || "sin_facturar") === "sin_facturar").length}</span>
        </div>
      </div>
      {!filtered.length ? <Empty title="Sin viajes" sub="Ajusta los filtros" /> : (
        <div className="fcol gap8">
          {filtered.map(t => {
            const d = gd(t.driverId); const v = gv(t.vehicleId);
            const editing = editAmt[t.id] !== undefined; const isExp = expandedId === t.id;
            const te = (t.tripExpenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0);
            const legs = t.legs || [];
            const allDriverNames = [d?.name || "—", ...legs.map(l => l.driverName || gd(l.driverId)?.name || "—")].filter((n, i, a) => a.indexOf(n) === i);
            const ab = plegAbiertos.has(t.id);
            const bs = t.billingStatus || "sin_facturar";
            return (
              <div key={t.id} className={`card tc-pp${ab ? " abierto" : ""}`}>
                {/* Solo en el celular: el viaje cerrado (CSS "Viajes compactos"). */}
                <button type="button" className="tc-pp-res" aria-expanded={ab} onClick={() => plegar(t.id)}>
                  <span className="tc-pp-mini" aria-hidden>{t.tripStatus === "en_ruta" ? "🚚" : t.tripStatus === "en_patio" || t.retiro ? "📦" : "🚛"}</span>
                  <span className="tc-pp-datos">
                    <span className="tc-pp-fila1"><span>{fmtDate(t.date)}{t.docNum ? ` · ${t.docNum}` : ""}</span>{t.amount ? <b>{fmt$(t.sinFactura ? t.amount : totalTrip(t))}</b> : <span>sin monto</span>}</span>
                    <span className="tc-pp-ruta">{t.origin} → {t.destination}</span>
                    <span className="tc-pp-quien">{[t.client, allDriverNames.join(" / "), v?.plates].filter(Boolean).join(" · ")}</span>
                    <span className="tc-pp-chips">
                      <TripStatusBadge t={t} /><BillingBadge v={bs} mp={t.metodoPago} />
                      {legs.length > 0 && <span className="badge ba">🔄 {legs.length + 1} tramos</span>}
                      <TripFlags t={t} razones={razones} />
                    </span>
                  </span>
                  <span className="tc-pp-flecha" aria-hidden>{ab ? "▲" : "▼"}</span>
                </button>
                {/* El siguiente paso: los mismos botones de la tarjeta (subtotal o cobranza), ya abierta. */}
                <div className="tc-pp-sig">
                  {t.tripStatus === "cancelado" ? <span>✖ Viaje cancelado</span>
                    : !t.amount ? <button className="btn btn-a btn-sm" onClick={() => { plegar(t.id, true); setEditAmt(p => ({ ...p, [t.id]: String(t.amount || "") })); }}>+ Poner subtotal</button>
                    : bs !== "pagado" ? <button className="btn btn-g btn-sm" onClick={() => { plegar(t.id, true); setExpandedId(t.id); }}>💰 Cobranza</button>
                    : <span>✅ Cobrado</span>}
                </div>
                <div className="flex aic jb mb8 wrap gap4">
                  <div className="flex gap4 aic wrap">
                    <span className="tsm txt2">{fmtDate(t.date)}</span>
                    <CargoBadge v={t.cargo} /><BillingBadge v={t.billingStatus || "sin_facturar"} mp={t.metodoPago} />
                    <RSBadge id={t.razonSocialId} razones={razones} />
                    <TripStatusBadge t={t} />
                    <TripFlags t={t} razones={razones} />
                    {t.retiro && !t.retiro.cerrado && <span className="badge ba">📦 En patio</span>}
                    {t.retiro && t.retiro.cerrado && <span className="badge bg">📦 Retiro cerrado</span>}
                    {t.retiro && t.retiro.cerrado && (
                      <button className="btn btn-g btn-sm" style={{ fontSize: 11 }} title="Reabrir: la mercancía vuelve a 'en patio'"
                        onClick={() => { if (confirm("¿Reabrir este retiro? Volverá a la lista de mercancía en el patio.")) onUpdate(t.id, cur => ({ retiro: { ...(cur.retiro || {}), cerrado: false, cerradoAt: null } })); }}>↩ Reabrir</button>
                    )}
                    {t.retiroId && <span className="badge bgr">📦 Entrega de un retiro</span>}
                    {legs.length > 0 && <span className="badge ba">🔄 {legs.length + 1} tramos</span>}
                    {t.paymentMethod && <span className="badge bgr">{t.paymentMethod === "efectivo" ? "💵" : "🏦"} {t.paymentMethod}</span>}
                  </div>
                  {delTripId === t.id ? (
                    <div className="flex gap4 aic">
                      <span className="tsm" style={{ color: "var(--red)" }}>¿Eliminar?</span>
                      <button className="btn btn-r btn-sm" onClick={() => { onDelete(t.id); setDelTripId(null); }}>Sí</button>
                      <button className="btn btn-g btn-sm" onClick={() => setDelTripId(null)}>No</button>
                    </div>
                  ) : (
                    <div className="flex gap4">
                      <button className="btn btn-g btn-sm" title="Editar datos del viaje" onClick={() => setEditTripId(editTripId === t.id ? null : t.id)}>✏️</button>
                      <button className="btn btn-g btn-sm" onClick={() => setDelTripId(t.id)}><Ico path={IC.trash} size={14} /></button>
                    </div>
                  )}
                </div>
                {editTripId === t.id && <TripBaseEditor t={t} trips={trips} drivers={drivers} vehicles={vehicles} razones={razones} clients={clients} onUpdate={onUpdate} onDone={() => setEditTripId(null)} />}
                <div className="tc-rep" style={{ fontWeight: 700, marginBottom: 4 }}>{t.origin} → {t.destination}</div>
                <div className="flex gap8 wrap tsm txt2 mb6">
                  {t.client && <span>🤝 {t.client}</span>}
                  {t.docNum && <span>📄 {t.docNum}</span>}{t.invoiceNumber && <span>🧾 {t.invoiceNumber}</span>}
                </div>
                {/* Show drivers and vehicles per leg */}
                <div className="fcol gap3 mb8">
                  <div className="flex aic gap6 tsm">
                    <span>🧑‍✈️</span>
                    <span style={{ fontWeight: 600 }}>{d?.name || "—"}</span>
                    {v && <span className="txt2">· 🚛 {v.plates}</span>}
                    <span className="txt2">· {fmtDate(t.date)}{t.departTime ? ` ${t.departTime}` : ""}{t.arriveTime ? ` → ${t.arriveTime}` : ""}</span>
                    <span className="badge bg" style={{ fontSize: 10 }}>Inicio</span>
                  </div>
                  {legs.map((leg, li) => {
                    const lv = gv(leg.vehicleId);
                    const ld2 = gd(leg.driverId);
                    return (
                      <div key={leg.id} className="flex aic gap6 tsm">
                        <span>🔄</span>
                        <span style={{ fontWeight: 600 }}>{leg.driverName || ld2?.name || "—"}</span>
                        {lv && <span className="txt2">· 🚛 {lv.plates}</span>}
                        <span className="txt2">· {fmtDate(leg.date)}{leg.startTime ? ` ${leg.startTime}` : ""}</span>
                        {leg.notes && <span className="txt2">· {leg.notes}</span>}
                        <span className={`badge ${li === legs.length - 1 && t.tripStatus === "completado" ? "bg" : "ba"}`} style={{ fontSize: 10 }}>
                          {li === legs.length - 1 && t.tripStatus === "completado" ? "Fin" : `Tramo ${li + 2}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex aic gap8 wrap">
                  {editing ? (
                    <TripAmountEditor t={t} vehicles={vehicles} onUpdate={onUpdate} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa}
                      onDone={() => setEditAmt(p => { const n = { ...p }; delete n[t.id]; return n; })} />
                  ) : (
                    <div className="fcol gap2" style={{ flex: 1 }}>
                      <span style={{ cursor: "pointer", color: t.amount ? "var(--green)" : "var(--txt2)", fontWeight: t.amount ? 700 : 400 }}
                        onClick={() => setEditAmt(p => ({ ...p, [t.id]: String(t.amount || "") }))}>
                        {t.amount ? (
                          <span>{fmt$(t.amount)} <span className="tsm txt2">subtotal
                            {!t.sinFactura && <> · Total: <strong style={{ color: "var(--green)" }}>{fmt$(totalTrip(t))}</strong>{t.ivaRetention ? " (c/ret.)" : " +IVA"}</>}
                          </span></span>
                        ) : <span className="tsm">+ Subtotal del servicio</span>}
                      </span>
                      {Number(t.gpsKm) > 0 && (() => {
                        const pn = x => String(x || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
                        const ck = costoKm[pn(gv(t.vehicleId)?.plates)] || costoKm._flota || 0;
                        return (
                          <span className="tsm txt2">
                            🛰️ {Number(t.gpsKm).toFixed(0)} km GPS{t.gpsKmAprox ? " (aprox)" : ""}
                            {ck > 0 && <> · diesel ≈ <span style={{ color: "var(--red)" }}>{fmt$(t.gpsKm * ck)}</span></>}
                            {ck > 0 && t.amount > 0 && <> · margen ≈ <strong style={{ color: (t.amount - t.gpsKm * ck) > 0 ? "var(--green)" : "var(--red)" }}>{fmt$(t.amount - t.gpsKm * ck - (t.tripExpenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0))}</strong></>}
                          </span>
                        );
                      })()}
                    </div>
                  )}
                  {te > 0 && <span className="tsm" style={{ color: "var(--red)" }}>- {fmt$(te)} gastos</span>}
                  <button className="btn btn-g btn-sm" style={{ marginLeft: "auto" }} onClick={() => setExpandedId(isExp ? null : t.id)}>{isExp ? "▲ Cerrar" : "💰 Cobranza"}</button>
                </div>
                {isExp && (
                  <div>
                    <BillingPanel trip={t} onUpdate={onUpdate} />
                    <TripExpensesManager trip={t} onUpdate={onUpdate} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdminClientes({ trips, razones, vehicles, cartasPorte, onUpdate, onUpdateCP, quien, tarifario, onUpsertTarifa }) {
  const [selRS, setSelRS] = useState("all"); const [search, setSearch] = useState("");
  const [abierto, setAbierto] = useState(null);      // id del servicio desplegado
  const [verMonto, setVerMonto] = useState(false);
  const [dlMonth, setDlMonth] = useState(nowMon()); const [downloading, setDownloading] = useState(null);
  const ft = trips.filter(t => selRS === "all" || t.razonSocialId === selRS);
  const clients = clientesUnicos(ft).sort().filter(c => normTxt(c).includes(normTxt(search)));
  const handleDownload = async (client) => {
    setDownloading(client);
    const clientTrips = ft.filter(t => normTxt(t.client) === normTxt(client) && (t.date || "").startsWith(dlMonth));
    if (!clientTrips.length) { alert("No hay viajes en ese mes para este cliente."); setDownloading(null); return; }
    await downloadClientZip(client, dlMonth, clientTrips);
    setDownloading(null);
  };
  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{ margin: 0 }}>Clientes & Cobranza</div>
        <div className="pill-tabs" style={{ margin: 0 }}>
          <button className={`pill-tab ${selRS === "all" ? "act" : ""}`} onClick={() => setSelRS("all")}>Todas</button>
          {razones.filter(r => r.active).map(r => <button key={r.id} className={`pill-tab ${selRS === r.id ? "act" : ""}`} onClick={() => setSelRS(r.id)}>{r.short}</button>)}
        </div>
      </div>
      <div className="card mb12">
        <div className="g2 gap8">
          <Field label="Buscar cliente"><input placeholder="Nombre del cliente..." value={search} onChange={e => setSearch(e.target.value)} /></Field>
          <Field label="Mes para descargar carpeta">
            <div className="flex gap4"><input type="month" value={dlMonth} onChange={e => setDlMonth(e.target.value)} style={{ flex: 1 }} /></div>
          </Field>
        </div>
      </div>
      {!clients.length ? <Empty title="Sin clientes" sub="No hay servicios registrados" /> : (
        <div className="fcol gap12">
          {clients.map(client => {
            const ct = ft.filter(t => normTxt(t.client) === normTxt(client));
            const total = ct.reduce((s, t) => s + (Number(t.amount) || 0), 0);
            const paid = ct.filter(t => (t.billingStatus || "sin_facturar") === "pagado").reduce((s, t) => s + (Number(t.amount) || 0), 0);
            const ov30 = ct.filter(t => (t.billingStatus || "sin_facturar") !== "pagado" && t.amount > 0 && daysSince(t.date) > 30);
            return (
              <div key={client} className="sec-card">
                <div className="sec-hdr">
                  <div><div style={{ fontFamily: "'Barlow Condensed'", fontSize: 20, fontWeight: 800 }}>{client}</div><div className="tsm txt2">{ct.length} servicios</div></div>
                  <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                    <div><div style={{ fontWeight: 800, color: "var(--green)", fontSize: 18 }}>{fmt$(total)}</div>{total - paid > 0 && <div className="tsm" style={{ color: "var(--amber)" }}>Por cobrar: {fmt$(total - paid)}</div>}</div>
                    <button className="btn btn-b btn-sm" onClick={() => handleDownload(client)} disabled={downloading === client}>
                      {downloading === client ? "⏳ Generando..." : "📁 Descargar carpeta"}
                    </button>
                  </div>
                </div>
                <div className="sec-body">
                  {ov30.length > 0 && <div className="alert-box mb12"><span style={{ fontWeight: 700, color: "var(--red)" }}>⚠ {ov30.length} servicio(s) con más de 30 días sin pagar</span></div>}
                  <div className="flex gap8 mb12 wrap">
                    <span className="badge bgr">Sin facturar: {ct.filter(t => (t.billingStatus || "sin_facturar") === "sin_facturar").length}</span>
                    <span className="badge ba">Facturado: {ct.filter(t => (t.billingStatus || "sin_facturar") === "facturado").length}</span>
                    <span className="badge bg">Pagado: {ct.filter(t => (t.billingStatus || "sin_facturar") === "pagado").length}</span>
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table className="tbl">
                      <thead><tr><th>Fecha</th><th>Ruta</th><th>Monto</th><th>Estado</th><th>Folio</th><th>Días</th></tr></thead>
                      <tbody>
                        {ct.sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).map(t => {
                          const dias = daysSince(t.date);
                          const venc = (t.billingStatus || "sin_facturar") !== "pagado" && t.amount > 0 && dias > 30;
                          return (
                            <Fragment key={t.id}>
                            <tr style={{ background: abierto === t.id ? "var(--bg3)" : venc ? "#ef444408" : "transparent", cursor: onUpdate ? "pointer" : "default" }}
                              title={onUpdate ? "Toca para ligar la factura y ver su cobro" : ""}
                              onClick={() => { if (!onUpdate) return; setAbierto(abierto === t.id ? null : t.id); setVerMonto(false); }}>
                              <td style={{ whiteSpace: "nowrap" }}>{onUpdate ? (abierto === t.id ? "▾ " : "▸ ") : ""}{fmtDate(t.date)}</td>
                              <td className="tsm">{t.origin} → {t.destination}</td>
                              <td><strong style={{ color: "var(--green)" }}>{t.amount ? fmt$(t.amount) : "—"}</strong></td>
                              <td><BillingBadge v={t.billingStatus || "sin_facturar"} mp={t.metodoPago} /></td>
                              <td className="tsm txt2">{t.invoiceNumber || "—"}</td>
                              <td className="tsm" style={{ color: venc ? "var(--red)" : "var(--txt2)" }}>{dias !== null ? `${dias}d` : "—"}</td>
                            </tr>
                            {abierto === t.id && onUpdate && (
                              <tr><td colSpan={6} style={{ padding: 0 }}>
                                <ServicioCobranza t={t} trips={trips} vehicles={vehicles} cartasPorte={cartasPorte} onUpdate={onUpdate} onUpdateCP={onUpdateCP}
                                  quien={quien} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} verMonto={verMonto} setVerMonto={setVerMonto} />
                              </td></tr>
                            )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// DATOS FISCALES (11-nov-2026, para Franco): razón social, RFC, CP, régimen y
// uso CFDI de cada cliente, a la mano para facturar. Solo lectura: las altas y
// cambios siguen por el bot ("da de alta al cliente X con RFC ...").
// Junta 3 fuentes: el catálogo del código del bot (lo publica al arrancar en
// tr:catalogo_fiscal), las altas por el bot (tr:clientes_fiscales) y el RFC
// del catálogo de clientes de la app (tr:clients). Un RFC sale una sola vez.
// ═══════════════════════════════════════════════════════════════
const REGIMENES = {
  "601": "General de Ley Personas Morales", "603": "Personas Morales con Fines no Lucrativos",
  "605": "Sueldos y Salarios", "606": "Arrendamiento", "612": "Personas Físicas con Actividades Empresariales y Profesionales",
  "616": "Sin obligaciones fiscales", "621": "Incorporación Fiscal", "625": "Plataformas Tecnológicas",
  "626": "Régimen Simplificado de Confianza (RESICO)",
};
const USOS_CFDI = { G01: "Adquisición de mercancías", G03: "Gastos en general", S01: "Sin efectos fiscales", CP01: "Pagos", I08: "Otra maquinaria y equipo" };

function BotonCopiar({ texto, etiqueta = "📋" }) {
  const [ok, setOk] = useState(false);
  const copiar = async e => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(texto); }
    catch { const t = document.createElement("textarea"); t.value = texto; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
    setOk(true); setTimeout(() => setOk(false), 1200);
  };
  return <button className="btn btn-g btn-sm" title="Copiar" onClick={copiar} style={{ padding: "2px 8px" }}>{ok ? "✓ Copiado" : etiqueta}</button>;
}

function unirFiscales(catalogoFiscal, clientesFiscales, clients) {
  const grupos = []; const porRfc = {}; const porApodo = {};
  const meter = (apodos, r, origen) => {
    const rfc = String(r?.rfc || "").toUpperCase().replace(/\s/g, "");
    apodos = (apodos || []).map(a => String(a || "").trim()).filter(Boolean);
    if (!rfc && !r?.nombre) return;
    let g = (rfc && porRfc[rfc]) || apodos.map(a => porApodo[normTxt(a)]).find(Boolean);
    if (!g) { g = { apodos: [], razones: [] }; grupos.push(g); }
    apodos.forEach(a => { if (!g.apodos.some(x => normTxt(x) === normTxt(a))) g.apodos.push(a); porApodo[normTxt(a)] = g; });
    let x = rfc ? g.razones.find(y => y.rfc === rfc) : null;
    if (!x) { x = { nombre: "", rfc, cp: "", regimen: "", uso: "", origen }; g.razones.push(x); }
    ["nombre", "cp", "regimen", "uso"].forEach(k => { if (!x[k] && r[k]) x[k] = String(r[k]); });
    if (rfc) porRfc[rfc] = g;
  };
  (catalogoFiscal || []).forEach(c => (c.razones || []).forEach(r => meter(c.apodos || [c.apodo], r, "bot")));
  (clientesFiscales || []).forEach(c => (c.razones || []).forEach(r => meter([c.apodo], r, "bot")));
  (clients || []).filter(c => c.active !== false && String(c.rfc || "").trim()).forEach(c => meter([c.name], { rfc: c.rfc }, "app"));
  return grupos.map(g => ({ ...g, apodo: g.apodos[0] || "" }));
}

// Igual que clientes_config.sin_regimen_capital del bot: el CFDI 4.0 lleva la
// razón social SIN el régimen de capital ("X SA DE CV" -> "X").
const SUFIJOS_CAPITAL = ["SAPI DE CV", "S A P I DE C V", "SAPI", "S DE RL DE CV", "S DE R L DE C V", "SRL DE CV", "S DE RL", "SRL",
  "SA DE CV", "S A DE C V", "SC DE RL DE CV", "SAS DE CV", "SAS", "SA", "S A", "SC", "S C", "AC", "A C", "DE CV", "DE C V"];
function sinRegimenCapital(nombre) {
  const limpio = String(nombre || "").toUpperCase().replace(/[.,]/g, " ").split(/\s+/).filter(Boolean).join(" ");
  let n = limpio, cambio = true;
  while (cambio) {
    cambio = false;
    for (const suf of SUFIJOS_CAPITAL) if (n.endsWith(" " + suf)) { n = n.slice(0, -(suf.length + 1)).trim(); cambio = true; break; }
  }
  return n || limpio;
}
const RFC_OK = r => /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(r);

// Cliente del catálogo de la app (tr:clients) que corresponde a un nombre/apodo.
const clienteDeNombre = (clients, nombres) => (clients || []).find(c =>
  [c.name, ...(c.aliases || [])].some(n => n && nombres.some(x => normTxt(x) === normTxt(n))));

function AltaFiscal({ inicial, razones, todos, clients, clientesFiscales, quien, onAddFiscal, onUpdFiscal, onSaveClients, onListo }) {
  const cliTc = clienteDeNombre(clients, [inicial.apodo || ""]);
  const [f, setF] = useState({ apodo: inicial.apodo || "", nombre: "", rfc: inicial.rfc || "", cp: "", regimen: "601", uso: "G03",
    rsId: cliTc?.razonSocialId || "" });
  const [guardando, setGuardando] = useState(false);
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const rfc = f.rfc.toUpperCase().replace(/[^A-ZÑ&0-9]/g, "");
  const nombre = sinRegimenCapital(f.nombre);
  const faltan = [!f.apodo.trim() && "cómo le dicen al cliente", !nombre && "razón social", !rfc && "RFC", !f.cp && "código postal"].filter(Boolean);
  const avisos = [rfc && !RFC_OK(rfc) && "El RFC no tiene la forma correcta (12 o 13 caracteres).", f.cp && !/^\d{5}$/.test(f.cp) && "El código postal debe ser de 5 dígitos.",
    rfc.length === 13 && ["601", "603"].includes(f.regimen) && "Un RFC de 13 caracteres es de persona FÍSICA: revisa el régimen (612 o 626).",
    rfc.length === 12 && ["605", "612", "626"].includes(f.regimen) && f.regimen !== "626" && "Un RFC de 12 caracteres es de persona MORAL: revisa el régimen (601)."].filter(Boolean);
  const guardar = async () => {
    if (faltan.length) return alert("Falta: " + faltan.join(", ") + ".");
    if (!RFC_OK(rfc)) return alert("Revisa el RFC: no tiene la forma correcta.");
    if (!/^\d{5}$/.test(f.cp)) return alert("El código postal debe ser de 5 dígitos.");
    const ya = todos.find(g => g.razones.some(r => r.rfc === rfc && r.nombre));
    if (ya) return alert(`Ese RFC ya está dado de alta en el cliente ${ya.apodo.toUpperCase()}.`);
    setGuardando(true);
    const razon = { nombre, rfc, cp: f.cp, regimen: f.regimen, uso: f.uso };
    const apodo = normTxt(f.apodo);
    const previo = (clientesFiscales || []).find(c => normTxt(c.apodo) === apodo);
    const ok = previo
      ? await onUpdFiscal(previo.id, cur => ({ razones: [...(cur.razones || []).filter(r => r.rfc !== rfc), razon] }))
      : await onAddFiscal({ id: genId(), apodo, razones: [razon], createdAt: new Date().toISOString(), createdBy: quien || "app", source: "app" });
    if (ok === false) { setGuardando(false); return alert("No se pudo guardar. Revisa tu conexión o avísale a Alan (puede ser un permiso)."); }
    // "Se le factura desde" vive en el catálogo de clientes de la app
    const cli = clienteDeNombre(clients, [f.apodo]);
    if (cli) {
      const patch = { ...(f.rsId && f.rsId !== cli.razonSocialId ? { razonSocialId: f.rsId } : {}), ...(!cli.rfc ? { rfc } : {}) };
      if (Object.keys(patch).length) await onSaveClients((clients || []).map(c => c.id === cli.id ? { ...c, ...patch } : c));
    } else {
      await onSaveClients([...(clients || []), { id: genId(), name: limpiaNombre(f.apodo).toUpperCase(), rfc, razonSocialId: f.rsId || "", active: true, source: "app" }]);
    }
    setGuardando(false);
    onListo(apodo);
  };
  return (
    <div className="card mb12" style={{ borderLeft: "4px solid var(--amber)" }}>
      <div style={{ fontWeight: 800, marginBottom: 8 }}>➕ Dar de alta datos fiscales</div>
      <div className="tsm txt2 mb8">Cópialos de la Constancia de Situación Fiscal del cliente.</div>
      <div className="g2 mb8">
        <Field label="Cliente (como le dicen) *"><input value={f.apodo} onChange={set("apodo")} placeholder="Ej. KADIKA" /></Field>
        <Field label="Razón social *"><input value={f.nombre} onChange={set("nombre")} placeholder="Tal cual la constancia" /></Field>
        <Field label="RFC *"><input value={f.rfc} onChange={set("rfc")} placeholder="12 o 13 caracteres" style={{ textTransform: "uppercase", fontFamily: "monospace" }} /></Field>
        <Field label="Código postal fiscal *"><input value={f.cp} onChange={e => setF(p => ({ ...p, cp: e.target.value.replace(/\D/g, "").slice(0, 5) }))} placeholder="5 dígitos" inputMode="numeric" /></Field>
        <Field label="Régimen fiscal *">
          <select value={f.regimen} onChange={set("regimen")}>{Object.entries(REGIMENES).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
        </Field>
        <Field label="Uso del CFDI">
          <select value={f.uso} onChange={set("uso")}>{Object.entries(USOS_CFDI).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
        </Field>
        <Field label="Se le factura desde">
          <select value={f.rsId} onChange={set("rsId")}>
            <option value="">Sin asignar</option>
            {(razones || []).filter(r => r.active).map(r => <option key={r.id} value={r.id}>{r.short}</option>)}
          </select>
        </Field>
      </div>
      {nombre && f.nombre.trim().toUpperCase() !== nombre && <div className="tsm txt2 mb8">Se guardará como <b>{nombre}</b> (la factura va sin "S.A. de C.V.").</div>}
      {avisos.map(x => <div key={x} className="tsm mb4" style={{ color: "var(--amber)" }}>⚠ {x}</div>)}
      <div className="flex gap8 mt8">
        <button className="btn btn-a" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "✓ Guardar"}</button>
        <button className="btn btn-g" disabled={guardando} onClick={() => onListo(null)}>Cancelar</button>
      </div>
    </div>
  );
}

function DatosFiscales({ clientesFiscales, catalogoFiscal, clients, razones, quien, onAddFiscal, onUpdFiscal, onSaveClients }) {
  const [q, setQ] = useState("");
  const [alta, setAlta] = useState(null);   // {apodo, rfc} con el formulario abierto
  const qq = normTxt(q);
  const todos = unirFiscales(catalogoFiscal, clientesFiscales, clients);
  const lista = todos
    .filter(c => !qq || normTxt([...c.apodos, ...c.razones.flatMap(r => [r.nombre, r.rfc, r.cp])].join(" ")).includes(qq))
    .sort((a, b) => String(a.apodo).localeCompare(String(b.apodo)));
  const facturaDesde = c => {
    const cli = clienteDeNombre(clients, c.apodos);
    const rs = cli?.razonSocialId && (razones || []).find(r => r.id === cli.razonSocialId);
    return rs ? rs.short : null;
  };
  const puedeAlta = !!(onAddFiscal && onUpdFiscal && onSaveClients);
  const nRs = lista.reduce((s, c) => s + c.razones.length, 0);
  const todo = r => [r.nombre, `RFC: ${r.rfc}`, `CP: ${r.cp || "—"}`,
    `Régimen: ${r.regimen || "—"}${REGIMENES[r.regimen] ? " " + REGIMENES[r.regimen] : ""}`,
    `Uso CFDI: ${r.uso || "—"}${USOS_CFDI[r.uso] ? " " + USOS_CFDI[r.uso] : ""}`].join("\n");
  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{ margin: 0 }}>🧾 Datos fiscales de clientes</div>
        <div className="flex aic gap8 wrap">
          <span className="tsm txt2">{lista.length} cliente(s) · {nRs} razón(es) social(es)</span>
          {puedeAlta && !alta && <button className="btn btn-a btn-sm" onClick={() => setAlta({ apodo: q.trim(), rfc: "" })}>➕ Dar de alta</button>}
        </div>
      </div>
      <input placeholder="Buscar por cliente, razón social o RFC…" value={q} onChange={e => setQ(e.target.value)}
        style={{ width: "100%", maxWidth: 480, marginBottom: 12 }} />
      <div className="tsm txt2 mb12">Toca 📋 para copiar un dato. Lo que des de alta aquí también lo usa el bot para facturar. Para corregir un RFC ya guardado, pídeselo a Alan o al bot.</div>
      {alta && <AltaFiscal key={alta.apodo + "|" + alta.rfc} inicial={alta} razones={razones} todos={todos} clients={clients} clientesFiscales={clientesFiscales}
        quien={quien} onAddFiscal={onAddFiscal} onUpdFiscal={onUpdFiscal} onSaveClients={onSaveClients}
        onListo={apodo => { setAlta(null); if (apodo) setQ(apodo); }} />}
      {lista.length === 0 && !alta && (
        <div className="card tsm txt2">
          {q ? <>No tengo datos fiscales guardados de <b>{q}</b>.{puedeAlta && <> <button className="btn btn-a btn-sm" style={{ marginLeft: 8 }} onClick={() => setAlta(RFC_OK(q.trim().toUpperCase()) ? { apodo: "", rfc: q.trim().toUpperCase() } : { apodo: q.trim(), rfc: "" })}>➕ Dar de alta sus datos</button></>}</>
            : "Todavía no hay clientes con datos fiscales. El bot publica su catálogo al arrancar; si sigue vacío, avísale a Alan."}
        </div>
      )}
      <div className="fcol gap8">
        {lista.map(c => (
          <div key={c.id || c.apodo} className="card">
            <div style={{ fontWeight: 800, marginBottom: 6, textTransform: "uppercase" }}>{c.apodo || "(sin nombre)"}
              {c.apodos.length > 1 && <span className="tsm txt2" style={{ fontWeight: 400, textTransform: "none" }}> · también: {c.apodos.slice(1).join(", ")}</span>}</div>
            {puedeAlta && <div style={{ float: "right" }}><button className="btn btn-g btn-sm" onClick={() => setAlta({ apodo: c.apodo, rfc: "" })}>➕ Otra razón social</button></div>}
            <div className="tsm mb8">Se le factura desde: {facturaDesde(c) ? <span className="rs-pill">{facturaDesde(c)}</span> : <span style={{ color: "var(--amber)" }}>sin asignar</span>}</div>
            <div className="fcol gap8">
              {c.razones.map((r, i) => (
                <div key={(r.rfc || "") + i} style={{ borderTop: i ? "1px solid var(--border)" : "none", paddingTop: i ? 8 : 0 }}>
                  <div className="flex aic gap8 wrap">
                    <span style={{ fontWeight: 700 }}>{r.nombre || <span style={{ color: "var(--amber)" }}>Falta la razón social (solo está el RFC en el catálogo de clientes)</span>}</span>
                    {r.nombre && <BotonCopiar texto={r.nombre} />}
                  </div>
                  <div className="flex aic gap8 wrap mt4">
                    <span className="tsm">RFC <b style={{ fontFamily: "monospace", fontSize: 14 }}>{r.rfc || "—"}</b></span>
                    {r.rfc && <BotonCopiar texto={r.rfc} />}
                    <span className="tsm txt2">CP <b>{r.cp || "—"}</b></span>
                  </div>
                  <div className="tsm txt2 mt4">
                    Régimen {r.regimen || "—"}{REGIMENES[r.regimen] ? ` · ${REGIMENES[r.regimen]}` : ""} · Uso CFDI {r.uso || "—"}{USOS_CFDI[r.uso] ? ` · ${USOS_CFDI[r.uso]}` : ""}
                  </div>
                  <div className="mt4 flex gap8 wrap">
                    {r.nombre ? <BotonCopiar texto={todo(r)} etiqueta="📋 Copiar todo" />
                      : puedeAlta && <button className="btn btn-a btn-sm" onClick={() => setAlta({ apodo: c.apodo, rfc: r.rfc })}>✏️ Completar datos</button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ServicioCobranza({ t, trips, vehicles, cartasPorte, onUpdate, onUpdateCP, quien, tarifario, onUpsertTarifa, verMonto, setVerMonto }) {
  const [otro, setOtro] = useState("");
  const cands = cfdisParaServicio(t, cartasPorte, vehicles, trips);
  const sueltas = (cartasPorte || []).filter(r => ((!r.tc_trip_id && !r.tc_out_id) || (facturaIncompleta(r, trips) && !viajesDeCfdi(r).includes(t.id)))
    && String(r.fecha || "") >= INICIO_OPERACIONES)
    .sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));
  const etq = r => {
    const am = r.tipo === "I" ? amparoFactura(r, trips) : null;
    return `${r.tipo === "I" ? "🧾 Factura" : "📄 Carta porte"} ${r.folio} · ${r.receptor || "?"}${Number(r.subtotal) > 1 ? ` · ${fmt$(r.subtotal)}` : ""} · ${fmtDate(String(r.fecha_servicio || r.fecha || "").slice(0, 10))}`
      + (am && am.ids.length ? ` · ya ampara ${am.ids.length} servicio(s), faltan ${fmt$(am.falta)}` : "");
  };
  // Otros servicios que ya trae la factura de este servicio (si ampara varios).
  const miFactura = (cartasPorte || []).find(r => r.tipo === "I" && viajesDeCfdi(r).includes(t.id));
  const amMia = miFactura ? amparoFactura(miFactura, trips) : null;
  const ligar = async r => {
    const am = r.tipo === "I" ? amparoFactura(r, trips) : null;
    const extra = am && am.ids.length ? `\n\nEsa factura ya ampara ${am.ids.length} servicio(s) por ${fmt$(am.suma)}; con este quedaría en ${fmt$(am.suma + (Number(t.amount) || 0))} de ${fmt$(am.sub)}.` : "";
    if (!confirm(`¿Ligar ${r.tipo === "I" ? "la factura" : "la carta porte"} ${r.folio} a este servicio (${fmtDate(t.date)} · ${t.origin} → ${t.destination})?${extra}`)) return;
    if (await ligarCfdiAViaje(r, t, { trips, onUpdate, onUpdateCP, quien })) setOtro("");
  };
  return (
    <div style={{ background: "var(--bg3)", borderLeft: "4px solid var(--amber)", padding: 12, position: "sticky", left: 0,
      maxWidth: "calc(100vw - 48px)", boxSizing: "border-box" }} onClick={e => e.stopPropagation()}>
      <div className="flex aic jb wrap gap8 mb8">
        <div className="tsm"><b>{t.client}</b> · {t.origin} → {t.destination}{t.driverName ? ` · ${t.driverName}` : ""}
          {t.docNum ? ` · CP ${t.docNum}` : t.sinCartaPorte ? " · sin carta porte" : ""}{t.invoiceNumber ? ` · Fact ${t.invoiceNumber}` : ""}</div>
        <button className="btn btn-g btn-sm" onClick={() => setVerMonto(!verMonto)}>💲 {t.amount ? "Cambiar monto" : "Poner monto"}</button>
      </div>
      {verMonto && <TripAmountEditor t={t} vehicles={vehicles} onUpdate={onUpdate} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} onDone={() => setVerMonto(false)} />}
      {amMia && amMia.ids.length > 1 && (
        <div className="tsm mb8" style={{ color: Math.abs(amMia.falta) > 1 ? "var(--amber)" : "var(--green)" }}>
          🧾 La factura {miFactura.folio} ampara {amMia.ids.length} servicios: {amMia.ligados.map(x => `${fmtDate(x.date)} ${fmt$(Number(x.amount) || 0)}`).join(" + ")} = {fmt$(amMia.suma)} de {fmt$(amMia.sub)}
          {Math.abs(amMia.falta) > 1 ? (amMia.falta > 0 ? ` · faltan ${fmt$(amMia.falta)}` : ` · se pasan ${fmt$(-amMia.falta)}`) : " ✓ cuadra"}
        </div>
      )}
      {cartasPorte && (
        <div className="mb8">
          <div className="tsm txt2 mb4" style={{ fontWeight: 700 }}>🔗 Facturas y cartas porte de Facturama sin ligar que le cuadran</div>
          {cands.length === 0 && <div className="tsm txt2 mb4">No encontré una que cuadre por cliente, monto o fecha.</div>}
          <div className="flex gap4 wrap">
            {cands.map(({ r, por }) => (
              <button key={r.id} className="btn btn-gr btn-sm" style={{ whiteSpace: "normal", textAlign: "left", maxWidth: "100%" }} onClick={() => ligar(r)}>
                {etq(r)} <span className="tsm">({por.join(", ")})</span>
              </button>
            ))}
          </div>
          <div className="flex gap4 wrap mt8 aic">
            <select value={otro} onChange={e => setOtro(e.target.value)} style={{ maxWidth: "100%", width: 460 }}>
              <option value="">Otra factura o carta porte sin ligar…</option>
              {sueltas.slice(0, 100).map(r => <option key={r.id} value={r.id}>{etq(r)}</option>)}
            </select>
            <button className="btn btn-a btn-sm" disabled={!otro} onClick={() => { const r = sueltas.find(x => x.id === otro); if (r) ligar(r); }}>Ligar</button>
          </div>
        </div>
      )}
      <BillingPanel trip={t} onUpdate={onUpdate} />
    </div>
  );
}

function AdminTercerizados({ outsourced, razones, clients, providers, onAdd, onUpdate, onDelete, verMargen = false }) {
  const [filt, setFilt] = useState({ rsId: "", provPaid: "", clientBs: "", month: nowMon() });
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [delOutId, setDelOutId] = useState(null);
  const setF = k => e => setFilt(p => ({ ...p, [k]: e.target.value }));
  const filtered = outsourced.filter(o => {
    if (filt.rsId && o.razonSocialId !== filt.rsId) return false;
    if (filt.provPaid === "paid" && !o.paid) return false;
    if (filt.provPaid === "unpaid" && o.paid) return false;
    if (filt.clientBs && (o.clientBillingStatus || "sin_facturar") !== filt.clientBs) return false;
    if (filt.month && !(o.date || "").startsWith(filt.month)) return false;
    return true;
  }).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const unpaidProv = filtered.filter(o => !o.paid);
  const overdue = unpaidProv.filter(o => o.dueDate && daysSince(o.dueDate) > 0);
  const soon = unpaidProv.filter(o => o.dueDate && daysSince(o.dueDate) <= 0 && daysSince(o.dueDate) > -7);
  const totalClientIncome = filtered.reduce((s, o) => s + (Number(o.clientAmount) || 0), 0);
  const totalProvCost = filtered.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
  const margin = totalClientIncome - totalProvCost;
  return (
    <div className="ap">
      <div className="flex aic jb mb12"><div className="stitle" style={{ margin: 0 }}>Viajes Tercerizados</div><button className="btn btn-a btn-sm" onClick={() => setShowForm(!showForm)}><Ico path={IC.plus} size={14} /> Nuevo</button></div>
      {showForm && (
        <div className="card mb12">
          <div className="flex aic jb mb12"><span style={{ fontWeight: 700 }}>Registrar Tercerizado</span><button className="btn btn-g btn-sm" onClick={() => setShowForm(false)}>✕</button></div>
          <OutsourcedForm razones={razones} clients={clients} providers={providers} onSave={async o => { if (await onAdd(o)) setShowForm(false); }} onCancel={() => setShowForm(false)} />
        </div>
      )}
      {(overdue.length > 0 || soon.length > 0) && (
        <div className="g2 mb12">
          {overdue.length > 0 && <div className="alert-box"><div style={{ fontWeight: 700, color: "var(--red)" }}>🔴 {overdue.length} pago(s) al proveedor vencidos</div><div style={{ fontSize: 20, fontWeight: 800, color: "var(--red)" }}>{fmt$(overdue.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0))}</div></div>}
          {soon.length > 0 && <div className="warn-box"><div style={{ fontWeight: 700, color: "var(--amber)" }}>⚠ {soon.length} pago(s) por vencer esta semana</div></div>}
        </div>
      )}
      <div className="card mb12">
        <div className="flex gap8 wrap">
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Mes"><input type="month" value={filt.month} onChange={setF("month")} /></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="R. Social"><select value={filt.rsId} onChange={setF("rsId")}><option value="">Todas</option>{razones.map(r => <option key={r.id} value={r.id}>{r.short}</option>)}</select></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Pago proveedor"><select value={filt.provPaid} onChange={setF("provPaid")}><option value="">Todos</option><option value="paid">Pagados</option><option value="unpaid">Sin pagar</option></select></Field></div>
          <div style={{ flex: 1, minWidth: 120 }}><Field label="Cobro cliente"><select value={filt.clientBs} onChange={setF("clientBs")}><option value="">Todos</option>{BILLING.map(b => <option key={b.v} value={b.v}>{b.l}</option>)}</select></Field></div>
        </div>
        <div className="flex gap12 mt8 tsm wrap">
          <span className="txt2">{filtered.length} tercerizados</span>
          <span>Ingreso cliente: <strong style={{ color: "var(--green)" }}>{fmt$(totalClientIncome)}</strong></span>
          <span>Costo proveedor: <strong style={{ color: "var(--red)" }}>{fmt$(totalProvCost)}</strong></span>
          {verMargen && <span>Margen: <strong style={{ color: margin >= 0 ? "var(--green)" : "var(--red)" }}>{fmt$(margin)}</strong></span>}
        </div>
      </div>
      {filtered.length === 0 ? <Empty title="Sin tercerizados" sub="Registra viajes realizados con proveedores" /> : (
        <div className="fcol gap8">
          {filtered.map(o => {
            const dias = o.dueDate ? daysSince(o.dueDate) : null;
            const isOver = !o.paid && dias !== null && dias > 0;
            const isSoon = !o.paid && dias !== null && dias <= 0 && dias > -7;
            const rs = razones.find(r => r.id === o.razonSocialId);
            const isExp = expandedId === o.id;
            const clientBS = o.clientBillingStatus || "sin_facturar";
            return (
              <div key={o.id} className="card" style={{ borderLeft: `3px solid ${isOver ? "var(--red)" : isSoon ? "var(--amber)" : "var(--border)"}` }}>
                <div className="flex aic jb mb8 wrap gap4">
                  <div className="flex gap4 aic wrap">
                    <span className="tsm txt2">{fmtDate(o.date)}</span>
                    {rs && <span className="rs-pill">{rs.short}</span>}
                    {o.cargo && <CargoBadge v={o.cargo} />}
                  </div>
                  <div className="flex gap4">
                    <button className="btn btn-g btn-sm" onClick={() => setExpandedId(isExp ? null : o.id)}>{isExp ? "▲" : "💰 Detalle"}</button>
                  {delOutId === o.id ? (
                    <div className="flex gap4 aic">
                      <span className="tsm" style={{ color: "var(--red)" }}>¿Eliminar?</span>
                      <button className="btn btn-r btn-sm" onClick={() => { onDelete(o.id); setDelOutId(null); }}>Sí</button>
                      <button className="btn btn-g btn-sm" onClick={() => setDelOutId(null)}>No</button>
                    </div>
                  ) : (
                    <button className="btn btn-g btn-sm" onClick={() => setDelOutId(o.id)}><Ico path={IC.trash} size={14} /></button>
                  )}
                  </div>
                </div>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{o.origin} → {o.destination}</div>
                <div className="tercerizado-split">
                  <div style={{ background: "#22c55e0a", border: "1px solid #22c55e33", borderRadius: 6, padding: 10 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "var(--green)", marginBottom: 4, textTransform: "uppercase" }}>💚 Cobro al cliente</div>
                    <div style={{ fontWeight: 700, color: "var(--green)" }}>{fmt$(Number(o.clientAmount) || 0)} <span className="tsm" style={{ fontWeight: 400 }}>subtotal</span></div>
                    {o.clientAmount > 0 && !o.clientSinFactura && <div className="tsm" style={{ color: "var(--green)" }}>Total: {fmt$(ivaTotal(o.clientAmount, o.clientSinFactura, o.clientIvaRetention))}{o.clientIvaRetention ? " (c/ret.)" : " +IVA"}</div>}
                    {o.clientSinFactura && <div className="tsm txt2">💵 Sin factura</div>}
                    <div className="tsm txt2">{o.client || "—"}</div>
                    <BillingBadge v={clientBS} mp={o.clientMetodoPago} />
                    {o.clientInvoiceNum && <div className="tsm txt2">🧾 {o.clientInvoiceNum}</div>}
                  </div>
                  <div style={{ background: "#ef44440a", border: "1px solid #ef444433", borderRadius: 6, padding: 10 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "var(--red)", marginBottom: 4, textTransform: "uppercase" }}>🔴 Costo del proveedor</div>
                    <div style={{ fontWeight: 700, color: "var(--red)" }}>{fmt$(Number(o.providerAmount) || 0)} <span className="tsm" style={{ fontWeight: 400 }}>subtotal</span></div>
                    {o.providerAmount > 0 && !o.providerSinFactura && <div className="tsm" style={{ color: "var(--red)" }}>Total: {fmt$(ivaTotal(o.providerAmount, o.providerSinFactura, o.providerIvaRetention))}{o.providerIvaRetention ? " (c/ret.)" : " +IVA"}</div>}
                    {o.providerSinFactura && <div className="tsm txt2">💵 Sin factura</div>}
                    <div className="tsm txt2">{o.provider || "—"}</div>
                    <span className={`badge ${o.paid ? "bg" : isOver ? "br" : "ba"}`}>{o.paid ? "Pagado" : isOver ? `Vencido ${dias}d` : isSoon ? "Vence pronto" : "Pendiente"}</span>
                    {o.providerInvoiceNum && <div className="tsm txt2">🧾 {o.providerInvoiceNum}</div>}
                    {o.dueDate && <div className="tsm txt2">Vence: {fmtDate(o.dueDate)}</div>}
                  </div>
                </div>
                {isExp && (
                  <div style={{ background: "var(--bg3)", border: "1px solid var(--border)", borderRadius: 6, padding: 14, marginTop: 8 }}>
                    <div className="g2 mb12">
                      <div>
                        <div style={{ fontWeight: 700, color: "var(--green)", marginBottom: 8 }}>💚 Lado cliente</div>
                        <div className="fcol gap8">
                          <IVAToggles sinFactura={o.clientSinFactura} retention={o.clientIvaRetention}
                            onToggleSF={() => onUpdate(o.id, { clientSinFactura: !o.clientSinFactura, clientIvaRetention: false })}
                            onToggleRet={() => onUpdate(o.id, { clientIvaRetention: !o.clientIvaRetention })} />
                          <IVACalc base={o.clientAmount} sinFactura={o.clientSinFactura} retention={o.clientIvaRetention} label="Total a cobrar al cliente" />
                          <Field label="Estado de cobro al cliente">
                            <select value={clientBS} onChange={e => onUpdate(o.id, { clientBillingStatus: e.target.value })}>
                              {BILLING.map(b => <option key={b.v} value={b.v}>{b.l}</option>)}
                            </select>
                          </Field>
                          {clientBS === "pagado" && <button className="btn btn-g btn-sm" style={{ color: "var(--amber)", borderColor: "var(--amber)" }} onClick={() => onUpdate(o.id, { clientBillingStatus: "facturado" })}>↩ Revertir cobro</button>}
                          <div><div className="tsm txt2 mb4">Nuestra factura al cliente</div><PhotoBtn label="Subir factura" photoKey={[o.id, "clientInvoice"]} compact /></div>
                          <div><div className="tsm txt2 mb4">Comprobante de pago del cliente</div><PhotoBtn label="Subir comprobante" photoKey={[o.id, "clientPayment"]} compact onLoad={() => { if (clientBS !== "pagado") onUpdate(o.id, { clientBillingStatus: "pagado" }); }} /></div>
                        </div>
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, color: "var(--red)", marginBottom: 8 }}>🔴 Lado proveedor</div>
                        <div className="fcol gap8">
                          <IVAToggles sinFactura={o.providerSinFactura} retention={o.providerIvaRetention}
                            onToggleSF={() => onUpdate(o.id, { providerSinFactura: !o.providerSinFactura, providerIvaRetention: false })}
                            onToggleRet={() => onUpdate(o.id, { providerIvaRetention: !o.providerIvaRetention })} />
                          <IVACalc base={o.providerAmount} sinFactura={o.providerSinFactura} retention={o.providerIvaRetention} label="Total a pagar al proveedor" />
                          <div className="flex gap4 wrap">
                            {!o.paid ? <button className="btn btn-gr btn-sm" onClick={() => onUpdate(o.id, { paid: true, paidDate: today() })}>✓ Marcar pagado al proveedor</button>
                              : <button className="btn btn-g btn-sm" style={{ color: "var(--amber)", borderColor: "var(--amber)" }} onClick={() => onUpdate(o.id, { paid: false, paidDate: null })}>↩ Revertir pago</button>}
                          </div>
                          {o.paid && o.paidDate && <div className="tsm txt2">Pagado: {fmtDate(o.paidDate)}</div>}
                          <div><div className="tsm txt2 mb4">Factura del proveedor</div><PhotoBtn label="Subir factura" photoKey={[o.id, "providerInvoice"]} compact /></div>
                          <div><div className="tsm txt2 mb4">Comprobante de pago al proveedor</div><PhotoBtn label="Subir comprobante" photoKey={[o.id, "providerPayment"]} compact onLoad={() => { if (!o.paid) onUpdate(o.id, { paid: true, paidDate: today() }); }} /></div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdminFinanciero({ trips, expenses, outsourced, razones, onSaveExpenses }) {
  const [mk, setMk] = useState(nowMon());
  const [selRS, setSelRS] = useState(razones[0]?.id || "");
  const [newE, setNewE] = useState({ cat: "Combustible", desc: "", amount: "" });
  const mt = trips.filter(t => (t.date || "").startsWith(mk) && t.razonSocialId === selRS);
  const tripInc = mt.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const outFiltered = outsourced.filter(o => o.razonSocialId === selRS && (o.date || "").startsWith(mk));
  const outInc = outFiltered.reduce((s, o) => s + (Number(o.clientAmount) || 0), 0);
  const income = tripInc + outInc;
  const tripExp = mt.reduce((s, t) => s + (t.tripExpenses || []).reduce((a, x) => a + (Number(x.amount) || 0), 0), 0);
  const outExp = outFiltered.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
  const rsExps = expenses.filter(e => e.razonSocialId === selRS && e.month === mk);
  const opExp = rsExps.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const totalExps = opExp + tripExp + outExp;
  const profit = income - totalExps;
  const addExp = () => {
    const amt = parseFloat(newE.amount);
    if (!newE.desc || isNaN(amt) || amt <= 0) return;
    onSaveExpenses([...expenses, { id: genId(), razonSocialId: selRS, month: mk, cat: newE.cat, desc: newE.desc, amount: amt, createdAt: new Date().toISOString() }]);
    setNewE(p => ({ ...p, desc: "", amount: "" }));
  };
  const delExp = id => { if (!confirm("¿Eliminar este gasto operativo?")) return; onSaveExpenses(expenses.filter(e => e.id !== id), [id]); };
  const byCat = EXP_CATS.map(c => ({ c, total: rsExps.filter(e => e.cat === c).reduce((s, e) => s + (Number(e.amount) || 0), 0) })).filter(x => x.total > 0);
  const rs = razones.find(r => r.id === selRS);
  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{ margin: 0 }}>Financiero</div>
        <div className="flex gap8 wrap aic">
          <div className="pill-tabs" style={{ margin: 0 }}>{razones.filter(r => r.active).map(r => <button key={r.id} className={`pill-tab ${selRS === r.id ? "act" : ""}`} onClick={() => setSelRS(r.id)}>{r.short}</button>)}</div>
          <input type="month" value={mk} onChange={e => setMk(e.target.value)} style={{ background: "var(--bg3)", border: "1px solid var(--border)", borderRadius: "var(--r)", color: "var(--txt)", padding: "6px 10px", fontFamily: "Barlow", outline: "none" }} />
        </div>
      </div>
      {rs && <div className="tsm txt2 mb12">📊 <strong>{rs.name}</strong> · RFC: {rs.rfc}</div>}
      <div className="flex jb mb12 wrap gap8">
        <div /></div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
        <button className="btn btn-g btn-sm" onClick={() => {
          const rows = [["Fecha","Tipo","Descripción","Categoría","Ingreso","Gasto"],
            ...mt.map(t => [t.date, "Viaje propio", `${t.origin}→${t.destination} (${t.client})`, "Ingreso", t.amount||0, (t.tripExpenses||[]).reduce((s,e)=>s + (Number(e.amount) || 0),0)]),
            ...rsExps.map(e => [e.createdAt?.slice(0,10)||mk, "Gasto operativo", e.desc, e.cat, 0, e.amount]),
            ...outFiltered.map(o => [o.date, "Tercerizado-ingreso", `${o.origin}→${o.destination} (${o.client})`, "Flete cobrado", o.clientAmount||0, 0]),
            ...outFiltered.map(o => [o.date, "Tercerizado-gasto", `Proveedor: ${o.provider}`, "Flete pagado", 0, o.providerAmount||0]),
          ];
          exportCSV(rows, `financiero_${rs?.short||"global"}_${mk}.csv`);
        }}>📤 Exportar CSV para contador</button>
      </div>
      <div className="g4 mb12">
        <div className="card kpi"><div className="kv">{fmt$(income)}</div><div className="kl">Ingresos totales</div></div>
        <div className="card kpi"><div className="kv" style={{ color: "var(--red)" }}>{fmt$(totalExps)}</div><div className="kl">Gastos totales</div></div>
        <div className="card kpi" style={{ borderColor: profit >= 0 ? "#22c55e44" : "#ef444444" }}><div className="kv" style={{ color: profit >= 0 ? "var(--green)" : "var(--red)" }}>{fmt$(profit)}</div><div className="kl">Utilidad neta</div></div>
        <div className="card kpi"><div className="kv">{mt.length + outFiltered.length}</div><div className="kl">Servicios</div></div>
      </div>
      {/* Pending alerts */}
      {(() => {
        const pendIncome = mt.filter(t => (t.billingStatus || "sin_facturar") !== "pagado" && t.amount > 0);
        const pendClientOut = outFiltered.filter(o => (o.clientBillingStatus || "sin_facturar") !== "pagado" && (Number(o.clientAmount) || 0) > 0);
        const pendProvOut = outFiltered.filter(o => !o.paid && (Number(o.providerAmount) || 0) > 0);
        const pendIncomeTotal = pendIncome.reduce((s, t) => s + (Number(t.amount) || 0), 0) + pendClientOut.reduce((s, o) => s + (Number(o.clientAmount) || 0), 0);
        const pendExpTotal = pendProvOut.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
        if (!pendIncomeTotal && !pendExpTotal) return null;
        return (
          <div className="g2 mb12">
            {pendIncomeTotal > 0 && <div className="warn-box">
              <div className="tsm txt2 mb4">💰 Ingresos pendientes de cobro</div>
              <div style={{ fontWeight: 800, fontSize: 20, color: "var(--amber)" }}>{fmt$(pendIncomeTotal)}</div>
              <div className="tsm txt2">{pendIncome.length + pendClientOut.length} servicio(s) sin pagar</div>
            </div>}
            {pendExpTotal > 0 && <div className="alert-box">
              <div className="tsm txt2 mb4">🔴 Tercerizados pendientes de pago</div>
              <div style={{ fontWeight: 800, fontSize: 20, color: "var(--red)" }}>{fmt$(pendExpTotal)}</div>
              <div className="tsm txt2">{pendProvOut.length} proveedor(es) por pagar</div>
            </div>}
          </div>
        );
      })()}
      <div className="card mb12">
        <div className="stitle" style={{ fontSize: 14, marginBottom: 8 }}>Desglose de ingresos y gastos</div>
        {[["Ingresos viajes propios", tripInc, true], ["Ingresos tercerizados (cliente)", outInc, true], ["Gastos operativos", opExp, false], ["Gastos por viaje", tripExp, false], ["Costo tercerizados (proveedor)", outExp, false]].map(([l, v, isInc]) => (
          <div key={l} className="flex aic jb tsm" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
            <span>{l}</span><span style={{ color: isInc ? "var(--green)" : "var(--red)", fontWeight: 700 }}>{fmt$(v)}</span>
          </div>
        ))}
      </div>
      <div className="g2" style={{ gap: 16 }}>
        <div>
          <div className="stitle">Agregar Gasto Operativo</div>
          <div className="card fcol gap8">
            <Field label="Categoría"><select value={newE.cat} onChange={e => setNewE(p => ({ ...p, cat: e.target.value }))}>{EXP_CATS.map(c => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Descripción"><input placeholder="Ej: Diesel ruta norte" value={newE.desc} onChange={e => setNewE(p => ({ ...p, desc: e.target.value }))} /></Field>
            <Field label="Monto ($)"><input type="number" placeholder="0.00" value={newE.amount} onChange={e => setNewE(p => ({ ...p, amount: e.target.value }))} onKeyDown={e => e.key === "Enter" && addExp()} /></Field>
            <button className="btn btn-a" onClick={addExp}><Ico path={IC.plus} size={14} /> Agregar</button>
          </div>
          {byCat.length > 0 && <div className="mt12"><div className="stitle" style={{ fontSize: 14 }}>Por categoría</div><div className="card">{byCat.map(x => <div key={x.c} className="flex aic jb tsm" style={{ padding: "7px 0", borderBottom: "1px solid var(--border)" }}><span>{x.c}</span><span style={{ color: "var(--red)", fontWeight: 700 }}>{fmt$(x.total)}</span></div>)}</div></div>}
        </div>
        <div>
          <div className="stitle">Gastos Operativos ({rsExps.length})</div>
          {!rsExps.length ? <div className="card"><Empty title="Sin gastos" sub="Agrega gastos del mes" /></div> : (
            <div className="fcol gap8">
              {rsExps.map(e => (
                <div key={e.id} className="card flex aic jb">
                  <div><div className="tsm txt2">{e.cat}</div><div style={{ fontWeight: 600 }}>{e.desc}</div></div>
                  <div className="flex aic gap8"><span style={{ color: "var(--red)", fontWeight: 700 }}>{fmt$(e.amount)}</span><button className="btn btn-g btn-sm" onClick={() => delExp(e.id)}><Ico path={IC.trash} size={14} /></button></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AdminConductores({ trips, drivers, vehicles, razones }) {
  const [selRS, setSelRS] = useState("all"); const mk = nowMon();
  const ft = trips.filter(t => selRS === "all" || t.razonSocialId === selRS);
  const stats = drivers.map(d => {
    const dt = ft.filter(t => t.driverId === d.id);
    const byCargo = CARGO.map(c => ({ ...c, cnt: dt.filter(t => t.cargo === c.v).length }));
    const uvs = [...new Set(dt.map(t => t.vehicleId))].map(id => vehicles.find(v => v.id === id)?.plates).filter(Boolean);
    return { ...d, tripCount: dt.length, monthCnt: dt.filter(t => (t.date || "").startsWith(mk)).length, income: dt.reduce((s, t) => s + (Number(t.amount) || 0), 0), byCargo, uvs };
  });
  return (
    <div className="ap">
      <div className="flex aic jb mb12">
        <div className="stitle" style={{ margin: 0 }}>Conductores</div>
        <div className="pill-tabs" style={{ margin: 0 }}>
          <button className={`pill-tab ${selRS === "all" ? "act" : ""}`} onClick={() => setSelRS("all")}>Global</button>
          {razones.filter(r => r.active).map(r => <button key={r.id} className={`pill-tab ${selRS === r.id ? "act" : ""}`} onClick={() => setSelRS(r.id)}>{r.short}</button>)}
        </div>
      </div>
      <div className="g2" style={{ gap: 12 }}>
        {stats.map(d => (
          <div key={d.id} className="card">
            <div className="flex aic jb mb12">
              <div><div style={{ fontFamily: "'Barlow Condensed'", fontSize: 20, fontWeight: 800 }}>{d.name}</div><div className="tsm txt2">Lic: {d.license}</div></div>
              <span className={`badge ${d.active ? "bg" : "bgr"}`}>{d.active ? "Activo" : "Inactivo"}</span>
            </div>
            <div className="g2 mb8" style={{ gap: 8 }}>
              <div><div style={{ fontFamily: "'Barlow Condensed'", fontSize: 26, fontWeight: 800, color: "var(--amber)" }}>{d.tripCount}</div><div className="tsm txt2">Viajes totales</div></div>
              <div><div style={{ fontFamily: "'Barlow Condensed'", fontSize: 18, fontWeight: 800, color: "var(--green)" }}>{fmt$(d.income)}</div><div className="tsm txt2">Ingresos</div></div>
            </div>
            <div className="tsm txt2 mb8">Este mes: <strong style={{ color: "var(--amber)" }}>{d.monthCnt}</strong> viajes</div>
            <div className="flex gap4 wrap mb8">{d.byCargo.filter(c => c.cnt > 0).map(c => <span key={c.v} className={`badge ${c.v === "general" ? "bb" : c.v === "refrigerado" ? "bc" : "br"}`}>{c.l}: {c.cnt}</span>)}</div>
            {d.uvs.length > 0 && <div className="tsm txt2">🚛 {d.uvs.join(", ")}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function AdminUnidades({ trips, inspections, vehicles }) {
  const mk = nowMon();
  const stats = vehicles.map(v => {
    const vt = trips.filter(t => t.vehicleId === v.id);
    const vi = [...inspections.filter(i => i.vehicleId === v.id)].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    return { ...v, tripTotal: vt.length, tripMonth: vt.filter(t => (t.date || "").startsWith(mk)).length, income: vt.reduce((s, t) => s + (Number(t.amount) || 0), 0), lastIns: vi[0], insCount: vi.length };
  });
  return (
    <div className="ap">
      <div className="stitle">Unidades</div>
      <div className="g2" style={{ gap: 12 }}>
        {stats.map(v => {
          const li = v.lastIns;
          const pct = li ? Math.round((li.passedCount / li.totalCount) * 100) : null;
          const pc = pct === null ? null : pct === 100 ? "var(--green)" : pct >= 75 ? "var(--amber)" : "var(--red)";
          const hasActiveIssue = li && li.issues && !li.resolved;
          const bc = !li ? "bgr" : hasActiveIssue ? "br" : "bg";
          const lbl = !li ? "Sin inspección" : hasActiveIssue ? "Con fallas" : li?.issues && li?.resolved ? "Falla resuelta" : "OK";
          return (
            <div key={v.id} className="card">
              <div className="flex aic jb mb12">
                <div><div style={{ fontFamily: "'Barlow Condensed'", fontSize: 22, fontWeight: 800 }}>{v.plates}</div><div className="tsm txt2">{v.model} · {v.year}</div></div>
                <span className={`badge ${bc}`}>{lbl}</span>
              </div>
              <div className="g2 mb8" style={{ gap: 8 }}>
                <div><div style={{ fontFamily: "'Barlow Condensed'", fontSize: 26, fontWeight: 800, color: "var(--amber)" }}>{v.tripTotal}</div><div className="tsm txt2">Viajes totales</div></div>
                <div><div style={{ fontFamily: "'Barlow Condensed'", fontSize: 18, fontWeight: 800, color: "var(--green)" }}>{fmt$(v.income)}</div><div className="tsm txt2">Ingresos</div></div>
              </div>
              <div className="tsm txt2 mb8">Este mes: <strong style={{ color: "var(--amber)" }}>{v.tripMonth}</strong> viajes</div>
              {li && (
                <div>
                  <div className="flex aic jb tsm txt2 mb4"><span>Última insp: {fmtDate(li.date)}</span><span>{pct}%</span></div>
                  <div className="prog mb8"><div className="progf" style={{ width: `${pct}%`, background: pc }} /></div>
                  {li.issues && <div className="tsm" style={{ color: hasActiveIssue ? "var(--red)" : "var(--txt2)", background: hasActiveIssue ? "#ef444411" : "var(--bg3)", padding: "6px 8px", borderRadius: 6 }}>{li.resolved ? "✓ Resuelto: " : "🔧 "}{li.issues}</div>}
                </div>
              )}
              <div className="tsm txt2 mt8">{v.insCount} inspecciones</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Un grupo de nombres que parecen el mismo cliente: se palomean los que sí son,
// se elige con qué nombre se queda y se juntan (servicios, tercerizados,
// tarifario y catálogo). Los otros nombres quedan como "otros nombres" del
// cliente, así la próxima vez que alguien lo escriba igual se reconoce solo.
function GrupoClientes({ grupo, razones, manual, onJuntar, onDescartar }) {
  const [marcados, setMarcados] = useState(() => new Set(manual ? [] : grupo.map(e => e.name)));
  const sel = grupo.filter(e => marcados.has(e.name));
  const usos = e => e.viajes + e.terc;
  const porUso = [...sel].sort((a, b) => usos(b) - usos(a));
  const sugerido = limpiaNombre((sel.find(e => e.cli?.rfc) || sel.find(e => e.cli))?.cli?.name || porUso[0]?.name || "");
  const [canon, setCanon] = useState("");
  const opciones = [...new Set([sugerido, ...sel.map(e => e.name)].filter(Boolean))];
  const nombre = opciones.includes(canon) ? canon : sugerido;
  const [trabajando, setTrabajando] = useState(false);
  const rfcs = [...new Set(sel.map(e => e.cli?.rfc).filter(Boolean).map(r => r.toUpperCase()))];
  const toggle = n => setMarcados(p => { const x = new Set(p); x.has(n) ? x.delete(n) : x.add(n); return x; });
  const juntar = async () => {
    if (sel.length < 2 || !nombre) return;
    const total = sel.reduce((s, e) => s + usos(e), 0);
    if (!confirm(`¿Juntar ${sel.length} nombres en "${nombre}"?\n\n${sel.map(e => "• " + e.name).join("\n")}\n\nSe cambian ${total} servicio(s) a "${nombre}" y los demás nombres quedan como otros nombres del cliente (así se reconocen solos la próxima vez).`)) return;
    setTrabajando(true);
    try {
      await onJuntar(sel.map(e => e.name), nombre);
      // Los que dejó sin palomear no son ese cliente: que no vuelvan a salir juntos
      const fuera = grupo.filter(e => !marcados.has(e.name)).map(e => e.name);
      if (fuera.length && onDescartar) await onDescartar([nombre, ...fuera]);
    } finally { setTrabajando(false); }
  };
  return (
    <div className="card" style={{ background: "var(--bg3)" }}>
      {!manual && <div className="tsm txt2 mb8">¿Son el mismo cliente? Deja palomeados los que sí.</div>}
      <div className="fcol gap4 mb8">
        {grupo.map(e => (
          <label key={e.name} className="flex aic gap8" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={marcados.has(e.name)} onChange={() => toggle(e.name)} style={{ width: "auto" }} />
            <span style={{ fontWeight: 700 }}>{e.name}</span>
            <span className="tsm txt2">
              {[e.viajes ? `${e.viajes} servicio(s)` : "", e.terc ? `${e.terc} tercerizado(s)` : "", e.tarifas ? `${e.tarifas} tarifa(s)` : ""].filter(Boolean).join(" · ") || "sin servicios"}
              {e.cli && <> · <span className="badge bb">catálogo{e.cli.rfc ? ` · ${e.cli.rfc}` : ""}{e.cli.razonSocialId ? ` · ${razones.find(r => r.id === e.cli.razonSocialId)?.short || ""}` : ""}</span></>}
            </span>
          </label>
        ))}
      </div>
      {rfcs.length > 1 && <div className="tsm mb8" style={{ color: "var(--red)" }}>⚠️ Tienen RFC distinto ({rfcs.join(", ")}): probablemente son clientes diferentes.</div>}
      {sel.length >= 2 && (
        <div className="flex aic gap8 mb8" style={{ flexWrap: "wrap" }}>
          <span className="tsm">Quedarse con el nombre:</span>
          <select value={nombre} onChange={e => setCanon(e.target.value)} style={{ width: "auto" }}>
            {opciones.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      )}
      <div className="flex gap8" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-a btn-sm" disabled={sel.length < 2 || trabajando} onClick={juntar}>
          {trabajando ? "Juntando…" : sel.length < 2 ? "Palomea al menos 2" : `🔀 Juntar en ${nombre}`}
        </button>
        {!manual && <button className="btn btn-g btn-sm" disabled={trabajando} onClick={() => onDescartar(grupo.map(e => e.name))}>No son el mismo</button>}
      </div>
    </div>
  );
}

function JuntarClientes({ trips, outsourced, tarifario, clients, razones, noJuntar, onJuntar, onNoJuntar, abiertoInicial = false }) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const [q, setQ] = useState("");
  const lista = useMemo(() => nombresDeClientes({ trips, outsourced, tarifario, clients }), [trips, outsourced, tarifario, clients]);
  const grupos = useMemo(() => gruposParecidos(lista, noJuntar), [lista, noJuntar]);
  const qk = llaveCli(q);
  const aMano = qk.length >= 2 ? lista.filter(e => llaveCli(e.name).includes(qk) || mismoCliente(e.name, q)) : [];
  return (
    <div className="card mb12" style={{ borderColor: grupos.length ? "var(--amber)" : undefined }}>
      <div className="flex aic jb" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontWeight: 700 }}>🔀 Clientes repetidos</div>
          <div className="tsm txt2">{grupos.length ? `${grupos.length} cliente(s) escritos de varias formas` : "No veo clientes repetidos"}</div>
        </div>
        <button className="btn btn-g btn-sm" onClick={() => setAbierto(a => !a)}>{abierto ? "Cerrar" : "Revisar"}</button>
      </div>
      {abierto && (
        <div className="fcol gap8 mt8">
          <Field label="Buscar para juntar a mano (si alguno no salió solo)">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Ej. kadika" />
          </Field>
          {qk.length >= 2 && (aMano.length
            ? <GrupoClientes key={"m:" + qk + ":" + aMano.length} grupo={aMano} razones={razones} manual onJuntar={async (n, c) => { await onJuntar(n, c); setQ(""); }} />
            : <div className="tsm txt2">No hay clientes con “{q}”.</div>)}
          {grupos.map(g => (
            <GrupoClientes key={firmaGrupo(g.map(e => e.name))} grupo={g} razones={razones} onJuntar={onJuntar} onDescartar={onNoJuntar} />
          ))}
        </div>
      )}
    </div>
  );
}

function AdminConfig({ trips, vehicles, drivers, clients, providers, razones, onSaveVehicles, onSaveDrivers, onSaveClients, onSaveProviders, onSaveRazones,
  outsourced, tarifario, noJuntar, onJuntarClientes, onNoJuntar }) {
  const [nv, setNv] = useState({ plates: "", model: "", year: "" });
  const [nd, setNd] = useState({ name: "", license: "", phone: "" });
  const [nc, setNc] = useState({ name: "", rfc: "" });
  const [np, setNp] = useState({ name: "", rfc: "", paymentMethod: "transferencia" });
  const [nr, setNr] = useState({ name: "", rfc: "", short: "" });
  const [delId, setDelId] = useState(null);
  const [editId, setEditId] = useState(null);
  const [editData, setEditData] = useState({});
  const startEdit = (id, data) => { setEditId(id); setEditData({ ...data }); };
  const cancelEdit = () => { setEditId(null); setEditData({}); };
  const ed = k => e => setEditData(p => ({ ...p, [k]: e.target.value }));
  const addV = () => { if (!nv.plates || !nv.model) return; onSaveVehicles([...vehicles, { id: genId(), ...nv, active: true }]); setNv({ plates: "", model: "", year: "" }); };
  const addD = () => { if (!nd.name) return; onSaveDrivers([...drivers, { id: genId(), ...nd, active: true }]); setNd({ name: "", license: "", phone: "" }); };
  const addC = () => { if (!nc.name) return; onSaveClients([...(clients||[]), { id: genId(), ...nc, active: true }]); setNc({ name: "", rfc: "" }); };
  const addP = () => { if (!np.name.trim()) return; onSaveProviders([...(providers||[]), { id: genId(), ...np, active: true }]); setNp({ name: "", rfc: "", paymentMethod: "transferencia" }); };
  const addR = () => { if (!nr.name || !nr.short) return; onSaveRazones([...razones, { id: genId(), ...nr, active: true }]); setNr({ name: "", rfc: "", short: "" }); };

  // Inline confirm delete buttons
  const DelBtn = ({ uid, onConfirm }) => delId === uid ? (
    <div className="flex gap4 aic">
      <span className="tsm" style={{ color: "var(--red)" }}>¿Eliminar?</span>
      <button className="btn btn-r btn-sm" onClick={() => { onConfirm(); setDelId(null); }}>Sí</button>
      <button className="btn btn-g btn-sm" onClick={() => setDelId(null)}>No</button>
    </div>
  ) : (
    <button className="btn btn-g btn-sm" title="Eliminar" onClick={() => setDelId(uid)}>🗑</button>
  );
  return (
    <div className="ap">
      <div className="g2" style={{ gap: 16, marginBottom: 24 }}>
        <div>
          <div className="stitle">Unidades</div>
          <div className="card mb12 fcol gap8">
            <Field label="Placas *"><input value={nv.plates} onChange={e => setNv(p => ({ ...p, plates: e.target.value }))} placeholder="ABC-123-A" /></Field>
            <Field label="Modelo *"><input value={nv.model} onChange={e => setNv(p => ({ ...p, model: e.target.value }))} placeholder="Kenworth T680" /></Field>
            <Field label="Año"><input value={nv.year} onChange={e => setNv(p => ({ ...p, year: e.target.value }))} placeholder="2024" /></Field>
            <Field label="Intervalo mantenimiento (km)"><input type="number" value={nv.maintenanceKm || ""} onChange={e => setNv(p => ({ ...p, maintenanceKm: e.target.value }))} placeholder="Ej: 10000" /></Field>
            <Field label="Km en último mantenimiento"><input type="number" value={nv.lastMaintenanceKm || ""} onChange={e => setNv(p => ({ ...p, lastMaintenanceKm: e.target.value }))} placeholder="Lectura actual del odómetro" /></Field>
            <button className="btn btn-a" onClick={addV}><Ico path={IC.plus} size={14} /> Agregar</button>
          </div>
          <div className="fcol gap8">{vehicles.map(v => {
            const vTrips = trips ? trips.filter(t => t.vehicleId === v.id && t.endKm).sort((a,b)=>Number(b.endKm)-Number(a.endKm)) : [];
            const curKm = vTrips[0] ? Number(vTrips[0].endKm) : 0;
            const lastMaint = Number(v.lastMaintenanceKm || 0);
            const interval = Number(v.maintenanceKm || 0);
            const kmSince = curKm - lastMaint;
            const pct = interval > 0 && curKm > 0 ? Math.min(100, Math.round((kmSince/interval)*100)) : 0;
            const maintColor = pct >= 100 ? "var(--red)" : pct >= 85 ? "var(--amber)" : "var(--green)";
            return (
              <div key={v.id} className="card">
                {editId === v.id ? (
                  <div className="fcol gap6">
                    <div className="g2">
                      <Field label="Placas *"><input value={editData.plates||""} onChange={ed("plates")} /></Field>
                      <Field label="Modelo"><input value={editData.model||""} onChange={ed("model")} /></Field>
                      <Field label="Año"><input value={editData.year||""} onChange={ed("year")} /></Field>
                      <Field label="Km mantenimiento"><input type="number" value={editData.maintenanceKm||""} onChange={ed("maintenanceKm")} placeholder="30000" /></Field>
                    </div>
                    <div className="flex gap4">
                      <button className="btn btn-a btn-sm" onClick={() => { onSaveVehicles(vehicles.map(x=>x.id===v.id?{...x,...editData,maintenanceKm:Number(editData.maintenanceKm)||0}:x)); cancelEdit(); }}>✓ Guardar</button>
                      <button className="btn btn-g btn-sm" onClick={cancelEdit}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex aic jb mb8">
                      <div><div style={{ fontWeight: 700 }}>{v.plates}</div><div className="tsm txt2">{v.model} · {v.year}</div></div>
                      <div className="flex gap4">
                        <button className="btn btn-g btn-sm" onClick={() => startEdit(v.id, v)}>✏️</button>
                        <button className={`btn btn-sm ${v.active?"btn-g":"btn-a"}`} onClick={() => onSaveVehicles(vehicles.map(x=>x.id===v.id?{...x,active:!x.active}:x))}>{v.active?"Desactivar":"Activar"}</button>
                        <DelBtn uid={`v:${v.id}`} onConfirm={() => onSaveVehicles(vehicles.filter(x=>x.id!==v.id), [v.id])} />
                      </div>
                    </div>
                    {interval > 0 && (
                      <div>
                        <div className="flex aic jb tsm txt2 mb4">
                          <span>Mantenimiento: {kmSince > 0 ? `${kmSince.toLocaleString()} / ${interval.toLocaleString()} km` : `Intervalo: ${interval.toLocaleString()} km`}</span>
                          <span style={{ fontWeight:700, color:maintColor }}>{pct}%</span>
                        </div>
                        <div className="prog mb8"><div className="progf" style={{width:`${pct}%`,background:maintColor}}/></div>
                        {curKm > 0 && <div className="tsm txt2 mb4">Odómetro actual: <strong>{curKm.toLocaleString()} km</strong></div>}
                        <button className="btn btn-gr btn-sm" onClick={() => {
                          const km = prompt(`Km del odómetro al momento del mantenimiento (actual ~${curKm.toLocaleString()})?`);
                          if (km && !isNaN(Number(km))) onSaveVehicles(vehicles.map(x=>x.id===v.id?{...x,lastMaintenanceKm:Number(km)}:x));
                        }}>✓ Registrar mantenimiento realizado</button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}</div>
        </div>
        <div>
          <div className="stitle">Conductores</div>
          <div className="card mb12 fcol gap8">
            <Field label="Nombre *"><input value={nd.name} onChange={e => setNd(p => ({ ...p, name: e.target.value }))} placeholder="Nombre completo" /></Field>
            <Field label="No. Licencia"><input value={nd.license} onChange={e => setNd(p => ({ ...p, license: e.target.value }))} placeholder="L-001" /></Field>
            <Field label="📱 WhatsApp (10 dígitos)"><input type="tel" value={nd.phone} onChange={e => setNd(p => ({ ...p, phone: e.target.value.replace(/\D/g,'') }))} placeholder="5512345678" maxLength={10} /></Field>
            <div className="tsm txt2">El número se usa para enviarle mensajes de WhatsApp desde la app</div>
            <button className="btn btn-a" onClick={addD}><Ico path={IC.plus} size={14} /> Agregar</button>
          </div>
          <div className="fcol gap8">{drivers.map(d => (
            <div key={d.id} className="card">
              {editId === d.id ? (
                <div className="fcol gap6">
                  <Field label="Nombre *"><input value={editData.name||""} onChange={ed("name")} /></Field>
                  <Field label="No. Licencia"><input value={editData.license||""} onChange={ed("license")} placeholder="L-001" /></Field>
                  <Field label="📱 WhatsApp (10 dígitos)"><input type="tel" value={editData.phone||""} onChange={e => setEditData(p=>({...p,phone:e.target.value.replace(/\D/g,'')}))} placeholder="5512345678" maxLength={10} /></Field>
                  <div className="flex gap4">
                    <button className="btn btn-a btn-sm" onClick={() => { onSaveDrivers(drivers.map(x=>x.id===d.id?{...x,...editData}:x)); cancelEdit(); }}>✓ Guardar</button>
                    <button className="btn btn-g btn-sm" onClick={cancelEdit}>Cancelar</button>
                  </div>
                </div>
              ) : (
                <div className="flex aic jb">
                  <div>
                    <div style={{ fontWeight: 700 }}>{d.name}</div>
                    <div className="tsm txt2">Lic: {d.license || "Sin licencia"}{d.phone ? ` · 📱 ${d.phone}` : " · Sin WhatsApp"}</div>
                  </div>
                  <div className="flex gap4">
                    <button className="btn btn-g btn-sm" onClick={() => startEdit(d.id, d)}>✏️</button>
                    <button className={`btn btn-sm ${d.active ? "btn-g" : "btn-a"}`} onClick={() => onSaveDrivers(drivers.map(x => x.id === d.id ? { ...x, active: !x.active } : x))}>{d.active ? "Desactivar" : "Activar"}</button>
                    <DelBtn uid={`d:${d.id}`} onConfirm={() => onSaveDrivers(drivers.filter(x => x.id !== d.id), [d.id])} />
                  </div>
                </div>
              )}
            </div>
          ))}</div>
        </div>
      </div>

      {/* ── CATÁLOGO DE CLIENTES ── */}
      <div className="mt16 mb16">
        <div className="stitle">🤝 Catálogo de Clientes</div>
        {onJuntarClientes && <JuntarClientes trips={trips} outsourced={outsourced} tarifario={tarifario} clients={clients} razones={razones}
          noJuntar={noJuntar} onJuntar={onJuntarClientes} onNoJuntar={onNoJuntar} />}
        <div className="card mb12">
          <div className="tsm txt2 mb8">Asigna cada cliente a una Razón Social para que los viajes se clasifiquen automáticamente.</div>
          <div className="g2 mb8">
            <Field label="Nombre del cliente *"><input value={nc.name} onChange={e => setNc(p => ({ ...p, name: e.target.value }))} placeholder="Nombre de la empresa" onKeyDown={e => e.key === "Enter" && addC()} /></Field>
            <Field label="RFC (opcional)"><input value={nc.rfc} onChange={e => setNc(p => ({ ...p, rfc: e.target.value }))} placeholder="RFC del cliente" /></Field>
            <Field label="Factura desde (nuestra razón social: GACS / Cristian)">
              <select value={nc.razonSocialId||""} onChange={e => setNc(p => ({ ...p, razonSocialId: e.target.value }))}>
                <option value="">Sin asignar</option>
                {razones.filter(r => r.active).map(r => <option key={r.id} value={r.id}>{r.short}</option>)}
              </select>
            </Field>
          </div>
          <button className="btn btn-a" onClick={addC}><Ico path={IC.plus} size={14} /> Agregar cliente</button>
        </div>
        {(!clients || clients.length === 0) ? (
          <div className="card"><div className="tsm txt2" style={{ textAlign: "center", padding: 12 }}>Sin clientes dados de alta. Agrega clientes para que los choferes los seleccionen.</div></div>
        ) : (
          <div className="fcol gap8">
            {(clients || []).map(c => (
              <div key={c.id} className="card">
                {editId === c.id ? (
                  <div className="fcol gap6">
                    <Field label="Nombre *"><input value={editData.name||""} onChange={ed("name")} /></Field>
                    <Field label="RFC"><input value={editData.rfc||""} onChange={ed("rfc")} /></Field>
                    <Field label="Factura desde (nuestra razón social)">
                      <select value={editData.razonSocialId||""} onChange={ed("razonSocialId")}>
                        <option value="">Sin asignar</option>
                        {razones.filter(r => r.active).map(r => <option key={r.id} value={r.id}>{r.short}</option>)}
                      </select>
                    </Field>
                    <div className="flex gap4">
                      <button className="btn btn-a btn-sm" onClick={() => { onSaveClients((clients||[]).map(x=>x.id===c.id?{...x,...editData}:x)); cancelEdit(); }}>✓ Guardar</button>
                      <button className="btn btn-g btn-sm" onClick={cancelEdit}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex aic jb">
                    <div>
                      <div style={{ fontWeight: 700 }}>{c.name}</div>
                      <div className="tsm txt2">
                        {c.rfc && `RFC: ${c.rfc} · `}
                        {c.razonSocialId ? <span className="rs-pill">{razones.find(r=>r.id===c.razonSocialId)?.short || "—"}</span> : <span style={{color:"var(--amber)"}}>⚠ Sin RS asignada</span>}
                      </div>
                    </div>
                    <div className="flex gap4">
                      <button className="btn btn-g btn-sm" onClick={() => startEdit(c.id, c)}>✏️</button>
                      <button className={`btn btn-sm ${c.active !== false ? "btn-g" : "btn-a"}`}
                        onClick={() => onSaveClients((clients||[]).map(x => x.id === c.id ? { ...x, active: x.active === false } : x))}>
                        {c.active !== false ? "Desactivar" : "Activar"}
                      </button>
                      <DelBtn uid={`c:${c.id}`} onConfirm={() => onSaveClients((clients||[]).filter(x => x.id !== c.id), [c.id])} />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── CATÁLOGO DE PROVEEDORES ── */}
      <div className="mt16 mb16">
        <div className="stitle">🚛 Catálogo de Proveedores</div>
        <div className="card mb12">
          <div className="tsm txt2 mb8">Los proveedores dados de alta se podrán seleccionar en Viajes Tercerizados. Evita duplicados en cuentas por pagar.</div>
          <div className="g2 mb8">
            <Field label="Nombre del proveedor *"><input value={np.name} onChange={e => setNp(p => ({ ...p, name: e.target.value }))} placeholder="Nombre de la empresa" onKeyDown={e => e.key === "Enter" && addP()} /></Field>
            <Field label="RFC (opcional)"><input value={np.rfc} onChange={e => setNp(p => ({ ...p, rfc: e.target.value }))} placeholder="RFC del proveedor" /></Field>
          </div>
          <Field label="Forma de pago habitual" style={{ marginBottom: 8 }}>
            <select value={np.paymentMethod} onChange={e => setNp(p => ({ ...p, paymentMethod: e.target.value }))}>
              <option value="transferencia">Transferencia</option>
              <option value="efectivo">Efectivo</option>
              <option value="cheque">Cheque</option>
            </select>
          </Field>
          <button className="btn btn-a mt8" onClick={addP}><Ico path={IC.plus} size={14} /> Agregar proveedor</button>
        </div>
        {(!providers || providers.length === 0) ? (
          <div className="card"><div className="tsm txt2" style={{ textAlign: "center", padding: 12 }}>Sin proveedores dados de alta. Agrégalos para usarlos en tercerizados.</div></div>
        ) : (
          <div className="fcol gap8">
            {(providers || []).map(p => (
              <div key={p.id} className="card">
                {editId === p.id ? (
                  <div className="fcol gap6">
                    <Field label="Nombre *"><input value={editData.name||""} onChange={ed("name")} /></Field>
                    <Field label="RFC"><input value={editData.rfc||""} onChange={ed("rfc")} /></Field>
                    <Field label="Forma de pago">
                      <select value={editData.paymentMethod||"transferencia"} onChange={ed("paymentMethod")}>
                        <option value="transferencia">Transferencia</option>
                        <option value="efectivo">Efectivo</option>
                        <option value="cheque">Cheque</option>
                      </select>
                    </Field>
                    <div className="flex gap4">
                      <button className="btn btn-a btn-sm" onClick={() => { onSaveProviders((providers||[]).map(x=>x.id===p.id?{...x,...editData}:x)); cancelEdit(); }}>✓ Guardar</button>
                      <button className="btn btn-g btn-sm" onClick={cancelEdit}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex aic jb">
                    <div>
                      <div style={{ fontWeight: 700 }}>{p.name}</div>
                      <div className="tsm txt2">{[p.rfc && `RFC: ${p.rfc}`, p.paymentMethod && `Pago: ${p.paymentMethod}`].filter(Boolean).join(" · ")}</div>
                    </div>
                    <div className="flex gap4">
                      <button className="btn btn-g btn-sm" onClick={() => startEdit(p.id, p)}>✏️</button>
                      <button className={`btn btn-sm ${p.active !== false ? "btn-g" : "btn-a"}`}
                        onClick={() => onSaveProviders((providers||[]).map(x => x.id === p.id ? { ...x, active: x.active === false } : x))}>
                        {p.active !== false ? "Desactivar" : "Activar"}
                      </button>
                      <DelBtn uid={`p:${p.id}`} onConfirm={() => onSaveProviders((providers||[]).filter(x => x.id !== p.id), [p.id])} />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="stitle">Razones Sociales</div>
        <div className="card mb12">
          <div className="g3 mb8">
            <Field label="Nombre completo *"><input value={nr.name} onChange={e => setNr(p => ({ ...p, name: e.target.value }))} placeholder="Empresa S.A. de C.V." /></Field>
            <Field label="Nombre corto *"><input value={nr.short} onChange={e => setNr(p => ({ ...p, short: e.target.value }))} placeholder="Empresa SA" /></Field>
            <Field label="RFC"><input value={nr.rfc} onChange={e => setNr(p => ({ ...p, rfc: e.target.value }))} placeholder="EMP123456AAA" /></Field>
          </div>
          <button className="btn btn-a" onClick={addR}><Ico path={IC.plus} size={14} /> Agregar Razón Social</button>
        </div>
        <div className="fcol gap8">{razones.map(r => (
          <div key={r.id} className="card">
            {editId === r.id ? (
              <div className="fcol gap6">
                <div className="g3">
                  <Field label="Nombre completo *"><input value={editData.name||""} onChange={ed("name")} /></Field>
                  <Field label="Nombre corto *"><input value={editData.short||""} onChange={ed("short")} /></Field>
                  <Field label="RFC"><input value={editData.rfc||""} onChange={ed("rfc")} /></Field>
                </div>
                <div className="flex gap4">
                  <button className="btn btn-a btn-sm" onClick={() => { onSaveRazones(razones.map(x=>x.id===r.id?{...x,...editData}:x)); cancelEdit(); }}>✓ Guardar</button>
                  <button className="btn btn-g btn-sm" onClick={cancelEdit}>Cancelar</button>
                </div>
              </div>
            ) : (
              <div className="flex aic jb">
                <div><div style={{ fontWeight: 700 }}>{r.name}</div><div className="tsm txt2">RFC: {r.rfc} · <span className="rs-pill">{r.short}</span></div></div>
                <div className="flex gap4">
                  <button className="btn btn-g btn-sm" onClick={() => startEdit(r.id, r)}>✏️</button>
                  <button className={`btn btn-sm ${r.active ? "btn-g" : "btn-a"}`} onClick={() => onSaveRazones(razones.map(x => x.id === r.id ? { ...x, active: !x.active } : x))}>{r.active ? "Desactivar" : "Activar"}</button>
                  <DelBtn uid={`r:${r.id}`} onConfirm={() => onSaveRazones(razones.filter(x => x.id !== r.id), [r.id])} />
                </div>
              </div>
            )}
          </div>
        ))}</div>
      </div>
    </div>
  );
}

function PendingSection({ title, color, icon, items, total, emptyMsg, renderItem }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="sec-card mb12">
      <div className="sec-hdr" style={{ cursor: "pointer" }} onClick={() => setOpen(p => !p)}>
        <div className="flex aic gap8">
          <span style={{ fontSize: 18 }}>{icon}</span>
          <span>{title}</span>
          {items.length > 0 && <span className={`badge ${color}`}>{items.length}</span>}
        </div>
        <div className="flex aic gap12">
          {items.length > 0 && <span style={{ fontWeight: 800, color: color === "br" ? "var(--red)" : color === "ba" ? "var(--amber)" : color === "bg" ? "var(--green)" : "var(--blue)" }}>{fmt$(total)}</span>}
          <span className="tsm txt2">{open ? "▲" : "▼"}</span>
        </div>
      </div>
      {open && (
        <div className="sec-body">
          {items.length === 0 ? (
            <div style={{ textAlign: "center", padding: "16px 0", color: "var(--green)", fontWeight: 700 }}>✓ {emptyMsg}</div>
          ) : (
            <div className="fcol gap8">{items.map(renderItem)}</div>
          )}
        </div>
      )}
    </div>
  );
}

function QuickAmountRow({ t, vehicles, onUpdate, razones, tarifario, onUpsertTarifa }) {
  const unidad = modeloUnidad(t, vehicles);
  const { suya: suggestion, otras } = tarifasDe(tarifario, t, vehicles);
  const [base, setBase] = useState(t.amountBase || (suggestion?.base) || "");
  const [extras, setExtras] = useState(t.amountExtras || (suggestion?.extras) || []);
  const [newDesc, setNewDesc] = useState("");
  const [newAmt, setNewAmt] = useState("");
  const [sinFact, setSinFact] = useState(esSinFactura(t));
  const [ret, setRet] = useState(!!t.ivaRetention);
  const [expanded, setExpanded] = useState(false);
  const [saveTar, setSaveTar] = useState(true);
  const baseNum = parseFloat(base) || 0;
  const extrasTotal = extras.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const total = baseNum + extrasTotal;
  const addExtra = () => {
    const a = parseFloat(newAmt);
    if (!newDesc || isNaN(a) || a <= 0) return;
    setExtras(p => [...p, { id: genId(), desc: newDesc, amount: a }]);
    setNewDesc(""); setNewAmt("");
  };
  const save = () => {
    if (total <= 0) return;
    const bs0 = t.billingStatus || "sin_facturar";
    onUpdate(t.id, { amount: total, amountBase: baseNum, amountExtras: extras, sinFactura: sinFact, ivaRetention: !sinFact && ret,
      ...((bs0 === "sin_facturar" || bs0 === "sin_factura") ? { billingStatus: sinFact ? "sin_factura" : "sin_facturar" } : {}) });
    if (saveTar && onUpsertTarifa && t.client && t.origin && t.destination)
      onUpsertTarifa(t.client, t.origin, t.destination, baseNum, extras, unidad);
    setExpanded(false);
  };
  return (
    <div className="card" style={{ background: "var(--bg3)", borderLeft: "3px solid var(--txt2)" }}>
      <div className="flex aic jb mb6 wrap gap4">
        <div className="flex aic gap8 wrap">
          <span className="tsm txt2">{fmtDate(t.date)}</span>
          <span className="badge bgr">Sin monto</span>
          <RSBadge id={t.razonSocialId} razones={razones} />
        </div>
        <button className="btn btn-g btn-sm" onClick={() => setExpanded(p => !p)}>{expanded ? "▲ Cerrar" : "💲 Asignar monto"}</button>
      </div>
      <div style={{ fontWeight: 700 }}>{t.origin} → {t.destination}</div>
      <div className="tsm txt2 mt2">🤝 {t.client}</div>
      {suggestion && !expanded && (
        <div className="tsm mt6" style={{ color: "var(--green)" }}>
          💡 Tarifario{suggestion.unidad ? ` ${suggestion.unidad}` : ""}: {fmt$(totalTarifa(suggestion))} (servicio {fmt$(suggestion.base)}{suggestion.extras?.length ? ` + ${suggestion.extras.length} extra(s)` : ""})
          <button className="btn btn-g btn-sm ml8" onClick={() => { setBase(suggestion.base); setExtras(suggestion.extras||[]); setExpanded(true); }}>Usar</button>
        </div>
      )}
      {otras.length > 0 && <div className="tsm txt2">Otras unidades: {otras.map(x => `${x.unidad} ${fmt$(totalTarifa(x))}`).join(" · ")}</div>}
      {expanded && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
          <Field label="Servicio base ($) *">
            <input type="number" placeholder="0.00" value={base} onChange={e => setBase(e.target.value)} autoFocus />
          </Field>
          {/* Extras */}
          {extras.length > 0 && (
            <div className="fcol gap4 mb8 mt4">
              {extras.map(e => (
                <div key={e.id} className="flex aic gap4">
                  <span className="tsm" style={{ flex: 1 }}>{e.desc}</span>
                  <span className="tsm txt2">{fmt$(e.amount)}</span>
                  <button className="btn btn-g btn-sm" style={{ fontSize: 11 }} onClick={() => setExtras(p => p.filter(x => x.id !== e.id))}>🗑</button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap4 mb8 mt4">
            <input placeholder="Descripción del extra" value={newDesc} onChange={e => setNewDesc(e.target.value)} style={{ flex: 2 }} />
            <input type="number" placeholder="$0" value={newAmt} onChange={e => setNewAmt(e.target.value)} style={{ flex: 1, minWidth: 0 }} onKeyDown={e => e.key === "Enter" && addExtra()} />
            <button className="btn btn-g btn-sm" onClick={addExtra}><Ico path={IC.plus} size={14} /></button>
          </div>
          {total > 0 && (
            <div className="flex aic jb mb8 p8" style={{ background: "var(--bg)", borderRadius: 6 }}>
              <span className="tsm txt2">Total subtotal:</span>
              <span style={{ fontWeight: 800 }}>{fmt$(total)}
                {extras.length > 0 && <span className="tsm txt2"> ({fmt$(baseNum)} servicio + {fmt$(extrasTotal)} extras)</span>}
              </span>
            </div>
          )}
          <IVAToggles sinFactura={sinFact} retention={ret}
            onToggleSF={() => { setSinFact(p => !p); setRet(false); }}
            onToggleRet={() => setRet(p => !p)} />
          <IVACalc base={total} sinFactura={sinFact} retention={ret} label="Total a facturar" />
          {t.client && t.origin && t.destination && (
            <div className="flex aic gap8 mt8">
              <ChkBox checked={saveTar} onChange={() => setSaveTar(p=>!p)} />
              <span className="tsm txt2">Guardar en tarifario ({t.client} · {t.origin} → {t.destination}{unidad ? ` · ${unidad}` : ""})</span>
            </div>
          )}
          <button className="btn btn-a mt10" onClick={save} disabled={total <= 0}>✓ Guardar monto y continuar</button>
        </div>
      )}
    </div>
  );
}

function AdminPendientes({ trips, outsourced, vehicles, razones, onUpdate, onUpdateOut, tarifario, onUpsertTarifa }) {
  const [mk, setMk] = useState("__past");
  const [selRS, setSelRS] = useState("all");
  const [selClient, setSelClient] = useState("");
  const [q, setQ] = useState("");
  const [expandedId, setExpandedId] = useState(null);
  const curMon = nowMon();
  // mk can be a specific month, or "__past" (all previous months), or "__all"
  const inScope = dateStr => {
    if (mk === "__past") return dateStr.slice(0,7) < curMon;
    if (mk === "__all") return true;
    return dateStr.startsWith(mk);
  };
  const clientList = [...new Set(trips.map(t => t.client).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const qq = (q || "").trim().toLowerCase();
  const matchQ = t => !qq || [t.client, t.origin, t.destination, t.docNum, t.invoiceNumber, t.notes, String(t.amount || ""), t.amount ? totalTrip(t).toFixed(2) : "", (t.amountExtras || []).map(e => e.desc).join(" ")].map(x => (x || "").toLowerCase()).join(" ").includes(qq);
  const ft = trips.filter(t => inScope(t.date) && (selRS === "all" || t.razonSocialId === selRS) && (!selClient || t.client === selClient) && matchQ(t));
  const fo = outsourced.filter(o => inScope(o.date) && (selRS === "all" || o.razonSocialId === selRS) && (!selClient || o.client === selClient) && (!qq || [o.provider, o.origin, o.destination, o.client, o.providerInvoiceNum].map(x => (x || "").toLowerCase()).join(" ").includes(qq)));
  const bs = t => t.billingStatus || "sin_facturar";
  const isPast = mk === "__past" || (mk !== "__all" && mk < curMon);

  // Buckets: cada viaje cae en UNO solo. "Sin monto" no depende del estado de
  // cobro (un viaje con monto 0 está sin monto aunque diga facturado).
  const conMonto   = t => Number(t.amount) > 0;
  const efectivo   = t => bs(t) === "sin_factura" || (bs(t) === "sin_facturar" && !!t.sinFactura);
  const sinMonto   = ft.filter(t => !conMonto(t));
  const sinFacturar= ft.filter(t => conMonto(t) && bs(t) === "sin_facturar" && !t.sinFactura);
  const efectPend  = ft.filter(t => conMonto(t) && efectivo(t));
  const porCobrar  = ft.filter(t => conMonto(t) && bs(t) === "facturado");
  const sinCompl   = ft.filter(t => conMonto(t) && bs(t) === "pagado" && t.metodoPago === "PPD" && !t.complementoSubido);
  const completos  = ft.filter(t => conMonto(t) && ((bs(t) === "pagado" && (t.metodoPago !== "PPD" || t.complementoSubido)) || bs(t) === "complemento"));
  const tercPend   = fo.filter(o => !o.paid);

  // Progress — sinMonto counts as step 0
  const total = ft.length;
  const pct = total > 0 ? Math.round((completos.length / total) * 100) : 100;
  const months = [];
  for (let i = 0; i < 24; i++) {
    months.push(mesMenos(i));
  }

  const tripRow = t => (
    <div key={t.id}>
      <div className="card" style={{ background: "var(--bg3)" }}>
        <div className="flex aic jb mb4 wrap gap4">
          <div className="flex aic gap8 wrap">
            <span className="tsm txt2">{fmtDate(t.date)}</span>
            <BillingBadge v={bs(t)} mp={t.metodoPago} />
            <RSBadge id={t.razonSocialId} razones={razones} />
          </div>
          <button className="btn btn-g btn-sm" onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}>
            {expandedId === t.id ? "▲ Cerrar" : "✏ Gestionar"}
          </button>
        </div>
        <div style={{ fontWeight: 700 }}>{t.origin} → {t.destination}</div>
        <div className="flex gap8 tsm txt2 wrap mt4">
          <span>🤝 {t.client}</span>
          <span style={{ fontWeight: 700, color: "var(--green)" }}>{fmt$(totalTrip(t))}</span>
          <span className="txt2">({fmt$(t.amount)} subtotal)</span>
          {t.invoiceNumber && <span>🧾 {t.invoiceNumber}</span>}
          {t.paidDate && <span>Cobrado: {fmtDate(t.paidDate)}</span>}
          {bs(t) === "facturado" && <span style={{ color: daysSince(t.date) > 30 ? "var(--red)" : "var(--txt2)" }}>{daysSince(t.date)}d transcurridos</span>}
        </div>
        {expandedId === t.id && <BillingPanel trip={t} onUpdate={onUpdate} />}
      </div>
    </div>
  );

  const tercRow = o => {
    const dias = o.dueDate ? daysSince(o.dueDate) : null;
    const isOver = dias !== null && dias > 0;
    return (
      <div key={o.id} className="card" style={{ background: "var(--bg3)", borderLeft: `3px solid ${isOver ? "var(--red)" : "var(--amber)"}` }}>
        <div className="flex aic jb mb4">
          <span style={{ fontWeight: 700 }}>{o.provider}</span>
          <div className="flex gap4 aic">
            {isOver && <span className="badge br">Vencido {dias}d</span>}
            <button className="btn btn-gr btn-sm" onClick={() => onUpdateOut(o.id, { paid: true, paidDate: today() })}>✓ Pagado</button>
          </div>
        </div>
        <div className="tsm txt2">{o.origin} → {o.destination} · {o.client || ""}</div>
        <div className="flex gap8 tsm mt4 wrap">
          <span style={{ color: "var(--red)", fontWeight: 700 }}>{fmt$(Number(o.providerAmount) || 0)}</span>
          {o.dueDate && <span className="txt2">Vence: {fmtDate(o.dueDate)}</span>}
          {o.providerInvoiceNum && <span className="txt2">Fact: {o.providerInvoiceNum}</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{ margin: 0 }}>📋 Cierre Mensual & Pendientes</div>
        <div className="flex gap8 wrap aic">
          <div className="pill-tabs" style={{ margin: 0 }}>
            <button className={`pill-tab ${selRS === "all" ? "act" : ""}`} onClick={() => setSelRS("all")}>Todas</button>
            {razones.filter(r => r.active).map(r => <button key={r.id} className={`pill-tab ${selRS === r.id ? "act" : ""}`} onClick={() => setSelRS(r.id)}>{r.short}</button>)}
          </div>
          <select value={mk} onChange={e => setMk(e.target.value)} style={{ background: "var(--bg3)", border: "1px solid var(--border)", borderRadius: "var(--r)", color: "var(--txt)", padding: "6px 10px", fontFamily: "Barlow", outline: "none" }}>
            <option value="__past">⏮ Todos los meses anteriores</option>
            <option value="__all">📋 Todos los periodos</option>
            <option disabled>──────────</option>
            {months.map(m => <option key={m} value={m}>{m === curMon ? `${m} (actual)` : m}</option>)}
          </select>
        </div>
      </div>

      {/* Buscador y filtro por cliente */}
      <div className="card mb12">
        <div className="flex aic gap8 wrap">
          <input type="text" placeholder="🔎 Buscar: cliente, ruta, monto, folio de factura, carta porte..." value={q} onChange={e => setQ(e.target.value)} style={{ flex: 2, minWidth: 200 }} />
          <select value={selClient} onChange={e => setSelClient(e.target.value)} style={{ flex: 1, minWidth: 150, background: "var(--bg3)", border: "1px solid var(--border)", borderRadius: "var(--r)", color: "var(--txt)", padding: "6px 10px", fontFamily: "Barlow", outline: "none" }}>
            <option value="">Todos los clientes</option>
            {clientList.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          {(q || selClient) && <button className="btn btn-g btn-sm" onClick={() => { setQ(""); setSelClient(""); }}>✕ Limpiar</button>}
        </div>
      </div>

      {/* Period banner */}
      <div className="card mb12" style={{ background: isPast ? "#f59e0b0a" : mk === "__all" ? "var(--bg3)" : "#22c55e0a", borderLeft: `4px solid ${isPast ? "var(--amber)" : mk === "__all" ? "var(--txt2)" : "var(--green)"}` }}>
        <div className="flex aic gap8">
          <span style={{ fontSize: 20 }}>{isPast ? "⏮" : mk === "__all" ? "📋" : "📅"}</span>
          <div>
            <div style={{ fontWeight: 700 }}>
              {mk === "__past" ? "Trabajando meses anteriores (cierre desfasado)" : mk === "__all" ? "Viendo todos los periodos" : mk === curMon ? `Mes actual — ${mk}` : `Periodo cerrado — ${mk}`}
            </div>
            <div className="tsm txt2">
              {mk === "__past" ? "Todos los servicios de meses previos al actual. Trabaja aquí tu cierre pendiente." : mk === "__all" ? "Todos los servicios sin importar el mes." : `${total} servicios en este periodo.`}
            </div>
          </div>
        </div>
      </div>

      {/* Progress */}
      <div className="card mb12">
        <div className="flex aic jb mb8">
          <span style={{ fontWeight: 700 }}>{mk === "__past" ? "Progreso de meses anteriores" : mk === "__all" ? "Progreso global" : "Progreso del mes"}</span>
          <span className="tsm txt2">{completos.length}/{total} servicios completos</span>
        </div>
        <div className="prog mb12"><div className="progf" style={{ width: `${pct}%`, background: pct === 100 ? "var(--green)" : "var(--amber)" }} /></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(100px,1fr))", gap: 8 }}>
          {[
            ["Sin monto", sinMonto.length, "var(--txt2)"],
            ["Sin facturar", sinFacturar.length, "var(--txt2)"],
            ["Efectivo pdte.", efectPend.length, "var(--cyan)"],
            ["Por cobrar", porCobrar.length, "var(--amber)"],
            ["Pdte. complemento", sinCompl.length, "var(--blue)"],
            ["Completados", completos.length, "var(--green)"],
          ].map(([l, n, c]) => (
            <div key={l} style={{ textAlign: "center", padding: "10px 6px", background: "var(--bg3)", borderRadius: 6 }}>
              <div style={{ fontFamily: "'Barlow Condensed'", fontSize: 24, fontWeight: 800, color: c }}>{n}</div>
              <div className="tsm txt2" style={{ fontSize: 10 }}>{l}</div>
            </div>
          ))}
        </div>
      </div>

      <PendingSection
        title="Paso 1 — Sin monto asignado"
        color="bgr" icon="💲"
        items={sinMonto}
        total={0}
        emptyMsg="Todos los servicios tienen monto asignado ✓"
        renderItem={t => <QuickAmountRow key={t.id} t={t} vehicles={vehicles} onUpdate={onUpdate} razones={razones} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} />}
      />
      <PendingSection
        title="Paso 2 — Con monto · pendiente emitir factura CFDI"
        color="bgr" icon="🧾"
        items={sinFacturar}
        total={sinFacturar.reduce((s, t) => s + totalTrip(t), 0)}
        emptyMsg="Todos los servicios con monto tienen factura"
        renderItem={tripRow}
      />
      <PendingSection
        title="Efectivo (sin factura) · pendiente de cobro"
        color="bb" icon="💵"
        items={efectPend}
        total={efectPend.reduce((s, t) => s + totalTrip(t), 0)}
        emptyMsg="No hay cobros en efectivo pendientes"
        renderItem={tripRow}
      />
      <PendingSection
        title="Paso 3 — Facturados · pendiente de cobro"
        color="ba" icon="💰"
        items={porCobrar}
        total={porCobrar.reduce((s, t) => s + totalTrip(t), 0)}
        emptyMsg="No hay facturas pendientes de cobro"
        renderItem={tripRow}
      />
      {sinCompl.length > 0 && (
        <PendingSection
          title="PPD · pendiente complemento de pago SAT"
          color="bb" icon="📄"
          items={sinCompl}
          total={sinCompl.reduce((s, t) => s + totalTrip(t), 0)}
          emptyMsg="Todos los PPD tienen complemento emitido"
          renderItem={tripRow}
        />
      )}
      <PendingSection
        title="Tercerizados — pendiente pagar al proveedor"
        color="br" icon="🔴"
        items={tercPend}
        total={tercPend.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0)}
        emptyMsg="Todos los proveedores están pagados"
        renderItem={tercRow}
      />
    </div>
  );
}


function AdminForecast({ trips, outsourced, expenses }) {
  const [terms, setTerms] = useState(30); // días de plazo de cobro
  const weeks = [];
  for (let w = 0; w < 8; w++) {
    const wStart = new Date(); wStart.setDate(wStart.getDate() + w * 7);
    const wEnd = new Date(wStart); wEnd.setDate(wEnd.getDate() + 7);
    const startStr = haceDias(-w * 7);
    const endStr = haceDias(-(w * 7 + 7));
    const lbl = wStart.toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
    // Expected collections: invoiced trips, using configured payment terms
    const cobros = trips.filter(t => {
      if ((t.billingStatus || "sin_facturar") !== "facturado" || !t.amount) return false;
      const estPay = new Date(t.date + "T12:00:00");
      estPay.setDate(estPay.getDate() + terms);
      const est = ymdMX(estPay);
      return est >= startStr && est < endStr;
    }).reduce((s, t) => s + (Number(t.amount) || 0), 0);
    // Sin facturar (optimistic — might collect if invoiced now)
    const sinFact = w <= 2 ? trips.filter(t => {
      if ((t.billingStatus || "sin_facturar") !== "sin_facturar" || !t.amount) return false;
      const estPay = new Date(t.date + "T12:00:00");
      estPay.setDate(estPay.getDate() + terms + 15);
      const est = ymdMX(estPay);
      return est >= startStr && est < endStr;
    }).reduce((s, t) => s + (Number(t.amount) || 0), 0) : 0;
    // Expected payments: outsourced with due dates
    const pagos = outsourced.filter(o => !o.paid && o.dueDate && o.dueDate >= startStr && o.dueDate < endStr)
      .reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
    weeks.push({ lbl, Cobros: Math.round(cobros), "Cobros potenciales": Math.round(sinFact), Pagos: Math.round(pagos), Neto: Math.round(cobros - pagos) });
  }
  // Pending totals
  const totalPending = trips.filter(t => (t.billingStatus||"sin_facturar") === "facturado" && t.amount > 0).reduce((s,t)=>s + (Number(t.amount) || 0),0);
  const totalSinFact = trips.filter(t => (t.billingStatus||"sin_facturar") === "sin_facturar" && t.amount > 0).reduce((s,t)=>s + (Number(t.amount) || 0),0);
  const totalProvPend = outsourced.filter(o => !o.paid).reduce((s,o)=>s+(Number(o.providerAmount) || 0),0);
  const netCashPos = totalPending - totalProvPend;
  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{margin:0}}>📅 Forecast de Flujo de Efectivo — 8 semanas</div>
        <div className="flex aic gap8">
          <span className="tsm txt2">Plazo de cobro:</span>
          <select value={terms} onChange={e=>setTerms(Number(e.target.value))} style={{background:"var(--bg3)",border:"1px solid var(--border)",borderRadius:"var(--r)",color:"var(--txt)",padding:"6px 10px",fontFamily:"Barlow",outline:"none"}}>
            <option value={15}>15 días</option><option value={30}>30 días</option>
            <option value={45}>45 días</option><option value={60}>60 días</option>
          </select>
        </div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:10,marginBottom:16}}>
        <div className="card kpi"><div className="kv" style={{color:"var(--green)"}}>{fmt$(totalPending)}</div><div className="kl">Por cobrar (facturado)</div></div>
        <div className="card kpi"><div className="kv" style={{color:"var(--amber)"}}>{fmt$(totalSinFact)}</div><div className="kl">Sin facturar (potencial)</div></div>
        <div className="card kpi"><div className="kv" style={{color:"var(--red)"}}>{fmt$(totalProvPend)}</div><div className="kl">Por pagar (proveedores)</div></div>
        <div className="card kpi" style={{borderColor:netCashPos>=0?"#22c55e44":"#ef444444"}}>
          <div className="kv" style={{color:netCashPos>=0?"var(--green)":"var(--red)"}}>{fmt$(netCashPos)}</div><div className="kl">Posición neta</div>
        </div>
      </div>
      <div className="card mb12">
        <div className="stitle" style={{fontSize:15,marginBottom:12}}>Proyección semanal de efectivo</div>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={weeks} margin={{top:0,right:8,left:0,bottom:0}}>
            <XAxis dataKey="lbl" tick={{fill:"var(--txt2)",fontSize:11}} axisLine={false} tickLine={false}/>
            <YAxis tick={{fill:"var(--txt2)",fontSize:11}} axisLine={false} tickLine={false} tickFormatter={v=>v>=1000?`$${(v/1000).toFixed(0)}k`:`$${v}`}/>
            <Tooltip formatter={v=>fmt$(v)} contentStyle={{background:"var(--bg2)",border:"1px solid var(--border)",borderRadius:6,fontSize:12}} labelStyle={{color:"var(--txt)",fontWeight:700}}/>
            <Legend wrapperStyle={{fontSize:12,color:"var(--txt2)"}}/>
            <Bar dataKey="Cobros" fill="#22c55e" radius={[3,3,0,0]} stackId="in"/>
            <Bar dataKey="Cobros potenciales" fill="#22c55e66" radius={[3,3,0,0]} stackId="in"/>
            <Bar dataKey="Pagos" fill="#ef4444" radius={[3,3,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
        <div className="tsm txt2 mt8">🟢 Cobros confirmados · 🟩 Potenciales · 🔴 Pagos a proveedores</div>
      </div>
      <div className="stitle">Detalle por semana</div>
      <div style={{overflowX:"auto"}}>
        <table className="tbl">
          <thead><tr><th>Semana</th><th>Cobros esperados</th><th>Potencial sin facturar</th><th>Pagos a proveedores</th><th>Flujo neto</th></tr></thead>
          <tbody>
            {weeks.map((w,i) => (
              <tr key={i}>
                <td style={{fontWeight:600}}>{w.lbl}</td>
                <td style={{color:"var(--green)",fontWeight:w.Cobros>0?700:400}}>{w.Cobros>0?fmt$(w.Cobros):"—"}</td>
                <td style={{color:"#22c55e99"}}>{w["Cobros potenciales"]>0?fmt$(w["Cobros potenciales"]):"—"}</td>
                <td style={{color:"var(--red)",fontWeight:w.Pagos>0?700:400}}>{w.Pagos>0?fmt$(w.Pagos):"—"}</td>
                <td style={{fontWeight:700,color:w.Neto>=0?"var(--green)":"var(--red)"}}>{fmt$(w.Neto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card mt12" style={{background:"var(--bg3)"}}>
        <div className="tsm txt2">
          <strong style={{color:"var(--txt)"}}>💡 Cómo leer este forecast:</strong><br/>
          Los <span style={{color:"var(--green)"}}>cobros confirmados</span> son servicios ya facturados — el dinero debería entrar según tu plazo de cobro configurado.<br/>
          Los <span style={{color:"#22c55e99"}}>cobros potenciales</span> son servicios sin facturar — si los facturas hoy, llegarían según el plazo.<br/>
          Los <span style={{color:"var(--red)"}}>pagos</span> son fechas límite de proveedores tercerizados. Si el flujo neto de alguna semana es negativo, planea con anticipación.
        </div>
      </div>
    </div>
  );
}

function AdminGastosAnalisis({ trips, expenses, outsourced }) {
  const [months3] = useState(() => {
    const ms = [];
    for (let i = 0; i < 6; i++) {
      ms.push(mesMenos(i));
    }
    return ms;
  });
  // Per-category per-month breakdown
  const cats = [...new Set(expenses.map(e => e.cat))].sort();
  const data = months3.map(mk => {
    const row = { mes: mk.slice(5) };
    cats.forEach(c => { row[c] = expenses.filter(e => e.month === mk && e.cat === c).reduce((s,e)=>s + (Number(e.amount) || 0),0); });
    row["Gastos viaje"] = trips.filter(t=>(t.date || "").startsWith(mk)).reduce((s,t)=>s+(t.tripExpenses||[]).reduce((a,x)=>a + (Number(x.amount) || 0),0),0);
    row["Tercerizados"] = outsourced.filter(o=>(o.date || "").startsWith(mk)).reduce((s,o)=>s+(Number(o.providerAmount) || 0),0);
    return row;
  }).reverse();
  const allCats = [...cats, "Gastos viaje", "Tercerizados"].filter(c => data.some(d => d[c] > 0));
  const COLORS = ["#f59e0b","#3b82f6","#22c55e","#06b6d4","#a855f7","#ef4444","#f97316","#ec4899"];
  // Find anomalies comparing last month to 3-month avg
  const mk = months3[0];
  const anomalies = [];
  allCats.forEach(cat => {
    const avg = months3.slice(1,4).reduce((s,m)=>s+(data.find(d=>d.mes===m.slice(5))?.[cat]||0),0)/3;
    const cur = data[data.length-1]?.[cat] || 0;
    if (avg > 300 && cur > avg * 1.25) anomalies.push({ cat, cur, avg, pct: Math.round((cur/avg-1)*100) });
  });
  return (
    <div className="ap">
      <div className="stitle">🔍 Análisis de Gastos — Últimos 6 meses</div>
      {anomalies.length > 0 && (
        <div className="mb12">
          <div className="stitle" style={{fontSize:15}}>⚠️ Gastos inusuales detectados</div>
          {anomalies.map(a => (
            <div key={a.cat} className="warn-box mb6" style={{marginBottom:6}}>
              <strong>{a.cat}:</strong> {fmt$(a.cur)} este mes vs promedio {fmt$(Math.round(a.avg))} — <strong style={{color:"var(--red)"}}>+{a.pct}% fuera de lo normal</strong>
            </div>
          ))}
        </div>
      )}
      <div className="card mb12">
        <div className="stitle" style={{fontSize:15,marginBottom:12}}>Composición de gastos por mes</div>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={data} margin={{top:0,right:8,left:0,bottom:0}}>
            <XAxis dataKey="mes" tick={{fill:"var(--txt2)",fontSize:11}} axisLine={false} tickLine={false}/>
            <YAxis tick={{fill:"var(--txt2)",fontSize:11}} axisLine={false} tickLine={false} tickFormatter={v=>v>=1000?`$${(v/1000).toFixed(0)}k`:`$${v}`}/>
            <Tooltip formatter={v=>fmt$(v)} contentStyle={{background:"var(--bg2)",border:"1px solid var(--border)",borderRadius:6,fontSize:12}} labelStyle={{color:"var(--txt)",fontWeight:700}}/>
            <Legend wrapperStyle={{fontSize:11,color:"var(--txt2)"}}/>
            {allCats.map((cat,i)=><Bar key={cat} dataKey={cat} fill={COLORS[i%COLORS.length]} stackId="a" radius={i===allCats.length-1?[3,3,0,0]:[0,0,0,0]}/>)}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="stitle" style={{fontSize:15}}>Detalle por categoría</div>
      <div style={{overflowX:"auto"}}>
        <table className="tbl">
          <thead><tr><th>Categoría</th>{data.map(d=><th key={d.mes}>{d.mes}</th>)}<th>Promedio</th></tr></thead>
          <tbody>
            {allCats.map((cat,ci) => {
              const vals = data.map(d => d[cat] || 0);
              const avg = Math.round(vals.reduce((s,v)=>s+v,0)/vals.length);
              const lastVal = vals[vals.length-1];
              const isHigh = avg > 300 && lastVal > avg * 1.25;
              return (
                <tr key={cat} style={{background:isHigh?"#f59e0b08":"transparent"}}>
                  <td><span style={{display:"inline-block",width:10,height:10,borderRadius:"50%",background:COLORS[ci%COLORS.length],marginRight:6}}></span>{cat}{isHigh&&<span className="badge ba" style={{marginLeft:6,fontSize:10}}>⚠</span>}</td>
                  {vals.map((v,i)=><td key={i} style={{color:v>0?"var(--txt)":"var(--border)",fontWeight:v===lastVal&&isHigh?700:400}}>{v>0?fmt$(v):"—"}</td>)}
                  <td style={{color:"var(--txt2)",fontWeight:600}}>{avg>0?fmt$(avg):"—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminOdometro({ trips, vehicles, onSaveVehicles }) {
  const vStats = vehicles.filter(v => v.active).map(v => {
    const vTrips = trips.filter(t => t.vehicleId === v.id && t.endKm).sort((a,b)=>Number(b.endKm)-Number(a.endKm));
    const curKm = vTrips[0] ? Number(vTrips[0].endKm) : 0;
    const lastMaint = Number(v.lastMaintenanceKm || 0);
    const interval = Number(v.maintenanceKm || 0);
    const kmSince = curKm - lastMaint;
    const pct = interval > 0 && curKm > 0 ? Math.min(100, Math.round((kmSince/interval)*100)) : 0;
    const maintColor = pct >= 100 ? "var(--red)" : pct >= 85 ? "var(--amber)" : "var(--green)";
    // Recent readings (last 10 trips with km)
    const recent = vTrips.slice(0, 8);
    return { ...v, curKm, lastMaint, interval, kmSince, pct, maintColor, recent };
  });
  return (
    <div className="ap">
      <div className="flex aic jb mb12">
        <div className="stitle" style={{margin:0}}>🛣️ Odómetro & Mantenimientos</div>
        <div className="tsm txt2">Los choferes registran el km al terminar cada viaje</div>
      </div>
      <div className="g2" style={{gap:12}}>
        {vStats.map(v => (
          <div key={v.id} className="card">
            <div className="flex aic jb mb8">
              <div><div style={{fontFamily:"'Barlow Condensed'",fontSize:20,fontWeight:800}}>{v.plates}</div><div className="tsm txt2">{v.model}</div></div>
              <div style={{textAlign:"right"}}>
                <div style={{fontFamily:"'Barlow Condensed'",fontSize:26,fontWeight:800,color:"var(--amber)"}}>{v.curKm > 0 ? v.curKm.toLocaleString() : "—"}</div>
                <div className="tsm txt2">km actuales</div>
              </div>
            </div>
            {v.interval > 0 ? (
              <div className="mb8">
                <div className="flex aic jb tsm txt2 mb4">
                  <span>Mantenimiento preventivo</span>
                  <span style={{fontWeight:700,color:v.maintColor}}>{v.pct}%</span>
                </div>
                <div className="prog mb4"><div className="progf" style={{width:`${v.pct}%`,background:v.maintColor}}/></div>
                <div className="tsm txt2">
                  {v.curKm > 0 ? `${v.kmSince.toLocaleString()} km desde último mant. / ${v.interval.toLocaleString()} km intervalo` : "Sin lecturas registradas"}
                </div>
                {v.pct >= 100 && <div className="alert-box mt8"><strong>🔧 MANTENIMIENTO VENCIDO</strong> — {v.kmSince.toLocaleString()} km sin servicio</div>}
                {v.pct >= 85 && v.pct < 100 && <div className="warn-box mt8">⚠ Programar mantenimiento — faltan ~{(v.interval - v.kmSince).toLocaleString()} km</div>}
                <button className="btn btn-gr btn-sm mt8" onClick={() => {
                  const km = prompt(`Registrar mantenimiento. Km del odómetro hoy (actual: ${v.curKm.toLocaleString()})?`);
                  if (km && !isNaN(Number(km))) onSaveVehicles(vehicles.map(x=>x.id===v.id?{...x,lastMaintenanceKm:Number(km)}:x));
                }}>✓ Registrar mantenimiento realizado</button>
              </div>
            ) : (
              <div className="warn-box tsm mb8">Configura el intervalo de mantenimiento en ⚙ Configuración</div>
            )}
            {v.recent.length > 0 && (
              <div>
                <div className="tsm txt2 mb4">Últimas lecturas:</div>
                <div className="fcol gap4">
                  {v.recent.map(t => (
                    <div key={t.id} className="flex aic jb tsm" style={{padding:"3px 0",borderBottom:"1px solid var(--border)"}}>
                      <span className="txt2">{fmtDate(t.date)}</span>
                      <span>{Number(t.endKm).toLocaleString()} km</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="card mt12" style={{background:"var(--bg3)"}}>
        <div className="tsm txt2">
          <strong style={{color:"var(--txt)"}}>🌐 Integración con Webfleet (Bridgestone):</strong><br/>
          Webfleet ofrece una API REST para obtener posición GPS y odómetro en tiempo real. Para una integración directa necesitarías un servidor intermediario (backend) que maneje las credenciales de API de forma segura. <br/><br/>
          <strong style={{color:"var(--txt)"}}>Flujo recomendado por ahora:</strong> El chofer consulta la lectura del odómetro en la cabina (o en la app de Webfleet) y la registra en TransControl al terminar cada viaje. Con 3-5 registros por semana tendrás datos suficientemente precisos para el mantenimiento preventivo.
        </div>
      </div>
    </div>
  );
}


function PendingExpenseItem({ e, onUpdate }) {
  const [payM, setPayM] = useState("transferencia");
  const [paying, setPaying] = useState(false);
  return (
    <div className="card flex aic jb" style={{ borderLeft: "3px solid var(--amber)" }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700 }}>{e.desc}</div>
        <div className="tsm txt2">{e.cat} · <strong>{fmt$(e.amount)}</strong></div>
        <div className="tsm txt2">📍 {e.trip.origin} → {e.trip.destination} · {fmtDate(e.trip.date)}</div>
        {e.trip.client && <div className="tsm txt2">🤝 {e.trip.client}</div>}
        {paying
          ? <div className="flex gap4 aic mt6">
              <select value={payM} onChange={ev => setPayM(ev.target.value)} style={{ fontSize: 12, padding: "4px 6px" }}>
                <option value="transferencia">🏦 Transferencia</option>
                <option value="efectivo">💵 Efectivo</option>
                <option value="cheque">📝 Cheque</option>
              </select>
              <button className="btn btn-gr btn-sm" onClick={() => {
                onUpdate(e.trip.id, cur => ({ tripExpenses: (cur.tripExpenses || []).map(x => x.id === e.id ? { ...x, paid: true, paidDate: today(), paymentMethod: payM } : x) }));
                setPaying(false);
              }}>✓ Pagar</button>
              <button className="btn btn-g btn-sm" onClick={() => setPaying(false)}>✕</button>
            </div>
          : <button className="btn btn-a btn-sm mt6" onClick={() => setPaying(true)}>Marcar pagado</button>
        }
      </div>
      <span className="badge ba ml8">Pendiente</span>
    </div>
  );
}

function AdminCuentasProveedor({ outsourced, providers, razones, trips, onUpdate, onUpdateOut }) {
  const [search, setSearch] = useState("");
  const [section, setSection] = useState("proveedores"); // "proveedores" | "gastos-viaje"
  // Unpaid trip expenses across all trips
  const pendingTripExp = trips.flatMap(t =>
    (t.tripExpenses || []).filter(e => e.paid !== true).map(e => ({ ...e, trip: t }))
  ).sort((a, b) => String(a.trip.date || "").localeCompare(String(b.trip.date || "")));
  const totalPendingExp = pendingTripExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const providerNames = [...new Set(outsourced.map(o => o.provider).filter(Boolean))].sort()
    .filter(p => p.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{ margin: 0 }}>🚛 Cuentas por Pagar</div>
        <div className="pill-tabs" style={{ margin: 0 }}>
          <button className={`pill-tab ${section === "proveedores" ? "act" : ""}`} onClick={() => setSection("proveedores")}>Proveedores tercerizados</button>
          <button className={`pill-tab ${section === "gastos-viaje" ? "act" : ""}`} onClick={() => setSection("gastos-viaje")}>
            Gastos de viajes{pendingTripExp.length > 0 && ` (${pendingTripExp.length})`}
          </button>
        </div>
      </div>

      {section === "gastos-viaje" && (
        <div>
          {pendingTripExp.length === 0 ? <Empty title="Sin gastos pendientes" sub="Todos los gastos de viaje están pagados" /> : (
            <div>
              <div className="card mb12 flex aic jb">
                <span className="tsm txt2">{pendingTripExp.length} gasto(s) pendiente(s)</span>
                <span style={{ fontWeight: 800, color: "var(--amber)", fontSize: 18 }}>{fmt$(totalPendingExp)}</span>
              </div>
              <div className="fcol gap8">
                  {pendingTripExp.map(e => (
                    <PendingExpenseItem key={e.id} e={e} onUpdate={onUpdate} />
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {section === "proveedores" && (
        <div>
          <div className="card mb12">
            <Field label="Buscar proveedor"><input placeholder="Nombre del proveedor..." value={search} onChange={e => setSearch(e.target.value)} /></Field>
          </div>
          {!providerNames.length ? <Empty title="Sin proveedores" sub="No hay servicios tercerizados registrados" /> : (
            <div className="fcol gap12">
            {providerNames.map(prov => {
              const po = outsourced.filter(o => o.provider === prov);
            const total = po.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
            const paid = po.filter(o => o.paid).reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
            const pending = total - paid;
            const overdue = po.filter(o => !o.paid && o.dueDate && daysSince(o.dueDate) > 0);
            const provInfo = (providers||[]).find(p => p.name === prov);
            return (
              <div key={prov} className="sec-card">
                <div className="sec-hdr">
                  <div>
                    <div style={{ fontFamily: "'Barlow Condensed'", fontSize: 20, fontWeight: 800 }}>{prov}</div>
                    <div className="tsm txt2">
                      {[po.length + " servicios", provInfo?.rfc && `RFC: ${provInfo.rfc}`, provInfo?.paymentMethod && `Pago: ${provInfo.paymentMethod}`].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 800, color: "var(--red)", fontSize: 18 }}>{fmt$(total)}</div>
                    {pending > 0 && <div className="tsm" style={{ color: "var(--amber)" }}>Pendiente: {fmt$(pending)}</div>}
                    {paid > 0 && <div className="tsm" style={{ color: "var(--green)" }}>Pagado: {fmt$(paid)}</div>}
                  </div>
                </div>
                <div className="sec-body">
                  {overdue.length > 0 && <div className="alert-box mb12"><span style={{ fontWeight: 700, color: "var(--red)" }}>⚠ {overdue.length} pago(s) vencido(s) — {fmt$(overdue.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0))}</span></div>}
                  <div className="flex gap8 mb12 wrap">
                    <span className="badge bg">Pagados: {po.filter(o => o.paid).length}</span>
                    <span className="badge ba">Pendientes: {po.filter(o => !o.paid).length}</span>
                    {overdue.length > 0 && <span className="badge br">Vencidos: {overdue.length}</span>}
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table className="tbl">
                      <thead><tr><th>Fecha</th><th>Ruta</th><th>Cliente</th><th>Monto</th><th>Estado</th><th>Vence</th><th></th></tr></thead>
                      <tbody>
                        {po.sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).map(o => {
                          const dias = o.dueDate ? daysSince(o.dueDate) : null;
                          const venc = !o.paid && dias !== null && dias > 0;
                          return (
                            <tr key={o.id} style={{ background: venc ? "#ef444408" : "transparent" }}>
                              <td style={{ whiteSpace: "nowrap" }}>{fmtDate(o.date)}</td>
                              <td className="tsm">{o.origin} → {o.destination}</td>
                              <td className="tsm">{o.client || "—"}</td>
                              <td><strong style={{ color: "var(--red)" }}>{fmt$(Number(o.providerAmount) || 0)}</strong></td>
                              <td><span className={`badge ${o.paid ? "bg" : venc ? "br" : "ba"}`}>{o.paid ? "✓ Pagado" : venc ? `Vencido ${dias}d` : "Pendiente"}</span></td>
                              <td className="tsm txt2">{o.dueDate ? fmtDate(o.dueDate) : "—"}</td>
                              <td>{!o.paid ? (
                                <button className="btn btn-gr btn-sm" onClick={() => onUpdateOut(o.id, { paid: true, paidDate: today() })}>✓ Pagar</button>
                              ) : (
                                <button className="btn btn-g btn-sm" style={{ color: "var(--amber)", borderColor: "var(--amber)", fontSize: 11 }} onClick={() => onUpdateOut(o.id, { paid: false, paidDate: null })}>↩</button>
                              )}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>
      )}
    </div>
  );
}

function AdminComplementos({ trips, onUpdate }) {
  // Tambien los PPD ya pagados (subieron el comprobante) a los que les falta el
  // complemento; solo del arranque limpio en adelante (lo viejo no traia la marca)
  const pending = trips.filter(t => t.metodoPago === "PPD" && (t.billingStatus === "facturado"
      || (t.billingStatus === "pagado" && !t.complementoSubido && String(t.date || "") >= INICIO_OPERACIONES)))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
  const done = trips.filter(t => t.metodoPago === "PPD" && t.billingStatus === "pagado" && !pending.includes(t))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 30);
  const [showDone, setShowDone] = useState(false);
  const totalPending = pending.reduce((s, t) => s + totalTrip(t), 0);
  const save = (id, patch) => onUpdate(id, patch);
  // Fecha en que pagó el cliente, por servicio (19-nov-2026): default la que ya
  // tenga o hoy; antes "Marcar pagado" ponía siempre el día del clic.
  const [fechas, setFechas] = useState({});
  const fechaOk = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && v <= today();
  const fechaDe = t => (fechaOk(fechas[t.id]) ? fechas[t.id] : t.paidDate || today());
  return (
    <div className="ap">
      <div className="flex aic jb mb12">
        <div className="stitle" style={{ margin: 0 }}>📋 Complementos de Pago SAT</div>
        {pending.length > 0 && <span style={{ fontWeight: 800, color: "var(--amber)", fontSize: 18 }}>{fmt$(totalPending)}</span>}
      </div>

      {pending.length === 0 && !showDone && (
        <Empty title="Sin complementos pendientes" sub="Todos los viajes PPD tienen su complemento de pago emitido 🎉" />
      )}

      {pending.length > 0 && (
        <div className="fcol gap8 mb16">
          <div className="tsm txt2 mb4" style={{ fontWeight: 700 }}>Pendientes de complemento ({pending.length})</div>
          {pending.map(t => (
            <div key={t.id} className="card" style={{ borderLeft: "4px solid var(--amber)" }}>
              <div className="flex aic jb mb8">
                <div>
                  <div style={{ fontWeight: 700 }}>{t.origin} → {t.destination}</div>
                  <div className="tsm txt2">{fmtDate(t.date)}{t.client ? ` · 🤝 ${t.client}` : ""}</div>
                  {t.invoiceNumber && <div className="tsm txt2">🧾 {t.invoiceNumber}</div>}
                </div>
                <div className="fcol" style={{ alignItems: "flex-end", gap: 4 }}>
                  <span className="badge ba">{t.billingStatus === "pagado" ? "PPD — Pagado, falta complemento" : "PPD — Pdte. complemento"}</span>
                  {t.amount > 0 && <span style={{ fontWeight: 700, color: "var(--amber)" }}>{fmt$(totalTrip(t))}</span>}
                </div>
              </div>
              <div className="flex aic gap8 wrap">
                <div>
                  <div className="tsm txt2 mb4">Fecha del pago</div>
                  <input type="date" value={fechaDe(t)} max={today()} style={{ maxWidth: 170 }}
                    onChange={e => {
                      const v = e.target.value;
                      setFechas(f => ({ ...f, [t.id]: v }));
                      // ya pagado: la fecha se corrige al momento
                      if (t.billingStatus === "pagado" && fechaOk(v)) save(t.id, { paidDate: v });
                    }} />
                </div>
                <div>
                  <div className="tsm txt2 mb4">Subir complemento de pago</div>
                  <PhotoBtn label="📎 Complemento SAT" photoKey={[t.id, "complemento"]} compact
                    onLoad={() => save(t.id, { billingStatus: "pagado", paidDate: fechaDe(t), complementoSubido: true })} />
                </div>
                <button className="btn btn-gr btn-sm mt12" onClick={() => save(t.id, { billingStatus: "pagado", paidDate: fechaDe(t), complementoSubido: true })}>
                  ✓ Marcar pagado c/Complemento
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <button className="btn btn-g btn-sm mb12" onClick={() => setShowDone(p=>!p)}>
        {showDone ? "▲ Ocultar" : "▼ Ver"} complementos emitidos ({done.length})
      </button>
      {showDone && done.map(t => (
        <div key={t.id} className="card mb6 flex aic jb" style={{ borderLeft: "4px solid var(--green)" }}>
          <div>
            <div style={{ fontWeight: 700 }}>{t.origin} → {t.destination}</div>
            <div className="tsm txt2">{fmtDate(t.date)} · {t.client} · {t.invoiceNumber}</div>
            <div className="flex aic gap8 tsm txt2">Pagado:
              <input type="date" value={t.paidDate || ""} max={today()} style={{ maxWidth: 170 }}
                onChange={e => { const v = e.target.value; if (fechaOk(v)) save(t.id, { paidDate: v }); }} />
            </div>
          </div>
          <div className="flex gap4 aic">
            <span className="badge bg">✓ Complemento emitido</span>
            <PhotoBtn label="Ver" photoKey={[t.id, "complemento"]} compact />
          </div>
        </div>
      ))}
    </div>
  );
}

function AdminTarifario({ tarifario, trips, vehicles, onUpsertTarifa, onUpdTarifa, onDelete }) {
  const [search, setSearch] = useState("");
  const [selClient, setSelClient] = useState("all");
  const [editId, setEditId] = useState(null);
  const [editData, setEditData] = useState({});
  const clientNames = [...new Set(tarifario.map(t => t.clientName))].sort();
  const modelos = [...new Set((vehicles || []).filter(v => v.active !== false && !v.prueba).map(v => limpiaNombre(v.model)).filter(Boolean))].sort();
  const ponUnidad = (tar, unidad) => {
    if (tarifario.some(x => x.id !== tar.id && mismaRuta(x, tar) && normTxt(x.unidad) === normTxt(unidad))) { alert("Esa ruta ya tiene tarifa para esa unidad."); return; }
    onUpdTarifa(tar.id, { unidad });
  };
  const orden = x => [x.clientName, x.origin, x.destination, x.unidad].map(normTxt).join("|");
  const filtered = tarifario.filter(t =>
    (selClient === "all" || t.clientName === selClient) &&
    ((t.clientName || "").toLowerCase().includes(search.toLowerCase()) ||
     (t.origin || "").toLowerCase().includes(search.toLowerCase()) ||
     (t.destination || "").toLowerCase().includes(search.toLowerCase()) ||
     (t.unidad || "").toLowerCase().includes(search.toLowerCase()))
  ).sort((a, b) => orden(a).localeCompare(orden(b)));

  // Import from trip history — find client+route+unit combinations not yet in tarifario
  const importFromHistory = () => {
    const map = {};
    trips.filter(t => t.client && t.origin && t.destination && t.amount > 0).forEach(t => {
      const key = [t.client, t.origin, t.destination, modeloUnidad(t, vehicles)].map(normTxt).join("||");
      if (!map[key] || t.date > map[key].date) map[key] = t;
    });
    let added = 0;
    Object.values(map).forEach(t => {
      if (!tarifasDe(tarifario, t, vehicles).suya) {
        onUpsertTarifa(t.client, t.origin, t.destination, t.amountBase || t.amount, t.amountExtras || [], modeloUnidad(t, vehicles));
        added++;
      }
    });
    alert(added > 0 ? `Se importaron ${added} ruta(s) del historial de viajes.` : "No hay rutas nuevas para importar.");
  };

  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{ margin: 0 }}>📋 Tarifario por Cliente / Ruta / Unidad</div>
        <div className="flex gap8">
          <button className="btn btn-g btn-sm" onClick={importFromHistory}>⬇ Importar del historial</button>
        </div>
      </div>
      <div className="tsm txt2 mb12">Precios de referencia por cliente, ruta y unidad. Se actualizan automáticamente al asignar montos en el cierre.</div>

      <div className="g2 mb12">
        <Field label="Buscar"><input placeholder="Cliente, origen, destino o unidad..." value={search} onChange={e => setSearch(e.target.value)} /></Field>
        <Field label="Filtrar por cliente">
          <select value={selClient} onChange={e => setSelClient(e.target.value)}>
            <option value="all">Todos los clientes</option>
            {clientNames.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
      </div>

      {filtered.length === 0 ? (
        <div>
          <Empty title="Sin tarifas registradas" sub="Asigna montos en el Cierre mensual para poblar el tarifario, o usa 'Importar del historial'" />
        </div>
      ) : (
        <div className="fcol gap8">
          {filtered.map(tar => {
            const total = totalTarifa(tar);
            const extTotal = total - tar.base;
            return (
              <div key={tar.id} className="card">
                <div className="flex aic jb mb4">
                  <div>
                    <div style={{ fontWeight: 700 }}>{tar.clientName}</div>
                    <div style={{ fontWeight: 600, color: "var(--txt2)" }}>{tar.origin} → {tar.destination}</div>
                    <select className="mt4" aria-label="Unidad de esta tarifa" value={tar.unidad || ""} onChange={e => ponUnidad(tar, e.target.value)} style={{ width: "auto", maxWidth: "100%" }}>
                      <option value="">Cualquier unidad</option>
                      {[...new Set([...modelos, ...(tar.unidad ? [tar.unidad] : [])])].map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div className="fcol" style={{ alignItems: "flex-end" }}>
                    <div style={{ fontWeight: 800, fontSize: 18, color: "var(--green)" }}>{fmt$(total)}</div>
                    <div className="tsm txt2">{fmt$(tar.base)} servicio{extTotal > 0 ? ` + ${fmt$(extTotal)} extras` : ""}</div>
                  </div>
                </div>
                {(tar.extras||[]).length > 0 && (
                  <div className="fcol gap2 mb4">
                    {tar.extras.map((e,i) => <div key={i} className="tsm txt2">+ {e.desc}: {fmt$(e.amount)}</div>)}
                  </div>
                )}
                <div className="flex aic jb">
                  <div className="tsm txt2">Actualizado: {fmtDate(tar.lastUpdated)}</div>
                  <div className="flex gap4">
                    {tar.history?.length > 1 && (
                      <details>
                        <summary className="btn btn-g btn-sm" style={{ cursor: "pointer" }}>📈 Historial ({tar.history.length})</summary>
                        <div className="fcol gap2 mt4">
                          {[...tar.history].reverse().slice(0,5).map((h,i) => (
                            <div key={i} className="tsm txt2">{fmtDate(h.date)}: {fmt$(h.base + (h.extras||[]).reduce((s,e)=>s + (Number(e.amount) || 0),0))}</div>
                          ))}
                        </div>
                      </details>
                    )}
                    <button className="btn btn-g btn-sm" title="Eliminar tarifa" onClick={() => { if (onDelete && confirm(`¿Eliminar la tarifa ${tar.clientName} · ${tar.origin} → ${tar.destination}${tar.unidad ? ` · ${tar.unidad}` : ""}?`)) onDelete(tar.id); }}>🗑</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdminSocios({ trips, expenses, outsourced, socios, distributions, onSaveSocios, onAddDistribution, onUpdDistribution }) {
  const [tab, setTab] = useState("resumen");
  const [periodo, setPeriodo] = useState(nowMon());
  const [newSocio, setNewSocio] = useState({ nombre: "", rol: "" });
  const [confPeriodo, setConfPeriodo] = useState(false);
  const [payModal, setPayModal] = useState(null); // { distId, socioId, nombre }
  const [payAmt, setPayAmt] = useState("");
  const [payDate, setPayDate] = useState(today());

  const curMon = nowMon();

  // ── Calculations ──
  const calcPeriodo = (p) => {
    const pTrips = trips.filter(t => (t.date || "").startsWith(p));
    const pOut = outsourced.filter(o => (o.date || "").startsWith(p));
    // Utilidad sobre SUBTOTALES (sin IVA): el IVA no es ingreso, se entera al SAT.
    // Ingreso = viajes propios + lo que cobramos al cliente en tercerizados (los
    // "SOLO COSTO" no traen ingreso propio: su ingreso ya vive en otro viaje).
    const ingViajes = pTrips.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const ingTerc = pOut.filter(o => !String(o.notes || "").toUpperCase().includes("SOLO COSTO"))
      .reduce((s, o) => s + (Number(o.clientAmount) || 0), 0);
    const ingresos = ingViajes + ingTerc;
    const gastosGen = expenses.filter(e => (e.month || e.date?.slice(0,7)) === p).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const gastosViaje = pTrips.reduce((s, t) => s + (t.tripExpenses||[]).reduce((ss, e) => ss + (Number(e.amount) || 0), 0), 0);
    const tercerizados = pOut.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
    const totalGastos = gastosGen + gastosViaje + tercerizados;
    const utilidad = ingresos - totalGastos;
    // Cobros y pagos efectivos del periodo
    const cobrado = pTrips.filter(t => t.billingStatus === "pagado").reduce((s, t) => s + totalTrip(t), 0);
    const porCobrar = pTrips.filter(t => t.billingStatus !== "pagado" && t.amount > 0).reduce((s, t) => s + totalTrip(t), 0);
    const pagadoProv = outsourced.filter(o => (o.date||"").startsWith(p) && o.paid).reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
    const porPagarProv = outsourced.filter(o => (o.date||"").startsWith(p) && !o.paid).reduce((s, o) => s + (Number(o.providerAmount) || 0), 0);
    const pagadoGV = pTrips.reduce((s, t) => s + (t.tripExpenses||[]).filter(e => e.paid === true).reduce((ss, e) => ss + (Number(e.amount) || 0), 0), 0);
    const porPagarGV = pTrips.reduce((s, t) => s + (t.tripExpenses||[]).filter(e => e.paid !== true).reduce((ss, e) => ss + (Number(e.amount) || 0), 0), 0);
    return { ingresos, ingViajes, ingTerc, gastosGen, gastosViaje, tercerizados, totalGastos, utilidad, cobrado, porCobrar, pagadoProv, porPagarProv, pagadoGV, porPagarGV, nTrips: pTrips.length, nOut: pOut.length };
  };

  // Outstanding from ALL past periods (not current month)
  const pastPendingReceivable = trips
    .filter(t => !(t.date || "").startsWith(curMon) && t.billingStatus !== "pagado" && (Number(t.amount) || 0) > 0)
    .reduce((s, t) => s + totalTrip(t), 0);
  const pastPendingPayable = outsourced
    .filter(o => !(o.date||"").startsWith(curMon) && !o.paid)
    .reduce((s, o) => s + (Number(o.providerAmount) || 0), 0)
    + trips.filter(t => !(t.date || "").startsWith(curMon))
    .reduce((s, t) => s + (t.tripExpenses||[]).filter(e => e.paid !== true).reduce((ss, e) => ss + (Number(e.amount) || 0), 0), 0);

  // Total distributed so far across all periods
  const totalDistributed = distributions.reduce((s, d) => s + (d.pagos||[]).reduce((ss, p) => ss + (p.pagado ? (p.montosPagados||[]).reduce((sss, x) => sss + (Number(x.monto) || 0), 0) : 0), 0), 0);

  const calc = calcPeriodo(periodo);
  const dist = distributions.find(d => d.periodo === periodo);
  const nSocios = socios.length || 3;
  const utilPorSocio = nSocios > 0 ? calc.utilidad / nSocios : 0;

  const cerrarPeriodo = () => {
    if (dist) return;
    const pagos = (socios.length > 0 ? socios : [{ id: "s1", nombre: "Socio 1" }, { id: "s2", nombre: "Socio 2" }, { id: "s3", nombre: "Socio 3" }])
      .map(s => ({ socioId: s.id, nombre: s.nombre, utilidad: utilPorSocio, montosPagados: [], pendiente: utilPorSocio }));
    onAddDistribution({ id: genId(), periodo, fechaCierre: today(), resumen: { ...calc, nSocios }, pagos });
    setConfPeriodo(false);
  };

  const registrarPago = () => {
    if (!payModal || !payAmt) return;
    const amt = parseFloat(payAmt);
    if (isNaN(amt) || amt <= 0) return;
    const d = distributions.find(x => x.id === payModal.distId);
    if (!d) return;
    const pago = { monto: amt, fecha: payDate, id: genId() };
    const socioId = payModal.socioId;
    // Se calcula sobre la distribución fresca (no pisa un pago registrado en otro lado)
    onUpdDistribution(payModal.distId, cur => ({ pagos: (cur.pagos || []).map(p => {
      if (p.socioId !== socioId) return p;
      const nuevos = [...(p.montosPagados||[]), pago];
      const totalPagado = nuevos.reduce((s, x) => s + (Number(x.monto) || 0), 0);
      return { ...p, montosPagados: nuevos, pendiente: p.utilidad - totalPagado, pagado: totalPagado >= p.utilidad };
    }) }));
    setPayModal(null); setPayAmt(""); setPayDate(today());
  };

  const mesesDisp = [...new Set([...trips.map(t => (t.date || "").slice(0,7)), ...outsourced.map(o => (o.date || "").slice(0,7))].filter(Boolean))].sort().reverse();

  return (
    <div className="ap">
      <div className="stitle mb4">👥 Socios y Utilidades</div>
      <div className="pill-tabs mb12">
        <button className={`pill-tab ${tab==="resumen"?"act":""}`} onClick={()=>setTab("resumen")}>📊 Periodo</button>
        <button className={`pill-tab ${tab==="historico"?"act":""}`} onClick={()=>setTab("historico")}>📋 Histórico</button>
        <button className={`pill-tab ${tab==="pendientes"?"act":""}`} onClick={()=>setTab("pendientes")}>⏳ Pendientes</button>
        <button className={`pill-tab ${tab==="socios"?"act":""}`} onClick={()=>setTab("socios")}>⚙ Socios</button>
      </div>

      {/* ── RESUMEN DEL PERIODO ── */}
      {tab === "resumen" && (
        <div>
          <div className="flex aic gap8 mb12">
            <Field label="Periodo"><select value={periodo} onChange={e=>setPeriodo(e.target.value)} style={{minWidth:140}}>
              {mesesDisp.map(m=><option key={m} value={m}>{fmtDate(m+"-01").replace("01 ","")}</option>)}
            </select></Field>
          </div>

          {calc.nTrips + calc.nOut === 0 ? <Empty title="Sin viajes en este periodo" sub="Selecciona otro mes" /> : (<>
          {/* Ingresos / Gastos */}
          <div className="g2 mb12">
            <div className="card" style={{ borderLeft: "4px solid var(--green)" }}>
              <div className="tsm txt2 mb4" style={{ fontWeight: 700 }}>💚 Ingresos del periodo</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "var(--green)" }}>{fmt$(calc.ingresos)}</div>
              <div className="tsm txt2 mt4">Subtotales sin IVA · Viajes propios: {fmt$(calc.ingViajes)} · Tercerizados: {fmt$(calc.ingTerc)}</div>
              <div className="tsm txt2">{calc.nTrips} viajes + {calc.nOut} tercerizados · Cobrado (c/IVA): {fmt$(calc.cobrado)}</div>
              {calc.porCobrar > 0 && <div className="tsm" style={{ color: "var(--amber)" }}>⏳ Por cobrar (c/IVA): {fmt$(calc.porCobrar)}</div>}
            </div>
            <div className="card" style={{ borderLeft: "4px solid var(--red)" }}>
              <div className="tsm txt2 mb4" style={{ fontWeight: 700 }}>🔴 Gastos del periodo</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "var(--red)" }}>{fmt$(calc.totalGastos)}</div>
              <div className="tsm txt2 mt4">Generales: {fmt$(calc.gastosGen)} · Viajes: {fmt$(calc.gastosViaje)}</div>
              <div className="tsm txt2">Tercerizados: {fmt$(calc.tercerizados)}</div>
              {(calc.porPagarProv + calc.porPagarGV) > 0 && <div className="tsm" style={{ color: "var(--amber)" }}>⏳ Por pagar: {fmt$(calc.porPagarProv + calc.porPagarGV)}</div>}
            </div>
          </div>

          {/* Utilidad */}
          <div className="card mb12" style={{ background: calc.utilidad >= 0 ? "#22c55e0a" : "#ef44440a", borderLeft: `4px solid ${calc.utilidad >= 0 ? "var(--green)" : "var(--red)"}` }}>
            <div className="flex aic jb mb8">
              <div className="tsm txt2" style={{ fontWeight: 700 }}>✨ Utilidad neta del periodo</div>
              <span style={{ fontSize: 24, fontWeight: 800, color: calc.utilidad >= 0 ? "var(--green)" : "var(--red)" }}>{fmt$(calc.utilidad)}</span>
            </div>
            <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
              <div className="tsm txt2 mb6" style={{ fontWeight: 700 }}>Por socio ({nSocios} partes iguales):</div>
              <div className="flex gap8 wrap">
                {(socios.length > 0 ? socios : [{id:"s1",nombre:"Socio 1"},{id:"s2",nombre:"Socio 2"},{id:"s3",nombre:"Socio 3"}]).map(s => (
                  <div key={s.id} className="card" style={{ flex: 1, minWidth: 100, textAlign: "center", background: "var(--bg3)" }}>
                    <div className="tsm txt2">{s.nombre}</div>
                    <div style={{ fontWeight: 800, fontSize: 18, color: "var(--green)" }}>{fmt$(utilPorSocio)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Cierre del periodo */}
          {!dist ? (
            <div className="card" style={{ background: "var(--bg3)" }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>📌 Cerrar periodo y registrar utilidades</div>
              <div className="tsm txt2 mb10">Al cerrar el periodo se registra la utilidad de cada socio para su seguimiento de cobro. Puedes cerrar aunque haya montos pendientes — se registra lo devengado.</div>
              {!confPeriodo
                ? <button className="btn btn-a" onClick={() => setConfPeriodo(true)}>Cerrar periodo {fmtDate(periodo+"-01").replace("01 ","")}</button>
                : <div className="flex gap8 aic">
                    <span className="tsm" style={{ color: "var(--amber)" }}>¿Confirmas cerrar el periodo?</span>
                    <button className="btn btn-a btn-sm" onClick={cerrarPeriodo}>✓ Confirmar</button>
                    <button className="btn btn-g btn-sm" onClick={() => setConfPeriodo(false)}>Cancelar</button>
                  </div>
              }
            </div>
          ) : (
            <div className="card" style={{ background: "#22c55e0a", border: "1px solid var(--green)" }}>
              <div style={{ fontWeight: 700, color: "var(--green)", marginBottom: 8 }}>✓ Periodo cerrado — {fmtDate(dist.fechaCierre)}</div>
              {dist.pagos.map(p => {
                const pagado = (p.montosPagados||[]).reduce((s,x)=>s + (Number(x.monto) || 0),0);
                return (
                  <div key={p.socioId} className="flex aic jb" style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>{p.nombre}</div>
                      <div className="tsm txt2">Utilidad: {fmt$(p.utilidad)} · Pagado: {fmt$(pagado)} · Pendiente: <strong style={{ color: p.pendiente <= 0 ? "var(--green)" : "var(--amber)" }}>{fmt$(Math.max(0, p.utilidad - pagado))}</strong></div>
                    </div>
                    <button className="btn btn-a btn-sm" onClick={() => { setPayModal({ distId: dist.id, socioId: p.socioId, nombre: p.nombre }); setPayAmt(""); setPayDate(today()); }}>
                      + Pago
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pay modal */}
          {payModal && (
            <div className="card mt12" style={{ border: "1px solid var(--green)", background: "#22c55e08" }}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>💸 Registrar pago a {payModal.nombre}</div>
              <div className="g2 mb10">
                <Field label="Monto pagado ($)"><input type="number" value={payAmt} onChange={e=>setPayAmt(e.target.value)} placeholder="0.00" autoFocus /></Field>
                <Field label="Fecha del pago"><input type="date" value={payDate} onChange={e=>setPayDate(e.target.value)} /></Field>
              </div>
              <div className="flex gap8">
                <button className="btn btn-a" onClick={registrarPago}>✓ Registrar pago</button>
                <button className="btn btn-g" onClick={() => setPayModal(null)}>Cancelar</button>
              </div>
            </div>
          )}
          </>)}
        </div>
      )}

      {/* ── HISTÓRICO DE DISTRIBUCIONES ── */}
      {tab === "historico" && (
        <div>
          {distributions.length === 0 ? <Empty title="Sin periodos cerrados" sub="Cierra un periodo en la pestaña Periodo para ver el historial" /> : (
            <div className="fcol gap12">
              {[...distributions].sort((a,b)=>b.periodo.localeCompare(a.periodo)).map(d => {
                const totalPagado = (d.pagos||[]).reduce((s,p) => s + (p.montosPagados||[]).reduce((ss,x)=>ss + (Number(x.monto) || 0),0), 0);
                const totalUtilidad = (d.pagos||[]).reduce((s,p)=>s+p.utilidad,0);
                return (
                  <div key={d.id} className="card">
                    <div className="flex aic jb mb8">
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 16 }}>{fmtDate(d.periodo+"-01").replace("01 ","")}</div>
                        <div className="tsm txt2">Cerrado: {fmtDate(d.fechaCierre)}</div>
                      </div>
                      <div className="fcol" style={{ alignItems: "flex-end" }}>
                        <div style={{ fontWeight: 800, color: "var(--green)", fontSize: 16 }}>{fmt$(d.resumen?.utilidad||0)}</div>
                        <div className="tsm txt2">Utilidad neta</div>
                      </div>
                    </div>
                    {(d.pagos||[]).map(p => {
                      const pagado = (p.montosPagados||[]).reduce((s,x)=>s + (Number(x.monto) || 0),0);
                      const pendiente = Math.max(0, p.utilidad - pagado);
                      return (
                        <div key={p.socioId}>
                          <div className="flex aic jb" style={{ padding: "6px 0", borderTop: "1px solid var(--border)" }}>
                            <div>
                              <div style={{ fontWeight: 600 }}>{p.nombre}</div>
                              <div className="tsm txt2">Utilidad: {fmt$(p.utilidad)} · Pagado: {fmt$(pagado)}</div>
                            </div>
                            <div className="flex gap4 aic">
                              <span className={`badge ${pendiente <= 0 ? "bg" : "ba"}`}>{pendiente <= 0 ? "✓ Liquidado" : `Pdte: ${fmt$(pendiente)}`}</span>
                              {pendiente > 0 && <button className="btn btn-a btn-sm" onClick={() => { setPayModal({ distId: d.id, socioId: p.socioId, nombre: p.nombre }); setPayAmt(""); setPayDate(today()); setTab("resumen"); setPeriodo(d.periodo); }}>+ Pago</button>}
                            </div>
                          </div>
                          {(p.montosPagados||[]).map(x => (
                            <div key={x.id} className="tsm txt2" style={{ paddingLeft: 12 }}>💸 {fmt$(x.monto)} — {fmtDate(x.fecha)}</div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
          {payModal && (
            <div className="card mt12" style={{ border: "1px solid var(--green)", background: "#22c55e08" }}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>💸 Registrar pago a {payModal.nombre}</div>
              <div className="g2 mb10">
                <Field label="Monto ($)"><input type="number" value={payAmt} onChange={e=>setPayAmt(e.target.value)} placeholder="0.00" autoFocus /></Field>
                <Field label="Fecha"><input type="date" value={payDate} onChange={e=>setPayDate(e.target.value)} /></Field>
              </div>
              <div className="flex gap8">
                <button className="btn btn-a" onClick={registrarPago}>✓ Registrar</button>
                <button className="btn btn-g" onClick={()=>setPayModal(null)}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── PENDIENTES HISTÓRICOS ── */}
      {tab === "pendientes" && (
        <div>
          <div className="g2 mb12">
            <div className="card" style={{ borderLeft: "4px solid var(--amber)" }}>
              <div className="tsm txt2 mb4" style={{ fontWeight: 700 }}>⏳ Por cobrar (periodos anteriores)</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "var(--amber)" }}>{fmt$(pastPendingReceivable)}</div>
              <div className="tsm txt2 mt4">Viajes facturados o sin cobrar de meses anteriores al actual</div>
            </div>
            <div className="card" style={{ borderLeft: "4px solid var(--red)" }}>
              <div className="tsm txt2 mb4" style={{ fontWeight: 700 }}>⏳ Por pagar (periodos anteriores)</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "var(--red)" }}>{fmt$(pastPendingPayable)}</div>
              <div className="tsm txt2 mt4">Proveedores y gastos de viaje de meses anteriores sin pagar</div>
            </div>
          </div>

          {/* Net disponible */}
          <div className="card mb16" style={{ background: (pastPendingReceivable - pastPendingPayable) >= 0 ? "#22c55e08" : "#ef444408", borderLeft: `4px solid ${(pastPendingReceivable - pastPendingPayable) >= 0 ? "var(--green)" : "var(--red)"}` }}>
            <div className="flex aic jb">
              <div>
                <div style={{ fontWeight: 700 }}>Neto pendiente de periodos anteriores</div>
                <div className="tsm txt2">Por cobrar − Por pagar</div>
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: (pastPendingReceivable - pastPendingPayable) >= 0 ? "var(--green)" : "var(--red)" }}>
                {fmt$(pastPendingReceivable - pastPendingPayable)}
              </div>
            </div>
          </div>

          {/* List of uncollected past trips */}
          <div className="stitle" style={{ fontSize: 14 }}>Viajes sin cobrar de periodos anteriores</div>
          {trips.filter(t => !(t.date || "").startsWith(curMon) && t.billingStatus !== "pagado" && (Number(t.amount) || 0) > 0)
            .sort((a,b)=>String(a.date || "").localeCompare(String(b.date || "")))
            .map(t => (
              <div key={t.id} className="card mb6 flex aic jb">
                <div>
                  <div style={{ fontWeight: 700 }}>{t.origin} → {t.destination}</div>
                  <div className="tsm txt2">{fmtDate(t.date)} · {t.client}</div>
                  <BillingBadge v={t.billingStatus||"sin_facturar"} mp={t.metodoPago} />
                </div>
                <div style={{ fontWeight: 800, color: "var(--amber)", textAlign: "right" }}>
                  {fmt$(totalTrip(t))}
                </div>
              </div>
            ))
          }
          {pastPendingReceivable === 0 && <Empty title="Sin cobros pendientes de periodos anteriores" sub="¡Todo cobrado! 🎉" />}
        </div>
      )}

      {/* ── CONFIGURACIÓN DE SOCIOS ── */}
      {tab === "socios" && (
        <div>
          <div className="tsm txt2 mb12">Define los socios y sus porcentajes de participación en las utilidades.</div>
          <div className="card mb12">
            <Field label="Nombre del socio">
              <input value={newSocio.nombre} onChange={e=>setNewSocio(p=>({...p,nombre:e.target.value}))} placeholder="Nombre completo" />
            </Field>
            <Field label="Rol (opcional)">
              <input value={newSocio.rol} onChange={e=>setNewSocio(p=>({...p,rol:e.target.value}))} placeholder="Ej: Director, Operaciones..." />
            </Field>
            <button className="btn btn-a mt8" onClick={() => { if (!newSocio.nombre) return; onSaveSocios([...socios, { id: genId(), ...newSocio, activo: true }]); setNewSocio({ nombre: "", rol: "" }); }}>
              <Ico path={IC.plus} size={14} /> Agregar socio
            </button>
          </div>
          <div className="fcol gap8">
            {socios.map((s, i) => (
              <div key={s.id} className="card flex aic jb">
                <div>
                  <div style={{ fontWeight: 700 }}>{s.nombre}</div>
                  <div className="tsm txt2">{s.rol || "Socio"} · {(100 / socios.length).toFixed(1)}%</div>
                </div>
                <div className="flex gap4">
                  <button className="btn btn-g btn-sm" onClick={() => { if (confirm(`¿Quitar a ${s.nombre} de los socios? Cambia el reparto de utilidades.`)) onSaveSocios(socios.filter(x=>x.id!==s.id), [s.id]); }}>🗑</button>
                </div>
              </div>
            ))}
            {socios.length === 0 && <div className="card tsm txt2" style={{ textAlign: "center", padding: 16 }}>Sin socios configurados. Se usará el valor por defecto de 3 socios iguales.</div>}
          </div>
          {socios.length > 0 && (
            <div className="card mt8" style={{ background: "var(--bg3)" }}>
              <div className="tsm txt2">La utilidad se divide en <strong>{socios.length} partes iguales</strong> ({(100/socios.length).toFixed(1)}% cada socio). Para porcentajes desiguales, contáctanos para implementarlo.</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ═══ PANEL — vista ejecutiva para toma de decisiones (la visión: la app como
// tablero visual y la operación diaria por el bot) ═══
// ─── CHECADOR: horas de los choferes, verificadas contra el GPS ──────────────
function AdminChecador({ checadas, drivers }) {
  const dias = useMemo(() => {
    const out = {};
    for (const c of checadas || []) {
      ((out[c.fecha] ||= {})[c.driverName || c.driverId] ||= []).push(c);
    }
    return Object.entries(out).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);
  }, [checadas]);

  const badge = c => c.estado === "justificada"
    ? <span className="badge ba" style={{ fontSize: 10 }}>⚠ justificada</span>
    : c.estado === "verificada"
    ? <span className="badge bg" style={{ fontSize: 10 }}>✓ {c.unidad ? String(c.unidad).split(" ").pop() : "OK"}{c.distancia_m != null ? ` · ${c.distancia_m} m` : ""}{c.en_base ? " · en base" : ""}</span>
    : c.estado === "sin_unidad" ? <span className="badge br" style={{ fontSize: 10 }}>⚠ sin unidad cerca{c.distancia_m != null ? ` (${c.distancia_m} m)` : ""}</span>
    : c.estado === "sin_ubicacion" ? <span className="badge br" style={{ fontSize: 10 }}>⚠ sin ubicación</span>
    : <span className="badge ba" style={{ fontSize: 10 }}>verificando…</span>;

  // Horas con DESCUENTO DE TRASLADO: si el chofer arrancó (o cerró) con la
  // unidad fuera de la base, no hizo el traslado casa→oficina que normalmente
  // hace por su cuenta, así que ese tiempo no cuenta como trabajado.
  const hm = min => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")} h`;
  const horas = chs => {
    const ent = chs.find(c => c.tipo === "entrada");
    const sal = [...chs].reverse().find(c => c.tipo === "salida");
    if (!ent || !sal) return null;
    const [h1, m1] = String(ent.hora).slice(11).split(":").map(Number);
    const [h2, m2] = String(sal.hora).slice(11).split(":").map(Number);
    const brutas = h2 * 60 + m2 - h1 * 60 - m1;
    if (brutas <= 0) return null;
    const drv = (drivers || []).find(d => d.id === ent.driverId || d.name === ent.driverName);
    const traslado = Number(drv?.commuteMin || 0);
    const notas = [];
    let desc = 0;
    if (traslado) {
      if (ent.estado === "verificada" && !ent.en_base) { desc += traslado; notas.push(`arrancó con la unidad fuera de la base (−${traslado} min)`); }
      if (sal.estado === "verificada" && !sal.en_base) { desc += traslado; notas.push(`cerró sin regresar la unidad (−${traslado} min)`); }
    }
    return { brutas, desc, efectivas: Math.max(0, brutas - desc), notas, hm };
  };

  if (!dias.length) return (
    <div className="ap"><div className="stitle">⏱️ Checador</div>
      <div className="tsm txt2">Sin checadas todavía. Los choferes checan entrada/salida desde su app (botón en su pantalla de inicio); cada checada se verifica contra el GPS de las unidades.</div>
    </div>
  );

  return (
    <div className="ap">
      <div className="stitle">⏱️ Checador (verificado contra el GPS de las unidades)</div>
      {dias.map(([fecha, porChofer]) => (
        <div className="card mb12" key={fecha}>
          <div style={{ fontWeight: 800, marginBottom: 8 }}>{fmtDate(fecha)}</div>
          {Object.entries(porChofer).sort().map(([nombre, chs]) => {
            const ord = [...chs].sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
            const h = horas(ord);
            return (
              <div key={nombre} style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                <div className="flex aic jb">
                  <span style={{ fontWeight: 700 }}>{nombre}</span>
                  {h && (
                    <span className="tsm" style={{ fontWeight: 700 }}>
                      {hm(h.efectivas)}
                      {h.desc > 0 && <span className="txt2" style={{ fontWeight: 400 }}> efectivas · de {hm(h.brutas)}</span>}
                    </span>
                  )}
                </div>
                {h && h.notas.map((n, i) => <div key={i} className="tsm" style={{ color: "var(--amber)" }}>↳ {n}</div>)}
                <div className="fcol gap2 mt4">
                  {ord.map(c => (
                    <div key={c.id} className="fcol gap2">
                      <div className="flex aic jb tsm">
                        <span className="txt2">{c.tipo === "entrada" ? "✅ Entrada" : "🏁 Salida"} · {String(c.hora).slice(11)}</span>
                        {badge(c)}
                      </div>
                      {c.motivo && <div className="tsm" style={{ color: "var(--amber)", paddingLeft: 4 }}>↳ {c.motivo}</div>}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ))}
      <div className="tsm txt2">✓ verde = el teléfono estaba a menos de 250 m de una unidad al checar. ⚠ rojo = revisar con el chofer.</div>
    </div>
  );
}

// ─── FLOTA: km reales del GPS, mantenimiento y $/km ──────────────────────────
// Los datos vienen del bot (tr:gps_km lo guarda cada noche con Webfleet;
// tr:mantenimientos se alimenta por chat con los km reales).
function AdminFlota({ gpsKm, cargasComb, mantenimientos, vehicles, expenses, trips }) {
  const plateNorm = s => String(s || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const mesActual = nowMon();
  const hoy = today();
  const hace = d => haceDias(d);

  // Por unidad del GPS: hoy / 7 días / mes, odómetro y última posición
  const unidades = useMemo(() => {
    const agg = {};
    for (const e of gpsKm || []) {
      const u = agg[e.unidad] ||= { unidad: e.unidad, hoy: 0, d7: 0, mes: 0, odo: 0, pos: "", posHora: "", dias: {} };
      const km = Number(e.km) || 0;
      if (e.fecha === hoy) u.hoy += km;
      if (e.fecha >= hace(7)) u.d7 += km;
      if (String(e.fecha).startsWith(mesActual)) u.mes += km;
      u.dias[e.fecha] = (u.dias[e.fecha] || 0) + km;
      if ((Number(e.odometro_km) || 0) >= u.odo) {
        u.odo = Number(e.odometro_km) || 0;
        if (e.posicion) { u.pos = e.posicion; u.posHora = e.hora_posicion || ""; }
      }
    }
    return Object.values(agg).sort((a, b) => a.unidad.localeCompare(b.unidad));
  }, [gpsKm]);

  // Mantenimiento: registro del bot; si no hay, cae al lastMaintenanceKm de la unidad
  const mantDe = (u) => {
    const regs = (mantenimientos || []).filter(m => plateNorm(m.placa) && plateNorm(u.unidad).includes(plateNorm(m.placa)));
    if (regs.length) return regs.map(m => ({ tipo: m.tipo, ultimo: Number(m.ultimo_km) || 0, intervalo: Number(m.intervalo_km) || 10000 }));
    const v = (vehicles || []).find(v => plateNorm(v.plates) && plateNorm(u.unidad).includes(plateNorm(v.plates)));
    if (v && Number(v.lastMaintenanceKm)) return [{ tipo: "servicio", ultimo: Number(v.lastMaintenanceKm), intervalo: Number(v.maintenanceKm) || 10000 }];
    return [];
  };

  // $/km del mes: gastos de Combustible del mes ÷ km del mes (toda la flota)
  const dieselMes = (expenses || []).filter(g => (g.month || "").startsWith(mesActual) && g.cat === "Combustible")
    .reduce((s, g) => s + (Number(g.amount) || 0), 0);
  const kmMes = unidades.reduce((s, u) => s + u.mes, 0);
  const kmHoy = unidades.reduce((s, u) => s + u.hoy, 0);

  // Gráfica: km por día (últimos 14), una barra por unidad
  const chart = useMemo(() => {
    const dias = {};
    for (const e of gpsKm || []) {
      if (e.fecha < hace(14)) continue;
      (dias[e.fecha] ||= { d: e.fecha.slice(5) })[e.unidad] = Math.round((Number(e.km) || 0) + (dias[e.fecha]?.[e.unidad] || 0));
    }
    return Object.keys(dias).sort().map(k => dias[k]);
  }, [gpsKm]);
  const nombres = unidades.map(u => u.unidad);
  const colores = ["#4f8ef7", "#34c38f", "#f7b84b", "#f46a6a", "#9b7ff5", "#50c8e8"];

  if (!unidades.length) return (
    <div className="ap"><div className="stitle">🚚 Flota</div>
      <div className="tsm" style={{ color: "var(--txt2)" }}>Todavía no hay datos del GPS. El bot guarda la foto de la flota cada noche (Webfleet); mañana ya se ve aquí.</div>
    </div>
  );

  return (
    <div className="ap">
      <div className="stitle">🚚 Flota (km reales del GPS)</div>
      <div className="g4" style={{ marginBottom: 12 }}>
        <div className="card"><div className="tsm">Km hoy (flota)</div><div style={{ fontSize: 22, fontWeight: 800 }}>{kmHoy.toLocaleString(undefined, { maximumFractionDigits: 0 })} km</div></div>
        <div className="card"><div className="tsm">Km {mesActual}</div><div style={{ fontSize: 22, fontWeight: 800 }}>{kmMes.toLocaleString(undefined, { maximumFractionDigits: 0 })} km</div></div>
        <div className="card"><div className="tsm">Diesel {mesActual}</div><div style={{ fontSize: 22, fontWeight: 800 }}>{fmt$(dieselMes)}</div></div>
        <div className="card"><div className="tsm">Costo por km</div><div style={{ fontSize: 22, fontWeight: 800 }}>{kmMes > 0 ? fmt$(dieselMes / kmMes) : "—"}<span className="tsm"> /km</span></div></div>
      </div>

      {chart.length > 1 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="tsm" style={{ marginBottom: 6 }}>Km por día (últimos 14)</div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={chart} margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
              <XAxis dataKey="d" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 10 }} width={36} />
              <Tooltip /><Legend wrapperStyle={{ fontSize: 10 }} />
              {nombres.map((n, i) => <Bar key={n} dataKey={n} stackId="km" fill={colores[i % colores.length]} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {unidades.map(u => {
        const mants = mantDe(u);
        return (
          <div className="card" key={u.unidad} style={{ marginBottom: 10 }}>
            <div className="flex aic gap8" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <div style={{ fontWeight: 800 }}>{u.unidad}</div>
              <div className="tsm">odómetro <strong>{u.odo.toLocaleString(undefined, { maximumFractionDigits: 0 })} km</strong></div>
            </div>
            <div className="tsm" style={{ margin: "4px 0" }}>
              Hoy <strong>{u.hoy.toFixed(0)} km</strong> · 7 días <strong>{u.d7.toFixed(0)} km</strong> · mes <strong>{u.mes.toFixed(0)} km</strong>
            </div>
            {u.pos && <div className="tsm" style={{ color: "var(--txt2)" }}>📍 {u.pos}{u.posHora ? ` (${u.posHora.slice(5)})` : ""}</div>}
            {(() => {
              // Rendimiento real: cargas de Edenred (30 días) vs km del GPS
              const c30 = (cargasComb || []).filter(c => c.fecha >= hace(30) && plateNorm(c.placa) && plateNorm(u.unidad).includes(plateNorm(c.placa)));
              const litros = c30.reduce((s, c) => s + (Number(c.litros) || 0), 0);
              const gasto = c30.reduce((s, c) => s + (Number(c.monto) || 0), 0);
              const km30 = (gpsKm || []).filter(e => e.unidad === u.unidad && e.fecha >= hace(30)).reduce((s, e) => s + (Number(e.km) || 0), 0);
              if (!litros) return <div className="tsm" style={{ color: "var(--txt2)" }}>⛽ Sin cargas registradas — manda el reporte de Edenred al bot</div>;
              return (
                <div className="tsm" style={{ marginTop: 2 }}>
                  ⛽ 30 días: <strong>{litros.toFixed(0)} L</strong> · {fmt$(gasto)}
                  {km30 > 0 && <> · <strong>{(km30 / litros).toFixed(2)} km/L</strong> · <strong>{fmt$(gasto / km30)}/km</strong></>}
                </div>
              );
            })()}
            {mants.map((m, i) => {
              const proximo = m.ultimo + m.intervalo;
              const rest = proximo - u.odo;
              const pct = Math.min(100, Math.max(0, ((u.odo - m.ultimo) / m.intervalo) * 100));
              const color = rest <= 0 ? "var(--red)" : rest <= 1000 ? "var(--amber)" : "var(--green)";
              return (
                <div key={i} style={{ marginTop: 6 }}>
                  <div className="tsm flex" style={{ justifyContent: "space-between" }}>
                    <span>🔧 {m.tipo} (cada {m.intervalo.toLocaleString()} km)</span>
                    <span style={{ color, fontWeight: 700 }}>
                      {rest <= 0 ? `VENCIDO hace ${Math.abs(rest).toLocaleString(undefined, { maximumFractionDigits: 0 })} km` : `faltan ${rest.toLocaleString(undefined, { maximumFractionDigits: 0 })} km`}
                    </span>
                  </div>
                  <div style={{ background: "var(--bg3)", borderRadius: 4, height: 8, marginTop: 3 }}>
                    <div style={{ width: pct + "%", background: color, height: 8, borderRadius: 4 }} />
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
      <div className="tsm" style={{ color: "var(--txt2)", marginTop: 6 }}>
        Los servicios se registran por el bot: "a la Isuzu le hicimos el servicio" (toma el km real del GPS).
      </div>
    </div>
  );
}

function AdminPanel({ trips, outsourced, expenses, checadas, gpsKm, vehicles }) {
  const [mk, setMk] = useState(nowMon());
  const months = [...new Set([...trips.map(t => (t.date || "").slice(0, 7)), ...outsourced.map(o => (o.date || "").slice(0, 7))].filter(Boolean))].sort().reverse();

  const mt = trips.filter(t => (t.date || "").startsWith(mk));
  const mo = outsourced.filter(o => (o.date || "").startsWith(mk));
  const ingMes = mt.reduce((s, t) => s + (Number(t.amount) || 0), 0) + mo.reduce((s, o) => s + (Number(o.clientAmount) || 0), 0);
  const costMes = mt.reduce((s, t) => s + (t.tripExpenses || []).reduce((a, x) => a + (Number(x.amount) || 0), 0), 0)
    + mo.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0)
    + expenses.filter(e => e.month === mk).reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const utilMes = ingMes - costMes;

  // Cuentas por cobrar (global, total a depositar c/IVA) por antigüedad
  const porCobrar = trips.filter(t => (Number(t.amount) || 0) > 0 && ["facturado", "sin_factura"].includes(t.billingStatus));
  const cxcTotal = porCobrar.reduce((s, t) => s + totalTrip(t), 0);
  const buckets = [
    { l: "0-15 días", min: 0, max: 15, c: "var(--green)" },
    { l: "16-30 días", min: 16, max: 30, c: "var(--amber)" },
    { l: "31-60 días", min: 31, max: 60, c: "#f97316" },
    { l: "+60 días", min: 61, max: 99999, c: "var(--red)" },
  ].map(b => {
    const its = porCobrar.filter(t => { const d = daysSince(t.date); return d !== null && d >= b.min && d <= b.max; });
    return { ...b, n: its.length, tot: its.reduce((s, t) => s + totalTrip(t), 0) };
  });
  const maxB = Math.max(...buckets.map(b => b.tot), 1);

  // Serie de 6 meses (ingresos vs costos, subtotales)
  const hist = [];
  { let [y, m] = mk.split("-").map(Number); for (let i = 0; i < 6; i++) { hist.unshift(`${y}-${String(m).padStart(2, "0")}`); m--; if (m === 0) { m = 12; y--; } } }
  const serie = hist.map(k => {
    const t6 = trips.filter(t => (t.date || "").startsWith(k));
    const o6 = outsourced.filter(o => (o.date || "").startsWith(k));
    return {
      mes: k.slice(2),
      Ingresos: Math.round(t6.reduce((s, t) => s + (Number(t.amount) || 0), 0) + o6.reduce((s, o) => s + (Number(o.clientAmount) || 0), 0)),
      Costos: Math.round(t6.reduce((s, t) => s + (t.tripExpenses || []).reduce((a, x) => a + (Number(x.amount) || 0), 0), 0)
        + o6.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0)
        + expenses.filter(e => e.month === k).reduce((s, e) => s + (Number(e.amount) || 0), 0)),
    };
  });

  const topCli = [...new Set([...mt.map(t => t.client), ...mo.map(o => o.client)].filter(Boolean))]
    .map(c => ({ c, tot: mt.filter(t => t.client === c).reduce((s, t) => s + (Number(t.amount) || 0), 0) + mo.filter(o => o.client === c).reduce((s, o) => s + (Number(o.clientAmount) || 0), 0) }))
    .sort((a, b) => b.tot - a.tot).slice(0, 6);
  const maxCli = Math.max(...topCli.map(x => x.tot), 1);

  // Pendientes operativos (foco del día)
  const sinMonto = trips.filter(t => !(t.amount > 0)).length;
  const porFacturar = trips.filter(t => (Number(t.amount) || 0) > 0 && (t.billingStatus || "sin_facturar") === "sin_facturar" && !t.sinFactura);
  const ppdSinComp = trips.filter(t => t.metodoPago === "PPD" && t.billingStatus === "facturado").length;
  const tercSinPagar = outsourced.filter(o => !o.paid && (Number(o.providerAmount) || 0) > 0);
  const margenTerc = mo.reduce((s, o) => s + (Number(o.clientAmount) || 0) - (Number(o.providerAmount) || 0), 0);

  const Barra = ({ pct, color }) => (
    <div style={{ background: "var(--bg3)", borderRadius: 4, height: 10, flex: 1 }}>
      <div style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: color, height: 10, borderRadius: 4 }} />
    </div>
  );

  return (
    <div className="ap">
      <div className="flex aic jb mb12 wrap gap8">
        <div className="stitle" style={{ margin: 0 }}>📈 Panel</div>
        <select value={mk} onChange={e => setMk(e.target.value)} style={{ maxWidth: 160 }}>
          {months.map(m => <option key={m} value={m}>{m === nowMon() ? m + " (actual)" : m}</option>)}
        </select>
      </div>

      {(() => {
        // HOY en vivo: quién ya checó (verificado contra el GPS) y la flota
        const td = today();
        const hoy = (checadas || []).filter(c => c.fecha === td);
        const porChofer = {};
        for (const c of hoy) (porChofer[c.driverName || "?"] ||= []).push(c);
        const gpsHoy = (gpsKm || []).filter(e => e.fecha === td);
        const kmHoy = gpsHoy.reduce((s, e) => s + (Number(e.km) || 0), 0);
        if (!hoy.length && !gpsHoy.length) return null;
        const mini = c => c.estado === "verificada" ? "✓" : c.estado === "pendiente" || !c.estado ? "…" : "⚠";
        return (
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="flex aic jb wrap gap8">
              <div style={{ fontWeight: 800 }}>⏱️ Hoy</div>
              {kmHoy > 0 && <span className="tsm txt2">🚚 flota {kmHoy.toFixed(0)} km (última foto GPS)</span>}
            </div>
            {Object.keys(porChofer).length === 0 ? (
              <div className="tsm txt2 mt4">Nadie ha checado todavía.</div>
            ) : (
              <div className="flex wrap gap8 mt8">
                {Object.entries(porChofer).sort().map(([nombre, chs]) => {
                  const ord = [...chs].sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
                  const ent = ord.find(c => c.tipo === "entrada");
                  const sal = [...ord].reverse().find(c => c.tipo === "salida");
                  const alerta = ord.some(c => ["sin_unidad", "sin_ubicacion"].includes(c.estado));
                  return (
                    <span key={nombre} className={`badge ${alerta ? "br" : sal ? "bb" : "bg"}`} style={{ fontSize: 12, padding: "4px 10px" }}>
                      {nombre.split(" ")[0]} {ent ? `${mini(ent)} ${String(ent.hora).slice(11)}` : ""}{sal ? ` → ${mini(sal)} ${String(sal.hora).slice(11)}` : ent ? " · trabajando" : ""}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 14 }}>
        <div className="card kpi"><div className="kv" style={{ color: "var(--green)" }}>{fmt$(ingMes)}</div><div className="kl">Ingresos {mk}</div></div>
        <div className="card kpi"><div className="kv" style={{ color: "var(--red)" }}>{fmt$(costMes)}</div><div className="kl">Costos + gastos</div></div>
        <div className="card kpi"><div className="kv" style={{ color: utilMes >= 0 ? "var(--cyan)" : "var(--red)" }}>{fmt$(utilMes)}</div><div className="kl">Utilidad bruta</div></div>
        <div className="card kpi"><div className="kv" style={{ color: "var(--amber)" }}>{fmt$(cxcTotal)}</div><div className="kl">Por cobrar (c/IVA)</div></div>
      </div>

      <div className="card mb12">
        <div className="stitle" style={{ fontSize: 15 }}>⚡ Pendientes de hoy</div>
        <div className="flex gap8 wrap">
          {trips.filter(tripAbierto).length > 0 && <span className="badge ba">🟠 Viajes abiertos: {trips.filter(tripAbierto).length} (en ruta / a medias / en patio)</span>}
          <span className="badge bgr">Sin monto: {sinMonto}</span>
          <span className="badge ba">Por facturar: {porFacturar.length} ({fmt$(porFacturar.reduce((s, t) => s + (Number(t.amount) || 0), 0))})</span>
          <span className="badge bb">PPD sin complemento: {ppdSinComp}</span>
          <span className="badge br">Debemos a proveedores: {fmt$(tercSinPagar.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0))} ({tercSinPagar.length})</span>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 12 }}>
        <div className="card">
          <div className="stitle" style={{ fontSize: 15 }}>📊 Ingresos vs costos (6 meses)</div>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={serie}>
              <XAxis dataKey="mes" stroke="var(--txt2)" fontSize={11} />
              <YAxis stroke="var(--txt2)" fontSize={10} tickFormatter={v => "$" + (v / 1000).toFixed(0) + "k"} />
              <Tooltip formatter={v => fmt$(v)} contentStyle={{ background: "var(--bg2)", border: "1px solid var(--border)" }} />
              <Legend />
              <Bar dataKey="Ingresos" fill="#22c55e" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Costos" fill="#ef4444" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="card">
          <div className="stitle" style={{ fontSize: 15 }}>⏳ Por cobrar por antigüedad</div>
          <div className="fcol gap8">
            {buckets.map(b => (
              <div key={b.l} className="flex aic gap8">
                <span className="tsm txt2" style={{ width: 74 }}>{b.l}</span>
                <Barra pct={b.tot / maxB * 100} color={b.c} />
                <span className="tsm" style={{ width: 110, textAlign: "right", color: b.c, fontWeight: 700 }}>{fmt$(b.tot)} <span className="txt2">({b.n})</span></span>
              </div>
            ))}
          </div>
          <div className="tsm txt2 mt8">Montos a depositar (con IVA). Los de +30 días son foco de cobranza.</div>
        </div>

        <div className="card">
          <div className="stitle" style={{ fontSize: 15 }}>🏆 Top clientes de {mk}</div>
          <div className="fcol gap8">
            {topCli.length === 0 ? <div className="tsm txt2">Sin ingresos este mes</div> : topCli.map(x => (
              <div key={x.c} className="flex aic gap8">
                <span className="tsm" style={{ width: 110, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.c}</span>
                <Barra pct={x.tot / maxCli * 100} color="var(--blue)" />
                <span className="tsm" style={{ width: 90, textAlign: "right", fontWeight: 700 }}>{fmt$(x.tot)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="stitle" style={{ fontSize: 15 }}>🔗 Tercerizados de {mk}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            <div className="kpi"><div className="kv" style={{ fontSize: 22, color: "var(--green)" }}>{fmt$(mo.reduce((s, o) => s + (Number(o.clientAmount) || 0), 0))}</div><div className="kl">Ingreso</div></div>
            <div className="kpi"><div className="kv" style={{ fontSize: 22, color: "var(--red)" }}>{fmt$(mo.reduce((s, o) => s + (Number(o.providerAmount) || 0), 0))}</div><div className="kl">Costo</div></div>
            <div className="kpi"><div className="kv" style={{ fontSize: 22, color: margenTerc >= 0 ? "var(--cyan)" : "var(--red)" }}>{fmt$(margenTerc)}</div><div className="kl">Margen</div></div>
          </div>
          <div className="tsm txt2 mt8">{mo.length} servicio(s) tercerizado(s) en el mes</div>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// MI DÍA (operaciones, 28-oct-2026): una sola pantalla con lo que hay que
// resolver hoy, como la bandeja del WhatsApp: servicios a medias, cartas porte y
// facturas sin ligar, unidades que se movieron sin servicio (para marcarle al
// chofer) y la cobranza por cliente. Sin utilidades ni costos de la empresa.
// Solo lo del arranque limpio en adelante (lo anterior se revisa en Viajes).
// ═══════════════════════════════════════════════════════════════
const INICIO_OPERACIONES = "2026-10-01";

function faltaCaptura(t) {
  const f = [];
  if (!String(t.client || "").trim()) f.push("cliente");
  if (!t.razonSocialId) f.push("razón social");
  if (!(Number(t.amount) > 0)) f.push("monto");
  if (!t.sinCartaPorte && !foliosDe(t.docNum).length && !t.invoiceNumber && (t.cpPendiente || (t.tripStatus || "completado") === "completado")) f.push("carta porte");
  return f;
}

function puntajeCfdi(r, t, vehicles) {
  const fr = String(r.fecha_servicio || r.fecha || "").slice(0, 10);
  const dias = fr && t.date ? Math.abs((new Date(t.date + "T12:00:00") - new Date(fr + "T12:00:00")) / 864e5) : 9;
  if (dias > 2) return { s: 0, por: [] };
  let s = dias === 0 ? 3 : 1; const por = [dias === 0 ? "fecha" : "fecha ±" + dias];
  const pn = x => String(x || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const placa = pn((vehicles.find(v => v.id === t.vehicleId) || {}).plates);
  if (r.placa && placa && pn(r.placa) === placa) { s += 3; por.push("unidad"); }
  const ch = normTxt(t.driverName); const op = normTxt(r.operador);
  if (ch && op && (ch.includes(op) || op.includes(ch) || ch.split(" ")[0] === op.split(" ")[0])) { s += 2; por.push("chofer"); }
  const cl = normTxt(t.client); const rec = normTxt(r.receptor);
  if (cl && rec && (rec.includes(cl) || cl.includes(rec.split(" ")[0]))) { s += 2; por.push("cliente"); }
  const dst = normTxt(r.destino);
  if (dst && normTxt(t.destination) && (dst.includes(normTxt(t.destination)) || normTxt(t.destination).includes(dst))) { s += 2; por.push("destino"); }
  return { s, por };
}

// Liga un CFDI registrado por el bot (tr:cartas_porte) a un servicio, igual que
// aplicar_cfdi_a_viaje del bot: factura = facturado con folio/UUID/metodo y el
// monto si no tenia; carta porte = su folio en docNum. Devuelve true si quedo.
// Una factura puede amparar VARIOS servicios (dos de $5,000 en una de $10,000).
// En tr:cartas_porte: tc_trip_ids = todos; tc_trip_id = el primero, para que el
// bot (que solo lee tc_trip_id) la siga viendo como ligada.
const viajesDeCfdi = r => [...new Set([...(Array.isArray(r?.tc_trip_ids) ? r.tc_trip_ids : []), r?.tc_trip_id].filter(Boolean))];

// Cuánto de la factura ya amparan sus servicios ligados (suma de subtotales).
function amparoFactura(r, trips) {
  const ids = viajesDeCfdi(r);
  const ligados = ids.map(id => (trips || []).find(x => x.id === id)).filter(Boolean);
  const suma = ligados.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const sub = Number(r.subtotal) || 0;
  return { ids, ligados, suma, sub, falta: sub > 0 ? Math.round((sub - suma) * 100) / 100 : 0 };
}

// Factura ligada pero que todavía no cuadra: sus servicios suman menos que ella.
const facturaIncompleta = (r, trips) => r.tipo === "I" && !r.tc_out_id && viajesDeCfdi(r).length > 0 && amparoFactura(r, trips).falta > 1;

// Liga una factura a uno o varios servicios de una sola vez.
async function ligarFacturaAViajes(r, nuevos, { trips, onUpdate, onUpdateCP, quien, callado }) {
  const previos = viajesDeCfdi(r);
  const ids = [...new Set([...previos, ...nuevos.map(t => t.id)])];
  const ok1 = await onUpdateCP(r.id, { tc_trip_id: ids[0], tc_trip_ids: ids, ligadoPor: `${quien || "App"} (app) ${today()}` });
  if (ok1 === false) return false;
  const sub = Number(r.subtotal) || 0;
  const tot = Number(r.total) || 0;
  const ret = tot ? Math.abs(tot - sub * 1.12) < Math.abs(tot - sub * 1.16) : null;
  const todos = ids.map(id => nuevos.find(x => x.id === id) || (trips || []).find(x => x.id === id)).filter(Boolean);
  const conMonto = todos.filter(x => Number(x.amount) > 0);
  const sinMonto = todos.filter(x => !(Number(x.amount) > 0));
  // Si solo a uno le falta monto, se le pone lo que le falta a la factura.
  const resto = sub - conMonto.reduce((s, x) => s + Number(x.amount), 0);
  const montoPara = sinMonto.length === 1 && resto > 1 ? Math.round(resto * 100) / 100 : 0;
  for (const t of nuevos) {
    const patch = {};
    const bs = t.billingStatus || "sin_facturar";
    if (["sin_facturar", "sin_factura"].includes(bs)) {
      patch.billingStatus = "facturado"; patch.invoiceNumber = String(r.folio); patch.sinFactura = false;
      if (r.uuid) patch.invoiceUuid = r.uuid;
      if (["PPD", "PUE"].includes(r.metodo_pago)) patch.metodoPago = r.metodo_pago;
      if (ret !== null) patch.ivaRetention = ret;
    } else if (!t.invoiceNumber) patch.invoiceNumber = String(r.folio);
    if (!(Number(t.amount) > 0) && montoPara && sinMonto[0].id === t.id) {
      patch.amount = montoPara; patch.amountBase = montoPara; patch.sinFactura = false;
      if (ret !== null) patch.ivaRetention = ret;
    }
    if (Object.keys(patch).length) await onUpdate(t.id, patch);
  }
  if (callado) return true;
  const suma = conMonto.reduce((s, x) => s + Number(x.amount), 0) + montoPara;
  if (sub > 0 && sinMonto.length <= (montoPara ? 1 : 0) && Math.abs(sub - suma) > 1)
    alert(todos.length > 1
      ? `Ojo: la factura ${r.folio} es por ${fmt$(sub)} de subtotal y sus ${todos.length} servicios suman ${fmt$(suma)}. ${suma < sub ? `Faltan ${fmt$(sub - suma)}: puedes ligarle otro servicio o revisar los montos.` : "Revisa los montos."}`
      : `Ojo: la factura es por ${fmt$(sub)} de subtotal y el servicio tiene ${fmt$(suma)}. Si la factura ampara más servicios, lígale los demás.`);
  else if (sinMonto.length > (montoPara ? 1 : 0))
    alert(`Quedaron ${sinMonto.length - (montoPara ? 1 : 0)} servicio(s) sin monto en la factura ${r.folio}: ponles su monto para que cuadre con ${fmt$(sub)}.`);
  return true;
}

// Servicios que pueden ir en una factura suelta: mismo cliente, sin factura,
// fecha cercana; y la combinación de 1 a 4 que suma exacto el subtotal.
function serviciosParaFactura(r, trips) {
  const rec = normTxt(r.receptor);
  const fr = String(r.fecha_servicio || r.fecha || "").slice(0, 10);
  const ya = new Set(viajesDeCfdi(r));
  const lista = (trips || []).filter(t => !ya.has(t.id) && !t.invoiceNumber && ["sin_facturar", "sin_factura", undefined, ""].includes(t.billingStatus))
    .map(t => {
      const cl = normTxt(t.client);
      const mismo = cl && rec && (rec.includes(cl) || cl.includes(rec.split(" ")[0]));
      const dias = fr && t.date ? Math.abs((new Date(t.date + "T12:00:00") - new Date(fr + "T12:00:00")) / 864e5) : 99;
      return { t, mismo, dias };
    }).filter(x => x.mismo && x.dias <= 31).sort((a, b) => a.dias - b.dias).slice(0, 12).map(x => x.t);
  const meta = amparoFactura(r, trips).falta || Number(r.subtotal) || 0;
  let exacta = null;
  const montos = lista.filter(t => Number(t.amount) > 0);
  const buscar = (i, elegidos, suma) => {
    if (exacta || elegidos.length > 4 || suma > meta + 1) return;
    if (elegidos.length && Math.abs(suma - meta) <= 1) { exacta = elegidos; return; }
    for (let j = i; j < montos.length; j++) buscar(j + 1, [...elegidos, montos[j]], suma + Number(montos[j].amount));
  };
  if (meta > 0) buscar(0, [], 0);
  return { lista, exacta: exacta ? exacta.map(t => t.id) : [] };
}

async function ligarCfdiAViaje(r, t, { trips, onUpdate, onUpdateCP, quien }) {
  if (r.tipo === "I") return ligarFacturaAViajes(r, [t], { trips, onUpdate, onUpdateCP, quien });
  const ok1 = await onUpdateCP(r.id, { tc_trip_id: t.id, ligadoPor: `${quien || "App"} (app) ${today()}` });
  if (ok1 === false) return false;
  if (r.folio) {
    const previo = String(t.docNum || "").trim(); const f = String(r.folio);
    const doc = !previo || previo === "0" ? f : foliosDe(previo).includes(folioCP(f)) ? previo : `${previo}, ${f}`;
    await onUpdate(t.id, { docNum: doc, cpPendiente: false, sinCartaPorte: false });
  }
  return true;
}

// Para un servicio de la cobranza: facturas y cartas porte sin ligar que le
// pueden corresponder, las mas probables primero (cliente, monto, fecha).
function cfdisParaServicio(t, cartasPorte, vehicles, trips) {
  const cl = normTxt(t.client);
  const amt = Number(t.amount) || 0;
  return (cartasPorte || []).filter(r => (!r.tc_trip_id && !r.tc_out_id) || (facturaIncompleta(r, trips) && !viajesDeCfdi(r).includes(t.id))).map(r => {
    const fr = String(r.fecha_servicio || r.fecha || "").slice(0, 10);
    const dias = fr && t.date ? Math.abs((new Date(t.date + "T12:00:00") - new Date(fr + "T12:00:00")) / 864e5) : 99;
    const rec = normTxt(r.receptor);
    let s = 0; const por = [];
    if (r.tipo === "I") {
      if (cl && rec && (rec.includes(cl) || cl.includes(rec.split(" ")[0]))) { s += 3; por.push("cliente"); }
      const am = amparoFactura(r, trips);
      const sub = am.ids.length ? am.falta : (Number(r.subtotal) || 0);
      if (am.ids.length) por.push(`ya ampara ${am.ids.length}, faltan ${fmt$(am.falta)}`);
      if (sub && amt && Math.abs(sub - amt) <= 1) { s += 4; por.push(am.ids.length ? "completa la factura" : "mismo monto"); }
      else if (!am.ids.length && sub && amt && amt < sub - 1) { s += 1; por.push("puede ir junto con otros"); }
      if (dias <= 7) { s += dias <= 1 ? 2 : 1; por.push(dias <= 1 ? "misma fecha" : "fecha cercana"); }
      if (!s || !por.some(p => ["cliente", "mismo monto", "completa la factura"].includes(p))) return null;
    } else {
      if (t.sinCartaPorte || dias > 2) return null;
      const p = puntajeCfdi(r, t, vehicles || []);
      if (p.s < 3) return null;
      s = p.s; por.push(...p.por);
    }
    return { r, s, por };
  }).filter(Boolean).sort((a, b) => b.s - a.s).slice(0, 6);
}

// La bandeja «Por aprobar» de Hoy: cada renglón trae la respuesta ya puesta y un botón. Las reglas están en
// porAprobar.js. Nada se timbra ni se le manda a un cliente desde aquí.
const GRUPOS_APROBAR = [
  ["ligar", "Facturas y cartas porte por ligar", "Ya encontré a qué servicio corresponden."],
  ["monto", "Servicios sin monto", "Te propongo el precio que ya se cobra en esa ruta."],
  ["facturar", "Listos para facturar", "Ya tienen monto. Ves la factura completa antes de timbrarla."],
  ["complemento", "Pagos sin complemento", "El cliente ya pagó una factura PPD. Reviso en Facturama si ya existe antes de timbrar."],
  ["vencida", "Cobranza vencida", "Más de 30 días. A ningún cliente se le escribe solo."],
];
function BandejaAprobar({ tareas, trips, vehicles, tarifario, quien, onUpdate, onUpdateCP, onUpsertTarifa, irA, resumen, verFacturar, cartasPorte, foco }) {
  const [timbrando, setTimbrando] = useState(null); // copia de la tarea: al timbrar desaparece de la lista
  const [ocupado, setOcupado] = useState("");
  const [editando, setEditando] = useState("");
  const [todas, setTodas] = useState({});
  const seguras = tareas.filter(t => t.tipo === "ligar" && t.seguro);
  const ligarUna = (x, callado) => x.cfdi.tipo === "I"
    ? ligarFacturaAViajes(x.cfdi, x.servicios, { trips, onUpdate, onUpdateCP, quien, callado })
    : (async () => { for (const t of x.servicios) if (!(await ligarCfdiAViaje(x.cfdi, t, { trips, onUpdate, onUpdateCP, quien }))) return false; return true; })();
  const hacer = async (id, fn) => { setOcupado(id); try { await fn(); } finally { setOcupado(""); } };
  const ligarSeguras = () => {
    const lista = seguras.map(x => `${x.cfdi.tipo === "I" ? "Factura" : "Carta porte"} ${x.cfdi.folio} · ${x.cliente}${x.monto ? ` · ${fmt$(x.monto)}` : ""}`);
    if (!confirm(`¿Ligar ${seguras.length} documentos a los servicios que ya tienen escrito su folio?\n\n${lista.join("\n")}`)) return;
    hacer("seguras", async () => { for (const x of seguras) if ((await ligarUna(x, true)) === false) { alert("Se detuvo porque una no se pudo guardar. Las anteriores sí quedaron."); return; } });
  };
  const usarMonto = x => hacer(x.id, () => onUpdate(x.viaje.id, { amount: x.monto, amountBase: x.base, amountExtras: x.extras.map(e => ({ ...e, id: genId() })) }));
  const fila = x => {
    const n = x.servicios?.length || 0;
    const datos = {
      ligar: () => [`${x.cfdi.tipo === "I" ? "Factura" : "Carta porte"} ${x.cfdi.folio} · ${x.cliente}`, `${x.servicios.map(resumen).join(" + ")}. ${x.porque}.`,
        <button className="btn btn-a btn-sm" disabled={!!ocupado} onClick={() => hacer(x.id, () => ligarUna(x))}>{ocupado === x.id ? "Ligando…" : "Ligar"}</button>],
      monto: () => [`${x.cliente} · ${x.viaje.origin} → ${x.viaje.destination}`, `${fmtDate(x.fecha)} · ${modeloUnidad(x.viaje, vehicles) || "sin unidad"} · ${x.porque}${x.previo ? ` (${fmtDate(x.previo)})` : ""}`,
        <><button className="btn btn-g btn-sm" onClick={() => setEditando(editando === x.id ? "" : x.id)}>Otro monto</button>
          <button className="btn btn-a btn-sm" disabled={!!ocupado} onClick={() => usarMonto(x)}>{ocupado === x.id ? "Guardando…" : `Usar ${fmt$(x.monto)}`}</button></>],
      facturar: () => [x.cliente, `${n} servicio${n === 1 ? "" : "s"}, el más antiguo del ${fmtDate(x.fecha)} · sin IVA`, <><button className="btn btn-g btn-sm" onClick={verFacturar}>Ver servicios</button><button className="btn btn-a btn-sm" onClick={() => setTimbrando(x)}>Facturar</button></>],
      complemento: () => [x.cliente, `${n} servicio${n === 1 ? "" : "s"} · ${[...new Set(x.servicios.map(t => t.invoiceNumber).filter(Boolean))].map(f => "factura " + f).join(", ") || "sin folio de factura"}`, <button className="btn btn-a btn-sm" onClick={() => setTimbrando(x)}>Revisar</button>],
      vencida: () => [x.cliente, `${n} servicio${n === 1 ? "" : "s"}, el más antiguo de hace ${daysSince(x.fecha)} días`, <button className="btn btn-g btn-sm" onClick={() => irA("clientes")}>Ver cuenta</button>],
    }[x.tipo]();
    return (
      <div key={x.id} data-ir={[x.viaje?.id, x.cfdi?.id, ...(x.servicios || []).map(t => t.id)].filter(Boolean).join(" ")} className="pa-fila">
        <div style={{ minWidth: 0 }}><div className="pa-quien">{datos[0]}</div><div className="pa-det">{datos[1]}</div></div>
        <div className="pa-monto">{x.monto > 0 && x.tipo !== "monto" ? fmt$(x.monto) : ""}</div>
        <div className="pa-bot">{datos[2]}</div>
        {editando === x.id && x.viaje && <div className="pa-ed"><TripAmountEditor t={x.viaje} vehicles={vehicles} onUpdate={onUpdate} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} onDone={() => setEditando("")} /></div>}
      </div>
    );
  };
  const token = () => auth.currentUser?.getIdToken() ?? Promise.resolve("");
  const ventana = timbrando && (timbrando.tipo === "facturar"
    ? <TimbrarFactura tarea={timbrando} {...{ token, cartasPorte, onUpdate, irA }} cerrar={() => setTimbrando(null)}
        ligar={(r, servicios) => ligarFacturaAViajes(r, servicios, { trips, onUpdate, onUpdateCP, quien })} />
    : <TimbrarComplemento tarea={timbrando} token={token} hoy={today()} onUpdate={onUpdate} cerrar={() => setTimbrando(null)} />);
  if (!tareas.length) return <>{ventana}<div className="card"><div className="txt2" style={{ textAlign: "center", padding: 20 }}>No hay nada por aprobar.</div></div></>;
  return (
    <>{ventana}
    <div className="pa-lista">
      {GRUPOS_APROBAR.map(([tipo, titulo, ayuda]) => {
        const l = tareas.filter(t => t.tipo === tipo);
        if (!l.length) return null;
        const ver = todas[tipo] || (foco && l.some(x => [x.viaje?.id, x.cfdi?.id, ...(x.servicios || []).map(t => t.id)].includes(foco))) ? l : l.slice(0, 6);
        return (
          <Fragment key={tipo}>
            <div className="pa-grupo">
              <div><h3>{titulo} ({l.length})</h3><p>{ayuda}</p></div>
              {tipo === "ligar" && seguras.length > 1 && <button className="btn btn-g btn-sm" disabled={!!ocupado} onClick={ligarSeguras}>{ocupado === "seguras" ? "Ligando…" : `Ligar las ${seguras.length} que ya traen folio`}</button>}
            </div>
            {ver.map(fila)}
            {l.length > ver.length && <div className="pa-fila"><button className="btn btn-g btn-sm" style={{ justifySelf: "start" }} onClick={() => setTodas(p => ({ ...p, [tipo]: true }))}>Ver {l.length - ver.length} más</button></div>}
          </Fragment>
        );
      })}
    </div></>
  );
}

// «Seguimiento» (22-dic-2026): un renglón por viaje, de la carta porte al pago. Las reglas están en seguimiento.js.
// Al tocar el renglón se abre su detalle: documentos, candidatos para ligar y los editores de siempre.
function Seguimiento({ trips, cartasPorte, tarifario, vehicles, drivers, razones, clients, quien, onUpdate, onUpdateCP, onUpsertTarifa, irA, verSueltas }) {
  const [filtro, setFiltro] = useState("");
  const [mes, setMes] = useState("");
  const [q, setQ] = useState("");
  const [cuantos, setCuantos] = useState(40);
  const [abierto, setAbierto] = useState(null);       // { id, que: ""|"datos"|"monto"|"cobro" }
  const [ocupado, setOcupado] = useState("");
  const [timbrando, setTimbrando] = useState(null);
  const { filas, sueltas } = useMemo(() => {
    const h = { normTxt, daysSince, modeloUnidad, mismaRuta, tarifasDe, totalTarifa, folioCP, foliosDe, esSinFactura, totalTrip, puntajeCfdi, viajesDeCfdi, amparo: amparoFactura, facturaIncompleta, serviciosParaFactura };
    const aprobar = porAprobar({ trips, cartasPorte, tarifario, vehicles, desde: INICIO_OPERACIONES }, h);
    return { filas: seguimiento({ trips, cartasPorte, aprobar, desde: INICIO_OPERACIONES }, h), sueltas: sinViaje(cartasPorte, INICIO_OPERACIONES, h).length };
  }, [trips, cartasPorte, tarifario, vehicles]);
  const meses = [...new Set(filas.map(x => x.t.date.slice(0, 7)))];
  const nombreMes = m => new Date(m + "-15T12:00:00").toLocaleDateString("es-MX", { month: "long", year: "numeric" });
  const qq = normTxt(q);
  const base = filas.filter(({ t, carta, factura }) => (!mes || t.date.startsWith(mes))
    && (!qq || normTxt([t.client, t.origin, t.destination, t.driverName, ...carta.folios, ...factura.folios].join(" ")).includes(qq)));
  const vistas = base.filter(FILTROS.find(f => f[0] === filtro)[2]);
  const cambiar = fn => v => { fn(v); setCuantos(40); setAbierto(null); };
  const abrir = (id, que = "") => setAbierto(a => (a?.id === id && a.que === que ? null : { id, que }));
  const hacer = async (id, fn) => { setOcupado(id); try { await fn(); } finally { setOcupado(""); } };
  const nota = x => `${fmtDate(x.date)} · ${x.client || "sin cliente"} · ${x.origin || "?"} → ${x.destination || "?"}`;
  const ctx = { trips, onUpdate, onUpdateCP, quien };
  const ligarTarea = x => {
    const doc = `${x.cfdi.tipo === "I" ? "la factura" : "la carta porte"} ${x.cfdi.folio}`;
    if ((!x.seguro || x.servicios.length > 1) && !confirm(`¿Ligar ${doc} (${x.cfdi.receptor || "?"}${x.monto ? `, ${fmt$(x.monto)} sin IVA` : ""}) a:\n\n${x.servicios.map(nota).join("\n")}\n\n${x.porque}.`)) return;
    return x.cfdi.tipo === "I" ? ligarFacturaAViajes(x.cfdi, x.servicios, ctx) : ligarCfdiAViaje(x.cfdi, x.servicios[0], ctx);
  };
  const soltarCarta = (r, t) => {
    if (!confirm(`¿Quitarle la carta porte ${r.folio} a este viaje?\n\n${nota(t)}\n\nQueda sin viaje, para poder ligarla al correcto.`)) return;
    hacer(t.id, async () => {
      const quedan = viajesDeCfdi(r).filter(id => id !== t.id);
      if ((await onUpdateCP(r.id, { tc_trip_id: quedan[0] || "", tc_trip_ids: quedan, ligadoPor: `${quien || "App"} (app) ${today()}` })) === false) return;
      await onUpdate(t.id, { docNum: foliosDe(t.docNum).filter(f => f !== folioCP(r.folio)).join(", ") });
    });
  };
  const quitarEscrita = (folio, t) => confirm(`¿Quitarle la carta porte ${folio} a este viaje?\n\n${nota(t)}`) && hacer(t.id, () => onUpdate(t.id, { docNum: foliosDe(t.docNum).filter(f => f !== folio).join(", ") }));
  const ligarCandidato = (r, t, por) => confirm(`¿Ligar ${r.tipo === "I" ? "la factura" : "la carta porte"} ${r.folio} (${r.receptor || "?"}) a este viaje?\n\n${nota(t)}\n\nCoincide: ${por.join(", ")}.`) && hacer(t.id, () => ligarCfdiAViaje(r, t, ctx));
  const noLlevo = t => confirm(`¿Marcar que este viaje no llevó carta porte?\n\n${nota(t)}`) && hacer(t.id, () => onUpdate(t.id, { sinCartaPorte: true, cpPendiente: false }));
  const CARTA = { ligada: ["ok", ""], en_factura: ["ok", "va en la factura"], escrita: ["ojo", "escrita, sin ligar"], no_lleva: ["", "No lleva"], falta: ["mal", "Falta"] };
  const FACT = { ligada: ["ok", ""], escrita: ["ojo", "escrita, sin ligar"], efectivo: ["", "Sin factura"], falta: ["mal", "Falta"] };
  const celda = (titulo, [clase, txt], folios, extra) => (
    <div className={"sg-celda " + clase}><i>{titulo}</i>{folios?.length ? <>{folios.join(", ")}{txt && <small>{txt}</small>}</> : txt}{extra && <small>{extra}</small>}</div>
  );
  const accion = ({ t, sigue, pago }) => {
    const b = (l, fn, clase = "btn-a") => <button className={`btn ${clase} btn-sm`} disabled={!!ocupado} onClick={fn}>{ocupado === t.id ? "Guardando…" : l}</button>;
    if (sigue.que === "ligar") return b(`Ligar ${sigue.tarea.cfdi.tipo === "I" ? "factura" : "carta porte"} ${sigue.tarea.cfdi.folio}`, () => hacer(t.id, () => ligarTarea(sigue.tarea)));
    if (sigue.que === "datos") return b(sigue.l, () => abrir(t.id, "datos"));
    if (sigue.que === "carta") return b("Buscar carta porte", () => abrir(t.id));
    if (sigue.que === "buscar") return b("Buscar factura", () => abrir(t.id));
    if (sigue.que === "monto") return sigue.tarea
      ? b(`Usar ${fmt$(sigue.tarea.monto)}`, () => confirm(`¿Ponerle ${fmt$(sigue.tarea.monto)} sin IVA a este viaje?\n\n${nota(t)}\n\n${sigue.tarea.porque}.`) && hacer(t.id, () => onUpdate(t.id, { amount: sigue.tarea.monto, amountBase: sigue.tarea.base, amountExtras: sigue.tarea.extras.map(e => ({ ...e, id: genId() })) })))
      : b("Poner monto", () => abrir(t.id, "monto"));
    if (sigue.que === "facturar") return b("Facturar", () => setTimbrando({ tipo: "facturar", cliente: t.client, servicios: [t, ...(sigue.tarea?.servicios || []).filter(x => x.id !== t.id)] }));
    if (sigue.que === "complemento") return b("Revisar complemento", () => setTimbrando({ tipo: "complemento", cliente: t.client, servicios: [t] }));
    if (sigue.que === "cobrar") return b(pago.estado === "por_cobrar" ? "Registrar pago" : "Revisar cobro", () => abrir(t.id, "cobro"), "btn-g");
    return <span className={sigue.que === "listo" ? "sg-ok" : "txt2"}>{sigue.que === "listo" ? "Completo" : (ESTADO_VIAJE[t.tripStatus]?.[1] || "").replace(/^\S+ /, "") || "Sin terminar"}</span>;
  };
  const detalle = x => {
    const { t, carta, factura, avisos } = x, que = abierto.que;
    const cands = cfdisParaServicio(t, cartasPorte, vehicles, trips).filter(c => (c.r.tipo === "I" ? factura.estado !== "ligada" && factura.estado !== "efectivo" : !carta.regs.length && carta.estado !== "en_factura"));
    const docs = [...(carta.folios.length ? [["Carta porte", "cartaporte"]] : []), ...(factura.folios.length ? [["Factura", "invoice"]] : []), ...(t.metodoPago === "PPD" ? [["Complemento", "complemento"]] : []), ["Entrega", "delivery"]];
    return (
      <div className="sg-det">
        <div className="sg-bots">
          {[["datos", "Datos y carta porte"], ["monto", "Monto"], ["cobro", "Factura y cobro"]].map(([k, l]) => <button key={k} className={`btn btn-sm ${que === k ? "btn-a" : "btn-g"}`} aria-pressed={que === k} onClick={() => abrir(t.id, k)}>{l}</button>)}
          {carta.estado === "falta" && <button className="btn btn-g btn-sm" disabled={!!ocupado} onClick={() => noLlevo(t)}>No llevó carta porte</button>}
        </div>
        {que === "datos" && <TripBaseEditor t={t} trips={trips} drivers={drivers} vehicles={vehicles} razones={razones} clients={clients} onUpdate={onUpdate} onDone={() => setAbierto({ id: t.id, que: "" })} />}
        {que === "monto" && <TripAmountEditor t={t} vehicles={vehicles} onUpdate={onUpdate} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} onDone={() => setAbierto({ id: t.id, que: "" })} />}
        {que === "cobro" && <BillingPanel trip={t} onUpdate={onUpdate} />}
        {!que && <>
          <p>{[t.driverName, modeloUnidad(t, vehicles), (razones.find(r => r.id === t.razonSocialId) || {}).short, Number(t.amount) > 0 ? `${fmt$(t.amount)} sin IVA` : "sin monto", t.paidDate && t.billingStatus === "pagado" ? `pagado el ${fmtDate(t.paidDate)}` : ""].filter(Boolean).join(" · ")}</p>
          {avisos.map((a, i) => <p key={i} className="sg-aviso">La carta porte {a.folio} también está en otro viaje: {nota(a.otro)}. Solo uno es el correcto.{carta.regs.some(r => folioCP(r.folio) === a.folio) ? "" : <button className="btn btn-g btn-sm" disabled={!!ocupado} onClick={() => quitarEscrita(a.folio, t)}>Quitarla de este viaje</button>}</p>)}
          {carta.regs.map(r => <div key={r.id} className="sg-doc"><span>Carta porte {r.folio}{r.receptor ? ` · ${r.receptor}` : ""}{r.fecha ? ` · ${fmtDate(String(r.fecha).slice(0, 10))}` : ""}</span><button className="btn btn-g btn-sm" disabled={!!ocupado} onClick={() => soltarCarta(r, t)}>No es de este viaje</button></div>)}
          {factura.regs.map(r => <div key={r.id} className="sg-doc"><span>Factura {r.folio} · {r.receptor || "?"} · {fmt$(r.subtotal)} sin IVA{r.fecha ? ` · ${fmtDate(String(r.fecha).slice(0, 10))}` : ""}{viajesDeCfdi(r).length > 1 ? ` · ampara ${viajesDeCfdi(r).length} viajes` : ""}</span></div>)}
          {cands.length > 0 && <h4>Pueden ser de este viaje</h4>}
          {cands.map(({ r, por }) => <div key={r.id} className="sg-doc"><span>{r.tipo === "I" ? "Factura" : "Carta porte"} {r.folio} · {r.receptor || "?"}{r.tipo === "I" ? ` · ${fmt$(r.subtotal)} sin IVA` : r.destino ? ` · a ${r.destino}` : ""} · {fmtDate(String(r.fecha_servicio || r.fecha || "").slice(0, 10))}<small>Coincide: {por.join(", ")}</small></span>
            <button className="btn btn-a btn-sm" disabled={!!ocupado} onClick={() => ligarCandidato(r, t, por)}>Ligar</button></div>)}
          {!cands.length && (carta.estado === "falta" || factura.estado === "falta") && <p className="txt2">No encontré documentos sueltos que coincidan con este viaje.</p>}
          <div className="sg-archivos">{docs.map(([l, k]) => <div key={k}><small>{l}</small><PhotoBtn label="Subir" photoKey={[t.id, k]} compact onLoad={k === "complemento" ? () => onUpdate(t.id, { complementoSubido: true }) : undefined} /></div>)}</div>
        </>}
      </div>
    );
  };
  const token = () => auth.currentUser?.getIdToken() ?? Promise.resolve("");
  return (
    <div className="ap">
      {timbrando && (timbrando.tipo === "facturar"
        ? <TimbrarFactura tarea={timbrando} {...{ token, cartasPorte, onUpdate, irA }} cerrar={() => setTimbrando(null)} ligar={(r, s) => ligarFacturaAViajes(r, s, ctx)} />
        : <TimbrarComplemento tarea={timbrando} token={token} hoy={today()} onUpdate={onUpdate} cerrar={() => setTimbrando(null)} />)}
      <div className="stitle">Seguimiento</div>
      <div className="sg-buscar">
        <input type="search" aria-label="Buscar viaje" placeholder="Buscar cliente, folio, lugar o chofer" value={q} onChange={e => cambiar(setQ)(e.target.value)} />
        <select aria-label="Mes" value={mes} onChange={e => cambiar(setMes)(e.target.value)}><option value="">Desde octubre</option>{meses.map(m => <option key={m} value={m}>{nombreMes(m)}</option>)}</select>
      </div>
      <div className="pill-tabs">
        {FILTROS.map(([k, l, f]) => <button key={k} type="button" className={`pill-tab ${filtro === k ? "act" : ""}`} aria-pressed={filtro === k} onClick={() => cambiar(setFiltro)(k)}>{l} {base.filter(f).length}</button>)}
      </div>
      {sueltas > 0 && <div className="sg-sueltas"><span>Hay {sueltas} cartas porte y facturas que no son de ningún viaje.</span><button className="btn btn-g btn-sm" onClick={verSueltas}>Buscarles viaje</button></div>}
      <div className="sg">
        <div className="sg-fila sg-cab"><span>Viaje</span><span>Carta porte</span><span>Factura</span><span>Pago</span><span>Qué sigue</span></div>
        {vistas.slice(0, cuantos).map(x => { const { t, pago, avisos } = x, si = abierto?.id === t.id; return (
          <div key={t.id} className={si ? "sg-abierta" : ""}>
            <div className="sg-fila">
              <button type="button" className="sg-viaje" aria-expanded={si} onClick={() => setAbierto(si ? null : { id: t.id, que: "" })}><b>{t.client || "Sin cliente"}</b><small>{fmtDate(t.date)} · {t.origin || "?"} → {t.destination || "?"}</small></button>
              {celda("Carta porte", CARTA[x.carta.estado], x.carta.folios, avisos.length ? "repetida en otro viaje" : "")}
              {celda("Factura", FACT[x.factura.estado], x.factura.folios, pago.total ? fmt$(pago.total) : "")}
              {celda("Pago", pago.estado === "pagado" ? ["ok", "Pagado"] : pago.estado === "por_cobrar" ? [pago.dias > 30 ? "mal" : "ojo", "Por cobrar"] : ["", "—"], null, pago.estado === "por_cobrar" ? `hace ${pago.dias} días` : x.falta.includes("complemento") ? "falta complemento" : "")}
              <div className="sg-accion">{accion(x)}</div>
            </div>
            {si && detalle(x)}
          </div>); })}
        {!vistas.length && <div className="txt2" style={{ textAlign: "center", padding: 24 }}>Ningún viaje con esos filtros.</div>}
        {vistas.length > cuantos && <div className="sg-mas"><button className="btn btn-g btn-sm" onClick={() => setCuantos(n => n + 40)}>Ver {Math.min(40, vistas.length - cuantos)} más de {vistas.length - cuantos}</button></div>}
      </div>
    </div>
  );
}

function MiDia({ trips, outsourced, drivers, vehicles, razones, clients, tarifario, cartasPorte, gpsSin, gpsResp, quien,
  onUpdate, onUpsertTarifa, onUpdateCP, onUpdateOut, irA, vistaInicial, foco = "" }) {
  const primero = l => (foco ? [...l].sort((a, b) => (b.id === foco) - (a.id === foco)) : l); // el del aviso va arriba, aunque la lista sea larga
  const [abierto, setAbierto] = useState(null);       // {id, que: "datos"|"monto"|"cobro"}
  const [ligando, setLigando] = useState(null);       // id de la carta porte con el selector abierto
  const [eleccion, setEleccion] = useState("");
  const [vista, setVista] = useState(vistaInicial || "aprobar");
  const [cuantasSueltas, setCuantasSueltas] = useState(30);
  const [gpsAbierto, setGpsAbierto] = useState(null); // recorrido con el mapa abierto
  const recientes = trips.filter(t => String(t.date || "") >= INICIO_OPERACIONES);

  // 1) Servicios que les falta captura (lo que suben los choferes)
  const aMedias = recientes.filter(t => faltaCaptura(t).length && !["en_ruta", "en_curso"].includes(t.tripStatus))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const enRuta = recientes.filter(t => ["en_ruta", "en_curso"].includes(t.tripStatus));
  // 2) Facturar y cobrar
  const porFacturar = recientes.filter(t => Number(t.amount) > 0 && (t.billingStatus || "sin_facturar") === "sin_facturar" && !esSinFactura(t));
  const complemento = trips.filter(t => t.billingStatus === "facturado" && t.metodoPago === "PPD");
  const porCobrarPUE = trips.filter(t => t.billingStatus === "facturado" && t.metodoPago !== "PPD");
  const efectivo = recientes.filter(t => esSinFactura(t) && t.billingStatus !== "pagado" && Number(t.amount) > 0);
  // 3) Cartas porte / facturas que llegaron de Facturama sin servicio
  const sueltas = (cartasPorte || []).filter(r => ((!r.tc_trip_id && !r.tc_out_id) || facturaIncompleta(r, trips))
    && String(r.fecha_servicio || r.fecha || "") >= INICIO_OPERACIONES)
    .sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));
  // 4) Unidades que se movieron sin servicio (el bot ya le preguntó al chofer)
  const contestadas = new Set((gpsResp || []).map(r => r.clave));
  // Un renglón por recorrido (antes salía repetido, uno por cada chofer que checó cerca)
  const sinServicio = [...new Map(Object.values(gpsSin?.dias || {}).flatMap(items => items || []).map(r => [r.clave, r])).values()]
    .filter(r => !contestadas.has(r.clave)).sort((a, b) => String(b.fecha + b.inicio).localeCompare(String(a.fecha + a.inicio)));
  // 5) Cobranza por cliente (lo facturado o en efectivo que no se ha cobrado)
  const porCliente = {};
  trips.filter(t => ["facturado", "sin_factura"].includes(t.billingStatus) && Number(t.amount) > 0).forEach(t => {
    const k = normTxt(t.client);
    const x = porCliente[k] || (porCliente[k] = { cliente: limpiaNombre(t.client) || "(sin cliente)", total: 0, vencido: 0, n: 0 });
    x.total += totalTrip(t); x.n += 1;
    if ((daysSince(t.date) || 0) > 30) x.vencido += totalTrip(t);
  });
  const cobranza = Object.values(porCliente).sort((a, b) => b.total - a.total);

  const ligar = async (r, t) => {
    if (await ligarCfdiAViaje(r, t, { trips, onUpdate, onUpdateCP, quien })) { setLigando(null); setEleccion(""); }
  };
  // Factura que ampara varios servicios: palomitas por factura (r.id -> ids).
  const [marcados, setMarcados] = useState({});
  const ligarVarios = async (r, ids) => {
    const ts = ids.map(id => trips.find(x => x.id === id)).filter(Boolean);
    if (!ts.length) return;
    const suma = ts.reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const am = amparoFactura(r, trips);
    if (!confirm(`¿Ligar la factura ${r.folio} (${fmt$(am.sub)} sin IVA) a ${ts.length} servicio(s)?\n\n${ts.map(resumen).join("\n")}\n\nSuman ${fmt$(suma)}${am.ids.length ? ` + ${fmt$(am.suma)} que ya amparaba` : ""}.`)) return;
    if (await ligarFacturaAViajes(r, ts, { trips, onUpdate, onUpdateCP, quien })) setMarcados(p => ({ ...p, [r.id]: undefined }));
  };
  const ligarTercerizado = async (r, o) => {
    const ok1 = await onUpdateCP(r.id, { tc_out_id: o.id, ligadoPor: `${quien || "Operaciones"} (app) ${today()}` });
    if (ok1 === false) return;
    if (r.tipo !== "I" && r.folio) await onUpdateOut(o.id, { cartaPorteFolio: String(r.folio) });
    setLigando(null); setEleccion("");
  };
  // El nombre conocido (AIFA, AICM...); si no, a quién va y colonia, municipio y
  // estado (los pone el bot con el catálogo del SAT). El CP solo si no hay más.
  const lugar = (r, lado) => {
    const zona = [r[lado + "_nombre"], r[lado + "_zona"]].filter(Boolean).join(" · ");
    if (r[lado]) return r.origen === r.destino && zona ? `${r[lado]} (${zona})` : r[lado];
    return zona || (r[lado + "_cp"] ? `CP ${r[lado + "_cp"]}` : "?");
  };
  const telChofer = r => String(r.tel || (drivers.find(d => d.id === r.driverId) || {}).phone || "").replace(/\D/g, "").slice(-10);
  const resumen = t => `${fmtDate(t.date)} · ${t.client || "(sin cliente)"} · ${t.origin || "?"} → ${t.destination || "?"}${t.driverName ? ` · ${String(t.driverName).split(" ")[0]}` : ""}`;

  const aprobar = useMemo(() => porAprobar({ trips, cartasPorte, tarifario, vehicles, desde: INICIO_OPERACIONES },
    { normTxt, daysSince, modeloUnidad, mismaRuta, tarifasDe, totalTarifa, folioCP, foliosDe, esSinFactura, totalTrip, puntajeCfdi, viajesDeCfdi, amparo: amparoFactura, facturaIncompleta, serviciosParaFactura }),
  [trips, cartasPorte, tarifario, vehicles]);
  const vencido = cobranza.reduce((s, x) => s + x.vencido, 0);

  const tarjeta = ({ titulo, n, color, children, clave }) => vista === clave && (
    <div className="card mb12">
      <div className="flex aic jb mb8"><div style={{ fontWeight: 700 }}>{titulo}</div><span className="badge" style={{ background: color, color: "#fff" }}>{n}</span></div>
      {n === 0 ? <div className="tsm txt2">Nada pendiente ✅</div> : children}
    </div>
  );
  const filtro = (clave, l, n) => (
    <button key={clave} type="button" className={`pill-tab ${vista === clave ? "act" : ""}`} aria-pressed={vista === clave} onClick={() => setVista(clave)}>{l} {n}</button>
  );

  return (
    <div className="ap">
      <div className="stitle">Hoy</div>
      <div className="pa-nums">
        <div><span>Por aprobar</span><b>{aprobar.length}</b></div>
        <div><span>Por facturar, sin IVA</span><b>{fmt$(porFacturar.reduce((s, t) => s + (Number(t.amount) || 0), 0))}</b></div>
        <div><span>Por cobrar</span><b>{fmt$(cobranza.reduce((s, x) => s + x.total, 0))}</b></div>
        <div><span>Vencido, más de 30 días</span><b className={vencido > 0 ? "r" : ""}>{fmt$(vencido)}</b></div>
      </div>
      <div className="pill-tabs">
        {filtro("aprobar", "Por aprobar", aprobar.length)}
        {filtro("captura", "Les falta algo", aMedias.length)}
        {filtro("cfdi", "Facturas y cartas porte sin ligar", sueltas.length)}
        {filtro("gps", "Se movieron sin servicio", sinServicio.length)}
        {filtro("facturar", "Por facturar", porFacturar.length)}
        {filtro("cobrar", "Por cobrar", complemento.length + porCobrarPUE.length + efectivo.length)}
      </div>

      {vista === "aprobar" && <BandejaAprobar tareas={aprobar} {...{ trips, vehicles, tarifario, quien, onUpdate, onUpdateCP, onUpsertTarifa, irA, resumen, cartasPorte, foco }} verFacturar={() => setVista("facturar")} />}

      {tarjeta({ titulo: "Servicios que subieron los choferes y les falta algo", n: aMedias.length, color: "var(--amber)", clave: "captura", children: (<>
        {enRuta.length > 0 && <div className="tsm txt2 mb8">En ruta ahorita: {enRuta.map(t => `${String(t.driverName || "").split(" ")[0]} (${t.client || "?"})`).join(", ")}</div>}
        <div className="fcol gap8">
          {primero(aMedias).slice(0, 40).map(t => (
            <div key={t.id} data-ir={t.id} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
              <div className="flex aic jb wrap gap8">
                <div><div style={{ fontWeight: 700 }}>{resumen(t)}</div>
                  <div className="flex gap4 wrap mt4">{faltaCaptura(t).map(x => <span key={x} className="badge ba">falta {x}</span>)}</div></div>
                <div className="flex gap4 wrap">
                  <button className="btn btn-g btn-sm" onClick={() => setAbierto(abierto?.id === t.id && abierto.que === "datos" ? null : { id: t.id, que: "datos" })}>✏️ Datos y carta porte</button>
                  <button className="btn btn-g btn-sm" onClick={() => setAbierto(abierto?.id === t.id && abierto.que === "monto" ? null : { id: t.id, que: "monto" })}>💲 Monto</button>
                  {faltaCaptura(t).includes("carta porte") && (
                    <button className="btn btn-g btn-sm" title="Marca que este servicio se hizo sin carta porte"
                      onClick={() => confirm(`¿Marcar que ${resumen(t)} NO llevó carta porte?`) && onUpdate(t.id, { sinCartaPorte: true, cpPendiente: false })}>🚫 No llevó CP</button>
                  )}
                </div>
              </div>
              {abierto?.id === t.id && abierto.que === "datos" && <TripBaseEditor t={t} trips={trips} drivers={drivers} vehicles={vehicles} razones={razones} clients={clients} onUpdate={onUpdate} onDone={() => setAbierto(null)} />}
              {abierto?.id === t.id && abierto.que === "monto" && <TripAmountEditor t={t} vehicles={vehicles} onUpdate={onUpdate} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} onDone={() => setAbierto(null)} />}
            </div>
          ))}
        </div>
      </>) })}

      {tarjeta({ titulo: "Cartas porte y facturas de Facturama sin ligar a un servicio", n: sueltas.length, color: "var(--blue, #2563eb)", clave: "cfdi", children: (<>
        <div className="fcol gap8">
          {primero(sueltas).slice(0, cuantasSueltas).map(r => {
            const esFact = r.tipo === "I";
            const am = esFact ? amparoFactura(r, trips) : null;
            const pf = esFact ? serviciosParaFactura(r, trips) : null;
            const sel = esFact ? (marcados[r.id] || pf.exacta) : [];
            const sumaSel = esFact ? sel.reduce((s, id) => s + (Number((trips.find(x => x.id === id) || {}).amount) || 0), 0) : 0;
            const meta = esFact ? (am.ids.length ? am.falta : am.sub) : 0;
            const togg = id => setMarcados(p => { const cur = p[r.id] || pf.exacta; return { ...p, [r.id]: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] }; });
            const cands = esFact && pf.lista.length ? [] : recientes.filter(t => r.tipo === "I" || !t.sinCartaPorte).map(t => ({ t, ...puntajeCfdi(r, t, vehicles) })).filter(x => x.s >= 3).sort((a, b) => b.s - a.s).slice(0, 4);
            return (
              <div key={r.id} data-ir={r.id} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
                <div style={{ fontWeight: 700 }}>{esFact ? "🧾 Factura" : "📄 Carta porte"} {r.folio} · {r.receptor || "?"}{Number(r.subtotal) > 1 ? ` · ${fmt$(r.subtotal)} sin IVA` : ""}</div>
                {esFact && am.ids.length > 0 && (
                  <div className="tsm" style={{ color: "var(--amber)" }}>Ya ampara {am.ids.length} servicio(s): {am.ligados.map(x => `${fmtDate(x.date)} ${fmt$(Number(x.amount) || 0)}`).join(" + ")} = {fmt$(am.suma)} · faltan {fmt$(am.falta)}</div>
                )}
                <div className="tsm txt2">
                  {r.fecha_servicio ? `Servicio ${fmtDate(r.fecha_servicio)}${r.hora_salida ? " " + r.hora_salida : ""} · ` : `Emitida ${fmtDate(r.fecha)} · `}
                  {(r.origen || r.origen_cp) ? `${lugar(r, "origen")} → ${lugar(r, "destino")} · ` : ""}
                  {r.vehiculo || r.placa ? `🚚 ${r.vehiculo || r.placa} · ` : ""}{r.operador ? `👤 ${r.operador}` : ""}
                </div>
                {esFact && pf.lista.length > 0 && (
                  <div className="mt4" style={{ background: "var(--bg3)", borderRadius: 8, padding: 8 }}>
                    <div className="tsm txt2 mb4">Palomea los servicios que ampara esta factura{pf.exacta.length > 1 ? " (ya marqué los que suman exacto)" : pf.exacta.length === 1 ? " (ya marqué el que tiene el mismo monto)" : ""}:</div>
                    <div className="fcol gap4">
                      {pf.lista.map(t => (
                        <label key={t.id} className="flex aic gap8 tsm" style={{ cursor: "pointer" }}>
                          <input type="checkbox" checked={sel.includes(t.id)} onChange={() => togg(t.id)} />
                          <span>{resumen(t)} · <b>{Number(t.amount) > 0 ? fmt$(t.amount) : "sin monto"}</b></span>
                        </label>
                      ))}
                    </div>
                    <div className="flex aic jb wrap gap8 mt8">
                      <span className="tsm" style={{ fontWeight: 700, color: !sel.length ? "var(--txt2)" : Math.abs(sumaSel - meta) <= 1 ? "var(--green)" : "var(--amber)" }}>
                        {sel.length ? `${sel.length} servicio(s): ${fmt$(sumaSel)} de ${fmt$(meta)}${Math.abs(sumaSel - meta) <= 1 ? " ✓ cuadra" : sumaSel < meta ? ` · faltan ${fmt$(meta - sumaSel)}` : ` · se pasan ${fmt$(sumaSel - meta)}`}` : "Ningún servicio marcado"}
                      </span>
                      <button className="btn btn-a btn-sm" disabled={!sel.length} onClick={() => ligarVarios(r, sel)}>🔗 Ligar a {sel.length || ""} servicio{sel.length === 1 ? "" : "s"}</button>
                    </div>
                  </div>
                )}
                <div className="flex gap4 wrap mt4">
                  {cands.map(({ t, por }) => (
                    <button key={t.id} className="btn btn-gr btn-sm" style={{ whiteSpace: "normal", textAlign: "left", maxWidth: "100%" }} title={"Cuadra por: " + por.join(", ")} onClick={() => ligar(r, t)}>
                      🔗 {resumen(t)} <span className="tsm">({por.join(", ")})</span>
                    </button>
                  ))}
                  <button className="btn btn-g btn-sm" onClick={() => { setLigando(ligando === r.id ? null : r.id); setEleccion(""); }}>Otro servicio…</button>
                </div>
                {ligando === r.id && (
                  <div className="flex gap4 wrap mt8 aic">
                    <select value={eleccion} onChange={e => setEleccion(e.target.value)} style={{ maxWidth: "100%", width: 520 }}>
                      <option value="">Elige el servicio o tercerizado…</option>
                      <optgroup label="Servicios propios">
                        {[...recientes].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 80).map(t => <option key={t.id} value={"t:" + t.id}>{resumen(t)}</option>)}
                      </optgroup>
                      <optgroup label="Tercerizados">
                        {(outsourced || []).filter(o => String(o.date || "") >= INICIO_OPERACIONES).slice(-40).reverse().map(o => <option key={o.id} value={"o:" + o.id}>{fmtDate(o.date)} · {o.client} · {o.origin} → {o.destination} · {o.provider}</option>)}
                      </optgroup>
                    </select>
                    <button className="btn btn-a btn-sm" disabled={!eleccion} onClick={() => {
                      const [k, id] = eleccion.split(":");
                      if (k === "t") { const t = trips.find(x => x.id === id); if (t) ligar(r, t); }
                      else { const o = outsourced.find(x => x.id === id); if (o) ligarTercerizado(r, o); }
                    }}>Ligar</button>
                  </div>
                )}
              </div>
            );
          })}
          {sueltas.length > cuantasSueltas && <button className="btn btn-g btn-sm" onClick={() => setCuantasSueltas(n => n + 30)}>Ver más ({sueltas.length - cuantasSueltas})</button>}
        </div>
      </>) })}

      {tarjeta({ titulo: "Unidades que se movieron sin servicio capturado", n: sinServicio.length, color: "var(--red)", clave: "gps", children: (<>
        <div className="tsm txt2 mb8">El bot ya le preguntó al chofer por WhatsApp; si no ha contestado, márcale. Con "Ver recorrido" ves horas, paradas y el mapa.</div>
        <div className="fcol gap8">
          {sinServicio.slice(0, 30).map(r => {
            const choferes = r.choferes || [{ nombre: r.chofer, driverId: r.driverId, tel: r.tel }];
            const corto = n => String(n || "?").split(" ").slice(0, 2).join(" ");
            const ver = gpsAbierto === r.clave;
            return (
              <div key={r.clave} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
                <div className="flex aic jb wrap gap8">
                  <div>
                    <div style={{ fontWeight: 700 }}>🚚 {r.unidad}</div>
                    <div className="tsm txt2">{fmtDate(r.fecha)} · {r.inicio} a {r.fin || "?"} · {r.km} km{r.lugares ? ` · 📍 ${r.lugares}` : ""}</div>
                  </div>
                  <button className="btn btn-g btn-sm" onClick={() => setGpsAbierto(ver ? null : r.clave)}>{ver ? "▲ Ocultar" : "🗺️ Ver recorrido"}</button>
                </div>
                <div className="fcol gap4 mt4">
                  {choferes.length > 1 && <div className="tsm txt2">El GPS no dice quién manejaba. Pudo ser:</div>}
                  {choferes.map(c => {
                    const tel = telChofer(c);
                    const msg = `Hola ${String(c.nombre || "").split(" ")[0]}, el GPS marcó un recorrido de la ${r.unidad} el ${fmtDate(r.fecha)} de ${r.inicio} a ${r.fin || "?"} (${r.km} km) sin servicio capturado. ¿Qué fue?`;
                    return (
                      <div key={c.driverId || c.nombre} className="flex aic jb wrap gap8">
                        <span className="tsm">👤 <b>{corto(c.nombre)}</b>{c.porque ? <span className="txt2"> · {c.porque}</span> : null}</span>
                        {tel.length === 10 && (
                          <div className="flex gap4">
                            <a className="btn btn-g btn-sm" href={`tel:+52${tel}`}>📞 Llamar</a>
                            <a className="btn btn-gr btn-sm" href={`https://wa.me/52${tel}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer">💬 WhatsApp</a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {ver && <Suspense fallback={<div className="tsm txt2 mt8">Cargando mapa…</div>}><RecorridoGps clave={r.clave} leer={k => ld("tr:gps_ruta:" + k, null)} /></Suspense>}
              </div>
            );
          })}
        </div>
      </>) })}

      {tarjeta({ titulo: "Por facturar (ya tienen monto)", n: porFacturar.length, color: "var(--amber)", clave: "facturar", children: (<>
        <div className="fcol gap8">
          {porFacturar.sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 40).map(t => (
            <div key={t.id} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
              <div className="flex aic jb wrap gap8">
                <div><div style={{ fontWeight: 700 }}>{resumen(t)}</div><div className="tsm txt2">{fmt$(t.amount)} sin IVA · {(razones.find(r => r.id === t.razonSocialId) || {}).short || "sin razón social"}</div></div>
                <button className="btn btn-g btn-sm" onClick={() => setAbierto(abierto?.id === t.id && abierto.que === "cobro" ? null : { id: t.id, que: "cobro" })}>🧾 Factura y cobro</button>
              </div>
              {abierto?.id === t.id && abierto.que === "cobro" && <BillingPanel trip={t} onUpdate={onUpdate} />}
            </div>
          ))}
        </div>
      </>) })}

      {tarjeta({ titulo: "Por cobrar", n: complemento.length + porCobrarPUE.length + efectivo.length, color: "var(--green)", clave: "cobrar", children: (<>
        <div className="tsm mb8">
          {complemento.length} facturas PPD esperan su <b>complemento</b> · {porCobrarPUE.length} PUE esperan el <b>comprobante de pago</b> · {efectivo.length} en <b>efectivo</b> por cobrar.
        </div>
        <div className="flex gap8 wrap mb8">
          <button className="btn btn-g btn-sm" onClick={() => irA("complementos")}>📋 Ir a Complementos</button>
          <button className="btn btn-g btn-sm" onClick={() => irA("clientes")}>🤝 Ver cobranza por cliente</button>
        </div>
        <table style={{ width: "100%", fontSize: 13 }}>
          <thead><tr className="txt2"><th style={{ textAlign: "left" }}>Cliente</th><th>Servicios</th><th style={{ textAlign: "right" }}>Por cobrar</th><th style={{ textAlign: "right" }}>Vencido +30 días</th></tr></thead>
          <tbody>
            {cobranza.slice(0, 12).map(x => (
              <tr key={x.cliente}><td>{x.cliente}</td><td style={{ textAlign: "center" }}>{x.n}</td><td style={{ textAlign: "right" }}>{fmt$(x.total)}</td>
                <td style={{ textAlign: "right", color: x.vencido > 0 ? "var(--red)" : "inherit" }}>{x.vencido > 0 ? fmt$(x.vencido) : "—"}</td></tr>
            ))}
          </tbody>
        </table>
      </>) })}
    </div>
  );
}

// Barra del admin en el celular (17-dic-2026): 4 pestañas de diario abajo + "Más" con todas las demás.
// En la PC no se ve (CSS en @media max-width 760px): allá siguen las pestañas de arriba.
function NavMovil({ tabs, principales, tab, setTab }) {
  const [abierto, setAbierto] = useState(false);
  const barra = principales.map(id => tabs.find(t => t.id === id)).filter(Boolean);
  const enResto = !barra.some(t => t.id === tab);
  const ir = (id) => { setTab(id); setAbierto(false); };
  const grupos = [...new Set(tabs.map(t => t.g).filter(Boolean))];
  return (
    <>
      <nav className="nm-barra" aria-label="Secciones">
        {barra.map(t => (
          <button key={t.id} type="button" className={`nm-tab ${tab === t.id ? "act" : ""}`} onClick={() => ir(t.id)}>
            <span className="nm-ico" aria-hidden><Ico path={IC[t.ic]} size={22} /></span><span className="nm-txt">{t.corto || t.l}</span>
            {t.n > 0 && <span className="nm-num">{t.n}</span>}
          </button>
        ))}
        <button type="button" className={`nm-tab ${abierto || enResto ? "act" : ""}`} onClick={() => setAbierto(v => !v)} aria-expanded={abierto}>
          <span className="nm-ico" aria-hidden><Ico path={IC.mas} size={22} /></span><span className="nm-txt">{enResto && !abierto ? tabs.find(t => t.id === tab)?.l : "Más"}</span>
        </button>
      </nav>
      {abierto && (
        <div className="nm-fondo" onClick={() => setAbierto(false)}>
          <div className="nm-hoja" role="dialog" aria-label="Más secciones" onClick={e => e.stopPropagation()}>
            <div className="nm-asa" aria-hidden />
            {grupos.map(g => {
              const l = tabs.filter(t => t.g === g && !principales.includes(t.id));
              return l.length > 0 && <Fragment key={g}><div className="nm-grupo">{g}</div><div className="nm-rejilla">
                {l.map(t => <button key={t.id} type="button" className={`nm-cuadro ${tab === t.id ? "act" : ""}`} onClick={() => ir(t.id)}><span>{t.l}{t.n > 0 ? ` (${t.n})` : ""}</span></button>)}
              </div></Fragment>;
            })}
          </div>
        </div>
      )}
    </>
  );
}

// Menú fijo de la izquierda en la PC (22-dic-2026). Abre el grupo de la pantalla en la que estás.
const ICONO_GRUPO = { Servicios: "truck", Facturación: "doc", Cobranza: "money", Flota: "wrench", Dirección: "bar" };
function MenuLado({ tabs, tab, setTab, quien }) {
  const grupos = [...new Set(tabs.map(t => t.g).filter(Boolean))];
  const suyo = tabs.find(t => t.id === tab)?.g;
  const [abiertos, setAbiertos] = useState({ Servicios: true, Facturación: true, Cobranza: true });
  useEffect(() => { if (suyo) setAbiertos(p => (p[suyo] ? p : { ...p, [suyo]: true })); }, [suyo]);
  const boton = t => (
    <button key={t.id} type="button" className={tab === t.id ? "act" : ""} aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
      {t.ic && !t.g && <Ico path={IC[t.ic]} size={18} />}{t.l}{t.n > 0 && <b>{t.n}</b>}
    </button>
  );
  return (
    <aside className="adm-lado" aria-label="Menú">
      <div className="adm-marca">TransControl<small>{quien ? `GACS · ${quien}` : "GACS Logistics"}</small></div>
      {tabs.filter(t => !t.g).map(boton)}
      {grupos.map(g => (
        <details key={g} open={!!abiertos[g]}>
          <summary onClick={e => { e.preventDefault(); setAbiertos(p => ({ ...p, [g]: !p[g] })); }}><Ico path={IC[ICONO_GRUPO[g]]} size={18} />{g}</summary>
          {tabs.filter(t => t.g === g).map(boton)}
        </details>
      ))}
    </aside>
  );
}

function AdminApp({ estados, gpsPos, rol = "admin", quien, cartasPorte, clientesFiscales, catalogoFiscal, onAddFiscal, onUpdFiscal, gpsSin, gpsResp, onUpdateCP, checadas, gpsKm, cargasComb, mantenimientos, trips, inspections, vehicles, drivers, expenses, outsourced, razones, clients, providers, schedule, instructions, instant, socios, distributions, tarifario, onAdd, onUpdate, onDelete, onAddIns, onSaveExpenses, onAddOut, onUpdateOut, onDeleteOut, onSaveVehicles, onSaveDrivers, onSaveRazones, onSaveClients, onSaveProviders, onUpdateInstant, onAddStatusRequest, onResolveInspection, onDeleteInspection, onSaveSocios, onAddDistribution, onUpdDistribution, onUpsertTarifa, onUpdTarifa, saveTarifario, onDeleteTarifa, onLogout, verPrueba, nPrueba, onToggleVerPrueba, noJuntar, onJuntarClientes, onNoJuntar }) {
  const esOp = rol === "operaciones";
  const [tab, setTabCrudo] = useState("midia");
  const [vistaHoy, setVistaHoy] = useState("");   // con qué lista abre «Hoy» cuando se llega desde otra pantalla
  const setTab = (id, vista = "") => { setVistaHoy(typeof vista === "string" ? vista : ""); setTabCrudo(id); window.scrollTo(0, 0); };
  // Avisos de la app (Avisos.jsx). Al tocar uno abre su pantalla: ?ir=… si estaba cerrada, mensaje si ya estaba abierta
  const token = () => auth.currentUser?.getIdToken() ?? Promise.resolve("");
  const avisos = useAvisos(token);
  // «servicio:id», «cfdi:id», «pagos:id», «aviso:hora» o solo la pantalla. Abre la lista donde está y lo resalta
  const [foco, setFoco] = useState({ ir: "", n: 0 });
  const [yaNo, setYaNo] = useState("");
  const irAviso = d => { setYaNo(""); setFoco(f => ({ ir: String(d || "avisos"), n: f.n + 1 })); };
  const focoId = foco.ir.split(":")[1] || "";
  useEffect(() => {
    if (!foco.ir) return;
    const [que, id] = foco.ir.split(":");
    if (que === "servicio") {
      const t = trips.find(x => x.id === id);
      setTab("midia", t && !faltaCaptura(t).length ? "aprobar" : "captura");
    } else if (["aprobar", "captura", "cfdi"].includes(que)) setTab("midia", que);
    else setTab("avisos");
    if (!id) return;
    let i = 0;
    const reloj = setInterval(() => {
      const el = document.querySelector(`[data-ir~="${window.CSS.escape(id)}"]`);
      if (el) { clearInterval(reloj); el.scrollIntoView({ block: "center" }); el.classList.add("av-foco"); setTimeout(() => el.classList.remove("av-foco"), 6000); }
      else if (++i > 24) { clearInterval(reloj); setYaNo(que === "aviso" ? "" : "Ese pendiente ya no está en la lista: ya se resolvió o cambió de estado."); }
    }, 250);
    return () => clearInterval(reloj);
  }, [foco]);
  useEffect(() => {
    const d = new URLSearchParams(window.location.search).get("ir");
    if (d) { window.history.replaceState(null, "", window.location.pathname); irAviso(d); }
    const leer = async () => { const x = document.visibilityState === "visible" && await irPendiente(); if (x) irAviso(x); };
    if (d) irPendiente(); else leer();
    const oir = e => { if (e.data?.tipo === "ir") { irPendiente(); irAviso(e.data.ir); } };
    navigator.serviceWorker?.addEventListener("message", oir);
    document.addEventListener("visibilitychange", leer);
    return () => { navigator.serviceWorker?.removeEventListener("message", oir); document.removeEventListener("visibilitychange", leer); };
  }, []);
  const activeIssues = inspections.filter(i => i.issues && !i.resolved).length;
  const mk = nowMon();
  // Pendientes del Cierre del mes: sin monto, por facturar, efectivo o facturado
  // por cobrar, o PPD pagado sin complemento. Ya NO cuenta los pagados completos.
  const pendCount = trips.filter(t => {
    if (!(t.date || "").startsWith(mk)) return false;
    const b = t.billingStatus || "sin_facturar";
    if (!(Number(t.amount) > 0)) return true;
    if (["sin_facturar", "sin_factura", "facturado"].includes(b)) return true;
    return b === "pagado" && t.metodoPago === "PPD" && !t.complementoSubido;
  }).length + outsourced.filter(o => (o.date || "").startsWith(mk) && !o.paid).length;
  const nCompl = trips.filter(t => t.metodoPago === "PPD" && t.billingStatus === "facturado").length;
  // El menú va por grupos (22-dic-2026): el mismo orden a la izquierda en la PC y en «Más» del celular
  const todas = [
    { id: "midia", l: "Hoy", ic: "check" }, { id: "seguimiento", l: "Seguimiento", ic: "list" }, { id: "avisos", l: "Avisos y pagos", n: avisos.datos?.porConfirmar || 0, ic: "bell" },
    { id: "viajes", l: "Viajes", g: "Servicios", ic: "truck" }, { id: "disponib", l: "Disponibilidad", g: "Servicios" }, { id: "tercerizados", l: "Tercerizados", g: "Servicios" }, { id: "tarifario", l: "Tarifario", g: "Servicios" },
    { id: "pendientes", l: "Cierre del mes", corto: "Cierre", n: pendCount, g: "Facturación", ic: "doc" }, { id: "complementos", l: "Complementos", n: nCompl, g: "Facturación" }, { id: "fiscales", l: "Datos fiscales", g: "Facturación" },
    { id: "clientes", l: "Clientes", g: "Cobranza", ic: "user" }, { id: "cuentas-prov", l: "Cuentas de proveedor", g: "Cobranza" }, { id: "repetidos", l: "Clientes repetidos", g: "Cobranza" },
    { id: "flota", l: "Flota", g: "Flota" }, { id: "unidades", l: "Unidades", g: "Flota" }, { id: "conductores", l: "Conductores", g: "Flota" }, { id: "checador", l: "Checador", g: "Flota" },
    { id: "inspecciones", l: "Inspecciones", n: activeIssues, g: "Flota" }, { id: "odometro", l: "Odómetro", g: "Flota" },
    { id: "dashboard", l: "Dashboard", g: "Dirección" }, { id: "panel", l: "Panel", g: "Dirección" }, { id: "financiero", l: "Financiero", g: "Dirección" }, { id: "gastos", l: "Análisis de gastos", g: "Dirección" },
    { id: "forecast", l: "Forecast", g: "Dirección" }, { id: "socios", l: "Socios", g: "Dirección" }, { id: "config", l: "Configuración", g: "Dirección" },
  ];
  // Operaciones: lo del dia a dia, sin Panel/Dashboard (utilidad), Socios,
  // Forecast, Análisis de gastos, Financiero ni Config (razones, catálogos)
  const PESTANAS_OP = ["midia", "seguimiento", "avisos", "viajes", "pendientes", "complementos", "clientes", "fiscales", "repetidos", "tercerizados", "cuentas-prov",
    "tarifario", "checador", "flota", "conductores", "unidades", "inspecciones", "disponib"];
  const tabs = esOp ? todas.filter(t => PESTANAS_OP.includes(t.id)) : todas;

  // Export all data as JSON backup
  const exportBackup = () => {
    const data = { trips, expenses, outsourced, vehicles, drivers, razones, clients, providers, instructions, schedule, socios, distributions, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url;
    a.download = `transcontrol-backup-${today()}.json`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="adm-raiz">
      <MenuLado tabs={tabs} tab={tab} setTab={setTab} quien={quien} />
      <div className="adm-cuerpo">
      <div className="hdr">
        <div className="logo">{tabs.find(t => t.id === tab)?.g || "TransControl"}</div>
        <div className="flex aic gap8">
          <span className="badge ba">{esOp ? "Operaciones" : "Admin"}</span>
          {onToggleVerPrueba && (nPrueba > 0 || verPrueba) && (
            <button className={`btn btn-sm ${verPrueba ? "btn-a" : "btn-g"}`} title="Datos marcados como prueba (choferes de prueba por WhatsApp)" onClick={onToggleVerPrueba}>
              🧪 {verPrueba ? "Ocultar prueba" : `Ver datos de prueba (${nPrueba})`}
            </button>
          )}
          {!esOp && <button className="btn btn-g btn-sm" title="Exportar copia de seguridad" onClick={exportBackup}>Respaldo</button>}
          <button className="btn btn-g btn-sm" onClick={async () => { await avisos.alSalir(); onLogout(); }}><Ico path={IC.logout} size={14} /> Salir</button>
        </div>
      </div>
      <NavMovil tabs={tabs} principales={["midia", "seguimiento", "viajes", "clientes"]} tab={tab} setTab={setTab} />
      <div className="adm-cont" style={{ paddingTop: 8 }}>
        {tab === "midia" && <TiraAvisos avisos={avisos} verAvisos={() => setTab("avisos")} />}
        {yaNo && <div className="av-tira" role="status"><p>{yaNo}</p><button className="btn btn-g btn-sm" onClick={() => setYaNo("")}>Entendido</button></div>}
        {tab === "avisos" && <PantallaAvisos key={foco.n} avisos={avisos} token={token} ir={irAviso} foco={foco.ir} />}
        {tab === "midia" && <MiDia key={vistaHoy + foco.n} foco={focoId} trips={trips} outsourced={outsourced} drivers={drivers} vehicles={vehicles} razones={razones}
          clients={clients} tarifario={tarifario} cartasPorte={cartasPorte} gpsSin={gpsSin} gpsResp={gpsResp} quien={quien}
          onUpdate={onUpdate} onUpsertTarifa={onUpsertTarifa} onUpdateCP={onUpdateCP} onUpdateOut={onUpdateOut} irA={setTab} vistaInicial={vistaHoy} />}
        {tab === "seguimiento" && <Seguimiento {...{ trips, cartasPorte, tarifario, vehicles, drivers, razones, clients, quien, onUpdate, onUpdateCP, onUpsertTarifa }} irA={setTab} verSueltas={() => setTab("midia", "cfdi")} />}
        {tab === "panel" && !esOp && <AdminPanel trips={trips} outsourced={outsourced} expenses={expenses} checadas={checadas} gpsKm={gpsKm} vehicles={vehicles} />}
        {tab === "checador" && <AdminChecador checadas={checadas} drivers={drivers} />}
        {tab === "flota" && <AdminFlota gpsKm={gpsKm} cargasComb={cargasComb} mantenimientos={mantenimientos} vehicles={vehicles} expenses={expenses} trips={trips} />}
        {tab === "dashboard" && !esOp && <AdminDashboard trips={trips} vehicles={vehicles} drivers={drivers} expenses={expenses} outsourced={outsourced} razones={razones} inspections={inspections} />}
        {tab === "socios" && !esOp && <AdminSocios trips={trips} expenses={expenses} outsourced={outsourced} socios={socios} distributions={distributions} onSaveSocios={onSaveSocios} onAddDistribution={onAddDistribution} onUpdDistribution={onUpdDistribution} />}
        {tab === "pendientes" && <AdminPendientes trips={trips} outsourced={outsourced} vehicles={vehicles} razones={razones} onUpdate={onUpdate} onUpdateOut={onUpdateOut} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} />}
        {tab === "tarifario" && <AdminTarifario tarifario={tarifario} trips={trips} vehicles={vehicles} onUpsertTarifa={onUpsertTarifa} onUpdTarifa={onUpdTarifa} onDelete={onDeleteTarifa} />}
        {tab === "forecast" && !esOp && <AdminForecast trips={trips} outsourced={outsourced} expenses={expenses} />}
        {tab === "gastos" && !esOp && <AdminGastosAnalisis trips={trips} expenses={expenses} outsourced={outsourced} />}
        {tab === "viajes" && <AdminViajes trips={trips} gpsKm={gpsKm} cargasComb={cargasComb} vehicles={vehicles} drivers={drivers} razones={razones} clients={clients} onUpdate={onUpdate} onDelete={onDelete} onAdd={onAdd} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} />}
        {tab === "complementos" && <AdminComplementos trips={trips} onUpdate={onUpdate} />}
        {tab === "repetidos" && onJuntarClientes && <div>
          <div className="tsm txt2 mb8">Clientes que se escribieron de varias formas. Al juntarlos se cambia el nombre en servicios, tercerizados, tarifario y catálogo, y la forma mal escrita se aprende: la próxima vez se reconoce sola.</div>
          <JuntarClientes trips={trips} outsourced={outsourced} tarifario={tarifario} clients={clients} razones={razones}
            noJuntar={noJuntar} onJuntar={onJuntarClientes} onNoJuntar={onNoJuntar} abiertoInicial /></div>}
        {tab === "fiscales" && <DatosFiscales clientesFiscales={clientesFiscales} catalogoFiscal={catalogoFiscal} clients={clients} razones={razones}
          quien={quien} onAddFiscal={onAddFiscal} onUpdFiscal={onUpdFiscal} onSaveClients={onSaveClients} />}
        {tab === "clientes" && <AdminClientes trips={trips} razones={razones} vehicles={vehicles} cartasPorte={cartasPorte}
          onUpdate={onUpdate} onUpdateCP={onUpdateCP} quien={quien} tarifario={tarifario} onUpsertTarifa={onUpsertTarifa} />}
        {tab === "tercerizados" && <AdminTercerizados verMargen={!esOp} outsourced={outsourced} razones={razones} clients={clients} providers={providers} onAdd={onAddOut} onUpdate={onUpdateOut} onDelete={onDeleteOut} />}
        {tab === "cuentas-prov" && <AdminCuentasProveedor outsourced={outsourced} providers={providers} razones={razones} trips={trips} onUpdate={onUpdate} onUpdateOut={onUpdateOut} />}
        {tab === "financiero" && !esOp && <AdminFinanciero trips={trips} expenses={expenses} outsourced={outsourced} razones={razones} onSaveExpenses={onSaveExpenses} />}
        {tab === "conductores" && <AdminConductores trips={trips} drivers={drivers} vehicles={vehicles} razones={razones} />}
        {tab === "unidades" && <AdminUnidades trips={trips} inspections={inspections} vehicles={vehicles} />}
        {tab === "odometro" && <AdminOdometro trips={trips} vehicles={vehicles} onSaveVehicles={onSaveVehicles} />}
        {tab === "inspecciones" && <div className="ap"><div className="stitle">Inspecciones Físico-Mecánicas</div><InspectionsView inspections={inspections} vehicles={vehicles} drivers={drivers} onResolve={onResolveInspection} onDelete={onDeleteInspection} /></div>}
        {tab === "disponib" && <CoordAvailability vehicles={vehicles} drivers={drivers} schedule={schedule} instant={instant} onUpdateInstant={onUpdateInstant} onAddStatusRequest={onAddStatusRequest} trips={trips} estados={estados} gpsPos={gpsPos} checadas={checadas} />}
        {tab === "config" && !esOp && <AdminConfig trips={trips} vehicles={vehicles} drivers={drivers} clients={clients} providers={providers} razones={razones} onSaveVehicles={onSaveVehicles} onSaveDrivers={onSaveDrivers} onSaveClients={onSaveClients} onSaveProviders={onSaveProviders} onSaveRazones={onSaveRazones}
          outsourced={outsourced} tarifario={tarifario} noJuntar={noJuntar} onJuntarClientes={onJuntarClientes} onNoJuntar={onNoJuntar} />}
      </div>
      </div>
    </div>
  );
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState(null); const [driver, setDriver] = useState(null);
  const [pendingDriverSelect, setPendingDriverSelect] = useState(null);
  const [userInfo, setUserInfo] = useState(null);   // entrada de USUARIOS del que inició sesión
  const [modo, setModo] = useState(null);           // modo elegido por usuarios con varios papeles
  const [tripsAll, setTrips] = useState([]); const [inspections, setInspections] = useState([]);
  const [vehicles, setVehicles] = useState(DEF_VEHICLES); const [driversAll, setDrivers] = useState(DEF_DRIVERS);
  const [expenses, setExpenses] = useState([]); const [outsourced, setOutsourced] = useState([]);
  const [razones, setRazones] = useState(DEF_RS);
  const [clients, setClients] = useState([]);
  const [providers, setProviders] = useState([]);
  const [instructions, setInstructions] = useState([]); const [schedule, setSchedule] = useState([]);
  const [instant, setInstant] = useState({ vehicles: [], drivers: [] });
  const [statusRequests, setStatusRequests] = useState([]);
  const [socios, setSocios] = useState([]);
  const [distributions, setDistributions] = useState([]);
  const [tarifario, setTarifario] = useState([]);
  const [noJuntar, setNoJuntar] = useState([]);   // grupos de clientes marcados "No son el mismo"
  const [gpsKm, setGpsKm] = useState([]);           // foto diaria del GPS (bot)
  const [cargasComb, setCargasComb] = useState([]);  // cargas Edenred (bot)
  const [checadasAll, setChecadas] = useState([]);    // checador de choferes
  const [estados, setEstados] = useState({});         // en qué unidad anda cada chofer (bot)
  const [gpsPos, setGpsPos] = useState({ v: [] });    // posicion actual de las unidades (bot)
  const [mantenimientos, setMantenimientos] = useState([]);
  const [cartasPorte, setCartasPorte] = useState([]);   // CFDI registrados por el bot (Mi día)
  const cartasVigentes = useMemo(() => cartasPorte.filter(r => !r.cancelada), [cartasPorte]);   // sin las canceladas en Facturama
  const [clientesFiscales, setClientesFiscales] = useState([]);   // razones sociales + RFC (alta por el bot)
  const [catalogoFiscal, setCatalogoFiscal] = useState([]);       // catálogo que vive en el código del bot
  const [gpsSin, setGpsSin] = useState({});           // recorridos GPS sin servicio (bot)
  const [gpsResp, setGpsResp] = useState([]);         // lo que ya contestaron los choferes
  // Datos de prueba (prueba:true, los genera el bot con choferes de prueba por
  // WhatsApp): fuera de TODAS las vistas y KPIs. El estado guarda todo (las
  // escrituras son por id, así que filtrar aquí no borra nada) y solo el admin
  // puede prenderlos con "Ver datos de prueba".
  const [verPrueba, setVerPrueba] = useState(false);
  const verTest = verPrueba || !!driver?.prueba;
  const trips = useMemo(() => verTest ? tripsAll : (tripsAll || []).filter(x => !x?.prueba), [tripsAll, verTest]);
  const drivers = useMemo(() => verTest ? driversAll : (driversAll || []).filter(x => !x?.prueba), [driversAll, verTest]);
  const checadas = useMemo(() => verTest ? checadasAll : (checadasAll || []).filter(x => !x?.prueba), [checadasAll, verTest]);
  const nPrueba = (tripsAll || []).filter(x => x?.prueba).length + (checadasAll || []).filter(x => x?.prueba).length + (driversAll || []).filter(x => x?.prueba).length;

  useEffect(() => {
    const el = document.createElement("style"); el.textContent = CSS + TEMA_ADMIN; document.head.appendChild(el);
    let dataUnsubs = [];
    const cleanupData = () => { dataUnsubs.forEach(u => { try { u && u(); } catch {} }); dataUnsubs = []; };
    const unsub = onAuthStateChanged(auth, async (user) => {
      cleanupData();
      if (!user) { setLoading(false); setRole(null); setDriver(null); setUserInfo(null); setModo(null); return; }
      const info = USUARIOS[user.email?.toLowerCase()];
      if (!info) { await signOut(auth); setLoading(false); return; }
      setUserInfo(info); setModo(null);
      // Sincronizacion en tiempo real: cada coleccion escucha su doc en Firestore, asi las pestanas/
      // dispositivos se mantienen al dia y dejan de sobrescribirse entre si (una pestana con datos
      // viejos ya no pisa lo que guardo otra). Es ADITIVO: si fallara, la carga inicial de abajo
      // (Promise.all) sigue funcionando igual que antes; el login no depende de esto.
      // Claves que ya llegaron por onSnapshot: la carga inicial (Promise.all) ya
      // no las sobrescribe con una lectura que pudo ser más vieja.
      const got = new Set();
      try {
        const listen = (k, setter, def) => (info.rol === "operaciones" && NO_OPERACIONES.has(k)) ? null : onSnapshot(doc(db, "tc", sk(k)),
          s => { got.add(k); setter(s.exists() ? s.data().v : def); },
          err => console.error("onSnapshot", k, err.message));
        dataUnsubs = [
          listen("tr:trips", setTrips, []),
          listen("tr:inspections", setInspections, []),
          listen("tr:vehicles", setVehicles, DEF_VEHICLES),
          listen("tr:drivers", setDrivers, DEF_DRIVERS),
          listen("tr:expenses", setExpenses, []),
          listen("tr:outsourced", setOutsourced, []),
          listen("tr:razones", setRazones, DEF_RS),
          listen("tr:clients", v => setClients(v || []), []),
          listen("tr:providers", v => setProviders(v || []), []),
          listen("tr:instructions", setInstructions, []),
          listen("tr:schedule", setSchedule, []),
          listen("tr:instant", v => setInstant(v || { vehicles: [], drivers: [] }), { vehicles: [], drivers: [] }),
          listen("tr:status_requests", v => setStatusRequests(v || []), []),
          listen("tr:socios", v => setSocios(v || []), []),
          listen("tr:distributions", v => setDistributions(v || []), []),
          listen("tr:tarifario", v => setTarifario(v || []), []),
          listen("tr:gps_km", v => setGpsKm(v || []), []),
          listen("tr:cargas_combustible", v => setCargasComb(v || []), []),
          listen("tr:checadas", v => setChecadas(v || []), []),
          listen("tr:chofer_estado", v => setEstados(v || {}), {}),
          listen("tr:gps_pos", v => setGpsPos(v || { v: [] }), { v: [] }),
          listen("tr:mantenimientos", v => setMantenimientos(v || []), []),
          ...(info.rol === "chofer" ? [] : [
            listen("tr:cartas_porte", v => setCartasPorte(v || []), []),
            listen("tr:clientes_fiscales", v => setClientesFiscales(v || []), []),
            listen("tr:catalogo_fiscal", v => setCatalogoFiscal(v || []), []),
            listen("tr:clientes_no_juntar", v => setNoJuntar(v || []), []),
            listen("tr:gps_sin_servicio", v => setGpsSin(v || {}), {}),
            listen("tr:gps_respuestas", v => setGpsResp(v || []), []),
          ]),
        ];
      } catch (e) { console.error("listeners", e.message); }
      const safety = setTimeout(() => setLoading(false), 8000);
      const ldR = (k, def) => (info.rol === "operaciones" && NO_OPERACIONES.has(k)) ? Promise.resolve(def) : ld(k, def);
      Promise.all([
        ld("tr:trips",[]), ld("tr:inspections",[]),
        ld("tr:vehicles",DEF_VEHICLES), ld("tr:drivers",DEF_DRIVERS),
        ldR("tr:expenses",[]), ld("tr:outsourced",[]),
        ld("tr:razones",DEF_RS), ld("tr:clients",[]), ld("tr:providers",[]),
        ld("tr:instructions",[]), ld("tr:schedule",[]),
        ld("tr:instant",{vehicles:[],drivers:[]}), ld("tr:status_requests",[]),
        ldR("tr:socios",[]), ldR("tr:distributions",[]), ld("tr:tarifario",[]),
      ]).then(async ([t,i,v,d,e,o,r,cl,prov,ins,sc,inst,sreq,soc,dist,tar]) => {
        const put = (k, setter, v) => { if (!got.has(k)) setter(v); };
        put("tr:trips", setTrips, t); put("tr:inspections", setInspections, i);
        put("tr:vehicles", setVehicles, v); put("tr:drivers", setDrivers, d);
        put("tr:expenses", setExpenses, e); put("tr:outsourced", setOutsourced, o);
        put("tr:razones", setRazones, r); put("tr:clients", setClients, cl||[]); put("tr:providers", setProviders, prov||[]);
        put("tr:instructions", setInstructions, ins); put("tr:schedule", setSchedule, sc);
        put("tr:instant", setInstant, inst||{vehicles:[],drivers:[]});
        put("tr:status_requests", setStatusRequests, sreq||[]);
        put("tr:socios", setSocios, soc||[]); put("tr:distributions", setDistributions, dist||[]); put("tr:tarifario", setTarifario, tar||[]);
        if (info.rol === "chofer") {
          // 1. Check saved email→driverId mapping in Firestore
          const emailMap = await ld("tr:email_driver_map", {});
          const savedId = emailMap[user.email?.toLowerCase()];
          let matched = savedId ? d.find(dr => dr.id === savedId && dr.active !== false) : null;
          // 2. Fallback: try to match by exact name
          if (!matched) matched = d.find(dr => dr.name === info.nombre && dr.active !== false);
          if (matched) {
            setDriver(matched);
            setRole("chofer");
          } else {
            // 3. No match — show selector
            setPendingDriverSelect({ userEmail: user.email?.toLowerCase(), userInfo: info, availableDrivers: d.filter(dr => dr.active !== false && !dr.prueba) });
            setRole("select_driver");
          }
        } else {
          setRole(info.rol);
        }
      }).catch(()=>{}).finally(()=>{ clearTimeout(safety); setLoading(false); });
    });
    return () => { cleanupData(); unsub(); };
  }, []);

  // Todas las escrituras pasan por txDoc (transacción sobre el doc fresco) y el
  // estado local se actualiza con lo que quedó guardado. Devuelven true/false.
  const ok = (setter, k) => { const my = (SEQ[k] = (SEQ[k] || 0) + 1); return escrito(setter, k, my); };
  const arrOps = (k, setter, base, def = []) => ({
    add: item => { const done = ok(setter, k); return txDoc(k, a => [...(a || []), item], def).then(done); },
    upd: (id, p) => { const done = ok(setter, k); return txDoc(k, a => upd(a || [], id, p), def).then(done); },
    del: id => { const done = ok(setter, k); return txDoc(k, a => (a || []).filter(x => x.id !== id), def).then(done); },
    // arreglo completo armado en un componente → mezcla por id; borra solo removeIds
    save: (next, removeIds) => { const done = ok(setter, k); return txDoc(k, a => mergeById(base, next, a, removeIds), def).then(done); },
  });
  const T = arrOps("tr:trips", setTrips, tripsAll);
  const CH = arrOps("tr:checadas", setChecadas, checadasAll);
  const INS = arrOps("tr:inspections", setInspections, inspections);
  const OUT = arrOps("tr:outsourced", setOutsourced, outsourced);
  const EXP = arrOps("tr:expenses", setExpenses, expenses);
  const VEH = arrOps("tr:vehicles", setVehicles, vehicles, DEF_VEHICLES);
  const DRV = arrOps("tr:drivers", setDrivers, driversAll, DEF_DRIVERS);
  const RS = arrOps("tr:razones", setRazones, razones, DEF_RS);
  const CLI = arrOps("tr:clients", v => setClients(v || []), clients);
  const PRV = arrOps("tr:providers", v => setProviders(v || []), providers);
  const INSTR = arrOps("tr:instructions", setInstructions, instructions);
  const SCH = arrOps("tr:schedule", setSchedule, schedule);
  const SREQ = arrOps("tr:status_requests", v => setStatusRequests(v || []), statusRequests);
  const SOC = arrOps("tr:socios", v => setSocios(v || []), socios);
  const DIST = arrOps("tr:distributions", v => setDistributions(v || []), distributions);
  const TAR = arrOps("tr:tarifario", v => setTarifario(v || []), tarifario);
  const CPO = arrOps("tr:cartas_porte", v => setCartasPorte(v || []), cartasPorte);
  const CFI = arrOps("tr:clientes_fiscales", v => setClientesFiscales(v || []), clientesFiscales);
  // Todo servicio se guarda con el nombre único del cliente, sin importar la pantalla
  const conCliente = x => (x?.client ? { ...x, client: nombreCliente(x.client, clients, tripsAll) } : x);
  const addTrip = t => T.add(conCliente(t));
  const addChecada = CH.add;
  // Si alguien pone el cliente a mano, ya quedó confirmado (el chofer lo había escrito y no estaba en el catálogo)
  const updTrip = (id, p) => T.upd(id, p && typeof p === "object" && "client" in p ? { ...conCliente(p), clientePorConfirmar: false } : conCliente(p));
  const delTrip = T.del;
  const addIns = INS.add;
  const delIns = INS.del;
  const resolveInspection = id => INS.upd(id, { resolved: true, resolvedAt: today() });
  const addOut = o => OUT.add(conCliente(o));
  const updOut = (id, p) => OUT.upd(id, conCliente(p));
  const delOut = OUT.del;
  const saveExps = EXP.save;
  const saveVehicles = VEH.save;
  const saveDrivers = DRV.save;
  const saveRazones = RS.save;
  // El catálogo no acepta dos clientes con el mismo nombre (ni variando acentos o espacios)
  const saveClients = (next, removeIds) => {
    const lista = (next || []).map(c => ({ ...c, name: limpiaNombre(c.name) }));
    const antes = new Map((clients || []).map(c => [c.id, normTxt(c.name)]));
    const nuevo = lista.find(c => normTxt(c.name) && antes.get(c.id) !== normTxt(c.name));
    const otro = nuevo && lista.find(o => o.id !== nuevo.id && [o.name, ...(o.aliases || [])].some(n => n && normTxt(n) === normTxt(nuevo.name)));
    if (otro) { alert(`Ya existe el cliente ${otro.name}${otro.active === false ? " (está desactivado, actívalo)" : ""}. No se guardó otro igual.`); return Promise.resolve(false); }
    return CLI.save(lista, removeIds);
  };
  const saveProviders = PRV.save;
  const saveInstructions = INSTR.save;
  const saveSchedule = SCH.save;
  const ackInstruction = id => INSTR.upd(id, { ack: true });
  // tr:instant es un objeto (quién está ocupado): se mezcla campo por campo, así
  // dos choferes que inician viaje a la vez no se pisan.
  const updateInstant = u => { const done = ok(v => setInstant(v || { vehicles: [], drivers: [] }), "tr:instant");
    return txDoc("tr:instant", fresh => merge3(instant, u, fresh || { vehicles: [], drivers: [] }), { vehicles: [], drivers: [] }).then(done); };
  const addStatusRequest = SREQ.add;
  const updStatusRequest = SREQ.upd;
  const saveSocios = SOC.save;
  const saveDistributions = DIST.save;
  const addDistribution = DIST.add;
  const updDistribution = DIST.upd;
  const saveTarifario = TAR.save;
  const delTarifa = TAR.del;
  const upsertTarifa = (nombre, origin, destination, base, extras, unidad = "") => { const clientName = nombreCliente(nombre, clients, tripsAll); const done = ok(v => setTarifario(v || []), "tr:tarifario"); return txDoc("tr:tarifario", fresh => {
    const prev = fresh || [];
    // Una tarifa por ruta y unidad, sin importar espacios o acentos. Si ya hay una
    // para cualquier unidad con ese precio, no hace falta otra.
    const ruta = prev.filter(t => mismaRuta(t, { clientName, origin, destination }));
    const existing = ruta.find(t => normTxt(t.unidad) === normTxt(unidad)) || ruta.find(t => !t.unidad && Number(t.base) === Number(base));
    const entry = { id: existing?.id || genId(), clientName, origin, destination, unidad: existing ? existing.unidad || "" : unidad, base, extras: extras || [], lastUpdated: today(), history: [...(existing?.history||[]).slice(-9), { date: today(), base, extras }] };
    return existing ? prev.map(t => t.id === entry.id ? entry : t) : [...prev, entry];
  }, []).then(done); };

  // ── Juntar clientes repetidos ──
  // Cambia en el documento fresco (transacción) y solo escribe si algo cambió.
  const txCambiar = async (k, fn) => {
    const ref = doc(db, "tc", sk(k));
    try {
      return await runTransaction(db, async tx => {
        const snap = await tx.get(ref);
        const cur = snap.exists() ? snap.data().v : null;
        if (!Array.isArray(cur)) return 0;
        const r = fn(cur);
        if (!r || !r.n) return 0;
        tx.set(ref, { v: r.next, t: Date.now() });
        return r.n;
      });
    } catch (e) { avisoError(k, e); return -1; }
  };
  const juntarClientes = async (nombres, canon) => {
    canon = limpiaNombre(canon);
    const nCat = await txCambiar("tr:clients", lista => unirEnCatalogo(lista, nombres, canon));
    if (nCat < 0) return;
    // 2) Todo lo que guarda el nombre del cliente
    const nTrips = await txCambiar("tr:trips", l => renombrarCliente(l, "client", nombres, canon));
    const nOut = await txCambiar("tr:outsourced", l => renombrarCliente(l, "client", nombres, canon));
    const nProg = await txCambiar("tr:programados", l => renombrarCliente(l, "client", nombres, canon));
    const nSch = await txCambiar("tr:schedule", l => renombrarCliente(l, "client", nombres, canon));
    const nIns = await txCambiar("tr:instructions", l => renombrarCliente(l, "client", nombres, canon));
    const nTar = await txCambiar("tr:tarifario", l => renombrarTarifas(l, nombres, canon));
    const fallo = [nTrips, nOut, nProg, nSch, nIns, nTar].some(n => n < 0);
    alert(`${fallo ? "⚠️ Quedó a medias (revisa tu conexión y vuelve a juntarlos)." : "✅ Listo."}\n\nCliente: ${canon}\n` +
      `• ${Math.max(nTrips, 0)} servicio(s)${nOut > 0 ? `, ${nOut} tercerizado(s)` : ""}${nTar > 0 ? `, ${nTar} tarifa(s)` : ""}${nProg > 0 ? `, ${nProg} programado(s)` : ""} cambiados\n` +
      `• Los otros nombres quedaron guardados: si alguien lo vuelve a escribir así, se reconoce solo.`);
  };
  const noSonElMismo = nombres => txDoc("tr:clientes_no_juntar", a => [...new Set([...(a || []), firmaGrupo(nombres)])], [])
    .then(r => { if (r) setNoJuntar(r); });

  if (loading) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ textAlign: "center" }}><div className="logo" style={{ fontSize: 32, marginBottom: 12 }}>⬡ TRANSCONTROL</div><div className="txt2">Cargando...</div></div>
    </div>
  );

  if (!role) return <LoginScreen />;

  if (role === "select_driver" && pendingDriverSelect) return (
    <DriverSelector info={pendingDriverSelect} onSelect={async selected => {
      const saved = await txDoc("tr:email_driver_map", m => ({ ...(m || {}), [pendingDriverSelect.userEmail]: selected.id }), {});
      if (saved == null) return;
      setDriver(selected);
      setPendingDriverSelect(null);
      setRole("chofer");
    }} />
  );

  // Usuarios con varios papeles: la barra "Modo" cambia entre admin / coord / chofer.
  const modos = userInfo?.modos;
  const vista = modos && modo ? modo : role;
  const cambiarModo = m => {
    if (m === "chofer") {
      const d = driversAll.find(x => x.id === userInfo.driverId) || driversAll.find(x => normTxt(x.name) === normTxt(userInfo.driverName || userInfo.nombre));
      if (!d) { alert(`No encontré tu registro de chofer (${userInfo.driverName || userInfo.nombre}). Revísalo en Config → Conductores.`); return; }
      setDriver(d);
    }
    setModo(m);
  };
  const barra = modos ? <ModeBar modos={modos} actual={vista} onChange={cambiarModo} /> : null;

  // Un chofer nunca cae a la vista de admin, aunque su perfil aún no cargue.
  if (vista === "chofer" && !driver) return <div className="page"><div className="txt2">Cargando tu perfil de chofer...</div></div>;
  if (vista === "chofer") return (
    <>{barra}<ChoferApp checadas={checadas} gpsPos={gpsPos} onChecar={addChecada} driver={driver} trips={trips} inspections={inspections}
      vehicles={vehicles.filter(v => v.active)} drivers={drivers} razones={razones.filter(r => r.active)}
      clients={clients} instructions={instructions} instant={instant}
      statusRequests={statusRequests.filter(r => r.driverId === driver?.id)}
      onAdd={addTrip} onUpdate={updTrip} onAddIns={addIns} onAck={ackInstruction}
      onUpdateInstant={updateInstant} onUpdStatusRequest={updStatusRequest}
      conAvisos={userInfo?.rol === "chofer"} onLogout={() => signOut(auth)} /></>
  );

  if (vista === "coord") return (
    <>{barra}<CoordApp estados={estados} gpsPos={gpsPos} checadas={checadas} vehicles={vehicles} drivers={drivers} razones={razones} clients={clients} providers={providers} trips={trips}
      outsourced={outsourced} schedule={schedule} instructions={instructions} inspections={inspections} instant={instant}
      onSaveSchedule={saveSchedule} onSaveInstructions={saveInstructions}
      onUpdateInstant={updateInstant} onSaveVehicles={saveVehicles} onSaveClients={saveClients} onSaveProviders={saveProviders}
      onAddOut={addOut} onUpdateOut={updOut} onDeleteOut={delOut} onUpdate={updTrip}
      onAddStatusRequest={addStatusRequest}
      onResolveInspection={resolveInspection} onDeleteInspection={delIns} onLogout={() => signOut(auth)} /></>
  );

  if (vista !== "admin" && vista !== "operaciones") return <LoginScreen />;
  const esOp = vista === "operaciones";
  return (
    <>{barra}<AdminApp estados={estados} gpsPos={gpsPos} rol={vista} quien={userInfo?.nombre} cartasPorte={cartasVigentes} clientesFiscales={clientesFiscales} catalogoFiscal={catalogoFiscal} onAddFiscal={CFI.add} onUpdFiscal={CFI.upd} gpsSin={gpsSin} gpsResp={gpsResp}
      onUpdateCP={CPO.upd} checadas={checadas} gpsKm={gpsKm} cargasComb={esOp ? [] : cargasComb} mantenimientos={mantenimientos} trips={trips} inspections={inspections} vehicles={vehicles} drivers={drivers}
      expenses={esOp ? [] : expenses} outsourced={outsourced} razones={razones} clients={clients} providers={providers}
      schedule={schedule} instructions={instructions} instant={instant}
      socios={socios} distributions={distributions} tarifario={tarifario}
      onAdd={addTrip} onUpdate={updTrip} onDelete={delTrip} onAddIns={addIns}
      onSaveExpenses={saveExps} onAddOut={addOut} onUpdateOut={updOut} onDeleteOut={delOut}
      onSaveVehicles={saveVehicles} onSaveDrivers={saveDrivers} onSaveRazones={saveRazones}
      onSaveClients={saveClients} onSaveProviders={saveProviders}
      onUpdateInstant={updateInstant} onAddStatusRequest={addStatusRequest}
      onSaveSocios={saveSocios} onAddDistribution={addDistribution} onUpdDistribution={updDistribution}
      onUpsertTarifa={upsertTarifa} onUpdTarifa={TAR.upd} saveTarifario={saveTarifario} onDeleteTarifa={delTarifa}
      onResolveInspection={resolveInspection} onDeleteInspection={delIns} onLogout={() => signOut(auth)}
      verPrueba={verPrueba} nPrueba={nPrueba} onToggleVerPrueba={() => setVerPrueba(p => !p)}
      noJuntar={noJuntar} onJuntarClientes={juntarClientes} onNoJuntar={noSonElMismo} /></>
  );
}
