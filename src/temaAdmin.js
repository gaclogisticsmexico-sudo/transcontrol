// Tema claro del administrador (22-dic-2026): mismo aspecto que el panel interno de GACS (menú azul a la izquierda,
// fondo gris claro, tarjetas blancas). Solo cambia dentro de .adm-raiz: la vista del chofer y la del coordinador
// siguen como estaban. Va después de CSS (App.tsx), por eso pisa sus variables.
export const TEMA_ADMIN = `
.adm-raiz{--bg:#f4f6f9;--bg2:#fff;--bg3:#f3f6fa;--border:#dfe5ec;--txt:#1b2733;--txt2:#566475;--amber:#a85b00;--amber2:#8a4a00;--red:#c6202e;--green:#177a42;--blue:#2459b8;--cyan:#0b6f86;--purple:#7a35b8;--navy:#1c3a5e;--r:10px;background:var(--bg);color:var(--txt);min-height:100vh;color-scheme:light}
body:has(.adm-raiz){background:#f4f6f9}
.adm-raiz .btn-a{background:var(--navy);color:#fff}.adm-raiz .btn-a:hover{background:#12263e}
.adm-raiz .btn-gr{color:#fff}
.adm-raiz .btn-g{background:#fff;color:var(--txt)}.adm-raiz .btn-g:hover{border-color:var(--navy);color:var(--navy)}
.adm-raiz .btn:disabled{opacity:.5;cursor:default}
.adm-raiz .pill-tab{background:#fff}.adm-raiz .pill-tab.act{background:var(--navy);border-color:var(--navy);color:#fff}
.adm-raiz .kv,.adm-raiz .stitle{color:var(--navy)}.adm-raiz .stitle{font-size:22px}
.adm-raiz .toast{color:#fff}
.adm-raiz .tbl tr:hover td{background:#f6f8fb}
.adm-raiz :is(.field input,.field select,.field textarea):focus,.adm-raiz .card-click:hover{border-color:var(--navy)}
.adm-raiz input:not([type=checkbox]):not([type=radio]),.adm-raiz select,.adm-raiz textarea{color:var(--txt)}
.adm-raiz :is(button,a,summary,input,select):focus-visible{outline:2px solid #3b82f6;outline-offset:1px}
:where(.adm-raiz) :where(input:not([type=checkbox]):not([type=radio]):not([type=file]),select,textarea){background:#fff;border:1px solid var(--border);border-radius:8px;padding:7px 10px;font:14px 'Barlow',sans-serif}
.adm-raiz .hdr{padding:10px 20px;min-height:52px}
.adm-raiz .hdr .logo{color:var(--navy);letter-spacing:0;font-size:21px}
.adm-raiz .ap{max-width:1180px;margin:0;padding:16px 20px}
.adm-lado{display:none}
@media(min-width:761px){
.adm-raiz{display:grid;grid-template-columns:212px minmax(0,1fr)}
.adm-lado{display:flex;flex-direction:column;position:sticky;top:0;align-self:start;height:100vh;overflow-y:auto;background:#12263e;color:#c9d6e6;padding:16px 10px;scrollbar-width:thin;scrollbar-color:#ffffff33 transparent}
.adm-marca{font-family:'Barlow Condensed',sans-serif;font-size:23px;font-weight:800;color:#fff;padding:0 10px 14px;line-height:1.1}
.adm-marca small{display:block;font:500 12.5px 'Barlow',sans-serif;color:#9db2c8}
.adm-lado button{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:0 10px;border:0;border-radius:9px;background:none;color:inherit;font:500 14px 'Barlow',sans-serif;text-align:left;cursor:pointer}
.adm-lado button:hover{background:#ffffff12;color:#fff}
.adm-lado button.act{background:#ffffff22;color:#fff;font-weight:600}
.adm-lado button b{margin-left:auto;background:#ffffff26;color:#fff;border-radius:99px;font-size:11.5px;padding:1px 7px}
.adm-lado summary{display:flex;align-items:center;gap:10px;min-height:38px;padding:0 10px;border-radius:9px;font-weight:600;font-size:14px;color:#fff;cursor:pointer;list-style:none}
.adm-lado summary::-webkit-details-marker{display:none}
.adm-lado summary::after{content:"";margin-left:auto;width:6px;height:6px;border:solid #9db2c8;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);transition:transform .15s}
.adm-lado details[open]>summary::after{transform:rotate(225deg)}
.adm-lado details button{padding-left:40px;min-height:34px}
.adm-cuerpo{min-width:0}
}
.nm-grupo{font-size:13px;font-weight:700;color:var(--txt2);margin:14px 2px 8px}.nm-grupo:first-of-type{margin-top:0}
.adm-raiz .nm-tab.act{color:var(--navy)}.adm-raiz .nm-tab .nm-ico{filter:none;opacity:1;display:flex}
.adm-raiz .nm-cuadro{min-height:50px;background:#fff}.adm-raiz .nm-cuadro.act{border-color:var(--navy);color:var(--navy);font-weight:700}
/* Hoy: números y bandeja por aprobar */
.pa-nums{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px}
.pa-nums>div{background:#fff;border:1px solid var(--border);border-radius:12px;padding:11px 14px}
.pa-nums span{display:block;font-size:13px;color:var(--txt2)}
.pa-nums b{font:800 27px/1.15 'Barlow Condensed',sans-serif;color:var(--navy);font-variant-numeric:tabular-nums}
.pa-nums b.r{color:var(--red)}
.pa-lista{background:#fff;border:1px solid var(--border);border-radius:12px;overflow:hidden}
.pa-grupo{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px 16px 9px;background:#f8fafc;border-bottom:1px solid var(--border)}
.pa-grupo:not(:first-child){border-top:1px solid var(--border)}
.pa-grupo h3{font-size:15px;font-weight:700}.pa-grupo p{font-size:13px;color:var(--txt2)}
.pa-fila{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:4px 16px;align-items:center;padding:11px 16px}
.pa-fila+.pa-fila{border-top:1px solid #eef1f5}
.pa-quien{font-weight:600}.pa-det{font-size:13px;color:var(--txt2);margin-top:2px;overflow-wrap:anywhere}
.pa-monto{font-weight:700;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.pa-bot{display:flex;gap:6px;justify-content:flex-end}
.pa-ed{grid-column:1/-1;padding-top:8px}
@media(max-width:760px){
.adm-raiz .hdr{padding-left:14px;padding-right:14px}
.adm-raiz .stitle{font-size:21px}
.pa-nums{grid-template-columns:1fr 1fr;gap:8px}.pa-nums>div{padding:9px 12px}.pa-nums b{font-size:23px}
.pa-fila{grid-template-columns:minmax(0,1fr) auto;padding:11px 12px}.pa-grupo{padding:11px 12px 8px}
.pa-bot{grid-column:1/-1;justify-content:stretch}.pa-bot .btn{flex:1;justify-content:center;min-height:42px!important}
.pa-fila .pa-bot:empty{display:none}
}
`;
