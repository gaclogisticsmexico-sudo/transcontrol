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
/* Ventana para timbrar */
.tv-fondo{position:fixed;inset:0;z-index:400;background:#12263e80;display:flex;align-items:center;justify-content:center;padding:16px}
.tv{background:#fff;color:var(--txt);border-radius:14px;width:100%;max-width:620px;max-height:100%;display:flex;flex-direction:column;outline:none;font-size:15px}
.tv-cab{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--border)}
.tv-cab h2{font-size:18px;font-weight:700;color:var(--navy);overflow-wrap:anywhere}
.tv-x{flex:none;width:40px;height:40px;border:0;border-radius:9px;background:none;font-size:26px;line-height:1;color:var(--txt2);cursor:pointer}.tv-x:hover{background:var(--bg3)}
.tv-cuerpo{overflow-y:auto;padding:16px 18px}.tv-cuerpo fieldset{border:0;display:grid;gap:14px;min-width:0}
.tv-cuerpo>p+p{margin-top:6px}
.tv-pie{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid var(--border)}
.tv-pie .btn{min-height:42px;justify-content:center}
.tv-gris{color:var(--txt2)}.tv-listo{font-size:19px;font-weight:700}
.tv-campo{display:grid;gap:5px;min-width:0}.tv-campo>span{font-size:13px;color:var(--txt2)}
.tv-campo input,.tv-campo select{width:100%;min-width:0;min-height:42px;font-size:16px!important}
.tv-par{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:end}
.tv-datos{display:grid;grid-template-columns:auto minmax(0,1fr);gap:7px 16px}.tv-datos dt{color:var(--txt2)}.tv-datos dd{font-weight:600;overflow-wrap:anywhere}
.tv small{display:block;font-size:13px;font-weight:400;color:var(--txt2)}
.tv-dos{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.tv-dos button{min-height:52px;padding:7px 12px;border:1px solid var(--border);border-radius:9px;background:#fff;color:var(--txt);font:13px 'Barlow',sans-serif;text-align:left;cursor:pointer}
.tv-dos b{display:block;font-size:15px}.tv-dos .act{border-color:var(--navy);box-shadow:inset 0 0 0 1px var(--navy);background:#f3f6fa}
.tv table.tv-tabla{display:table;width:100%;border-collapse:collapse}.tv-tabla td{padding:7px 0;border-top:1px solid #eef1f5;vertical-align:top;overflow-wrap:anywhere}
.tv-tabla td:last-child{text-align:right;white-space:nowrap;padding-left:14px;font-variant-numeric:tabular-nums}.tv-tabla .tot td{font-weight:700;font-size:17px;border-top:1px solid var(--txt2)}
.tv-aviso{background:#fff7e8;border:1px solid #f0d9ad;border-radius:9px;padding:10px 12px;overflow-wrap:anywhere}.tv-aviso.mal{background:#fdf0f0;border-color:#f0c4c6}
.tv-fila{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px}.tv-aviso .tv-fila{margin-top:10px}
.tv-check{display:flex;align-items:flex-start;gap:10px;cursor:pointer}.tv-check input{flex:none;width:19px;height:19px;margin-top:1px;accent-color:var(--navy)}
.tv-lista>div{padding:11px 0;border-top:1px solid #eef1f5;display:grid;gap:8px}.tv-lista .tv-campo{padding-left:29px;max-width:240px}
.tv-serv{border:1px solid var(--border);border-radius:9px;padding:0 12px;max-height:260px;overflow-y:auto}.tv-serv>div:first-child{border-top:0}.tv-serv input:disabled~span{opacity:.55}
@media(max-width:760px){
.tv-fondo{padding:0;align-items:flex-end}.tv{border-radius:14px 14px 0 0;max-height:94dvh}.tv-pie{padding-bottom:calc(12px + env(safe-area-inset-bottom))}.tv-pie .btn{flex:1}
}
@media(max-width:480px){.tv-par{grid-template-columns:1fr}}
/* Seguimiento */
.sg-buscar{display:flex;gap:10px;margin-bottom:12px}.sg-buscar input{flex:1;min-width:0;max-width:460px}.sg-buscar :is(input,select){min-height:42px;font-size:16px!important}
.sg-sueltas{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap;margin:0 0 12px;color:var(--txt2)}
.sg{background:#fff;border:1px solid var(--border);border-radius:12px;overflow:hidden}
.sg>div+div{border-top:1px solid #eef1f5}
.sg-fila{display:grid;grid-template-columns:minmax(0,1.9fr) repeat(3,minmax(0,1fr)) minmax(150px,1.2fr);gap:12px;align-items:center;padding:9px 16px}
.sg-cab{background:#f8fafc;font-size:13px;color:var(--txt2)}
.sg small{display:block;font-size:13px;font-weight:400;color:var(--txt2);overflow-wrap:anywhere}
.sg-viaje{border:0;background:none;color:inherit;font:15px 'Barlow',sans-serif;text-align:left;cursor:pointer;padding:3px 0;min-height:42px;min-width:0}.sg-viaje b{font-weight:600}.sg-viaje:hover b{text-decoration:underline}
.sg-celda{min-width:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.sg-celda i{display:none}
.sg-celda.ok,.sg-ok{color:var(--green)}.sg-celda.ojo{color:var(--amber)}.sg-celda.mal{color:var(--red)}
.sg-accion .btn{white-space:normal;text-align:left}
.sg-abierta{background:#f8fafc}
.sg-det{display:grid;gap:10px;padding:4px 16px 16px}.sg-det h4{font-size:14px;font-weight:700;margin-top:4px}
.sg-bots,.sg-archivos{display:flex;flex-wrap:wrap;gap:8px 14px}.sg-archivos>div>small{margin-bottom:4px}
.sg-doc{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#fff;border:1px solid var(--border);border-radius:9px;padding:8px 12px}.sg-doc>span{min-width:0;overflow-wrap:anywhere}.sg-doc .btn{flex:none}
.sg-aviso .btn{margin-left:10px}.sg-aviso{background:#fdf0f0;border:1px solid #f0c4c6;border-radius:9px;padding:8px 12px}
.sg-mas{padding:12px 16px}
@media(max-width:760px){
.sg-buscar{flex-direction:column}.sg-buscar input{flex:none;max-width:none}.sg-aviso .btn{display:flex;margin:8px 0 0}
.sg-cab{display:none}.sg-fila{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 10px;padding:11px 12px}
.sg-viaje,.sg-accion{grid-column:1/-1}.sg-celda{align-self:start}.sg-celda i{display:block;font-size:12.5px;font-style:normal;color:var(--txt2)}
.sg-accion .btn{width:100%;justify-content:center;min-height:42px!important}
.sg-det{padding:2px 12px 14px}.sg-bots .btn{min-height:40px!important}
}
.av{display:grid;gap:18px}.av h3{font-size:16px;font-weight:700;margin-bottom:8px}.av section{min-width:0}.av .card{margin:0}
.av-tira{display:flex;align-items:center;gap:8px;padding:10px 14px;margin-bottom:12px;background:#fff;border:1px solid var(--border);border-radius:12px}.av-tira p{flex:1;min-width:0;font-size:14px}.av-tira.imp{background:#fff7e6;border-color:#f3c677}
.av-tira .btn{flex:none;min-height:40px}.av-activo{order:1}
@media(max-width:700px){.av-tira{margin:10px 16px 0}}
.av-pasos{margin:8px 0 0 20px;display:grid;gap:6px;font-size:15px}.av details{margin-top:12px}.av summary{cursor:pointer;padding:8px 0}
.av-foco{outline:3px solid #f59e0b;outline-offset:4px;border-radius:8px;background:#fff7e6!important}
.av-pagos{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))}
.av-pago{display:grid;gap:6px;align-content:start;background:#fff;border:1px solid var(--border);border-radius:12px;padding:14px 16px;font-size:14px;overflow-wrap:anywhere}.av-pago ul{list-style:none}
.av-cab{display:flex;align-items:baseline;justify-content:space-between;gap:6px 12px;flex-wrap:wrap}.av-pago .av-cab>b{font-size:20px;color:var(--navy);font-variant-numeric:tabular-nums}
.av-bots{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.av-bots .btn{flex:1 1 auto;min-height:44px;justify-content:center}.av .card .av-bots .btn{flex:0 1 auto}
.av-dia{display:grid;gap:4px;font-weight:600}.av-ojo{color:#8a4b00;background:#fff7e6;border-radius:8px;padding:8px 10px;white-space:pre-line}.av-ok{color:#14613a;background:#e9f7ef;border-radius:8px;padding:8px 10px;white-space:pre-line}
.av-aviso{padding:11px 16px;font-size:14px;overflow-wrap:anywhere}.av-aviso+.av-aviso{border-top:1px solid #eef1f5}.av-aviso p{white-space:pre-line;color:var(--txt2);margin-top:3px}.av-aviso time{font-size:13px;color:var(--txt2)}.av-aviso .btn{margin-top:8px}
.av-foto{display:block;max-width:100%;margin:0 auto;border-radius:8px}
`;
