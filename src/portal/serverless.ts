import {diagnosticTotals} from "../network/diagnostics";
import {style} from "../fleet/page";
import {randomHex} from "./crypto";
import {metadata} from "../network/metadata";
import {budget,config,openCircuits,routingStats} from "../network/serverless";
import {bufferStats} from "../network/tcp-reader";
import {queueStats} from "../network/channel";
import {dnsStats} from "../network/dns-cache";
import {trafficReport} from "../network/traffic";
import type {PortalEnv} from "./http";

export async function serverReport(db:D1Database,env:PortalEnv){
  const {options,version}=await config(db,true),now=Math.floor(Date.now()/1000);
  const [usage,instances,activity,daily,report,mix]=await Promise.all([
    trafficReport(db,{...env,EGRESS_MONTHLY_BUDGET_GB:String(options.budgetGB)},now),
    env.relayStatus?.().catch(()=>null),
    db.prepare(`SELECT count(*) accounts,coalesce(sum(n),0) live,coalesce(sum(ips),0) slots FROM
       (SELECT count(*) n,count(DISTINCT ip) ips FROM vpn_leases
        WHERE spent IS NULL AND deadline>unixepoch() GROUP BY uuid)`).first<{accounts:number;live:number;slots:number}>(),
    db.prepare("SELECT coalesce(sum(uploaded+downloaded),0) n FROM vpn_traffic_hourly WHERE hour>=unixepoch()/86400*86400 AND route NOT IN ('tcp','doh') AND route NOT LIKE 'vps:%'").first<number>("n"),
    db.prepare("SELECT body FROM pn_performance_report WHERE id=1").first<string>("body"),
    db.prepare(`WITH recent AS (
      SELECT hour,CASE WHEN route LIKE 'vps:%' THEN substr(route,30) ELSE route END kind,
        uploaded+downloaded bytes FROM vpn_traffic_hourly WHERE hour>=?1-86400 AND hour<?1)
      SELECT count(DISTINCT hour) hours,
        coalesce(sum(CASE WHEN kind IN ('udp','udp-443','udp-dns','xudp','xudp-443') THEN bytes ELSE 0 END),0) udp,
        coalesce(sum(CASE WHEN kind IN ('udp-443','xudp-443') THEN bytes ELSE 0 END),0) port443
        FROM recent`).bind(Math.floor(now/3600)*3600).first<{hours:number;udp:number;port443:number}>()
  ]);
  const history=report?JSON.parse(report):null;
  const bytes=history?await db.prepare("SELECT sum(uploaded+downloaded) n FROM vpn_traffic_hourly WHERE hour>=?1-86400 AND hour<?1 HAVING count(DISTINCT hour)=24").bind(history.end).first<number>("n"):null;
  return {options,version,...activity,daily,usage,instances,history,hints:metadata(db).stats(),mix:mix?.hours===24?mix:null,
    cpuMiB:bytes?history.vpnCpuMs*1048576/bytes:null,
    plan:usage.available?budget(usage.container,usage.budget,now,usage.start,usage.end):null,
    events:diagnosticTotals(),buffers:bufferStats(),queues:queueStats(),dns:dnsStats(),routing:routingStats(),circuits:openCircuits()};
}

const client=String.raw`
const by=id=>document.getElementById(id),api="/api/portal/admin/serverless";
let state;
const gb=x=>x==null?"—":(x/1e9).toFixed(2)+" GB";
const pct=(n,d)=>d?(100*n/d).toFixed(2)+"%":"—";
const rounded=n=>n==null?"—":n.toFixed(2);
function cards(id,rows){
  by(id).replaceChildren(...rows.map(([label,value])=>{
    const item=document.createElement("article"),title=document.createElement("small"),v=document.createElement("h2");
    title.textContent=label;v.textContent=value??"—";item.append(title,v);return item;
  }));
}
function render(s){
  state=s;by("legacy").hidden=s.options.rollout===100;
  const u=s.usage,t=s.plan,h=s.history,b=s.buffers,q=s.queues,w=h?.ws,total=u.worker+u.container+u.vps;
  cards("live",[["Open leases",s.live],["Active accounts",s.accounts],["Public IP slots",s.slots],["Running Containers",s.instances?.some(x=>!x)?null:s.instances?.filter(x=>x.running).length],
    ["Idle timeout · s",s.instances?.find(x=>x)?.idleSeconds],["Worker payload",pct(u.worker,total)],["Container payload",pct(u.container,total)]]);
  cards("containerMetrics",(s.instances||[]).flatMap((instance,i)=>{
    const label="Container "+(i+1),m=instance?.metrics;
    return [[label+" · CPU",m?.cpuPercent==null?"—":m.cpuPercent+"%"],
      [label+" · Memory",m?rounded(m.memoryMiB)+" MiB ("+m.memoryPercent+"%)":"—"],
      [label+" · Listener sockets",m?.listenerSockets??null],
      [label+" · Sample",m?new Date(m.sampledAt).toLocaleTimeString():"Unavailable"]];
  }));
  by("notice").textContent=t?t.mode+" · Soft budget. Essential UDP and mandatory routes remain available. "+(t.forecast>u.budget?"Forecast exceeds budget. Review UDP/443 demand.":""):"Settlement data unavailable";
  cards("cost",[["Today · UTC",gb(s.daily)],["Billing period",gb(u.container)],["Remaining",gb(t?.remaining)],["Projected usage",gb(t?.forecast)]]);
  const estimate=s.mix?s.mix.udp*30:null;
  by("forecast").textContent=!s.mix?"Waiting for 24 recorded hours.":(estimate>u.budget?"UDP alone would exceed the budget. ":"")+"Assumes the last 24 hours repeat for 30 days. Excludes TCP fallback and provider overhead.";
  cards("migration",[["All UDP · 24 h",gb(s.mix?.udp)],["UDP/443 · 24 h",gb(s.mix?.port443)],["30-day UDP estimate",gb(estimate)]]);
  cards("routes",(u.routes||[]).map(r=>[r.label+" · up / down",gb(r.uploaded)+" / "+gb(r.downloaded)]));
  by("when").textContent=h?"24 hours ending "+new Date(h.end*1000).toLocaleString()+" · /ws CPU is invocation CPU; setup is elapsed time, not Container RTT. Request colo is not proof of Container location. CPU per MiB covers all measured VPN paths.":"No published performance report yet.";
  cards("cpu",w?[["CPU P50 / P95 / P99 · ms",[w.median,w.p95,w.p99].map(rounded).join(" / ")],["Mean CPU · ms",rounded(w.cpuMs/w.count)],["VPN CPU · ms/MiB",rounded(s.cpuMiB)],["Requests/s",rounded(w.count/86400)],
   ["Exception, CPU or load shed",pct(h.outcomes.exception+h.outcomes.exceededCpu+h.outcomes.loadShed,w.count)],["Stream disconnects",h.outcomes.responseStreamDisconnected],
   ...h.edges.flatMap(r=>[[r.name+" · Requests",r.count],[r.name+" · CPU P50 / P95 / P99 · ms",[r.median,r.p95,r.p99].map(rounded).join(" / ")],[r.name+" · Sampled setup · ms",rounded(r.timing?.totalMs)]])]:[]);
  const e=s.events||{};
  cards("recovery",[["WebSocket attempts",e.upgradeAttempts],["Upgrades accepted",e.upgradeAccepted],["VPN admissions",e.admitted],
    ["Container TCP opens",e.tcpFallback],["Container UDP and XUDP opens",e.udpOpened],
    ["TCP timeouts",e.connectTimeout],["Recovery attempts",e.timeoutRecovery],["Delayed retries",e.retryDelayed],
    ["Pending limit reached",e.pendingLimited],["Relay busy",e.relayBusy],["Alternate opens",e.alternateOpened],
    ["TCP restricted",e.tcpRestricted],["TCP refused",e.tcpRefused],["TCP lost during setup",e.tcpLost],
    ["DNS failures",e.dnsFailure],["DNS · name missing",e.dnsMissing],["DNS · no address",e.dnsNoAddress],
    ["DNS · resolver unavailable",e.dnsUnavailable],["DNS · blocked result",e.dnsBlocked],
    ["IPv6 retry lookups",e.ipv6Lookup],["IPv6 retry lookup failures",e.ipv6LookupFailed],
    ["IPv6 retry dials",e.ipv6Dial],["IPv6 retry connected",e.ipv6Connected],["IPv6 retry failed",e.ipv6Failed],
    ["Idle sessions closed",e.idleClosed],["Client disconnects · 1006",e.clientLost],
    ["Write backlog timeouts",e.backpressure]]);
  cards("memory",[["Reserved / peak · KiB",b.reserved/1024+" / "+b.peak/1024],["Buffer reuse",pct(b.reuses,b.reuses+b.allocations)],["Pressure events",b.pressure],
    ["Queued / peak · bytes",q.queued+" / "+q.high],["DNS cache hits",pct(s.dns.hits,s.dns.hits+s.dns.misses)],["Policy cache hits",pct(s.routing.hits,s.routing.hits+s.routing.misses)],["Open circuits",s.circuits],["Recent account hints",s.hints?pct(s.hints.hits,s.hints.hits+s.hints.misses):null],
    ["Active buffers · KiB × count",Object.entries(b.classes).filter(x=>x[1]).map(([k,v])=>k/1024+" × "+v).join(", ")||"None"]]);
  for(const [key,value] of Object.entries(s.options)){
    const field=by(key);if(field.type==="checkbox")field.checked=value;else field.value=value;
  }
  by("save").disabled=false;
}
async function load(update){
  by("save").disabled=true;by("message").textContent="Loading…";
  try{
    const r=await fetch(api,update?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(update)}:{});
    if(r.status===401){location.replace("/admin");return}
    const data=await r.json();if(!r.ok)throw Error(data.error||"Refresh and retry");
    render(data);by("message").textContent="Revision "+data.version+" · "+new Date().toLocaleTimeString();
  }catch(e){by("message").textContent=e.message}
}
by("refresh").onclick=()=>load();
by("settings").onsubmit=e=>{
  e.preventDefault();if(!state)return;
  const options={...state.options};
  for(const key of Object.keys(options)){const f=by(key);options[key]=f.type==="checkbox"?f.checked:Number(f.value)}
  if(confirm("Apply these routing settings to new connections?"))load({version:state.version,options});
};
load();
`;
export function serverPage(){
  const nonce=randomHex(16);
  const select=(key:string,title:string,numbers:number[])=>`<label>${title}<select id="${key}">${numbers.map(n=>"<option>"+n+"</option>").join("")}</select></label>`;
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Serverless infrastructure</title><style nonce="${nonce}">${style}
label{display:grid;gap:6px}label:has(input[type=checkbox]){display:flex;align-items:center;gap:10px}input[type=checkbox]{width:20px}
@media(max-width:700px){.stats,.fields{grid-template-columns:1fr}}</style>
<header><div><a href="/admin">← Administration</a><a id="legacy" hidden href="?legacy=1">Legacy controls</a><button id="refresh">Refresh</button></div></header>
<main><h1>Serverless infrastructure</h1><p id="message" role="status"></p>
<div class="stats" id="live"></div><p>Each account uses one slot per distinct live public IP. Multiple devices may share a slot.</p><section><h2>Container budget</h2><p id="notice"></p><div class="stats" id="cost"></div>
<p>Settled payload in both directions. Provider billing can differ. Legacy traffic stays in the share denominator.</p><div class="stats" id="routes"></div></section>
<section><h2>UDP after migration</h2><p id="forecast"></p><div class="stats" id="migration"></div></section>
<section><h2>Container health</h2><p>Already-collected warm samples only; no new probe or cold start. Listener sockets are not active customer accounts. Actual Container location and network RTT require provider or controlled probe evidence.</p><div class="stats" id="containerMetrics"></div></section>
<section><h2>Worker performance</h2><p id="when"></p><div class="stats" id="cpu"></div></section>
<section><h2>Connection recovery</h2><p>Events on this Worker isolate since startup. Counts can change when a refresh reaches another isolate. An open counts a relay handshake, not an application login.</p><div class="stats" id="recovery"></div></section>
<section><h2>Memory and routing</h2><p>Snapshot of this isolate only. Counters reset on eviction.</p><div class="stats" id="memory"></div></section>
<section><h2>New connections</h2><p>Advance one stage after validating performance, accounting and calls. Set rollout to zero to revert.</p>
<form id="settings" class="fields">${select("rollout","Eligible accounts (%)",[0,1,5,10,25,50,100])}
<label>Adaptive bulk reads (%)<input required type="number" min="0" max="100" id="adaptive"></label>
${select("poolMiB","Shared ceiling (MiB)",[16,32,48,64])}${select("maxKiB","Maximum read (KiB)",[64,128])}
<label>Monthly budget (GB)<input required type="number" min="1" max="1000000" id="budgetGB"></label>
<label><input id="dns" type="checkbox">Cache compatible DNS answers</label><label><input id="cache" type="checkbox">Cache routing policy</label>
<label><input id="allowListedQuic" type="checkbox">Use configured QUIC retry allowlist</label>
<label><input id="exceptionalTcp" type="checkbox">Allow exceptional TCP fallback</label>
<button disabled id="save" class="primary">Save settings</button></form></section></main>
<script nonce="${nonce}">${client}</script></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
  "X-Content-Type-Options":"nosniff","Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`}});
}
