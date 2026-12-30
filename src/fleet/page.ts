import {brandIcon,favicon} from "../portal/brand";
import {randomHex} from "../portal/crypto";
import font from "../portal/fonts/manrope.woff2?inline";
import {fleetClient} from "./client";

export const style=`
@font-face{font-family:Manrope;src:url(${font}) format('woff2');font-display:swap}
*{box-sizing:border-box}
:root{font:15px/1.55 Manrope,system-ui,sans-serif;color:#103339;background:#f0ffff;--edge:#d2e6e6;--deep:#005e58;--sub:#48666c}
body,h1,h2,h3,p{margin:0}body{background:linear-gradient(#fff9 50px,transparent 440px);min-height:100vh}
header{background:#fff;border-bottom:1px solid var(--edge)}
header>div,main{width:min(1190px,93%);margin:auto}
header>div,.line,.row,.controls,.logo{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header>div,.line{justify-content:space-between}header>div{padding:16px 0}.logo{font-size:19px;letter-spacing:-.6px;font-weight:850}
main{padding:34px 0 55px;display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
a{color:var(--deep);font-weight:750;text-underline-offset:4px}
button,input,select,textarea{font:inherit;color:inherit;background:white;border:1px solid #b4d3d3;border-radius:11px;min-height:43px;min-width:0;padding:9px 13px;max-width:100%}
button{font-weight:750;cursor:pointer;background:#edfaf9;border-color:transparent;color:#075b55}
button:hover{border-color:#478b86}button:disabled{opacity:.52;cursor:default}
:focus-visible{outline:3px solid #057870;outline-offset:3px}.primary{background:#ff9000;color:#311d04}.danger{background:#fff0ec;color:#9c3221}
h1{letter-spacing:-1.4px;font-size:clamp(26px,4vw,37px)}h2{font-size:20px;letter-spacing:-.55px}h3{font-size:17px}
p,small,.hint{color:var(--sub)}small,.hint,time{font-size:13px}
.grid,.cards,.fields,.stats{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr))}
.stats{grid-template-columns:repeat(4,minmax(0,1fr))}.cards{grid-template-columns:repeat(auto-fit,minmax(min(100%,315px),1fr))}
section,article,.metric,.surface{background:white;border:1px solid var(--edge);border-radius:20px;padding:20px;min-width:0;overflow-wrap:anywhere}
section,.metric{box-shadow:0 5px 19px #1b6a7005}.metric strong{font-size:26px;display:block;letter-spacing:-1px;margin:6px 0}
.metric:first-child{background:#073e41;color:white}.metric:first-child small{color:#c3e7e3}
.metric span{font-size:13px;font-weight:750}.metric progress{width:100%;height:9px;margin:5px 0 7px}
progress{accent-color:#078378;max-width:100%}.metric:first-child progress{accent-color:#ff9000}
.badge{font-size:12px;font-weight:800;background:#def6ee;color:#086456;padding:5px 10px;border-radius:99px}
.warn,.notice{background:#fff3db;color:#804208}.notice{padding:12px 16px;border-radius:12px;overflow-wrap:anywhere}
.neutral{color:#48606b;background:#eff5f6}
.stack{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
article{border-radius:16px;padding:16px;background:#fcffff}
article .controls{gap:6px}article button{min-height:38px;padding:7px 11px;font-size:14px}
article h3{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
dl{margin:0;font-size:13px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
dt{color:var(--sub)}dd{margin:0;font-weight:800;font-size:15px}
.usage{display:grid;gap:6px}.usage progress{height:9px;width:100%}
summary{font-weight:750;cursor:pointer;color:var(--deep);padding:5px 0}
#games input:not([type=checkbox]),#games select{width:100%}
#games .ruleList{display:grid;gap:6px;max-height:200px;overflow:auto}
#games .ruleList .line{background:#f0ffff;border-radius:12px;padding:6px 10px}
#games .ruleList b{min-width:0;flex:1;overflow-wrap:anywhere}
#games .ruleList button{min-height:38px;padding:5px 9px}
#games .ruleList:empty{display:none}
#games label.row{align-items:center;display:grid;grid-template-columns:auto 1fr}
#games .catalog{font-size:13px;display:grid;gap:9px;margin:12px 0}
#games .catalog small{display:block}
details[open] summary{margin-bottom:12px}.rule{padding-top:13px;border-top:1px solid var(--edge)}
#alerts{max-height:310px;overflow:auto}
#alerts>div{border-bottom:1px solid var(--edge);padding:9px 0}
#alerts time{display:block;color:var(--sub)}
#quality{display:grid;gap:12px}
#quality .line h2{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
#quality h2 span{font-size:12px;letter-spacing:0}
#qualityHeader,.qualityRow{display:grid;grid-template-columns:minmax(130px,1.6fr) repeat(5,minmax(0,1fr));gap:12px;align-items:center}
#qualityHeader{font-size:13px;color:var(--sub);font-weight:700}
.qualityRow{border-top:1px solid var(--edge);padding:12px 0}
.qualityRow:last-child{padding-bottom:0}
.qualityName small{display:block}.qualityCell{font-variant-numeric:tabular-nums}
.qualityCell small{display:none}
.qualityIssue{color:#93460c;background:#fff2dc;border-radius:8px;padding:2px 8px}
#qualityNote{border-top:1px solid var(--edge);padding-top:10px}
@media(max-width:860px){
 #qualityHeader{display:none}
 .qualityRow{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 8px;align-items:start}
 .qualityName{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px}
 .qualityCell small{display:block;font-size:12px;margin-bottom:3px}
}
@media(max-width:480px){
 .qualityRow{grid-template-columns:repeat(6,minmax(0,1fr))}
 .qualityCell{grid-column:span 2}
 .qualityCell:nth-child(2),.qualityCell:nth-child(3){grid-column:span 3}
}
@media(max-width:340px){
 .qualityRow{grid-template-columns:repeat(2,minmax(0,1fr))}
 .qualityRow .qualityCell:nth-child(n){grid-column:span 1}
}
#bars{display:flex;align-items:flex-end;height:95px;border-bottom:1px solid var(--edge);gap:3px}
#bars svg{height:100%;width:100%}
label{display:grid;gap:5px;min-width:0;font-weight:650;font-size:14px}
label.row{display:flex}input[type=checkbox]{width:18px;min-height:18px;accent-color:#00766e}
dialog{width:min(590px,94%);max-height:90dvh;border:0;padding:23px;border-radius:20px;color:inherit;overflow-wrap:anywhere}
dialog::backdrop{background:#051b22a8}dialog form,.fields{margin-top:14px}
textarea{width:100%;font-family:monospace;resize:vertical;font-size:14px}
#code{font-family:monospace;width:100%}
#status{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:2;width:max-content;max-width:92%;padding:13px 17px;background:#133a40;color:white;border-radius:14px}
[hidden],#status:empty,#problem:empty{display:none!important}
@media(max-width:860px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.grid{grid-template-columns:minmax(0,1fr)}.metric strong{font-size:22px}}
@media(max-width:550px){section,dialog{padding:15px}.fields{grid-template-columns:minmax(0,1fr)}main{padding-top:20px;gap:12px}
.controls>*{flex:auto}.controls input,.controls select{width:100%}input,textarea,select{font-size:16px}
article{padding:12px}.metric{padding:13px}.stats{gap:8px}.metric strong{font-size:20px}.logo{font-size:16px}
article button{min-height:43px}dl{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:340px){.stats{grid-template-columns:minmax(0,1fr)}}
`;

export function fleetPage(){
  const nonce=randomHex(16);
  return new Response(`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Infrastructure · PN-CAM</title>${favicon}<style nonce="${nonce}">${style}</style></head><body>
<header><div><div class="logo">${brandIcon} PN-CAM <span class="badge neutral">Admin</span></div><a href="/admin">← Dashboard</a></div></header>
<main><div class="line"><div><h1>Infrastructure</h1><p>Choose relays for UDP, TCP fallback, games and checkout.</p></div>
<div class="controls"><button id="profiles" disabled>Games &amp; payments</button><button id="policy" disabled>Routing settings</button><button class="primary" id="add" disabled>+ Add VPS</button></div></div>
<div id="problem" class="notice" role="alert"></div>
<div class="line"><div class="row"><span class="badge" id="mode">Loading…</span><span id="updated" class="hint"></span></div>
<div class="row"><label class="row"><input id="live" type="checkbox" checked>Refresh every 30s</label><button id="refresh">Refresh</button></div></div>
<p class="hint" id="profileSummary"></p><div class="stats" id="stats"></div>
<section id="quality" aria-labelledby="qualityTitle">
<div class="line"><h2 id="qualityTitle">Connection quality <span class="badge neutral">Last 15 min</span></h2><small id="qualitySummary">Loading…</small></div>
<div id="qualityHeader" hidden><span>Server</span><span>VPS setup</span><span>Early DNS closes</span><span>Setup failures</span><span>Early UDP 443 closes</span><span>Switched here</span></div>
<div id="qualityRows"></div>
<small id="qualityNote" hidden>Setup averages a 1% sample of successful relay upgrades. Early closes count abnormal VPS disconnects before a reply in the first second on DNS or UDP 443. Switches count new connections received after repeated losses.</small>
</section>
<section class="stack"><div class="line"><h2>Relay servers</h2>
<div class="controls"><input type="search" id="search" placeholder="Name, host or region" aria-label="Find servers">
<select id="filter" aria-label="Filter servers"><option value="">All servers</option><option value="ok">Ready</option><option value="issue">Needs attention</option><option value="pending">Pending</option><option value="standby">Standby</option><option value="drain">Draining</option></select></div></div>
<div id="nodes" class="cards"></div><div class="line" id="nav"></div>
<small>Server traffic uses the VPS network counters since enrollment. The Container estimate uses settled payload in both directions. Verify billing with your providers.</small></section>
<div class="grid"><section class="stack"><h2>Capacity planning</h2><div id="bars"></div><div id="trend" class="stack"></div></section>
<section><h2>Recent alerts</h2><div id="alerts"></div></section></div>
<section class="stack"><div class="line"><h2>Monthly costs</h2><span class="badge neutral" id="automation"></span></div>
<div id="costs"></div><div id="orders" class="stack"></div></section>
</main><div id="status" role="status"></div>
<dialog id="modal" aria-labelledby="heading"><div class="line"><h2 id="heading"></h2><button id="close" aria-label="Close">✕</button></div><div id="body"></div><p id="error" role="alert"></p></dialog>
<script nonce="${nonce}">${fleetClient}</script></body></html>`,{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src data:; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  }})
}
