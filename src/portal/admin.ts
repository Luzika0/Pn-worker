import {brandIcon,favicon} from "./brand";
import manrope from "./fonts/manrope.woff2?inline";
import shield from "./art/shield.svg?raw";
import {randomHex} from "./crypto";

// Layout adapted from Luzika0/cloudlfare-container public/admin.html.
export function adminPage(){
 const nonce=randomHex(24);
 return new Response(String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PN-CAM Control Panel</title>
${favicon}<style>
@font-face{font-family:Manrope;src:url("${manrope}") format("woff2");font-weight:200 800;font-display:swap}
:root{color-scheme:light;--bg:#f6fbfa;--surface:#fff;--mint:#2AE8C6;--mint-dark:#079e86;--mint-soft:#e7fbf6;--ink:#142c29;--muted:#718581;--line:#e4efec;--danger:#c34d59;--danger-soft:#fff0f1;--shadow:0 14px 40px rgba(23,75,65,.075);--shadow-hover:0 18px 46px rgba(23,75,65,.12)}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 8% 0%,rgba(42,232,198,.14),transparent 32%),radial-gradient(ellipse at 95% 18%,rgba(42,232,198,.10),transparent 27%),var(--bg);font:15px/1.6 'DM Sans',system-ui,sans-serif;color:var(--ink);-webkit-font-smoothing:antialiased}
button,input{font:inherit}.wrap{max-width:1180px;margin:auto;padding:38px 24px 64px}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:30px;animation:rise .55s ease both}
.brand{font:800 27px/1.1 'Manrope',sans-serif;letter-spacing:-1.2px;color:var(--ink)}.brand span{color:var(--mint-dark)}
.sub,.muted{color:var(--muted);font-size:13px}.top .sub{margin-top:6px;letter-spacing:2px;font-size:10px;font-weight:700}
.card{position:relative;background:rgba(255,255,255,.94);border:1px solid rgba(220,237,232,.95);border-radius:20px;padding:24px;box-shadow:var(--shadow);backdrop-filter:blur(12px);transition:transform .22s ease,box-shadow .22s ease,border-color .22s ease;animation:rise .55s ease both}
.card h2{font:750 19px/1.3 'Manrope',sans-serif;letter-spacing:-.45px;margin:0 0 8px}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:17px;margin:0 0 20px}.grid .card{overflow:hidden;min-height:128px}
.grid .card:after{content:"";position:absolute;width:115px;height:115px;border-radius:50%;right:-36px;top:-43px;background:rgba(42,232,198,.12);pointer-events:none}
.label{font-size:11px;color:var(--muted);letter-spacing:1.15px;font-weight:800}
.stat{position:relative;z-index:1;font:800 34px/1.25 'Manrope',sans-serif;letter-spacing:-1.3px;margin-top:12px;color:var(--ink);font-variant-numeric:tabular-nums}
.row{display:flex;gap:14px;align-items:end;flex-wrap:wrap}.field{flex:1;min-width:165px}
label{display:block;font-size:12px;color:#536c66;font-weight:700;margin-bottom:7px}
input{width:100%;padding:12px 14px;border:1px solid #dce9e5;border-radius:11px;background:#fbfefd;color:var(--ink);outline:none;transition:border-color .2s,box-shadow .2s,background .2s}
input::placeholder{color:#a0b1ac}input:focus{border-color:var(--mint-dark);background:#fff;box-shadow:0 0 0 4px rgba(42,232,198,.16)}
button{border:1px solid transparent;border-radius:11px;padding:11px 17px;background:linear-gradient(135deg,#35edcc,#20d9b8);color:#073b32;font-size:13px;font-weight:800;letter-spacing:.05px;cursor:pointer;box-shadow:0 5px 14px rgba(42,232,198,.18);transition:transform .18s ease,box-shadow .18s ease,filter .18s ease}
button:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(42,232,198,.25);filter:saturate(1.08)}button:active{transform:translateY(0) scale(.98)}
button:focus-visible{outline:3px solid rgba(7,158,134,.3);outline-offset:3px}
button.secondary{background:#eff9f6;color:#23675b;border-color:#d9f1e9;box-shadow:none}button.secondary:hover{background:#e3f8f1;box-shadow:0 6px 16px rgba(25,110,91,.09)}
button.danger{background:var(--danger-soft);color:var(--danger);border-color:#ffe0e2;box-shadow:none}button.danger:hover{background:#ffe4e6;box-shadow:0 6px 16px rgba(195,77,89,.1)}
.hidden{display:none!important}.login{max-width:430px;margin:11vh auto;padding:32px}.login h2{font-size:22px}.login form{margin-top:22px}.login form button{width:100%;margin-top:3px}
.error{color:var(--danger);font-size:13px;font-weight:600}
.table-wrap{overflow:auto;margin-top:18px;border:1px solid var(--line);border-radius:14px}
table{width:100%;border-collapse:separate;border-spacing:0;min-width:790px;background:#fff}
th,td{text-align:left;padding:15px 13px;border-bottom:1px solid #edf3f1;vertical-align:middle}
th{font-size:10px;color:#738781;letter-spacing:1px;font-weight:800;background:#f7fbfa;white-space:nowrap}
tbody tr{transition:background .18s ease}tbody tr:hover{background:#f8fdfb}tbody tr:last-child td{border-bottom:0}td{font-size:13px}td b{font-weight:750}
td code{display:inline-block;max-width:220px;font:11px/1.5 'DM Sans',monospace;color:#49645d;overflow-wrap:anywhere;background:#f5faf8;padding:5px 7px;border-radius:6px}
td .sub{font-size:11px;margin-top:3px}td button{padding:8px 10px;font-size:11px}td .actions{gap:6px}.account-date{display:block}.metric{font-weight:750;white-space:nowrap}.peak-inline{display:inline;margin-left:5px;white-space:nowrap}td{white-space:normal}td code{min-width:190px}td:last-child{min-width:245px}.actions{align-items:center}
.pill{display:inline-flex;align-items:center;gap:6px;border-radius:99px;padding:5px 10px;font-size:11px;font-weight:800;white-space:nowrap}
.online{background:#e5faf3;color:#087c65}.online:before{content:"";width:6px;height:6px;border-radius:50%;background:#16b994;box-shadow:0 0 0 3px rgba(22,185,148,.12)}
.offline{background:#f1f5f3;color:#7b8c86}.disabled{background:#fff4e8;color:#a45c16}
.actions{display:flex;gap:7px;flex-wrap:wrap}#message{min-height:20px;margin:12px 0 0;font-weight:600}#refresh{min-width:95px}
@keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
@media(hover:hover){.card:hover{border-color:#d4eee6;box-shadow:var(--shadow-hover)}}
@media(max-width:760px){.wrap{padding:24px 15px 45px}.grid{gap:11px}.card{padding:19px;border-radius:16px}.stat{font-size:30px}.row{align-items:stretch}.field{min-width:calc(50% - 8px)}}
@media(max-width:520px){.wrap{padding:19px 12px 36px}.top{margin-bottom:20px}.brand{font-size:24px}.grid{grid-template-columns:1fr;gap:10px}.grid .card{min-height:95px;padding:17px}.stat{margin-top:5px;font-size:28px}.field{min-width:100%}.login{margin:8vh auto;padding:24px}.card{padding:17px}.card h2{font-size:17px}.row>button{width:100%}}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}

/* High-contrast, larger account creation form */
.create-card{padding:30px 32px 26px;border:1px solid #b9e8dc;border-top:5px solid #079e86;background:linear-gradient(135deg,#ffffff 0%,#f2fffb 100%);box-shadow:0 18px 48px rgba(7,91,75,.13);animation:rise .65s ease both}
.create-card:hover{border-color:#91dcca;box-shadow:0 22px 54px rgba(7,91,75,.17)}
.create-heading{display:flex;justify-content:space-between;align-items:center;gap:18px;margin-bottom:25px}
.create-heading h2{font-size:26px!important;font-weight:800!important;letter-spacing:-.8px!important;color:#103d35;margin:5px 0 4px!important}
.create-heading p{margin:0;color:#55736b;font-size:15px;font-weight:500}
.eyebrow{font-size:11px;letter-spacing:1.8px;font-weight:800;color:#07866f}
.create-icon{display:grid;place-items:center;flex:0 0 54px;width:54px;height:54px;border-radius:17px;background:#d8fbf1;color:#087b68;font-size:32px;font-weight:500;box-shadow:inset 0 0 0 1px #a8ecdb}
.create-form{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(180px,.7fr);gap:22px 20px;align-items:start}
.create-form .field{min-width:0}
.create-form label{font-size:14px;font-weight:800;color:#183f37;margin-bottom:9px}
.create-form input{min-height:52px;padding:13px 15px;border:1.5px solid #c4ddd5;border-radius:12px;background:#fff;font-size:15px;font-weight:600;color:#173d35;box-shadow:0 2px 5px rgba(16,61,53,.035)}
.create-form input::placeholder{font-size:14px;color:#819992;font-weight:500}
.create-form input:focus{border-color:#078f77;box-shadow:0 0 0 4px rgba(42,232,198,.22)}
.create-form small{display:block;margin-top:7px;color:#607b73;font-size:12px;font-weight:500}
.uuid-field{grid-column:1/-1}
.uuid-control{display:flex;gap:10px;align-items:stretch}
.uuid-control input{flex:1;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:14px}
.generate-btn{flex:0 0 auto;padding:0 18px!important;min-height:52px;border:1px solid #9bdaca!important;background:#dff9f1!important;color:#075f50!important;font-size:13px!important;font-weight:800!important;box-shadow:none!important}
.generate-btn:hover{background:#c9f5e8!important;box-shadow:0 6px 16px rgba(7,95,80,.12)!important}
.create-submit{grid-column:1/-1;display:flex;align-items:center;gap:18px;padding-top:2px}
.create-btn{min-height:54px;min-width:230px;padding:0 24px!important;border-radius:12px!important;background:linear-gradient(115deg,#087d69,#0aa88d)!important;color:#fff!important;font-size:15px!important;font-weight:800!important;letter-spacing:.1px;box-shadow:0 9px 22px rgba(7,125,105,.25)!important}
.create-btn span{margin-left:12px;font-size:19px}
.create-btn:hover{background:linear-gradient(115deg,#066b5b,#07977e)!important;box-shadow:0 12px 26px rgba(7,125,105,.32)!important}
.helper-note{margin:0;color:#476c62;font-size:13px;font-weight:600}
.create-message{min-height:20px;margin:14px 0 0;color:#08745f;font-size:14px;font-weight:700}
@media(max-width:650px){.create-card{padding:22px 18px}.create-heading{align-items:flex-start}.create-heading h2{font-size:22px!important}.create-form{grid-template-columns:1fr;gap:17px}.uuid-field,.create-submit{grid-column:auto}.uuid-control{flex-direction:column}.generate-btn{min-height:46px}.create-submit{align-items:stretch;flex-direction:column;gap:10px}.create-btn{width:100%;min-width:0}.helper-note{font-size:12px}}
.domain-card{margin:0 0 20px;padding:22px 24px}.domain-card h2{margin:0 0 4px}.domain-card p{margin-top:6px}.domain-controls{display:flex;align-items:end;gap:12px;margin-top:15px;flex-wrap:wrap}.domain-controls .field{max-width:420px;min-width:220px}.domain-controls input{height:48px}.domain-card #vpnHostMessage{margin:10px 0 0;font-size:12px}.config-modal{position:fixed;inset:0;z-index:50;background:#101b24aa;display:flex;align-items:center;justify-content:center;padding:18px}.config-box{background:#fffcfc;color:#17252b;border-radius:18px;padding:24px;width:min(100%,460px);box-shadow:0 20px 60px #0004}.config-box h2{margin:0 0 8px}.config-qr{display:flex;justify-content:center;padding:18px;background:white;border-radius:12px;margin:16px auto;width:fit-content;min-width:220px;min-height:220px}.config-link{display:block;overflow-wrap:anywhere;background:#f2f6f5;border:1px solid #dce8e4;border-radius:9px;padding:12px;font-size:12px;color:#17252b}.config-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.config-actions button{flex:1}.config-note{font-size:12px;color:#647579;margin-top:12px}
/* Account list redesign: compact, readable account cards. */
.card:has(#rows) .table-wrap{overflow:visible;border:0;margin-top:18px}
.card:has(#rows) table{display:block;min-width:0;width:100%;background:transparent}
.card:has(#rows) thead{display:none}
.card:has(#rows) tbody#rows{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}
.card:has(#rows) tbody#rows tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:17px;border:1px solid #e1efeb;border-radius:15px;background:#fff;box-shadow:0 3px 12px rgba(23,75,65,.035);min-width:0}
.card:has(#rows) tbody#rows tr:hover{background:#fbfffd;border-color:#bfe9dc}
.card:has(#rows) tbody#rows td{display:block;min-width:0;padding:0;border:0;white-space:normal;font-size:13px}
.card:has(#rows) tbody#rows td:nth-child(1){grid-column:1;grid-row:1}
.card:has(#rows) tbody#rows td:nth-child(2){grid-column:1/-1;grid-row:2;padding:10px 12px;background:#f6fbf9;border:1px solid #e8f1ee;border-radius:9px}
.card:has(#rows) tbody#rows td:nth-child(2) code{min-width:0;max-width:100%;background:transparent;padding:0;overflow-wrap:anywhere}
.card:has(#rows) tbody#rows td:nth-child(3){grid-column:1;grid-row:3}
.card:has(#rows) tbody#rows td:nth-child(4){grid-column:2;grid-row:3}
.card:has(#rows) tbody#rows td:nth-child(5){grid-column:1;grid-row:4}
.card:has(#rows) tbody#rows td:nth-child(6){grid-column:1/-1;grid-row:5;min-width:0;padding-top:12px;border-top:1px solid #edf3f1}
.card:has(#rows) tbody#rows td:nth-child(3):before{content:"CONNECTIONS";display:block;margin-bottom:6px;font-size:10px;letter-spacing:.8px;font-weight:800;color:#82948e}
.card:has(#rows) tbody#rows td:nth-child(2):before{content:"VPN UUID";display:block;margin-bottom:5px;font-size:10px;letter-spacing:.8px;font-weight:800;color:#82948e}
.card:has(#rows) tbody#rows td:nth-child(3) .metric{font:800 17px/1.3 'Manrope',sans-serif;color:#173d35}
.card:has(#rows) tbody#rows td:nth-child(6) .actions{justify-content:flex-start;gap:7px}
.card:has(#rows) tbody#rows td:nth-child(6) .actions button{padding:8px 10px}
.card:has(#rows) tbody#rows tr:has(td[colspan]){display:block;grid-column:1/-1;text-align:center;padding:26px;color:#718581}
@media(max-width:850px){.card:has(#rows) tbody#rows{grid-template-columns:1fr}}
@media(max-width:520px){.card:has(#rows) tbody#rows tr{padding:13px;gap:10px}.card:has(#rows) tbody#rows td:nth-child(6) .actions button{flex:1 1 auto}}

/* PN-CAM dashboard visual refresh */
:root{color-scheme:light;--bg:#f4f7fb;--surface:#fff;--mint:#10b981;--mint-dark:#087f63;--mint-soft:#e8f8f1;--ink:#172b3a;--muted:#708294;--line:#e5edf3;--danger:#c2414d;--danger-soft:#fff0f1;--shadow:0 8px 28px rgba(22,43,62,.055);--shadow-hover:0 14px 34px rgba(22,43,62,.09)}
body{background:linear-gradient(180deg,#edf5f4 0,#f5f7fa 260px,#f5f7fa 100%);font-family:'DM Sans',system-ui,sans-serif;color:var(--ink)}
.wrap{max-width:1260px;padding:34px 28px 72px}
.top{padding:0 0 23px;border-bottom:1px solid #dfe9ed;margin-bottom:28px}
.brand{font-size:25px;letter-spacing:-.8px}.brand span{color:#0b9b75}
.top .sub{color:#8193a2;letter-spacing:2.2px}
.card{border:1px solid #e3ebf0;border-radius:17px;background:#fff;box-shadow:var(--shadow);backdrop-filter:none}
.card h2{color:#1b3445}
.grid{gap:16px;margin-bottom:18px}
.grid .card{min-height:122px;padding:21px 23px}
.grid .card:after{width:100px;height:100px;right:-35px;top:-40px;background:#e9f8f2}
.label{color:#738799;font-size:10px;letter-spacing:1.3px}
.stat{font-size:32px;color:#18384a;margin-top:8px}
.domain-card{padding:24px 26px;margin-bottom:18px}
.domain-card h2{font-size:18px}
.domain-card p{max-width:760px}
.domain-controls{gap:14px}
.domain-controls .field{max-width:390px}
input{border-color:#dbe5ec;border-radius:10px;background:#fbfcfd;color:#20394a}
input:focus{border-color:#0b9b75;box-shadow:0 0 0 3px rgba(16,185,129,.13)}
button{background:#0b9b75;color:#fff;border-radius:10px;box-shadow:none;font-weight:700}
button:hover{background:#087f63;box-shadow:0 5px 14px rgba(8,127,99,.16);filter:none}
button.secondary{background:#f4f7f9;color:#385367;border:1px solid #e1e9ee;box-shadow:none}
button.secondary:hover{background:#eaf4f1;color:#087f63;border-color:#cce9dd;box-shadow:none}
button.danger{background:#fff3f3;color:#b43e4b;border-color:#f7dede}
button.danger:hover{background:#ffe8e9}
.create-card{border:1px solid #dcebe5;border-top:3px solid #0b9b75;background:#fff;box-shadow:var(--shadow);padding:27px 29px 24px}
.create-card:hover{border-color:#c9e6da;box-shadow:var(--shadow-hover)}
.create-heading{margin-bottom:22px}
.create-heading h2{font-size:22px!important;color:#18384a}
.create-heading p{color:#748797;font-size:13px}
.eyebrow{color:#0b9471;letter-spacing:1.5px}
.create-icon{width:46px;height:46px;flex-basis:46px;border-radius:13px;background:#e8f8f1;color:#0b9471;box-shadow:none;font-size:27px}
.create-form{gap:18px 19px}
.create-form label{color:#334e60;font-size:12px}
.create-form input{min-height:46px;padding:11px 13px;border:1px solid #dbe5ec;border-radius:10px;font-size:14px}
.create-form input:focus{border-color:#0b9b75;box-shadow:0 0 0 3px rgba(16,185,129,.13)}
.create-form small{color:#8191a0;font-size:11px}
.generate-btn{min-height:46px!important;background:#eff8f4!important;color:#087f63!important;border:1px solid #d4eee2!important;border-radius:10px!important}
.generate-btn:hover{background:#e4f5ed!important}
.create-btn{min-height:48px;min-width:210px;padding:0 20px!important;background:#0b9b75!important;border-radius:10px!important;box-shadow:none!important;font-size:13px!important}
.create-btn:hover{background:#087f63!important;box-shadow:0 6px 16px rgba(8,127,99,.16)!important}
.helper-note{color:#7a8d9a;font-size:12px;font-weight:500}
.create-message{font-size:13px}
.card:has(#rows){padding:24px 25px}
.card:has(#rows) .row h2{font-size:18px}
.card:has(#rows) .row .sub{margin-top:4px;color:#7a8d9a}
.card:has(#rows) tbody#rows{gap:11px}
.card:has(#rows) tbody#rows tr{padding:16px;border-color:#e6edf1;border-radius:13px;box-shadow:none}
.card:has(#rows) tbody#rows tr:hover{background:#fbfdfc;border-color:#cfe8dd}
.card:has(#rows) tbody#rows td:nth-child(2){background:#f7f9fb;border-color:#edf1f4}
.card:has(#rows) tbody#rows td:nth-child(3):before,.card:has(#rows) tbody#rows td:nth-child(2):before{color:#8a9aa7;font-size:9px}
.card:has(#rows) tbody#rows td:nth-child(3) .metric{color:#1b3b4d;font-size:16px}
.pill{padding:5px 9px;font-size:10px;letter-spacing:.15px}
.online{background:#e8f8f1;color:#087f63}
.online:before{background:#10b981;box-shadow:0 0 0 3px rgba(16,185,129,.12)}
.offline{background:#f1f4f6;color:#748594}
.disabled{background:#fff5e9;color:#a76519}
.actions{gap:6px}
.card:has(#rows) tbody#rows td:nth-child(6) .actions button{padding:7px 9px;font-size:10px}
.login{max-width:440px;margin:10vh auto;padding:32px}
.login h2{font-size:22px}
.login form{margin-top:24px}
.login form button{width:100%;min-height:46px}
.config-box{border:1px solid #e4edf1;box-shadow:0 24px 70px #102b3b35}
.config-box h2{color:#1b3445}
.config-link{background:#f5f8fa;border-color:#e4ebef}
@media(max-width:760px){.wrap{padding:23px 16px 50px}.top{margin-bottom:20px}.grid{gap:11px}.grid .card{padding:17px;min-height:100px}.domain-card,.create-card,.card:has(#rows){padding:19px}.domain-controls .field{max-width:none}.create-heading h2{font-size:20px!important}}
@media(max-width:520px){.wrap{padding:17px 12px 38px}.brand{font-size:23px}.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.grid .card{padding:12px 10px;min-height:88px;border-radius:12px}.label{font-size:8px;letter-spacing:.55px}.stat{font-size:24px;margin-top:5px}.domain-card,.create-card,.card:has(#rows){padding:16px;border-radius:14px}.create-heading h2{font-size:19px!important}.create-heading p{font-size:12px}.create-icon{width:39px;height:39px;flex-basis:39px}.create-form{gap:15px}.card:has(#rows) tbody#rows tr{padding:13px}.card:has(#rows) tbody#rows td:nth-child(6) .actions button{flex:1 1 30%}}
@media(prefers-reduced-motion:reduce){.card{transition:none}}


/* Full account-management table: every configured limit and usage field is visible. */
.card:has(#rows) .table-wrap{overflow-x:auto;overflow-y:hidden;border:1px solid #e5edf2;border-radius:13px;background:#fff}
.card:has(#rows) table{display:table;width:100%;min-width:1120px;border-collapse:separate;border-spacing:0;background:#fff}
.card:has(#rows) thead{display:table-header-group}
.card:has(#rows) thead th{padding:13px 12px;background:#f5f8fa;color:#718394;font-size:9px;letter-spacing:.8px;border-bottom:1px solid #e7edf1}
.card:has(#rows) tbody#rows{display:table-row-group}
.card:has(#rows) tbody#rows tr{display:table-row;padding:0;border:0;border-radius:0;background:#fff;box-shadow:none}
.card:has(#rows) tbody#rows tr:hover{background:#f8fcfa}
.card:has(#rows) tbody#rows td{display:table-cell;padding:14px 12px;border-bottom:1px solid #edf1f4;vertical-align:middle;font-size:12px}
.card:has(#rows) tbody#rows td:nth-child(n){grid-column:auto;grid-row:auto;min-width:0;padding:14px 12px;border-radius:0;background:transparent}
.card:has(#rows) tbody#rows td:before{content:none!important}
.card:has(#rows) tbody#rows td:nth-child(1){min-width:105px}
.card:has(#rows) tbody#rows td:nth-child(2) code{min-width:170px;max-width:190px;font-size:10px}
.card:has(#rows) tbody#rows td:nth-child(3){min-width:115px}
.card:has(#rows) tbody#rows td:nth-child(4){min-width:115px;max-width:155px}
.card:has(#rows) tbody#rows td:nth-child(5){min-width:130px}
.card:has(#rows) tbody#rows td:nth-child(6){min-width:135px}
.card:has(#rows) tbody#rows td:nth-child(7),.card:has(#rows) tbody#rows td:nth-child(8){min-width:95px}
.card:has(#rows) tbody#rows td:nth-child(9){min-width:225px}
.card:has(#rows) tbody#rows td:nth-child(9) .actions{max-width:250px;gap:5px}
.card:has(#rows) tbody#rows td:nth-child(9) .actions button{padding:6px 8px;font-size:10px}
.card:has(#rows) tbody#rows td .metric{font-size:12px;font-variant-numeric:tabular-nums}
.card:has(#rows) tbody#rows td .sub{display:block;max-width:180px;overflow-wrap:anywhere;color:#82919e;font-size:10px;line-height:1.4}
.card:has(#rows) tbody#rows tr:has(td[colspan]){display:table-row;text-align:center;padding:0}
.card:has(#rows) tbody#rows tr:has(td[colspan]) td{display:table-cell;padding:28px}
@media(max-width:760px){
 .card:has(#rows) .table-wrap{overflow:visible;border:0;background:transparent}
 .card:has(#rows) table{display:block;min-width:0;width:100%;background:transparent}
 .card:has(#rows) thead{display:none}
 .card:has(#rows) tbody#rows{display:grid;grid-template-columns:1fr;gap:12px}
 .card:has(#rows) tbody#rows tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:15px;border:1px solid #e5edf2;border-radius:13px;background:#fff;box-shadow:0 3px 12px rgba(22,43,62,.035)}
 .card:has(#rows) tbody#rows tr:hover{background:#fff}
 .card:has(#rows) tbody#rows td{display:block;min-width:0!important;max-width:none;padding:0!important;border:0!important;background:transparent!important;font-size:12px}
 .card:has(#rows) tbody#rows td:before{content:attr(data-label)!important;display:block;margin-bottom:5px;color:#8796a3;font-size:9px;letter-spacing:.7px;font-weight:800}
 .card:has(#rows) tbody#rows td:nth-child(1),.card:has(#rows) tbody#rows td:nth-child(2),.card:has(#rows) tbody#rows td:nth-child(9){grid-column:1/-1}
 .card:has(#rows) tbody#rows td:nth-child(1){padding-bottom:10px!important;border-bottom:1px solid #edf1f4!important}
 .card:has(#rows) tbody#rows td:nth-child(2){padding:9px 10px!important;background:#f6f9fb!important;border:1px solid #edf1f4!important;border-radius:8px}
 .card:has(#rows) tbody#rows td:nth-child(2) code{min-width:0;max-width:100%;font-size:10px;background:transparent;padding:0}
 .card:has(#rows) tbody#rows td:nth-child(9){padding-top:10px!important;border-top:1px solid #edf1f4!important}
 .card:has(#rows) tbody#rows td:nth-child(9) .actions{max-width:none;gap:6px}
 .card:has(#rows) tbody#rows td:nth-child(9) .actions button{flex:1 1 auto;padding:8px 9px;font-size:10px}
 .card:has(#rows) tbody#rows tr:has(td[colspan]){display:block;text-align:center;padding:22px}
 .card:has(#rows) tbody#rows tr:has(td[colspan]) td{display:block;padding:0!important}
}


/* Responsive layout hardening (main/Cloudflare dashboard) */
html,body{width:100%;max-width:100%;overflow-x:hidden}
img,svg,canvas{max-width:100%}
button,input,select{max-width:100%;min-height:42px}
button{touch-action:manipulation}
:focus-visible{outline:3px solid rgba(8,127,99,.32);outline-offset:2px}
.wrap{width:min(100%,1260px);min-width:0}
.top{gap:14px;flex-wrap:wrap}
.top>*{min-width:0}
.grid>*{min-width:0}
.card,.domain-card,.create-card{min-width:0}
.row,.domain-controls,.create-submit,.create-heading{min-width:0}
.field{min-width:0}
input,select{min-width:0}
.table-wrap{max-width:100%;overscroll-behavior-x:contain}
.card:has(#rows) .table-wrap{width:100%;overflow:visible}
.card:has(#rows) table{display:block;width:100%;min-width:0}
.card:has(#rows) tbody#rows{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.card:has(#rows) tbody#rows tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;gap:12px;padding:17px;min-width:0;border:1px solid var(--line);border-radius:14px;background:#fff;box-shadow:var(--shadow)}
.card:has(#rows) tbody#rows td{display:block;min-width:0;width:auto;padding:0;border:0;white-space:normal;overflow-wrap:anywhere}
.card:has(#rows) tbody#rows td:before{content:attr(data-label);display:block;margin:0 0 5px;color:var(--muted);font-size:10px;font-weight:800;letter-spacing:.8px;text-transform:uppercase}
.card:has(#rows) tbody#rows td:nth-child(1){grid-column:1/-1}
.card:has(#rows) tbody#rows td:nth-child(2){grid-column:1/-1;padding:10px;background:#f6faf8;border-radius:8px}
.card:has(#rows) tbody#rows td:nth-child(2) code{display:block;max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere}
.card:has(#rows) tbody#rows td:nth-child(9){grid-column:1/-1;padding-top:11px;border-top:1px solid var(--line)}
.card:has(#rows) tbody#rows td:nth-child(9) .actions{display:flex;flex-wrap:wrap;gap:7px}
.card:has(#rows) tbody#rows td:nth-child(9) button{flex:1 1 auto;min-width:105px}
.card:has(#rows) tbody#rows tr:has(td[colspan]){display:block;grid-column:1/-1}
.config-modal{overflow-y:auto;align-items:center}
.config-box{max-height:calc(100dvh - 36px);overflow-y:auto;min-width:0}
.config-link{overflow-wrap:anywhere;word-break:break-word}
@media(max-width:900px){
 .wrap{padding:26px 18px 52px}
 .grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 .domain-controls{align-items:stretch}
 .domain-controls .field{flex:1 1 240px;max-width:none;min-width:0}
 .create-form{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:640px){
 .wrap{padding:19px 13px 38px}
 .top{align-items:flex-start;margin-bottom:19px}
 .brand{font-size:23px}
 .top .sub{letter-spacing:1.4px}
 .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 .grid .card{padding:15px;min-height:94px}
 .stat{font-size:27px;overflow-wrap:anywhere}
 .card,.domain-card,.create-card{padding:17px;border-radius:14px}
 .card h2{font-size:17px}
 .domain-controls{display:grid;grid-template-columns:minmax(0,1fr);gap:11px}
 .domain-controls .field{width:100%;max-width:none}
 .domain-controls>button{width:100%}
 .create-heading{gap:10px}
 .create-heading h2{font-size:20px!important}
 .create-form{grid-template-columns:minmax(0,1fr);gap:14px}
 .uuid-field,.create-submit{grid-column:1}
 .uuid-control{flex-direction:column}
 .uuid-control input,.uuid-control button{width:100%}
 .create-submit{align-items:stretch;flex-direction:column}
 .create-btn{width:100%;min-width:0}
 .row{align-items:stretch}
 .row>.field{flex:1 1 100%}
 .row>button{width:100%}
 .card:has(#rows) tbody#rows{grid-template-columns:minmax(0,1fr)}
 .card:has(#rows) tbody#rows tr{padding:14px;gap:10px}
 .card:has(#rows) tbody#rows td:nth-child(9) button{min-width:0;flex:1 1 calc(50% - 7px)}
 .config-modal{padding:10px;align-items:flex-start}
 .config-box{width:100%;padding:17px;max-height:calc(100dvh - 20px);margin:auto 0}
 .config-qr{min-width:0;max-width:100%;padding:12px}
}
@media(max-width:380px){
 .wrap{padding-left:10px;padding-right:10px}
 .grid{grid-template-columns:minmax(0,1fr)}
 .brand{font-size:21px}
 .card:has(#rows) tbody#rows td:nth-child(9) button{flex-basis:100%}
}
@media(prefers-reduced-motion:reduce){
 *,*:before,*:after{scroll-behavior:auto!important;animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}
}

#notice{position:sticky;top:8px;z-index:6;background:#153b34;color:white;padding:14px;border-radius:14px}
#search{max-width:280px}#members select{max-width:180px}.config-qr img{max-width:100%;height:auto}
#rows td,#members td{overflow-wrap:anywhere}#members tr{grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}
.card:has(#rows) thead{display:none}
.card:has(#rows) tbody#rows td:before{content:attr(data-label)!important}
.card:has(#rows) tbody#rows td[colspan]:before{content:none!important}
.card:has(#rows) .table-wrap{border:0}
#vpnSniHost,#members select{background:white;display:block;border:1px solid var(--line);border-radius:10px;padding:10px;color:var(--ink);width:100%;margin-bottom:6px}
#members select{min-width:120px}
@media(max-width:680px){
.card:has(#members) table,.card:has(#members) tbody,.card:has(#members) tr,.card:has(#members) td{display:block;width:100%;min-width:0;white-space:normal}
.card:has(#members) thead{display:none}
.card:has(#members) td:before{content:attr(data-label);display:block;color:var(--muted);font-size:11px}
}
/* Shared PN-CAM palette and responsive management views */
:root{--bg:#F0FFFF;--orange:#ff9000;--ink:#102e38;--line:#c8e0e2;--muted:#48636b;--mint:var(--orange);--mint-dark:#984600;--mint-soft:#fff2de;--shadow:0 6px 22px #12394108}
body{font-family:Manrope,system-ui,sans-serif;background:radial-gradient(#20748016 .85px,transparent 1px) center/20px 20px,var(--bg)}
.top{align-items:center;border-color:var(--line);margin-bottom:22px;padding-bottom:18px}
.brand{display:flex;align-items:center}.brand svg{margin-right:9px}.brand span{color:#af4c00}
.top .sub{margin-left:43px;color:var(--muted);letter-spacing:1.3px}
h1{font-size:clamp(24px,4vw,34px);letter-spacing:-.04em;margin:0 0 18px}
.card,.top,.grid .card{animation:none;backdrop-filter:none}
.card,.create-card{border:1px solid var(--line);box-shadow:var(--shadow)}
.card:hover,button:hover{transform:none}
.label,.helper-note,.create-form small,.create-heading p,.card:has(#rows) .row .sub{color:var(--muted)}
.grid .card{min-height:0;border-radius:16px}
.grid .card:after{background:none;right:-22px;top:auto;bottom:-40px;border:1px solid #ff900055;box-shadow:0 0 0 12px #ff900013,0 0 0 25px #ff90000c}
.grid .card:nth-child(2){background:#103541;border-color:#103541}
.grid .card:nth-child(2) .label{color:#d2fafa}.grid .card:nth-child(2) .stat{color:var(--orange)}
.stat{font-variant-numeric:tabular-nums;line-height:1.2}
#views{display:flex;gap:6px;flex-wrap:wrap;margin:24px 0 16px}
button,.create-btn,.login button,#views button:last-child{background:var(--orange)!important;color:var(--ink);box-shadow:none}
button:hover,.create-btn:hover,.login button:hover{background:#ffac42!important;color:var(--ink)}
button.secondary,#views button{background:white!important;color:var(--ink);border:1px solid var(--line)}
button.secondary:hover,#views button:hover{background:#fff3df!important;border-color:#ff9000}
button.danger{background:#fff1f1!important;color:#a12936}
#views button{min-height:44px;font-size:14px;padding:9px 18px}
#views button:last-child{margin-left:auto;border-color:var(--orange)}
#views button[aria-pressed=true]{background:var(--ink)!important;color:white;border-color:var(--ink)}
#views button:last-child[aria-pressed=true]{background:var(--ink)!important}
.create-icon,.generate-btn{color:#954400!important;background:#fff3de!important;border-color:#ffdbab!important}
.eyebrow,.config-link{color:#994400}
input:focus,.create-form input:focus,select:focus,button:focus-visible{outline:3px solid #ff900068;outline-offset:2px;border-color:#b55700;box-shadow:none}
.login{margin:5vh auto;max-width:470px;padding:clamp(18px,5vw,36px)}
.lock{height:clamp(90px,18svh,165px);background:url("data:image/svg+xml,${encodeURIComponent(shield)}") center/contain no-repeat,radial-gradient(ellipse,#cff8fc,transparent 70%);margin-bottom:16px}
.login h2,.login p{text-align:center}.login h2{font-size:25px}.login input{font-size:16px;min-height:46px}
#configAccount{overflow-wrap:anywhere}
#accountsView .row{gap:12px}#search{margin-left:auto}
#accountsView tbody#rows tr td .sub,#accountsView tbody#rows tr td:before{color:var(--muted);font-size:11px}
#accountsView tbody#rows tr td:nth-child(2):before,#accountsView tbody#rows tr td:nth-child(3):before{color:var(--muted);font-size:11px}
#accountsView tbody#rows tr td:nth-child(2) code{font-size:12px}
#search::placeholder{color:var(--muted)}
.create-btn{color:var(--ink)!important}
@media(min-width:901px){
 #accountsView tbody#rows tr:only-child{grid-column:1/-1;grid-template-columns:repeat(4,minmax(0,1fr))}
 #accountsView tbody#rows tr:only-child td:nth-child(1){grid-column:span 2}
 #accountsView tbody#rows tr:only-child td:nth-child(2){grid-column:span 2}
 #accountsView tbody#rows tr:only-child td:nth-child(9) .actions{max-width:none}
 #accountsView tbody#rows tr:only-child td[colspan]{grid-column:1/-1}
}
#accountsView tbody#rows tr td .actions button{font-size:12px;padding:8px 10px}
@media(max-width:900px){
 .grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
 .grid .card{padding:14px}.label{font-size:10px;letter-spacing:.4px}
 #views{display:grid;grid-template-columns:1fr 1fr}
 #views button{margin:0!important;font-size:13px;padding:8px 4px}
 #accountsView,#membersView{padding:14px}
 #search{max-width:none;width:100%}
 input,select,.create-form input{font-size:16px}
 #accountsView tbody#rows tr td .actions button,#members button{min-height:42px}
}
@media(max-width:520px){
 .grid .card{padding:12px 8px}.grid .label{min-height:30px;overflow-wrap:anywhere;font-size:9px}
 .grid .stat{font-size:23px}.grid .card:after{display:none}
 .top .sub{font-size:9px}.top button{padding:10px}
}
@media(max-width:350px){.grid{grid-template-columns:1fr}.grid .label{min-height:0}.grid .card{display:flex;align-items:center;justify-content:space-between}.grid .stat{margin:0}}
</style></head><body><main class="wrap">
<header class="top"><div><div class="brand">${brandIcon}PN-<span>CAM</span></div><div class="sub">ADMIN CONSOLE</div></div><button id="logout" class="secondary hidden">Sign out</button></header><p id="notice" role="status" class="hidden"></p>
<section id="login" class="card login"><div class="lock" aria-hidden="true"></div><h2>Administrator login</h2><p class="muted">Sign in to manage VPN accounts and simultaneous device limits.</p><form id="adminForm"><label for="username">Username</label><input id="username" autocomplete="username" required maxlength="128"><label for="password">Admin password</label><input id="password" type="password" autocomplete="current-password" required><p><button>Sign in</button></p></form><div id="loginError" class="error"></div></section>
<section id="panel" class="hidden"><h1>VPN overview</h1><div class="grid"><div class="card"><div class="label">TOTAL ACCOUNTS</div><div class="stat" id="total">0</div></div><div class="card"><div class="label">ONLINE CONNECTIONS</div><div class="stat" id="online">0</div></div><div class="card"><div class="label">ENABLED ACCOUNTS</div><div class="stat" id="enabled">0</div></div></div>
<nav id="views" aria-label="Administration">
  <button aria-controls="accountsView" aria-pressed="true">Accounts</button>
  <button aria-controls="membersView" aria-pressed="false">Telegram members</button>
  <button aria-controls="settingsView" aria-pressed="false">Settings</button>
  <button aria-controls="createView" aria-pressed="false">+ New account</button>
</nav>
<section id="settingsView" class="card domain-card hidden"><div><h2>VPN Connection Settings</h2><p class="muted">Manually assign the VPN server address and choose the Cloudflare custom domain for TLS SNI and WebSocket Host.</p></div><div class="domain-controls"><div class="field"><label for="vpnAddress">VPN Address</label><input id="vpnAddress" type="text" value="104.18.36.89" placeholder="VPN server IP or hostname" autocomplete="off" spellcheck="false" required></div><div class="field"><label for="vpnSniHost">TLS SNI / WebSocket Host</label><select id="vpnSniHost" required><option value="">Loading Worker custom domains…</option></select><small>Choose an enabled custom domain attached to this Worker. SNI and WebSocket Host will use the same domain.</small></div><button type="button" id="saveVpnHost">Save settings</button></div><p id="vpnHostMessage" class="muted" role="status" aria-live="polite">Port 443 · TLS · WebSocket /ws. These values are used for every generated VLESS link and QR code.</p>
<h2 style="margin-top:24px">KHPAY · ABA KHQR</h2>
<p class="muted">Check the connection, payment link and checkout settings without creating a QR or charging a customer.</p>
<button type="button" id="checkKhpay" class="secondary">Test connection</button>
<p id="khpayStatus" role="status" style="overflow-wrap:anywhere"></p>
</section>
<section id="createView" class="card create-card hidden"><div class="create-heading"><div><span class="eyebrow">ACCOUNT MANAGEMENT</span><h2>Create VPN account</h2><p>Set up a new VPN identity and choose the maximum simultaneous connections.</p></div><span class="create-icon" aria-hidden="true">＋</span></div><form id="createForm" class="create-form"><div class="field uuid-field"><label for="uuid">VPN UUID</label><div class="uuid-control"><input id="uuid" placeholder="A UUID will be generated automatically" autocomplete="off" spellcheck="false"><button type="button" class="secondary generate-btn" id="generateUuid">↻ Generate UUID</button></div><small>Unique identifier used by the VPN client.</small></div><div class="field"><label for="deviceLimit">Simultaneous connection limit</label><input id="deviceLimit" max="65535" type="number" min="1" step="1" value="1" required><small>Enter a positive whole number.</small></div><div class="field"><label for="clientIpLimit">Allowed client IPs</label><input id="clientIpLimit" type="number" min="0" max="65535" step="1" value="0"><small>0 = unlimited. 1 = one live public IP at a time.</small></div><div class="field"><label for="name">Account name</label><input id="name" required placeholder="e.g. User 01" maxlength="64"></div><div class="field"><label for="validityDays">Validity (days)</label><input id="validityDays" type="number" min="0" max="36500" step="1" value="0"><small>0 = unlimited. Countdown starts at first VPN admission.</small></div><div class="field"><label for="bandwidthLimitGb">Bandwidth quota (GB)</label><input id="bandwidthLimitGb" type="number" min="0" max="1000000" step="0.1" value="0"><small>0 = unlimited. Total upload + download.</small></div><div class="create-submit"><button type="submit" class="create-btn">Create VPN account <span aria-hidden="true">→</span></button><p class="helper-note">Connection, expiry and bandwidth limits are enforced by the Worker.</p></div></form><p id="message" class="create-message" role="status" aria-live="polite"></p></section>
<div id="accountsView" class="card" style="margin-top:18px"><div class="row" style="justify-content:space-between"><div><h2 style="margin:0">Accounts</h2><div class="sub">Online sessions are counted against each account's connection limit.</div></div><input type="search" id="search" placeholder="Search name or UUID" aria-label="Search accounts"><button class="secondary" id="refresh">Refresh</button></div><div class="table-wrap"><table><thead><tr><th>Account</th><th>VPN UUID</th><th>Connections</th><th>Client IPs</th><th>Expiry</th><th>Bandwidth</th><th>Account status</th><th>Connection</th><th>Actions</th></tr></thead><tbody id="rows"></tbody></table></div></div><section id="membersView" class="card hidden" style="margin-top:18px"><h2>Telegram members</h2><p class="muted">Trials and purchases activate automatically. Link an existing manual account only when needed.</p><div class="table-wrap"><table><thead><tr><th>Member</th><th>Telegram ID</th><th>VPN account</th><th>Plan</th><th>Actions</th></tr></thead><tbody id="members"></tbody></table></div></section><div id="configModal" class="config-modal hidden" role="dialog" aria-modal="true" aria-labelledby="configTitle"><div class="config-box"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 id="configTitle">VLESS client configuration</h2><button class="secondary" id="closeConfig">Close</button></div><p id="configAccount" class="sub"></p><div id="configQr" class="config-qr"></div><a id="configLink" class="config-link" href="#" target="_blank" rel="noopener"></a><div class="config-actions"><button id="copyConfig">Copy VLESS link</button><button id="copyUuid" class="secondary">Copy UUID</button></div><p class="config-note">Scan the QR code or import the VLESS share link in a compatible client. The link contains the account UUID; keep it private. Disabled accounts cannot connect.</p></div></div></section></main>
<script nonce="${nonce}">
const $=id=>document.getElementById(id);
const visible=(id,on)=>$(id).classList.toggle("hidden",!on);
const el=(tag,value,cls)=>{const e=document.createElement(tag);if(value!=null)e.textContent=value;if(cls)e.className=cls;return e};
let accounts=[],members=[],plans=[],live=[],active=false,polling=false,selected="",noticeTimer;
function notice(message){
  $("notice").textContent=message;
  visible("notice",!!message);
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>visible("notice",false),8000);
}
function login(){
  active=false;accounts=[];members=[];live=[];
  $("rows").replaceChildren();$("members").replaceChildren();closeConfig();
  visible("panel",false);visible("logout",false);visible("login",true);
}
async function api(path,method="GET",data){
  const res=await fetch("/api/portal/"+path,{method,credentials:"same-origin",cache:"no-store",
    headers:data?{"Content-Type":"application/json"}:{},body:JSON.stringify(data)});
  if(res.status===401||res.status===403)login();
  const d=await res.json();
  if(!res.ok)throw Object.assign(Error(d.error||"Request failed"),{status:res.status});
  return d;
}
function action(fn){
  return async e=>{
    e.preventDefault();
    const target=e.submitter||e.currentTarget;
    target.disabled=true;
    try{await fn()}catch(err){notice(err.message)}finally{target.disabled=false}
  };
}
function btn(label,fn,cls="secondary"){
  const b=el("button",label,cls);b.type="button";b.onclick=action(fn);return b;
}
function td(row,label,value){
  const c=el("td",value);c.dataset.label=label;row.append(c);return c;
}
const date=t=>new Date(t*1000).toLocaleString("en-GB",{timeZone:"Asia/Phnom_Penh"});
const gb=n=>(n/1e9).toFixed(2)+" GB";
const endpoint=a=>"admin/accounts/"+a.uuid;
async function change(a,data){
  await api(endpoint(a),"PATCH",data);await load();
}
async function suspend(m){
  if(!confirm((m.blocked?"Resume ":"Suspend ")+m.name+"?"))return;
  await api("admin/members/"+m.telegram_sub+"/suspension","POST",{blocked:!m.blocked});await load();
}
function edit(cell,a,key,label,current){
  if(a.telegram_sub!=null)return;
  cell.append(" ",btn("Change",async()=>{
    const value=prompt(label,String(current));
    if(value===null||!value.trim())return;
    const data={[key]:Number(value)};
    if(key==="validityDays"&&a.first_used)data.restartValidity=confirm("Restart the countdown on next use? Cancel keeps the original start date.");
    await change(a,data);
  }));
}
async function stop(a,mode){
  if(!confirm("End current sessions for "+a.name+"? Connections may take up to 30 seconds to close. Clients can reconnect."))return;
  await api(endpoint(a)+"/"+mode,"POST",{});notice("Session renewals revoked. IPs release after the final connection closes.");
  await refreshLive();
}
function render(){
  const rows=$("rows"),term=$("search").value.toLowerCase().trim();
  const groups=new Map();
  for(const item of live){
    if(!groups.has(item.uuid))groups.set(item.uuid,[]);
    groups.get(item.uuid).push(item);
  }
  $("total").textContent=accounts.length;
  $("enabled").textContent=accounts.filter(a=>!a.blocked).length;
  $("online").textContent=live.reduce((sum,x)=>sum+x.connections,0);
  rows.replaceChildren();
  for(const a of accounts){
    if(!(a.name+" "+a.uuid).toLowerCase().includes(term))continue;
    const ips=groups.get(a.uuid)||[],count=ips.reduce((sum,x)=>sum+x.connections,0);
    const row=el("tr"),manual=a.telegram_sub==null;
    const account=td(row,"Account");
    account.append(el("b",a.name),el("span",manual?"Manual":"Telegram · "+a.plan_id,"sub account-date"));
    td(row,"VPN UUID").append(el("code",a.uuid));
    const connections=td(row,"Connections",count+" / "+a.connection_limit);
    edit(connections,a,"deviceLimit","Simultaneous connections (1–65535)",a.connection_limit);
    const ip=td(row,"Client IPs",ips.length+" / "+(a.ip_limit||"Unlimited"));
    edit(ip,a,"clientIpLimit","Public IP limit (0 for unlimited)",a.ip_limit);
    ip.append(el("span",ips.map(x=>x.ip+" × "+x.connections).join(", ")||"No active IPs","sub account-date"));
    const expires=td(row,"Expiry",a.expires_at?date(a.expires_at):a.validity_days?"Starts on first use":"No expiry");
    edit(expires,a,"validityDays","Validity in days (0 for unlimited)",a.validity_days);
    if(a.validity_days)expires.append(el("span",a.validity_days+" days","sub account-date"));
    const usage=td(row,"Bandwidth",gb(a.used)+" / "+(a.quota_bytes?gb(a.quota_bytes):"Unlimited"));
    edit(usage,a,"bandwidthLimitGb","Quota in GB (0 for unlimited)",a.quota_bytes/1e9);
    usage.append(el("span","Used + reserved","sub account-date"));
    const status=a.blocked?"Disabled":a.expires_at&&a.expires_at*1000<=Date.now()?"Expired":a.quota_bytes&&a.used>=a.quota_bytes?"Quota reached":"Enabled";
    td(row,"Account status").append(el("span",status,"pill "+(status==="Enabled"?"online":"disabled")));
    td(row,"Connection").append(el("span",count?"Online":"Offline","pill "+(count?"online":"offline")));
    const buttons=el("div",null,"actions");td(row,"Actions").append(buttons);
    buttons.append(btn("Reset IPs",()=>stop(a,"reset-ips")),btn("Config / QR",()=>config(a)),
      btn(a.blocked?"Enable":"Disable",()=>manual?change(a,{enabled:!!a.blocked}):suspend(a)));
    if(count)buttons.append(btn("Disconnect all",()=>stop(a,"disconnect"),"danger"));
    if(manual)buttons.append(btn("Rename",async()=>{const name=prompt("Account name",a.name);if(name)await change(a,{name})}),
      btn("Delete",async()=>{if(confirm("Delete "+a.name+" and revoke its VPN link?")){await api(endpoint(a),"DELETE");await load()}},"danger"));
    rows.append(row);
  }
  if(!rows.children.length){const row=el("tr");td(row,"Accounts",term?"No matching accounts":"No accounts yet.").colSpan=9;rows.append(row)}
}
function renderMembers(){
  const rows=$("members");rows.replaceChildren();
  for(const m of members){
    const row=el("tr");rows.append(row);
    td(row,"Member",m.display_name);td(row,"Telegram ID",m.telegram_sub);
    if(m.revision!=null){
      td(row,"VPN account",m.vpn_uuid);td(row,"Plan",m.plan_id+" · "+date(m.expires_at));
      td(row,"Actions").append(btn(m.blocked?"Resume":"Suspend",()=>suspend({...m,name:m.display_name})));
    }else{
      const choices=el("select"),plan=el("select");
      choices.add(new Option("Select account",""));
      for(const a of accounts)if(a.telegram_sub==null)choices.add(new Option(a.name+" · "+a.uuid.slice(0,8),a.uuid));
      for(const p of plans)plan.add(new Option(p.label,p.id));
      choices.value=m.vpn_uuid||"";plan.value=m.plan_id||"14d";
      const accountCell=td(row,"VPN account");accountCell.append(choices);
      if(m.vpn_uuid&&!choices.value)accountCell.append(el("small","Existing link · "+m.vpn_uuid));
      td(row,"Plan").append(plan);
      td(row,"Actions").append(btn("Link",async()=>{
        if(!choices.value)throw Error("Choose a manual account");
        if(confirm("Link this VPN to "+m.display_name+"?")){
          await api("admin/members/"+m.telegram_sub+"/link","POST",{uuid:choices.value,planId:plan.value});await load();
        }
      }));
    }
  }
  if(!members.length){const row=el("tr");td(row,"Members","No Telegram members yet.").colSpan=5;rows.append(row)}
}
async function load(){
  const [data,people,state]=await Promise.all([api("admin/accounts"),api("admin/members"),api("admin/live")]);
  if(!active)return;
  accounts=data.accounts;members=people.members;plans=people.plans;live=state.live;
  render();renderMembers();
  if(!people.managed)notice("Gateway disabled. Enable managed mode before connecting clients.");
}
async function refreshLive(){
  if(!active||polling||document.hidden)return;
  polling=true;
  try{
    const [state,data]=await Promise.all([api("admin/live"),api("admin/accounts")]);
    if(active){
      const changed=JSON.stringify(live)!==JSON.stringify(state.live)||JSON.stringify(accounts)!==JSON.stringify(data.accounts);
      live=state.live;accounts=data.accounts;
      if(changed||$("online").textContent==="—")render();
    }
  }catch(e){$("online").textContent="—";notice(e.message)}
  finally{polling=false}
}
async function config(a){
  const data=await api(endpoint(a)+"/config");
  selected=a.uuid;
  $("configAccount").textContent=a.name+" · "+decodeURIComponent(new URL(data.link).hash.slice(1))+(a.blocked?" · Disabled":"");
  $("configLink").href=data.link;$("configLink").textContent=data.link;
  const img=el("img");img.alt="VLESS QR code";img.src=data.image;
  $("configQr").replaceChildren(img);visible("configModal",true);$("closeConfig").focus();
}
function closeConfig(){
  selected="";visible("configModal",false);$("configQr").replaceChildren();
  $("configLink").removeAttribute("href");$("configLink").textContent="";
}
$("closeConfig").onclick=closeConfig;
$("configModal").onclick=e=>{if(e.target===$("configModal"))closeConfig()};
document.onkeydown=e=>{if(e.key==="Escape")closeConfig()};
for(const id of ["copyUuid","copyConfig"])$(id).onclick=action(async()=>{
  await navigator.clipboard.writeText(id==="copyUuid"?selected:$("configLink").textContent);
  const label=$(id).textContent;$(id).textContent="Copied";setTimeout(()=>$(id).textContent=label,1400);
});
function showView(id){
  for(const button of $("views").children){
    const target=button.getAttribute("aria-controls");
    button.setAttribute("aria-pressed",String(target===id));
    visible(target,target===id);
  }
}
for(const button of $("views").children)button.onclick=()=>showView(button.getAttribute("aria-controls"));
async function boot(){
  await api("admin/me");
  active=true;visible("login",false);visible("panel",true);visible("logout",true);
  const cfg=await api("admin/settings");
  $("vpnAddress").value=cfg.address;$("vpnSniHost").replaceChildren();
  for(const host of cfg.hosts)$("vpnSniHost").add(new Option(host,host));
  $("vpnSniHost").value=cfg.host;
  await load();
}
$("adminForm").onsubmit=action(async()=>{
 await api("login/admin","POST",{username:$("username").value,password:$("password").value});
 $("password").value="";await boot();
});
$("logout").onclick=action(async()=>{await api("admin/logout","POST",{});location.reload()});
$("generateUuid").onclick=()=>$("uuid").value=crypto.randomUUID();
$("generateUuid").click();
$("checkKhpay").onclick=action(async()=>{
  const line=$("khpayStatus");
  line.textContent="Checking KHPAY…";
  try{
    const data=await api("admin/khpay");
    const issues=[];
    if(!data.payway_link_set)issues.push("Add a PayWay link in KHPAY");
    if(!data.aba_available)issues.push("ABA unavailable");
    if(!data.webhookConfigured)issues.push("Missing webhook secret");
    if(!data.migrated)issues.push("Apply upgrade-khpay.sql");
    if(!data.live)issues.push("Checkout disabled");
    line.textContent=["Connected",data.plan,"Today "+(data.usage.today??"—"),"This month "+(data.usage.month??"—"),
      ...(issues.length?issues:["Live checkout enabled"]),"Webhook URL "+data.callback].filter(Boolean).join(" · ");
  }catch(error){line.textContent=error.message;}
});
$("saveVpnHost").onclick=action(async()=>{
 await api("admin/settings","PUT",{address:$("vpnAddress").value.trim().toLowerCase(),host:$("vpnSniHost").value});
 notice("Settings saved for new links and QR codes.");
});
$("createForm").onsubmit=action(async()=>{
 const data={name:$("name").value.trim(),uuid:$("uuid").value.trim()||crypto.randomUUID()};
 for(const k of ["deviceLimit","clientIpLimit","validityDays","bandwidthLimitGb"])data[k]=Number($(k).value);
 await api("admin/accounts","POST",data);
 $("createForm").reset();$("generateUuid").click();$("search").value="";await load();showView("accountsView");$("views").scrollIntoView({block:"nearest"});notice("Account created.");
});
$("search").oninput=render;
$("refresh").onclick=action(load);
document.addEventListener("visibilitychange",refreshLive);
setInterval(refreshLive,5000);
boot().catch(e=>{if(e.status!==401)notice(e.message)});
</script></body></html>`,{headers:{
   "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
   "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
   "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; font-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
 }});
}
