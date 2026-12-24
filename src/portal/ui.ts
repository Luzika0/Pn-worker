import { randomHex } from "./crypto";

const base = `
*{box-sizing:border-box} [hidden]{display:none!important}
body{margin:0;color:var(--ink);background:var(--bg);font:15px/1.55 system-ui,sans-serif}
main,header{width:min(var(--width),92%);margin:auto}
header,.row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
header,.space{justify-content:space-between}
header{padding:24px 0;margin-bottom:18px;border-bottom:1px solid var(--line)}
.brand{display:flex;gap:11px;align-items:center;font-size:19px;font-weight:800;letter-spacing:-.7px}
.brand span{border-left:1px solid var(--line);padding-left:12px;font-size:13px;letter-spacing:.2px;color:var(--muted);font-weight:500}
main{padding-bottom:72px}h1,h2,p{margin:0 0 12px}h1{font-size:clamp(29px,5vw,42px);line-height:1.1;letter-spacing:-1.4px}h2{font-size:19px;letter-spacing:-.4px}
.muted,small{color:var(--muted)}.small,small{font-size:13px}
.sub{font:600 12px/1.6 ui-monospace,monospace;letter-spacing:1.2px;text-transform:uppercase;color:var(--muted)}
.panel,.plan{padding:clamp(18px,3vw,28px);background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);margin-top:18px;min-width:0}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.stat,.price{font-size:30px;letter-spacing:-1px;font-weight:700;font-variant-numeric:tabular-nums}
button,.btn,select,input{font:inherit;border-radius:9px;padding:11px 16px;min-height:42px}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;background:var(--accent);color:var(--on);font-weight:650;border:none;cursor:pointer;text-decoration:none}
button:hover,.btn:hover{filter:brightness(.92)}button:disabled{opacity:.52;cursor:default}
.secondary,select,input{background:var(--paper);border:1px solid var(--line);color:var(--ink)}
input,.wide{width:100%}label{display:block;margin:12px 0 6px;font-size:14px}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
#notice:not(:empty){background:var(--paper);padding:14px;border-left:4px solid var(--accent);margin-bottom:18px;overflow-wrap:anywhere}
.login{margin:8vh auto 0;max-width:430px;padding:clamp(22px,4vw,38px)}
.login h1{font-size:32px}.login .wide{margin-top:20px}
@media(max-width:680px){.grid{grid-template-columns:1fr;gap:0}header{padding:15px 0}.brand span{display:none}}
`;

function page(title:string,style:string,content:string,script:string,logout:string){
  const nonce=randomHex(24);
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · PN-CAM</title><style>${base}${style}</style></head>
<body><header><div class="brand"><svg aria-hidden="true" width="34" height="36" viewBox="0 0 36 38"><path d="M18 1 34 7v12Q32 30 18 37 4 30 2 19V7Z" fill="var(--accent)"/><path d="M9 24V13l9 10V12h5a4 4 0 0 1 0 8h-1" stroke="var(--on)" fill="none" stroke-width="3" stroke-linejoin="round"/></svg>PN-CAM<span>${title}</span></div><button class="secondary" id="logout" hidden>Sign out</button></header>
<main><div id="notice" role="status"></div><p id="loading">Checking your session…</p>${content}</main>
<script nonce="${nonce}">${common}
$("logout").onclick=async()=>{try{await api("${logout}","POST",{});location.reload()}catch(e){notice(e.message)}};
${script}
boot();
</script></body></html>`;
  return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; form-action "+(logout==="/logout"?"https://checkout-sandbox.payway.com.kh https://checkout.payway.com.kh":"'self'")+"; frame-ancestors 'none'; base-uri 'none'"}});
}

const adminStyle=`
:root{--width:1280px;--bg:#f3f6fa;--ink:#152741;--paper:white;--muted:#54657d;--line:#dae2eb;--accent:#2856cf;--on:white;--radius:14px}
.login{border-top:4px solid var(--accent);box-shadow:0 18px 48px #1430560c}
nav{display:flex;gap:6px;margin:24px 0 0}nav button[aria-selected=false]{background:none;color:var(--muted)}
.tablewrap{overflow:auto;margin:18px -12px 0}table{border-collapse:collapse;width:100%;font-size:14px;text-align:left}
th,td{padding:14px 12px;border-bottom:1px solid var(--line);vertical-align:middle}
th{background:#f4f7fb;font-size:12px;color:#50647c;white-space:nowrap}
td{max-width:260px;overflow-wrap:anywhere}td:first-child{font-weight:650}td:last-child{min-width:155px}td div{font-weight:400}
td button,td select{padding:6px 9px;font-size:13px;min-height:34px;margin:3px 0}td select{max-width:170px}
tr:hover{background:#f8fbff}.danger{color:#b12336;background:#ffeff2}
.formgrid{display:grid;gap:14px;grid-template-columns:2fr repeat(3,1fr) auto;align-items:end}
summary{cursor:pointer;font-weight:650;color:var(--accent)}#search{max-width:340px}
#admin .grid .panel:first-child{background:#18325a;color:white}#admin .grid .panel:first-child .sub{color:#c7dcff}
@media(max-width:850px){.formgrid{grid-template-columns:1fr 1fr}#admin .grid{grid-template-columns:repeat(3,1fr);gap:6px}#admin .grid .panel{padding:12px}.sub{font-size:10px;letter-spacing:0}.stat{font-size:24px}}
`;
const customerStyle=`
:root{--width:940px;--bg:#f5f6ee;--paper:#fff;--ink:#103e36;--muted:#536c64;--line:#dce4da;--accent:#096852;--on:#fff;--radius:22px}
.login{text-align:center;max-width:480px;overflow:hidden;margin-top:5vh}
.login .btn{background:#1474af}
.pass{position:relative;overflow:hidden;background:linear-gradient(112deg,#073d37,#126453);color:white;padding:clamp(24px,5vw,44px);border-radius:26px;margin:20px 0}
.pass .sub{color:#c1e6d8}.pass strong{font-size:clamp(30px,5vw,46px);letter-spacing:-1.5px}
.pass .row{position:relative}.pass svg{position:absolute;right:-65px;top:-96px;opacity:.38;width:410px}
#vpnStatus{border-radius:32px;background:#d6ffa5;color:#173f31;padding:6px 15px;font-weight:650}
#expiry{font-size:17px}#usagePanel{margin-top:16px}progress{width:100%;height:10px;accent-color:#c4fa94}
code{display:block;background:var(--bg);padding:14px;border-radius:12px;overflow-wrap:anywhere;font-size:13px;margin-bottom:14px}
#trialPanel{background:#e3f6d0}.plan button{width:100%}.plan:nth-child(3){border-color:#80bba2;background:#f2fcf6}
#orders .row{border-top:1px solid var(--line);padding:14px 0}#memberName{overflow-wrap:anywhere}
`;
const common=`
const $=id=>document.getElementById(id);
const hide=id=>$(id).hidden=true, show=id=>$(id).hidden=false;
function notice(s){$("notice").textContent=s||""}
function date(v){return v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString("en-KH",{timeZone:"Asia/Phnom_Penh"}):"—"}
function money(v){return "$"+(v/100).toFixed(2)}
function element(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e}
function button(text,fn,cls){const b=element("button",text,cls);b.type="button";b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){notice(e.message)}finally{b.disabled=false}};return b}
async function api(path,method="GET",data){const r=await fetch("/api/portal"+path,{method,headers:method==="GET"?{}:{"Content-Type":"application/json"},...(data===undefined?{}:{body:JSON.stringify(data)}),credentials:"same-origin",cache:"no-store"});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error||"Request failed"),{status:r.status});return d}
function signedOut(error){
  hide("loading");hide("logout");show("signin");
  if(error.status!==401)notice(error.message);
}
`;

export function adminPage(){
  return page("Operations",adminStyle,`
<section id="signin" class="panel login" hidden><p class="sub">Operations</p><h1>Admin sign in</h1><p class="muted">Manage PN-CAM members and VPN accounts.</p><form id="adminForm"><label for="username">Username</label><input id="username" autocomplete="username" required maxlength="128"><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required maxlength="1024"><p><button class="wide">Sign in</button></p></form></section>
<section id="admin" hidden>
<div class="row space"><h1>Network overview</h1><button id="reload" class="secondary">Refresh</button></div>
<div class="grid">
<div class="panel"><div class="sub">Members</div><div class="stat" id="countMembers">—</div></div>
<div class="panel"><div class="sub">Live IPs</div><div class="stat" id="ips">—</div></div>
<div class="panel"><div class="sub">Connections</div><div class="stat" id="connections">—</div></div>
</div>
<nav><button id="peopleTab" aria-selected="true">Members</button><button id="vpnTab" aria-selected="false">VPN accounts</button></nav>
<section id="people" class="panel">
<div class="row space"><h2>Telegram members</h2><input type="search" aria-label="Find member" placeholder="Search name, Telegram ID or UUID" id="search"></div>
<small>Live IPs are counted per member and refresh every 5 seconds.</small>
<div class="tablewrap"><table><thead><tr><th>Member</th><th>Telegram ID</th><th>Live public IPs · connections</th><th>Linked VPN</th><th>Plan</th><th>Actions</th></tr></thead><tbody id="members"></tbody></table></div><p id="empty" hidden>No matching members.</p></section>
<section id="vpn" hidden>
<details class="panel"><summary>Create VPN account</summary><form id="createAccount" class="formgrid"><div><label for="accountName">Name</label><input id="accountName" maxlength="64" required></div><div><label for="deviceLimit">Connections</label><input id="deviceLimit" type="number" min="1" max="1024" value="1" required></div><div><label for="validity">Validity days</label><input id="validity" type="number" min="1" max="36500" value="30" required></div><div><label for="quota">Quota GB (0 unlimited)</label><input id="quota" type="number" min="0" max="1000000" value="0" step=".1" required></div><button>Create account</button></form></details>
<section class="panel"><h2>Container accounts</h2><span id="countEnabled"></span> enabled out of <span id="countAccounts"></span>
<div class="tablewrap"><table><thead><tr><th>Name / UUID</th><th>Connections</th><th>Expiry</th><th>Usage</th><th>Status</th><th>Actions</th></tr></thead><tbody id="accounts"></tbody></table></div></section></section></section>`,adminScript,"/admin/logout");
}

const adminScript=`
let localManaged=false,accounts=[],members=[],plans=[];
async function boot(){
  try{await api("/admin/me");hide("loading");hide("signin");show("admin");show("logout");await loadAdmin()}
  catch(e){hide("admin");signedOut(e)}
}
function tab(people){
  $("vpn").hidden=people;$("people").hidden=!people;
  $("peopleTab").setAttribute("aria-selected",String(people));
  $("vpnTab").setAttribute("aria-selected",String(!people));
}
$("peopleTab").onclick=()=>tab(true);
$("vpnTab").onclick=()=>tab(false);
function filterMembers(){
  const term=$("search").value.trim().toLowerCase();
  let count=0;
  for(const [i,row] of Array.from($("members").rows).entries()){
    const m=members[i];
    row.hidden=![m.display_name,m.telegram_sub,m.vpn_uuid].some(v=>String(v||"").toLowerCase().includes(term));
    if(!row.hidden)count++;
  }
  $("empty").hidden=count>0;
}
$("search").oninput=filterMembers;
function td(row,text){const x=element("td",text);row.append(x);return x}
$("adminForm").onsubmit=async e=>{e.preventDefault();notice("");try{await api("/login/admin","POST",{username:$("username").value,password:$("password").value});$("password").value="";await boot()}catch(err){notice(err.message)}};
async function loadAdmin(){notice("");const outcomes=await Promise.allSettled([api("/admin/members"),api("/admin/accounts")]);if(outcomes[0].status==="fulfilled"){localManaged=outcomes[0].value.managed;members=outcomes[0].value.members;plans=outcomes[0].value.plans}else{members=[];plans=[];notice(outcomes[0].reason.message)}if(outcomes[1].status==="fulfilled"){accounts=outcomes[1].value.accounts}else{accounts=[];notice(outcomes[1].reason.message)}$("countMembers").textContent=String(members.length);$("countAccounts").textContent=outcomes[1].status==="fulfilled"?String(accounts.length):"—";$("countEnabled").textContent=outcomes[1].status==="fulfilled"?String(accounts.filter(a=>a.enabled).length):"—";renderAdmin();filterMembers();void refreshLive()}
let refreshingLive=false;
async function refreshLive(){
  if(refreshingLive || document.hidden || $("admin").hidden)return;
  refreshingLive=true;
  const cells=()=>document.querySelectorAll("[data-live-member]");
  try{
    const {live}=await api("/admin/live");
    $("ips").textContent=String(live.length);
    $("connections").textContent=String(live.reduce((n,item)=>n+item.connections,0));
    const groups=new Map();
    for(const entry of live){
      if(!groups.has(entry.telegram_sub))groups.set(entry.telegram_sub,[]);
      groups.get(entry.telegram_sub).push(entry);
    }
    for(const cell of cells()){
      const rows=groups.get(cell.dataset.liveMember)||[];
      const total=rows.reduce((sum,item)=>sum+item.connections,0);
      cell.textContent=rows.length+(rows.length===1?" IP · ":" IPs · ")+total+(total===1?" connection":" connections");
      for(const item of rows)cell.append(element("div",item.ip+" × "+item.connections));
    }
  }catch(e){
    $("ips").textContent=$("connections").textContent="—";
    if(e.status===401||e.status===403){hide("admin");signedOut(e)}
    for(const cell of cells())cell.textContent="Unavailable";
  }finally{refreshingLive=false}
}
setInterval(refreshLive,5000);
document.addEventListener("visibilitychange",refreshLive);
function renderAdmin(){const tbody=$("accounts"),mt=$("members");tbody.replaceChildren();mt.replaceChildren();for(const a of accounts){const row=element("tr");const label=td(row,a.name);label.append(element("div",a.uuid,"muted small"));td(row,a.deviceLimit);td(row,a.expiresAt?date(a.expiresAt):a.validityDays?"Starts on first use":"No expiry");td(row,((a.usedBytes||0)/1e9).toFixed(2)+" GB");td(row,a.enabled?"Enabled":"Disabled");const action=td(row,"");if(members.some(m=>m.revision!==null&&m.revision!==undefined&&m.vpn_uuid===a.uuid)){action.textContent="Managed via members";tbody.append(row);continue}action.append(button(a.enabled?"Disable":"Enable",async()=>{await api("/admin/accounts/"+a.uuid,"PATCH",{enabled:!a.enabled});await loadAdmin()},"secondary")," ",button("Edit",async()=>{const name=prompt("Account name",a.name);if(name===null)return;const days=prompt("Validity days",String(a.validityDays||0));if(days===null)return;const limit=prompt("Simultaneous connections",String(a.deviceLimit));if(limit===null)return;const restart=confirm("Restart validity countdown now?");await api("/admin/accounts/"+a.uuid,"PATCH",{name,validityDays:Number(days),deviceLimit:Number(limit),restartValidity:restart});await loadAdmin()},"secondary")," ",button("Delete",async()=>{if(!confirm("Delete this VPN account and disconnect its sessions?"))return;await api("/admin/accounts/"+a.uuid,"DELETE");await loadAdmin()},"danger"));tbody.append(row)}
for(const m of members){const row=element("tr");td(row,m.display_name);td(row,m.telegram_sub);const liveCell=td(row,"—");if(m.revision!==null&&m.revision!==undefined){liveCell.dataset.liveMember=m.telegram_sub;td(row,m.vpn_uuid);td(row,m.plan_id+" · "+date(new Date(m.expires_at*1000).toISOString()));const action=td(row,localManaged?"Managed":m.synced_revision===m.revision?"Synced":"Pending sync");action.append(" ",button(m.blocked?"Resume":"Suspend",async()=>{if(!confirm(m.blocked?"Resume this member?":"Suspend this member?"))return;await api("/admin/members/"+m.telegram_sub+"/suspension","POST",{blocked:!m.blocked});await loadAdmin()},"secondary"));mt.append(row);continue}const select=element("select");select.append(element("option","Select VPN account"));select.firstChild.value="";for(const a of accounts){const option=element("option",a.name+" · "+a.uuid.slice(0,8));option.value=a.uuid;select.append(option)}select.value=m.vpn_uuid||"";td(row,"").append(select);const pick=element("select");for(const p of plans){const o=element("option",p.label);o.value=p.id;pick.append(o)}pick.value=m.plan_id||"14d";td(row,"").append(pick);td(row,"").append(button("Link",async()=>{if(!select.value)throw Error("Select an account");if(!confirm("Link this Telegram user to the selected VPN account?"))return;await api("/admin/members/"+m.telegram_sub+"/link","POST",{uuid:select.value,planId:pick.value});await loadAdmin()},"secondary"));mt.append(row)}}
$("reload").onclick=loadAdmin;$("createAccount").onsubmit=async e=>{e.preventDefault();try{await api("/admin/accounts","POST",{name:$("accountName").value,deviceLimit:Number($("deviceLimit").value),validityDays:Number($("validity").value),bandwidthLimitGb:Number($("quota").value)});$("accountName").value="";await loadAdmin()}catch(err){notice(err.message)}};
`;

const motif=`<svg viewBox="0 0 400 400" fill="none" stroke="#acf698" aria-hidden="true">${Array.from({length:22},(_,i)=>'<ellipse cx="200" cy="200" rx="175" ry="83" transform="rotate('+i*7+' 200 200)"/>').join("")}</svg>`;
export function customerPage(){
  return page("My VPN",customerStyle,`
<section id="signin" class="panel login" hidden>
<div class="pass" style="height:144px">${motif}</div>
<h1>Welcome to PN-CAM</h1><p class="muted">Sign in to get your VPN link, check your data or renew your plan.</p>
<a class="btn wide" href="/api/portal/login/telegram"><svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 11 21 3Q23 2 22 5L19 20Q18 22 16 20L10 16 18 8 8 14 2 12Z"/></svg>Continue with Telegram</a></section>
<section id="member" hidden>
<p class="sub">My subscription</p><h1 id="memberName"></h1>
<div class="pass">${motif}<div class="row space"><strong id="currentPlan"></strong><span id="vpnStatus"></span></div>
<div style="position:relative;margin-top:28px"><div class="sub">Expires · Phnom Penh time</div><div id="expiry"></div>
<div id="usagePanel" hidden><span id="usageText"></span><progress id="used" aria-label="Trial data used"></progress></div></div></div>
<section class="panel"><h2>Your VLESS configuration</h2><div id="vpnUnavailable" class="muted">Your configuration will appear after the account and hybrid gateway are ready.</div><div id="vpnDetails" hidden><code id="vless"></code><p><button id="copy">Copy VLESS link</button></p><p class="muted small">Keep this private. TLS on port 443 · WebSocket.</p></div></section><section class="panel" id="trialPanel"><h2>Free trial</h2><p>3 days · 30 GB · 1 active public IP</p><p class="muted" id="trialStatus"></p><button id="claimTrial">Start free trial</button></section><section class="panel"><h2>Choose your plan</h2><p class="muted" id="paymentStatus"></p><div class="grid plans" id="planCards"></div></section><section class="panel"><h2>My payments</h2><div id="orders"></div></section></section>`,customerScript,"/logout");
}
const customerScript=`
let profile=null;
async function boot(){
 notice("");
 try{showProfile(await api("/me"))}catch(e){hide("member");signedOut(e)}
}
function showProfile(p){
 profile=p;hide("loading");hide("signin");show("member");show("logout");
 $("used").max=p.usage?.limitBytes||1;
 $("used").value=p.usage?.usedBytes||0;
 $("used").hidden=p.usage?.usedBytes==null;
 $("trialPanel").hidden=!!p.vless&&!p.trial?.eligible;
 $("memberName").textContent=p.name;$("currentPlan").textContent=p.plan||"No plan";$("expiry").textContent=p.expiresAt?date(p.expiresAt):p.status==="Starts on first use"?"Starts on first use":"—";$("vpnStatus").textContent=p.status;$("vless").textContent=p.vless||"";$( "vpnDetails").hidden=!p.vless; $("vpnUnavailable").hidden=!!p.vless;$("paymentStatus").textContent=p.paymentsEnabled?(p.paymentMode==="sandbox"?"Sandbox checkout only. Test payments do not activate live VPN service.":"Paid plans include unlimited data; renewal extends your paid expiry."):"Payments are not enabled yet.";
$("claimTrial").disabled=!p.trial?.eligible||!p.trial?.available;
$("trialStatus").textContent=!p.trial?.available?"Trial activation opens when the VPN gateway is ready.":p.trial.eligible?"A new trial is available.":p.trial.retryAt?"Next eligible date (if not suspended): "+date(p.trial.retryAt):"Trial unavailable.";
$("usagePanel").hidden=!p.usage?.limitBytes;$("usageText").textContent=(p.usage?.usedBytes===null?"Usage unavailable":((p.usage?.usedBytes||0)/1e9).toFixed(2)+" GB used or reserved")+" / 30 GB";$("planCards").replaceChildren();for(const plan of p.plans){const card=element("div",undefined,"plan");card.append(element("h2",plan.label),element("div",money(plan.cents),"price"),element("p",plan.days+" days · USD","muted"));const b=button("Choose plan",()=>checkout(plan.id));b.disabled=!p.paymentsEnabled;card.append(b);$("planCards").append(card)}$("orders").replaceChildren();if(!p.orders.length)$("orders").append(element("p","No orders yet.","muted"));for(const order of p.orders){const row=element("div",undefined,"row space");row.append(element("span",order.plan_id+" · "+money(order.amount_cents)+" · "+(order.state==="paid_sandbox"?"Verified sandbox":order.state)));if(order.state==="pending"&&!order.legacy)row.append(button("Check payment",async()=>{await api("/orders/"+order.id+"/check","POST",{});await boot()},"secondary"));$("orders").append(row)}}
$("copy").onclick=async()=>{if(!profile?.vless)return;try{await navigator.clipboard.writeText(profile.vless);notice("VLESS link copied.")}catch{notice("Select and copy the link manually.")}};
$("claimTrial").onclick=async()=>{$("claimTrial").disabled=true;try{showProfile(await api("/trial","POST",{}))}catch(e){notice(e.message);$("claimTrial").disabled=!profile?.trial?.eligible||!profile?.trial?.available}};
async function checkout(planId){const result=await api("/orders","POST",{planId});if(!["https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase","https://checkout.payway.com.kh/api/payment-gateway/v1/payments/purchase"].includes(result.action))throw Error("Invalid payment destination");const form=document.createElement("form");form.method="POST";form.action=result.action;form.enctype="multipart/form-data";for(const [name,value] of Object.entries(result.fields)){const input=document.createElement("input");input.type="hidden";input.name=name;input.value=String(value);form.append(input)}document.body.append(form);form.submit()}
`;
