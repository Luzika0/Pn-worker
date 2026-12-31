import {paymentWaitStyle,paymentWaitMarkup,paymentWaitScript} from "./payment-wait";
import { clientScript, clientStyles } from "./vpn-apps";
import { supportLink, supportStyles } from "./support";
import {offerCards,offerStyles,offerClient} from "./offer-client";
import {alertsCard,alertsClient,alertsStyle} from "./alerts-ui";
import { defaultOffer, type TrialOffer } from "./trial-offer";
import { brandIcon, favicon } from "./brand";
import { PLANS } from "./plans";
import { randomHex } from "./crypto";

import {horizon, horizonScript, horizonStyles} from "./horizon";
import {signInPanel, signInStyles} from "./sign-in";

const css=`
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--azure);font:500 15px/1.55 var(--font)}
[hidden]{display:none!important}button,a,summary{cursor:pointer}button,a{font:inherit;text-decoration:none;font-weight:650;color:inherit}
button,.btn{min-height:44px;padding:11px 17px;display:inline-flex;align-items:center;justify-content:center;gap:9px;background:var(--orange);color:#291a07;border:0;border-radius:12px}
button:hover,.btn:hover{filter:brightness(.94)}button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
header{background:white;border-bottom:1px solid #c8e0e2}
nav,main{width:min(94%,1000px);margin:auto}nav,.row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
nav{min-height:74px;padding-block:8px;gap:8px}#lang svg{width:18px;fill:none;stroke:currentColor;stroke-width:1.8}.brand{display:flex;align-items:center;gap:9px;margin-right:auto;font-size:21px;letter-spacing:-.7px;font-weight:850}
nav button,.soft{background:#e7f8f9;color:#17555d}nav button{padding:8px 13px;font-size:14px}#logout{background:none;color:#4c5961}
main{padding:34px 0 65px}.spread{justify-content:space-between}
h1,h2,h3,p{margin:0}h1{font-size:clamp(24px,4vw,32px);overflow-wrap:anywhere;line-height:1.35}h2{font-size:21px}h3{font-size:17px}
:lang(en) h1,:lang(en) h2{letter-spacing:-.65px}
p,small{color:#45616a}small{font-size:13px}
.card,.pass,dialog{border-radius:22px;background:white;border:1px solid #c7e1e3;box-shadow:0 5px 15px #164e540a;padding:25px}
.pass{background:var(--azure);position:relative;overflow:hidden;isolation:isolate}
.pass .horizon{z-index:-2}
.pass .network{height:min(59%,190px);left:76%;top:32%;mask-image:linear-gradient(90deg,transparent 25%,#000 40%)}
.pass .motion-toggle{top:10px;right:10px}

@media(max-width:520px){body:not(.guest) #lang svg{display:none}}
.plan.chosen{outline:3px solid #008092;outline-offset:3px;scroll-margin:85px}
#notice{position:sticky;top:10px;z-index:3;padding:14px;background:var(--ink);color:white;border-radius:12px;margin-bottom:18px}
#sellerCard{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:16px;margin-top:20px;padding:17px 20px;border:1px solid #b9dedc;border-radius:18px;background:linear-gradient(110deg,#fff,#e6faf8)}
#sellerCard>svg{background:#fff0d6;color:#9e4e00;padding:11px;border-radius:14px;width:48px;height:48px}
#sellerCard h2{font-size:18px;letter-spacing:normal}
#sellerCard p{font-size:14px}
#sellerCard[data-state=active]{background:linear-gradient(110deg,#0c323e,#065b5e);color:white;border-color:transparent}
#sellerCard[data-state=active] p{color:#d3f6f4}
#sellerCard .lowWallet{display:block;color:#ffcf8b;font-weight:800;margin-top:5px}
#sellerCard .lowWallet a{color:inherit;text-decoration:underline;display:inline-block}
#sellerCard[data-state=active]>svg{color:#ffc265;background:#ffffff18}
#sellerCard[data-state=pending]{background:#fffaef;border-color:#ffda9d}
#sellerCard .btn{font-weight:800;text-align:center}
@media(max-width:680px){
 #sellerCard{grid-template-columns:auto 1fr;gap:12px;padding:15px}
 #sellerCard>svg{width:40px;height:40px;padding:8px}
 #sellerCard .btn,#sellerCard button{grid-column:1/-1}
}
#overview{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:18px;margin:22px 0 35px}
#overview .pass{min-height:265px;display:flex;flex-direction:column;justify-content:center;gap:16px}
#overview .pass>div:not(.horizon):not(#usage){max-width:57%}
.pill{display:inline-flex;padding:5px 12px;border-radius:100px;align-items:center;font-size:13px;font-weight:650;background:#fff0d8;color:var(--accent)}
.good{color:#005947;background:#b9f7dd}.warn{background:#ffefd7;color:#884307}
#currentPlan{overflow-wrap:anywhere;font-size:18px;line-height:1.4}
#remainingTime{display:block;font-size:clamp(22px,3.5vw,34px);font-weight:800;line-height:1.35;color:#005d5b;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#dueSoon{font-size:14px;line-height:1.5;padding:10px 13px;background:#fff3df;border-left:4px solid #ff9000;border-radius:8px;color:#763800}
#extendPlan{align-self:flex-start;max-width:100%;text-align:center}
#plansTitle,#alertsCard{scroll-margin-top:88px}
#extensionHint{margin:10px 0;padding:12px 14px;background:#e2f7f6;border-radius:12px;color:#155254}
.plan .newExpiry{grid-column:1/-1;color:#006560;font-weight:700;font-variant-numeric:tabular-nums}
#expiry{color:#365763;margin-top:5px}
#usage{background:#fffffff2;border-radius:12px;padding:11px 15px;font-size:14px}
progress{display:block;width:100%;height:7px;border:none;border-radius:8px;overflow:hidden;margin-top:9px;background:#d7eaeb}
progress::-webkit-progress-bar{background:#d7eaeb}progress::-webkit-progress-value{background:#06877f}
#task{overflow-wrap:anywhere;display:flex;flex-direction:column;justify-content:center;gap:14px;min-width:0}
${clientStyles}
.appMeta a::after,.openClient::after,#happHelp a::after{content:"";display:block;background:currentColor;width:16px;height:16px;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 19 19 5M5 5h14v14' fill='none' stroke='black' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat}
.appMeta a::after{width:12px;height:12px;margin-left:4px}
#happHelp{display:flex;align-items:center;gap:15px;flex-wrap:wrap;background:#0b303e;color:white;border-radius:20px;padding:17px 22px;margin:-14px 0 32px}
#watchHapp{flex:1 1 235px;justify-content:flex-start;color:#f0ffff;gap:15px;text-align:left;padding:0;background:none}
#watchHapp strong,#watchHapp small{display:block}
#watchHapp strong{font-size:17px}
#watchHapp small{color:#b7dcde;font-weight:500;margin-top:3px}
#watchHapp svg{flex:none;color:var(--orange);border-radius:50%;box-shadow:0 0 0 5px #ffffff0f}
#watchHapp:hover strong,#happHelp a:hover{text-decoration:underline}
#happHelp a{border:1px solid #92cbca80;border-radius:11px;display:inline-flex;gap:8px;align-items:center;justify-content:center;min-height:44px;padding:8px 13px;font-size:14px}
#happPlayer{padding:0;width:min(94vw,440px);max-width:94vw;max-height:96dvh;border:0;background:#0b303e;color:white;overflow:auto}
#happPlayer .row{padding:8px 14px 8px 17px;flex-wrap:nowrap}
#happPlayer h2{font-size:17px;text-align:left}
#happPlayer button{margin:0;padding:7px 12px;flex:none}
#happPlayer video{display:block;width:100%;max-height:calc(94dvh - 66px);aspect-ratio:9/16;background:#071f2b}
#happPlayer p{padding:14px;color:#edfafa}
#happPlayer a{color:#ffb243;text-decoration:underline}
@media(max-width:540px){#happHelp{padding:18px}#happHelp a{width:100%}#watchHapp{gap:12px}#watchHapp strong{font-size:16px}}
#actions>*{flex:1 1 110px}#actions{gap:8px}summary{font-weight:650;color:var(--accent);padding:8px 0}ol{padding-left:22px;color:#415963}li{margin:6px 0}
textarea{padding:10px;width:100%;border:1px solid #c2dcde;background:#f6ffff;border-radius:10px}
#plans{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px;margin:16px 0 30px}
.plan{min-width:0;overflow-wrap:anywhere;padding:21px;display:flex;flex-direction:column;gap:9px}.best{border:2px solid var(--orange);background:#fffdf7}
.price{font-size:30px;font-weight:750;letter-spacing:-1px}.plan button{margin-top:auto;width:100%}
#orders .row{border-top:1px solid #dbe8e9;margin-top:16px;padding-top:16px}
#orders small{display:block}#orders p{margin-top:8px}
dialog{color:inherit;max-width:min(93vw,405px);text-align:center}dialog::backdrop{background:#0a242baa}
dialog img{display:block;margin:14px auto;width:min(100%,260px);image-rendering:pixelated}dialog button{margin-top:16px}
@media(max-width:780px){#overview{grid-template-columns:1fr}#overview .pass{min-height:210px}#plans{grid-template-columns:1fr;gap:10px}.plan{display:grid;grid-template-columns:1fr auto;align-items:center}.price{grid-row:1;grid-column:2;font-size:25px}.plan button{grid-column:1/-1}.plan small{grid-column:1/-1}}
@media(max-width:520px){nav,main{width:92%}nav{min-height:65px;height:auto;gap:4px}nav button{padding:7px;font-size:13px}.brand{font-size:17px;gap:5px}main{padding-top:22px}.card,.pass{padding:18px;border-radius:17px}#overview{gap:12px;margin:16px 0 24px}#actions button{padding:10px 8px;flex:auto}.pass .network{height:min(33vw,140px);left:77%;top:31%}.pass .motion-toggle{width:32px;height:32px;top:6px;right:6px}#currentPlan{font-size:17px}#refresh{font-size:13px}}
@media(max-width:359px){
 body:not(.guest) .brand{font-size:0;gap:0}
 body:not(.guest) .brand svg{width:29px}
 #plans .plan{padding:14px;gap:7px}
 #currentPlan{font-size:16px}
 #actions button{padding-inline:9px}
 #overview .pass{padding:14px}
}
@media(max-height:500px) and (orientation:landscape){
 body:not(.guest) nav{min-height:56px;padding-block:6px}
 main{padding-top:16px}
 dialog{max-height:92dvh;overflow:auto}
 dialog img{width:min(100%,230px,64svh)}
}
`;

export function customerPage(offer:TrialOffer|null=defaultOffer,payEnabled=false){
  const nonce=randomHex(24);
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8">${favicon}
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>My VPN · PN-CAM</title><style nonce="${nonce}">${css}${offerStyles}${alertsStyle}${horizonStyles}${signInStyles}${supportStyles}${paymentWaitStyle}</style></head><body class="guest">
<header><nav><a href="/" class="brand">${brandIcon}PN-CAM</a>
<button id="lang"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20"/></svg><span>ភាសាខ្មែរ</span></button><a id="viewPlans" href="/#plan" data-km="មើលគម្រោង">View plans</a><button hidden id="logout" data-km="ចាកចេញ">Sign out</button></nav></header>
<main><div hidden id="notice" role="status"></div><p id="loading" data-km="កំពុងផ្ទុក…">Loading your account…</p>
${signInPanel(offer)}
<section id="member" hidden><div class="row spread"><h1 id="greeting"></h1><div class="support-actions">${supportLink}<button class="soft" id="refresh" data-km="ផ្ទុកឡើងវិញ">Refresh</button></div></div>
${payEnabled?'<a class="btn" href="/pay">PN-CAM Pay</a>':""}
<section id="sellerCard" hidden aria-labelledby="sellerTitle">
<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM5 13v7h14v-7M10 20v-5h4v5"/></svg>
<div aria-live="polite"><h2 id="sellerTitle"></h2><p id="sellerInfo"></p></div>
<a id="resellerAccess" class="btn" href="/reseller" hidden data-km="បើកផ្ទាំងអ្នកលក់បន្ត →">Open reseller dashboard →</a>
</section>
<div id="overview"><div class="pass">${horizon}<div><span id="status" class="pill"></span></div>
<div><h2 id="currentPlan"></h2><strong id="remainingTime" role="timer" hidden></strong><p id="expiry"></p></div>
<p id="dueSoon" role="status" hidden></p>
<a class="btn" href="#plansTitle" id="extendPlan" data-km="បន្តគម្រោង" hidden>Extend plan</a>
<div id="usage" hidden></div></div>
<div id="task" class="card"></div></div>
<section id="happHelp" aria-label="Happ">
<button id="watchHapp" aria-haspopup="dialog" aria-controls="happPlayer">
<svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="currentColor"/><path fill="#0b303e" d="M19 13.8a1.4 1.4 0 0 0-2 1.2v18a1.4 1.4 0 0 0 2 1.2l15-9a1.4 1.4 0 0 0 0-2.4z"/></svg>
<span><strong data-km="មើលវីដេអូភ្ជាប់ VPN ជាមួយ Happ">Watch the Happ setup guide</strong>
<small data-km="iPhone · ៤៤ វិនាទី · ខ្មែរ និងអង់គ្លេស">iPhone · 44 seconds · English and Khmer</small></span></button>
<a id="getHapp" href="https://apps.apple.com/app/id6504287215" target="_blank" rel="noopener noreferrer" data-km="ទាញយក Happ ពី App Store">Get Happ on the App Store</a>
</section>
<h2 id="plansTitle" tabindex="-1"></h2><p id="extensionHint" hidden></p><p id="payment"></p>${offerCards}<div id="plans"></div>
${alertsCard(false)}
<section class="card"><h2 data-km="ការទូទាត់ថ្មីៗ">Recent payments</h2><div id="orders"></div></section></section>
</main>${paymentWaitMarkup}<dialog id="qr" aria-labelledby="scan"><h2 id="scan" data-km="ស្កេនដោយកម្មវិធី VPN">Scan with your VPN app</h2>
<img id="code" alt="VLESS QR"><p data-km="រក្សាកូដនេះជាសម្ងាត់។ អ្នកដែលមានកូដនេះអាចប្រើ VPN របស់អ្នក។">Keep this code private. Anyone who scans it can use your VPN.</p>
<button id="close" data-km="បិទ">Close</button></dialog>
<dialog id="happPlayer" aria-labelledby="happTitle">
<div class="row spread"><h2 id="happTitle" data-km="របៀបប្រើ Happ លើ iPhone">Happ for iPhone</h2>
<button type="button" id="closeHapp" data-km="បិទ">Close</button></div>
<video id="happVideo" controls playsinline preload="none" aria-labelledby="happTitle"></video>
<p id="videoError" hidden><span data-km="មិនអាចចាក់វីដេអូបានទេ។">Video unavailable.</span>
<a href="/tutorial/pn-cam-happ-v1.mp4" download data-km="ទាញយកវីដេអូ">Download the video</a></p>
</dialog>
<script nonce="${nonce}">${script}\n${alertsClient}\n${horizonScript}</script></body></html>`;
  return new Response(html,{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src data:; media-src 'self'; font-src data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"
  }});
}

const script=`
const $=id=>document.getElementById(id);
let km=false, profile=null, busy=false;
try{km=localStorage.getItem("pn-lang")==="km"}catch{}
const t=(en,kh)=>km?kh:en;
${offerClient}
${paymentWaitScript}
// Remember the price card for this tab through Telegram. Checkout still needs a click.
const options=${JSON.stringify(PLANS)};
const requested=new URLSearchParams(location.search).get("plan");
let choice=options.find(plan=>plan.id===requested);
try{
  const key="pn-intent";
  if(requested!==null)sessionStorage.removeItem(key);
  if(choice)sessionStorage.setItem(key,JSON.stringify({id:choice.id,until:Date.now()+600000}));
  else if(requested===null){
    const intent=JSON.parse(sessionStorage.getItem(key)||"null");
    if(intent?.until>Date.now())choice=options.find(plan=>plan.id===intent.id);
  }
}catch{}
let revealChoice=!!choice;
const date=v=>new Date(v).toLocaleString(km?"km-KH":"en-GB",{timeZone:"Asia/Phnom_Penh",day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})+" GMT+7";
function money(v){return "$"+(v/100).toFixed(2)}
function element(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e}
async function api(path,method="GET",data){const r=await fetch("/api/portal"+path,{method,headers:method==="GET"?{}:{"Content-Type":"application/json"},...(data===undefined?{}:{body:JSON.stringify(data)}),credentials:"same-origin",cache:"no-store"});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error||"Request failed"),{status:r.status});return d}
async function checkout(planId){
  if(deal&&!applies(planId))throw Object.assign(Error(t("This code is for a different plan. Remove it to pay full price.","កូដនេះសម្រាប់គម្រោងផ្សេង។ សូមដកវាចេញដើម្បីទូទាត់តម្លៃពេញ។")),{status:400});
  if(!deal&&$("dealCode").value.trim()&&!$("dealBox").hidden)throw Object.assign(Error(t("Apply your code or clear it first.","សូមប្រើកូដ ឬសម្អាតវាជាមុន។")),{status:400});
  hostedCheckout(await paymentPost("/orders",{planId,...(applies(planId)?{coupon:deal.code}:{})}));
}
async function verifyOrder(id,tx){
  const result=await paymentPost(id?"/orders/"+encodeURIComponent(id)+"/check":"/khpay/return",tx?{transaction_id:tx}:{},"check");
  await refresh();
  notice(result.state==="paid"?t("Payment confirmed. Your VPN plan has been updated.","ការទូទាត់បានជោគជ័យ។ គម្រោង VPN របស់អ្នកបានធ្វើបច្ចុប្បន្នភាព។"):
    result.state==="pending"?t("Waiting for KHPAY confirmation. Check again before paying twice.","កំពុងរង់ចាំការបញ្ជាក់ពី KHPAY។ ពិនិត្យម្ដងទៀតមុនបង់ប្រាក់ម្ដងទៀត។"):
    t("This QR is no longer active. Check your payment history.","QR នេះលែងដំណើរការ។ សូមពិនិត្យប្រវត្តិទូទាត់។"));
}
async function paymentReturn(){
  const params=new URLSearchParams(location.search);
  const action=params.get("khpay"),id=params.get("order"),tx=params.get("transaction_id");
  if(action!=="return"&&action!=="cancel"&&!tx)return;
  history.replaceState(null,"","/portal");
  if(action==="cancel"){
    notice(t("Checkout closed. Review recent payments before starting another.","បានបិទការទូទាត់។ សូមមើលប្រវត្តិទូទាត់មុនព្យាយាមម្ដងទៀត។"));
    return;
  }
  if(id&&/^[a-f0-9]{20}$/.test(id))await verifyOrder(id,tx);
  else if(tx)await verifyOrder(null,tx);
}
function notice(msg=""){$("notice").textContent=msg;$("notice").hidden=!msg}
function language(){
  document.documentElement.lang=km?"km":"en";
  $("lang").lastElementChild.textContent=t("ភាសាខ្មែរ","English");
  for(const el of document.querySelectorAll("[data-km]")){
    el.dataset.en??=el.textContent;
    el.textContent=t(el.dataset.en,el.dataset.km);
  }
  // Direct sign-ins should not suggest a plan for an existing customer.
  $("offer").hidden=!choice&&(requested!=="trial"||$("offer").dataset.trial!=="1");
  if(choice){
    $("passTitle").textContent=t("Selected plan","គម្រោងដែលបានជ្រើស");
    $("passTerms").textContent=planName(choice)+" · "+money(choice.cents);
  }
  if(profile)render(profile);
}
function clearPrivate(){
  $("qr").close(); $("code").removeAttribute("src");
  $("task").replaceChildren();$("happHelp").hidden=false;
}
function signedOut(){
  clearTimeout(expiryTimer);$("extendPlan").hidden=$("dueSoon").hidden=$("remainingTime").hidden=$("extensionHint").hidden=true;
  clearAlerts();clearDeals();
  $("happPlayer").close();
  clearPrivate();profile=null;
  document.body.classList.add("guest");
  $("member").hidden=$("logout").hidden=true;
  $("signin").hidden=false;
  for(const id of ["greeting","currentPlan","remainingTime","dueSoon","expiry","extensionHint","usage","orders","plans"])$(id).replaceChildren();
}
async function run(b,fn){
  if(busy)return;
  busy=true;notice();
  const label=b?.textContent;
  if(b){b.disabled=true;b.textContent=t("Please wait…","សូមរង់ចាំ…")}
  try{await fn()}
  catch(e){
    if(e.status===401)signedOut();
    else notice(e.status?e.message:t("Unable to connect. Please try again.","មិនអាចភ្ជាប់បានទេ។ សូមព្យាយាមម្ដងទៀត។"));
  }finally{
    busy=false;$("loading").hidden=true;
    if(b){b.disabled=false;b.textContent=label}
  }
}
function button(label,fn,cls){
  const b=element("button",label,cls);b.onclick=()=>run(b,fn);return b;
}
${clientScript}
function setup(task,link){
  const app=vpnApps.find(a=>a.id===preferredApp);
  const direct=["happ","v2box","v2rayng"].includes(app.id);
  const current=()=>task.contains(select)&&profile?.vless===link&&link.startsWith("vless://");
  $("happHelp").hidden=app.id!=="happ";
  const picker=element("div",undefined,"appPicker");
  const label=element("label",t("VPN app","កម្មវិធី VPN"));
  const select=element("select");
  label.htmlFor=select.id="vpnApp";
  for(const client of vpnApps)select.add(new Option(client.name,client.id));
  select.value=app.id;
  select.onchange=()=>{
    if(busy||!current()||!select.value){select.value=app.id;return}
    preferredApp=select.value;
    try{localStorage.setItem("pn-vpn-app",preferredApp)}catch{}
    notice();clearPrivate();setup(task,link);
    $("vpnApp").focus({preventScroll:true});
  };
  const meta=element("div",undefined,"appMeta"),downloads=element("div");
  for(const [store,url] of app.downloads){
    const a=element("a",store);
    a.href=url;a.target="_blank";a.rel="noopener noreferrer";
    a.setAttribute("aria-label",t("Get "+app.name+" · ","ទាញយក "+app.name+" · ")+store);
    downloads.append(a);
  }
  meta.append(element("small",app.platforms),downloads);
  picker.append(label,select,meta);
  task.append(element("h2",t("Connect your device","ភ្ជាប់ឧបករណ៍របស់អ្នក")),picker);

  const guide=element("details"),steps=element("ol");
  guide.id="appHelp";guide.open=!direct;
  for(const step of instructions(app.id))steps.append(element("li",step));
  guide.append(element("summary",t("How to connect","របៀបភ្ជាប់")+" · "+app.name),steps);

  const tip=element("p",undefined,"connectTip");
  tip.id=app.id==="happ"?"happTip":"importTip";
  tip.hidden=true;tip.setAttribute("role","status");
  function hint(message){tip.textContent=message;tip.hidden=false}
  if(direct){
    const open=element("button",t("Open in ","បើកក្នុង ")+app.name,"openClient");
    open.id=app.id==="happ"?"openHapp":"openClient";
    open.onclick=()=>{
      if(!current()||busy)return;
      hint(t("If "+app.name+" doesn’t open, copy the link and follow the steps below.","បើ "+app.name+" មិនបើក សូមចម្លងតំណ ហើយធ្វើតាមជំហានខាងក្រោម។"));
      guide.open=true;
      try{launchClient(app.id,link)}catch{ /* Manual import remains available. */ }
    };
    task.append(open);
  }

  const controls=element("div",undefined,"row");controls.id="actions";
  const details=element("details"),raw=element("textarea");
  details.id="privateConfig";
  raw.readOnly=true;raw.rows=4;raw.setAttribute("aria-label","VLESS");
  details.append(element("summary",t("Show private link","បង្ហាញតំណឯកជន")),raw);
  details.ontoggle=()=>{raw.value=details.open&&current()?link:""};
  const copy=button(t("Copy link","ចម្លងតំណ"),async()=>{
    if(!current())return;
    try{
      await navigator.clipboard.writeText(link);
      if(!current())return;
      hint(t("Copied. Open "+app.name+" to import it.","បានចម្លង។ បើក "+app.name+" ដើម្បីនាំចូលតំណ។"));
      guide.open=true;
    }catch{
      if(!current())return;
      details.open=true;raw.value=link;raw.focus();raw.select();
      hint(t("Copy the selected link below.","សូមចម្លងតំណដែលបានជ្រើសខាងក្រោម។"));
    }
  },direct?"soft":"");
  const qr=button(t("QR code","កូដ QR"),async()=>{
    if(!current())return;
    const result=await api("/config-qr");
    if(!current())return;
    $("scan").textContent=t("Scan with "+app.name,"ស្កេនដោយប្រើ "+app.name);
    $("code").src=result.image;$("qr").showModal();
  },"soft");
  controls.append(copy,qr);
  task.append(tip,controls,guide,details,element("small",t("Keep your link and QR code private. Check your remaining time here in My VPN.",
    "សូមរក្សាតំណ និងកូដ QR ជាសម្ងាត់។ ពិនិត្យពេលវេលាដែលនៅសល់នៅទីនេះ។")));
  if(profile?.directAvailable){
    const panel=element("details"),out=element("div");
    const get=button(t("Get direct profile","ទទួលប្រវត្តិរូបផ្ទាល់"),async()=>{
      if(!current()||!panel.open)return;
      const data=await api("/direct-profile","POST",{});
      if(!current()||!panel.open)return;
      const linkBox=element("textarea"),image=element("img");
      image.src=data.image;image.alt="Direct VPN QR";image.style.cssText="display:block;max-width:100%;height:auto;margin:12px auto";
      linkBox.value=data.link;linkBox.readOnly=true;linkBox.rows=3;linkBox.setAttribute("aria-label","Direct VLESS");
      out.replaceChildren(element("strong",data.server+" · "+data.region),image,linkBox,
        button(t("Copy direct link","ចម្លងតំណផ្ទាល់"),async()=>{
          if(!current()||!panel.open)return;
          try{await navigator.clipboard.writeText(data.link);if(current())hint(t("Direct link copied.","បានចម្លងតំណផ្ទាល់។"))}
          catch{linkBox.focus();linkBox.select()}
        }));
      get.hidden=true;
    },"soft");
    panel.append(element("summary",t("Optional hybrid VPS profile","ជម្រើសភ្ជាប់ Hybrid VPS")),
      element("p",t("Import as a second profile. It uses the same data and IP limits. If the server goes offline, switch back to your regular link.",
        "នាំចូលជាជម្រើសទីពីរ។ កម្រិតទិន្នន័យ និង IP នៅដដែល។ ប្រសិនបើម៉ាស៊ីនមេផ្ដាច់ សូមប្រើតំណធម្មតាវិញ។")),get,out);
    panel.ontoggle=()=>{if(!panel.open){get.hidden=false;out.replaceChildren()}};
    task.append(panel);
  }
}
function planName(plan){
  return km?({"14d":"១៤ ថ្ងៃ","1m":"១ ខែ","3m":"៣ ខែ"}[plan.id]||plan.label):plan.label;
}
let clockOffset=0,expiryTimer;
function updateRemaining(){
  clearTimeout(expiryTimer);
  const p=profile,output=$("remainingTime"),alert=$("dueSoon");
  output.hidden=alert.hidden=true;
  output.textContent=alert.textContent="";
  if(!p?.expiresAt||!["Active","Provisioning","Quota reached"].includes(p.status))return;
  const left=Date.parse(p.expiresAt)-(Date.now()+clockOffset);
  if(!Number.isFinite(left))return;
  if(left<=0){
    // Clear private controls even if the expiry refresh cannot reach the server.
    const expired={...p,status:"Expired",vless:null,canRequestIps:false,
      serverTime:Date.now()+clockOffset,plans:p.plans.map(plan=>({...plan,extendsTo:null}))};
    render(expired);
    if(!busy)run(null,async()=>{
      const latest=await api("/me");
      if(profile===expired)render(latest);
    });
    return;
  }
  const day=86400000,days=Math.ceil(left/day),minutes=Math.ceil(left/60000);
  output.hidden=false;
  output.textContent=left>=day?days+t(days===1?" day left":" days left"," ថ្ងៃទៀត"):
    (minutes>=60?Math.floor(minutes/60)+t("h "," ម៉ោង "):"")+(minutes%60)+t("m left"," នាទីទៀត");
  alert.hidden=left>3*day||!!p.usage?.limitBytes;
  if(!alert.hidden)alert.textContent=!p.paymentsEnabled?t("Your plan ends soon.","គម្រោងរបស់អ្នកជិតផុតកំណត់។"):t("Your plan ends soon. Extend now to keep your remaining time.",
    "គម្រោងរបស់អ្នកជិតផុតកំណត់។ បន្តឥឡូវនេះដើម្បីរក្សាពេលវេលាដែលនៅសល់។");
  // Sleep until the next displayed unit changes. No minute-by-minute D1 reads.
  const unit=left>day?day:60000;
  expiryTimer=setTimeout(updateRemaining,(left-1)%unit+1);
}
document.addEventListener("visibilitychange",()=>{if(!document.hidden)updateRemaining()});
function billing(p){
  showBenefits(p);

  const extending=p.paymentsEnabled&&p.plans.some(plan=>plan.extendsTo);
  $("extendPlan").hidden=$("extensionHint").hidden=!extending;
  $("extensionHint").textContent=extending?t("Your payment adds time after "+date(p.expiresAt)+". Your VPN link keeps working.",
    "ការទូទាត់បន្ថែមពេលវេលាពី "+date(p.expiresAt)+"។ តំណ VPN របស់អ្នកនៅតែអាចប្រើបាន។"):"";
  $("plansTitle").textContent=extending?t("Extend your plan","បន្តគម្រោងរបស់អ្នក"):p.vless?t("Renew or upgrade","បន្ត ឬដំឡើងគម្រោង"):t("Choose a plan","ជ្រើសរើសគម្រោង");
  $("payment").textContent=!p.paymentsEnabled?t("Online payments are currently unavailable.","ការទូទាត់តាមអ៊ីនធឺណិតមិនទាន់អាចប្រើបានទេ។"):
    t("Pay with KHPAY. Open in Safari or Chrome and scan the KHQR in ABA Mobile within 3 minutes. Avoid Telegram’s browser.",
      "ទូទាត់តាម KHPAY។ សូមបើកក្នុង Safari ឬ Chrome ហើយស្កេន KHQR ជាមួយ ABA Mobile ក្នុង ៣ នាទី។ កុំប្រើកម្មវិធីរុករកក្នុង Telegram។");
  $("plans").replaceChildren();
  for(const plan of p.plans){
    const best=plan.id==="3m",card=element("article",undefined,"plan card"+(best?" best":""));
    const title=element("div",undefined,"row");
    title.append(element("h3",planName(plan)));
    if(choice?.id===plan.id){
      card.classList.add("chosen");
      title.append(element("span",t("Selected","បានជ្រើស"),"pill good"));
    }else if(best)title.append(element("span",t("Best value","ចំណេញបំផុត"),"pill"));
    const discounted=applies(plan.id),total=plan.cents-(discounted?deal.cents:0);
    card.append(title,element("div",money(total),"price"));
    if(discounted){const label=element("div",undefined,"was");label.append(element("del",money(plan.cents)),deal.code);card.append(label)}
    card.append(element("small",plan.id==="1m"?t("1 calendar month · Unlimited data","១ ខែតាមប្រតិទិន · ទិន្នន័យគ្មានកំណត់"):plan.days+t(" days · Unlimited data"," ថ្ងៃ · ទិន្នន័យគ្មានកំណត់")),
      element("p",(p.paidIpLimit??3)+t(" public IPs at a time"," IP សាធារណៈក្នុងពេលតែមួយ")));
    if(extending&&plan.extendsTo)card.append(element("small",t("New expiry ","ផុតកំណត់ថ្មី ")+date(plan.extendsTo),"newExpiry"));
    if(p.paymentsEnabled){
      const buy=button(t("Pay with KHPAY","ទូទាត់តាម KHPAY"),()=>checkout(plan.id),best?"":"soft");
      buy.setAttribute("aria-label",buy.textContent+" "+money(total));
      card.append(buy);
    }
    $("plans").append(card);
  }
  $("orders").replaceChildren();
  if(!p.orders.length)$("orders").append(element("p",t("Your payments will appear here.","ការទូទាត់របស់អ្នកនឹងបង្ហាញនៅទីនេះ។")));
  for(const order of p.orders){
    const item=element("div",undefined,"row spread"),info=element("div");
    const plan=p.plans.find(x=>x.id===order.plan_id);
    info.append(element("strong",(plan?planName(plan):order.plan_id)+" · "+money(order.amount_cents)),element("small",date(order.created_at*1000)));
    const state={expired:t("Expired","ផុតកំណត់"),cancelled:t("Cancelled","បានបោះបង់"),failed:t("Failed","បរាជ័យ"),pending:t("Pending","កំពុងរង់ចាំ"),paid:t("Paid","បានទូទាត់"),paid_sandbox:t("Test payment","ការទូទាត់សាកល្បង")}[order.state]||order.state;
    item.append(info,element("span",state,"pill "+(order.state==="paid"?"good":"warn")));
    if(order.state==="pending"&&!order.legacy){
      const actions=element("div",undefined,"row");
      actions.append(button(t("Check payment","ពិនិត្យការទូទាត់"),()=>verifyOrder(order.id),"soft"),
        button(t("Cancel QR","បោះបង់ QR"),async()=>{
          if(!confirm(t("Cancel this unpaid QR code?","បោះបង់ QR ដែលមិនទាន់ទូទាត់នេះ?")))return;
          const result=await paymentPost("/orders/"+encodeURIComponent(order.id)+"/expire",{},"cancel");
          await refresh();
          if(result.state==="paid")notice(t("Payment already confirmed.","បានបញ្ជាក់ការទូទាត់រួចហើយ។"));
        },"soft"));
      item.append(actions);
    }
    $("orders").append(item);
  }
}
function renderSeller(p){
  const card=$("sellerCard"),title=$("sellerTitle"),info=$("sellerInfo");
  const state=p.reseller?"active":p.resellerProgram?.state;
  card.hidden=!state;
  card.querySelector("button")?.remove();
  $("resellerAccess").hidden=state!=="active";
  if(!state)return;
  card.dataset.state=state;
  if(state==="active"){
    title.textContent=t("Reseller account","គណនីអ្នកលក់បន្ត");
    info.textContent=t("Buy monthly IP slots and manage your customers.","ទិញ IP ប្រចាំខែ និងគ្រប់គ្រងអតិថិជនរបស់អ្នក។");
    const gap=p.resellerProgram?.walletGap;
    if(gap){
      const message=element("span",t("Wallet short by ","កាបូបខ្វះ ")+money(gap.amount_cents-gap.credit_cents)+
        t(" for renewal on "," សម្រាប់ការបន្តនៅថ្ងៃ ")+date(gap.due_at*1000)+". ","lowWallet");
      const link=element("a",t("Top up wallet →","បញ្ចូលប្រាក់ →"));link.href="/reseller#wallet";
      message.append(link);info.append(message)
    }
  }else if(state==="pending"){
    title.textContent=t("Reseller request pending","កំពុងរង់ចាំការអនុម័ត");
    info.textContent=t("Your request is with the admin. Refresh here to check the decision.","សំណើរបស់អ្នកបានផ្ញើទៅអ្នកគ្រប់គ្រង។ សូមផ្ទុកឡើងវិញដើម្បីពិនិត្យលទ្ធផល។");
  }else if(state==="suspended"){
    title.textContent=t("Reseller access suspended","គណនីអ្នកលក់បន្តត្រូវបានផ្អាក");
    info.textContent=t("Contact the admin to restore access.","សូមទាក់ទងអ្នកគ្រប់គ្រងដើម្បីបើកគណនីឡើងវិញ។");
  }else{
    const declined=state==="declined";
    title.textContent=declined?t("Reseller request declined","សំណើលក់បន្តត្រូវបានបដិសេធ"):t("Become a reseller","ក្លាយជាអ្នកលក់បន្ត");
    info.textContent=t("Sell PN-CAM VPN to your customers. ","លក់ VPN របស់ PN-CAM ទៅអតិថិជនរបស់អ្នក។ ")+money(p.resellerProgram.cents)+t(" per IP per month, plus 1 free for every 10."," ក្នុងមួយ IP ក្នុងមួយខែ ទិញ ១០ ថែម ១។");
    const apply=button(declined?t("Apply again","ស្នើម្ដងទៀត"):t("Request reseller access","ស្នើសុំសិទ្ធិលក់បន្ត"),async()=>{
      if(!confirm(t("Send a reseller request to the admin? Applying is free.","ផ្ញើសំណើលក់បន្តទៅអ្នកគ្រប់គ្រង? ការស្នើសុំគឺឥតគិតថ្លៃ។")))return;
      try{render(await api("/reseller-request","POST",{}))}
      catch(e){if(e.status!==409)throw e;await refresh()}
    });
    apply.id="applySeller";card.append(apply);
  }
}
function render(p){
  if(profile!==p)clockOffset=Number.isFinite(p.serverTime)?p.serverTime-Date.now():0;
  clearPrivate();profile=p;
  renderSeller(p);
  void loadAlerts().then(()=>{
    if(profile!==p||location.hash!=="#alertsCard")return;
    history.replaceState(history.state,"",location.pathname+location.search);
    if($("alertsCard").hidden){
      notice(t("Telegram alerts are unavailable. Check your balance in the reseller dashboard.","មិនអាចប្រើការជូនដំណឹងតាម Telegram បានទេ។ សូមពិនិត្យសមតុល្យក្នុងផ្ទាំងអ្នកលក់បន្ត។"));
      return;
    }
    $("alertsCard").scrollIntoView({block:"center"});
  });
  document.body.classList.remove("guest");
  $("signin").hidden=true;$("member").hidden=$("logout").hidden=false;
  $("greeting").textContent=t("Hello, ","សួស្តី ")+p.name;
  const trial=!!p.usage?.limitBytes,plan=p.plans.find(x=>x.label===p.plan);
  const labels={"Active":"កំពុងប្រើ","Disabled":"បានបិទ","Expired":"ផុតកំណត់","No subscription":"មិនទាន់មានគម្រោង","Starts on first use":"ចាប់ផ្តើមពេលប្រើលើកដំបូង","Quota reached":"អស់ទិន្នន័យ","Provisioning":"កំពុងរៀបចំ","Account unavailable":"គណនីមិនអាចប្រើបាន","VPN backend unavailable":"សេវា VPN មិនអាចប្រើបាន"};
  $("status").textContent=t(p.status,labels[p.status]||p.status);
  $("status").className="pill "+(p.vless?"good":"warn");
  $("currentPlan").textContent=trial?t("Free trial","សាកល្បងឥតគិតថ្លៃ"):plan?t("Plan · ","គម្រោង · ")+planName(plan):p.plan||"PN-CAM VPN";
  $("expiry").textContent=p.expiresAt?(p.status==="Expired"?t("Expired ","ផុតកំណត់នៅ "):t("Expires ","ផុតកំណត់នៅ "))+date(p.expiresAt):"";
  const usage=$("usage");usage.hidden=!trial&&!(p.vless&&p.usage?.clientIpLimit!=null);usage.replaceChildren();
  if(trial){
    const {usedBytes,limitBytes}=p.usage;
    if(usedBytes!=null){
      const meter=element("progress");meter.max=limitBytes;meter.value=usedBytes;
      meter.setAttribute("aria-label",t("Trial data","ទិន្នន័យសាកល្បង"));
      usage.append((usedBytes/1e9).toFixed(2)+" / "+limitBytes/1e9+t(" GB used or reserved"," GB បានប្រើ ឬបានបម្រុងទុក"),meter);
    }else usage.append(t("Usage unavailable","មិនមានព័ត៌មានការប្រើប្រាស់"));
    usage.append(element("div",p.usage.activeIps!=null?p.usage.activeIps+" / 1 "+t("public IP in use","IP សាធារណៈកំពុងប្រើ"):t("One public IP at a time","អាសយដ្ឋាន IP សាធារណៈមួយក្នុងពេលតែមួយ")));
    if(p.trial?.available&&p.trial.retryAt&&p.status==="Active"){
      usage.append(element("small",t("Next trial available from ","អាចសាកល្បងម្ដងទៀតចាប់ពី ")+date(p.trial.retryAt)));
    }
  }
  if(!trial&&p.vless&&p.usage?.clientIpLimit!=null){
    const n=p.usage.clientIpLimit;
    const label=p.usage.activeIps!=null?p.usage.activeIps+" / "+n+t(" public IPs in use"," IP សាធារណៈកំពុងប្រើ"):
      n?n+t(n===1?" public IP at a time":" public IPs at a time"," IP សាធារណៈក្នុងពេលតែមួយ"):t("Unlimited public IPs","អាសយដ្ឋាន IP មិនកំណត់");
    usage.append(element("strong",label),
      element("p",t("Devices with the same public IP share one slot.","ឧបករណ៍ដែលមាន IP សាធារណៈដូចគ្នា រាប់តែមួយ។")));
    if(p.canRequestIps){
      if(p.request?.kind==="ips"&&!p.request.declined)usage.append(element("p",t("Your request for more IPs is with the admin.","អ្នកគ្រប់គ្រងបានទទួលសំណើសុំបន្ថែម IP របស់អ្នក។")));
      else{
        if(p.request?.kind==="ips")usage.append(element("p",t("Your last request for more IPs was declined.","សំណើបន្ថែម IP ចុងក្រោយរបស់អ្នកត្រូវបានបដិសេធ។")));
        usage.append(button(t("Ask admin for more IPs","ស្នើអ្នកគ្រប់គ្រងបន្ថែម IP"),async()=>render(await api("/ip-request","POST",{})),"soft"));
      }
    }
  }
  const task=$("task");
  if(p.vless)setup(task,p.vless);
  else if(p.trial?.eligible&&p.trial.available){
    const {days,bytes,cooldownDays:wait,headline,headlineKm,revision}=p.trial;
    const summary=bytes/1e9+" GB · "+days+t(days===1?" day":" days"," ថ្ងៃ")+t(" · 1 public IP"," · IP សាធារណៈ ១");
    const again=wait?t("You can start another trial "+wait+(wait===1?" day":" days")+" after expiry.","អ្នកអាចសាកល្បងម្ដងទៀត "+wait+" ថ្ងៃក្រោយពេលផុតកំណត់។"):t("You can start another trial as soon as this one expires.","អ្នកអាចសាកល្បងម្ដងទៀតនៅពេលផុតកំណត់។");
    task.append(element("h2",t(headline||"Try PN-CAM for free",headlineKm||headline||"សាកល្បង PN-CAM ឥតគិតថ្លៃ")),
      element("strong",summary),
      element("p",t("Start now to get your VPN link instantly.","ចាប់ផ្ដើមឥឡូវនេះ ដើម្បីទទួលបានតំណ VPN ភ្លាមៗ។")+" "+again),
      button(t("Start free trial","ចាប់ផ្ដើមសាកល្បងឥតគិតថ្លៃ"),async()=>{
        try{
          render(await api("/trial","POST",{revision}));
        }catch(error){
          if(error.status!==409)throw error;
          await refresh();
          if(!profile?.vless)notice(t("Your account or the offer changed. Check the updated details.","គណនី ឬការផ្ដល់ជូនបានផ្លាស់ប្ដូរ។ សូមពិនិត្យព័ត៌មានថ្មី។"));
        }
      }));
  }else{
    const retry=["Provisioning","VPN backend unavailable","Account unavailable"].includes(p.status);
    task.append(element("h2",retry?t("Check again shortly","សូមពិនិត្យម្ដងទៀតបន្តិចទៀត"):t("VPN access","ការប្រើប្រាស់ VPN")),
      element("p",retry?t("Refresh to check if your VPN link is ready.","ផ្ទុកឡើងវិញដើម្បីពិនិត្យតំណ VPN។"):
        p.status==="Disabled"?t("Contact support about your account.","សូមទាក់ទងផ្នែកជំនួយ។"):
        p.trial?.available&&p.trial.retryAt&&Date.parse(p.trial.retryAt)>Date.now()?t("Start another trial from ","អាចសាកល្បងម្ដងទៀតនៅ ")+date(p.trial.retryAt):
        t("Choose a plan below to get started.","ជ្រើសរើសគម្រោងខាងក្រោមដើម្បីចាប់ផ្ដើម។")));
  }
  billing(p);
  updateRemaining();
  try{sessionStorage.removeItem("pn-intent")}catch{}
  if(revealChoice){
    revealChoice=false;
    document.querySelector(".chosen")?.scrollIntoView({block:"center"});
  }
}
async function refresh(){render(await api("/me"))}
$("refresh").onclick=()=>run($("refresh"),refresh);
$("logout").onclick=()=>run($("logout"),async()=>{await api("/logout","POST",{});forgetInvite();signedOut();location.replace("/")});
const player=$("happPlayer"),video=$("happVideo");
$("watchHapp").onclick=()=>{
  if(!profile)return;
  $("videoError").hidden=true;
  player.showModal();
  video.src="/tutorial/pn-cam-happ-v1.mp4";
  video.play().catch(()=>{ /* The native play button also works with autoplay disabled. */ });
};
video.onerror=()=>{if(player.open&&video.hasAttribute("src"))$("videoError").hidden=false};
$("closeHapp").onclick=()=>player.close();
player.onclose=()=>{
  video.pause();video.removeAttribute("src");video.load();
  $("videoError").hidden=true;
};
$("close").onclick=()=>$("qr").close();
$("qr").onclose=()=>$("code").removeAttribute("src");
$("lang").onclick=()=>{
  if(busy)return;
  km=!km;try{localStorage.setItem("pn-lang",km?"km":"en")}catch{}
  notice();language();
};
window.addEventListener("pagehide",signedOut);
window.addEventListener("pageshow",e=>{if(e.persisted)location.reload()});
language();
run(null,async()=>{try{await refresh()}catch(e){signedOut();throw e}await paymentReturn()});
`;
