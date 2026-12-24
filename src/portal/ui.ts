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
