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
#overview{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:18px;margin:22px 0 35px}
#overview .pass{min-height:265px;display:flex;flex-direction:column;justify-content:center;gap:16px}
#overview .pass>div:not(.horizon):not(#usage){max-width:57%}
.pill{display:inline-flex;padding:5px 12px;border-radius:100px;align-items:center;font-size:13px;font-weight:650;background:#fff0d8;color:var(--accent)}
.good{color:#005947;background:#b9f7dd}.warn{background:#ffefd7;color:#884307}
#currentPlan{overflow-wrap:anywhere;font-size:29px;line-height:1.32}#expiry{color:#365763;margin-top:5px}
#usage{background:#fffffff2;border-radius:12px;padding:11px 15px;font-size:14px}
progress{display:block;width:100%;height:7px;border:none;border-radius:8px;overflow:hidden;margin-top:9px;background:#d7eaeb}
progress::-webkit-progress-bar{background:#d7eaeb}progress::-webkit-progress-value{background:#06877f}
#task{overflow-wrap:anywhere;display:flex;flex-direction:column;justify-content:center;gap:14px;min-width:0}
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
@media(max-width:520px){nav,main{width:92%}nav{min-height:65px;height:auto;gap:4px}nav button{padding:7px;font-size:13px}.brand{font-size:17px;gap:5px}main{padding-top:22px}.card,.pass{padding:18px;border-radius:17px}#overview{gap:12px;margin:16px 0 24px}#actions button{padding:10px 8px;flex:auto}.pass .network{height:min(33vw,140px);left:77%;top:31%}.pass .motion-toggle{width:32px;height:32px;top:6px;right:6px}#currentPlan{font-size:24px}#refresh{font-size:13px}}
@media(max-width:359px){
 body:not(.guest) .brand{font-size:0;gap:0}
 body:not(.guest) .brand svg{width:29px}
 #plans .plan{padding:14px;gap:7px}
 #currentPlan{font-size:21px}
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

export function customerPage(offer:TrialOffer|null=defaultOffer){
  const nonce=randomHex(24);
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8">${favicon}
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>My VPN · PN-CAM</title><style nonce="${nonce}">${css}${horizonStyles}${signInStyles}</style></head><body class="guest">
<header><nav><a href="/" class="brand">${brandIcon}PN-CAM</a>
<button id="lang"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20"/></svg><span>ភាសាខ្មែរ</span></button><a id="viewPlans" href="/#plan" data-km="មើលគម្រោង">View plans</a><button hidden id="logout" data-km="ចាកចេញ">Sign out</button></nav></header>
<main><div hidden id="notice" role="status"></div><p id="loading" data-km="កំពុងផ្ទុក…">Loading your account…</p>
${signInPanel(offer)}
<section id="member" hidden><div class="row spread"><h1 id="greeting"></h1><button class="soft" id="refresh" data-km="ផ្ទុកឡើងវិញ">Refresh</button></div>
<div id="overview"><div class="pass">${horizon}<div><span id="status" class="pill"></span></div>
<div><h2 id="currentPlan"></h2><p id="expiry"></p></div><div id="usage" hidden></div></div>
<div id="task" class="card"></div></div>
<h2 id="plansTitle"></h2><p id="payment"></p><div id="plans"></div>
<section class="card"><h2 data-km="ការទូទាត់ថ្មីៗ">Recent payments</h2><div id="orders"></div></section></section>
</main><dialog id="qr" aria-labelledby="scan"><h2 id="scan" data-km="ស្កេនដោយកម្មវិធី VPN">Scan with your VPN app</h2>
<img id="code" alt="VLESS QR"><p data-km="រក្សាកូដនេះជាសម្ងាត់។ អ្នកដែលមានកូដនេះអាចប្រើ VPN របស់អ្នក។">Keep this code private. Anyone who scans it can use your VPN.</p>
<button id="close" data-km="បិទ">Close</button></dialog>
<script nonce="${nonce}">${script}\n${horizonScript}</script></body></html>`;
  return new Response(html,{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src data:; font-src data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"
  }});
}

const script=`
const $=id=>document.getElementById(id);
let km=false, profile=null, busy=false;
try{km=localStorage.getItem("pn-lang")==="km"}catch{}
const t=(en,kh)=>km?kh:en;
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
  const result=await api("/orders","POST",{planId});
  if(!/^txn_[a-zA-Z0-9_-]{1,120}$/.test(result.transaction_id) ||
    result.payment_url!=="https://khpay.site/pay/"+result.transaction_id)throw Error("Invalid checkout destination");
  location.assign(result.payment_url);
}
async function verifyOrder(id,tx){
  const result=await api(id?"/orders/"+encodeURIComponent(id)+"/check":"/khpay/return","POST",tx?{transaction_id:tx}:{});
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
  $("task").replaceChildren();
}
function signedOut(){
  clearPrivate();profile=null;
  document.body.classList.add("guest");
  $("member").hidden=$("logout").hidden=true;
  $("signin").hidden=false;
  for(const id of ["greeting","currentPlan","expiry","usage","orders","plans"])$(id).replaceChildren();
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
function setup(task,link){
  const controls=element("div",undefined,"row");controls.id="actions";
  const details=element("details"),raw=element("textarea");
  raw.readOnly=true;raw.rows=4;raw.setAttribute("aria-label","VLESS");
  details.append(element("summary",t("Show private link","បង្ហាញតំណឯកជន")),raw);
  details.ontoggle=()=>{raw.value=details.open?link:""};
  controls.append(button(t("Copy link","ចម្លងតំណ"),async()=>{
    try{await navigator.clipboard.writeText(link);notice(t("Copied. Import from clipboard in your VPN app.","បានចម្លង។ សូមនាំចូលពីក្តារតម្បៀតខ្ទាស់ក្នុងកម្មវិធី VPN។"))}
    catch{details.open=true;raw.value=link;raw.focus();raw.select();notice(t("Select and copy the link below.","សូមចម្លងតំណខាងក្រោម។"))}
  }),button(t("QR code","កូដ QR"),async()=>{
    const result=await api("/config-qr");
    $("code").src=result.image;$("qr").showModal();
  },"soft"));
  const guide=element("details"),steps=element("ol");
  for(const step of [
    t("Open a VLESS app such as v2rayNG, v2rayN or Hiddify.","បើកកម្មវិធី VLESS ដូចជា v2rayNG, v2rayN ឬ Hiddify។"),
    t("Choose Add profile, then import from clipboard or scan the QR code on another screen.","ជ្រើសបន្ថែមប្រវត្តិរូប រួចនាំចូលតំណដែលបានចម្លង ឬស្កេនកូដ QR ពីអេក្រង់ផ្សេង។"),
    t("Select PN-CAM and tap Connect. Allow the VPN connection when prompted.","ជ្រើស PN-CAM ហើយចុចភ្ជាប់។ អនុញ្ញាតការភ្ជាប់ VPN ពេលកម្មវិធីស្នើសុំ។")
  ])steps.append(element("li",step));
  guide.append(element("summary",t("How to connect","របៀបភ្ជាប់")),steps);
  task.append(element("h2",t("Connect your device","ភ្ជាប់ឧបករណ៍របស់អ្នក")),element("p",t("Import your private link into a VLESS app. Keep it secret.","នាំចូលតំណឯកជនទៅក្នុងកម្មវិធី VLESS។ កុំចែករំលែកតំណនេះ។")),controls,guide,details);
}
function planName(plan){
  return km?({"14d":"១៤ ថ្ងៃ","1m":"១ ខែ","3m":"៣ ខែ"}[plan.id]||plan.label):plan.label;
}
function billing(p){

  $("plansTitle").textContent=p.vless?t("Renew or upgrade","បន្ត ឬដំឡើងគម្រោង"):t("Choose a plan","ជ្រើសរើសគម្រោង");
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
    card.append(title,element("div",money(plan.cents),"price"),element("small",plan.days+t(" days · Unlimited data"," ថ្ងៃ · ទិន្នន័យគ្មានកំណត់")),
      element("p",(p.paidIpLimit??3)+t(" public IPs at a time"," IP សាធារណៈក្នុងពេលតែមួយ")));
    if(p.paymentsEnabled){
      const buy=button(t("Pay with KHPAY","ទូទាត់តាម KHPAY"),()=>checkout(plan.id),best?"":"soft");
      buy.setAttribute("aria-label",buy.textContent+" "+money(plan.cents));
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
          const result=await api("/orders/"+encodeURIComponent(order.id)+"/expire","POST",{});
          await refresh();
          if(result.state==="paid")notice(t("Payment already confirmed.","បានបញ្ជាក់ការទូទាត់រួចហើយ។"));
        },"soft"));
      item.append(actions);
    }
    $("orders").append(item);
  }
}
function render(p){
  clearPrivate();profile=p;
  document.body.classList.remove("guest");
  $("signin").hidden=true;$("member").hidden=$("logout").hidden=false;
  $("greeting").textContent=t("Hello, ","សួស្តី ")+p.name;
  const trial=!!p.usage?.limitBytes,plan=p.plans.find(x=>x.label===p.plan);
  const labels={"Active":"កំពុងប្រើ","Disabled":"បានបិទ","Expired":"ផុតកំណត់","No subscription":"មិនទាន់មានគម្រោង","Starts on first use":"ចាប់ផ្តើមពេលប្រើលើកដំបូង","Quota reached":"អស់ទិន្នន័យ","Provisioning":"កំពុងរៀបចំ","Account unavailable":"គណនីមិនអាចប្រើបាន","VPN backend unavailable":"សេវា VPN មិនអាចប្រើបាន"};
  $("status").textContent=t(p.status,labels[p.status]||p.status);
  $("status").className="pill "+(p.vless?"good":"warn");
  $("currentPlan").textContent=trial?t("Free trial","សាកល្បងឥតគិតថ្លៃ"):plan?planName(plan):p.plan||"PN-CAM VPN";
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
      usage.append(element("small",t("Next trial request from ","អាចស្នើសុំសាកល្បងម្ដងទៀតចាប់ពី ")+date(p.trial.retryAt)));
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
        if(p.request?.kind==="ips")usage.append(element("p",t("Your last request was declined.","សំណើចុងក្រោយរបស់អ្នកត្រូវបានបដិសេធ។")));
        usage.append(button(t("Ask admin for more IPs","ស្នើអ្នកគ្រប់គ្រងបន្ថែម IP"),async()=>render(await api("/ip-request","POST",{})),"soft"));
      }
    }
  }
  const task=$("task");
  if(p.vless)setup(task,p.vless);
  else if(p.trial?.eligible&&(p.trial.available||(p.request?.kind==="trial"&&!p.request.declined))){
    const terms=p.request?.terms||p.trial,days=terms.days,gb=terms.bytes/1e9,wait=terms.cooldownDays;
    const summary=gb+" GB · "+days+t(days===1?" day":" days"," ថ្ងៃ")+t(" · 1 public IP"," · IP សាធារណៈ ១");
    const again=wait?t("Request another trial "+wait+(wait===1?" day":" days")+" after expiry.","អាចស្នើសុំម្ដងទៀត "+wait+" ថ្ងៃក្រោយពេលផុតកំណត់។"):t("Request another trial as soon as this one expires.","អាចស្នើសុំម្ដងទៀតនៅពេលផុតកំណត់។");
    if(p.request?.kind==="trial"&&!p.request.declined){
      task.append(element("h2",t("Trial requested","បានស្នើសុំសាកល្បង")),
        element("p",summary),element("p",again),
        element("p",t("Waiting for admin approval. Refresh to see your VPN link after approval.","កំពុងរង់ចាំការអនុម័ត។ ផ្ទុកឡើងវិញដើម្បីមើលតំណ VPN បន្ទាប់ពីបានអនុម័ត។")));
    }else{
      task.append(element("h2",t(p.trial.headline||"Try PN-CAM for free",p.trial.headlineKm||p.trial.headline||"សាកល្បង PN-CAM ឥតគិតថ្លៃ")));
      if(p.request?.kind==="trial")task.append(element("p",t("Your last request was declined.","សំណើចុងក្រោយរបស់អ្នកត្រូវបានបដិសេធ។")));
      task.append(element("p",summary),element("p",t("Your trial starts when the admin approves it.","ការសាកល្បងចាប់ផ្តើមនៅពេលអ្នកគ្រប់គ្រងអនុម័ត។")+" "+again),
        button(t("Request free trial","ស្នើសុំសាកល្បង"),async()=>render(await api("/trial","POST",{revision:p.trial.revision}))));
    }
  }else{
    const retry=["Provisioning","VPN backend unavailable","Account unavailable"].includes(p.status);
    task.append(element("h2",retry?t("Check again shortly","សូមពិនិត្យម្ដងទៀតបន្តិចទៀត"):t("VPN access","ការប្រើប្រាស់ VPN")),
      element("p",retry?t("Refresh to check if your VPN link is ready.","ផ្ទុកឡើងវិញដើម្បីពិនិត្យតំណ VPN។"):
        p.status==="Disabled"?t("Contact support about your account.","សូមទាក់ទងផ្នែកជំនួយ។"):
        p.trial?.available&&p.trial.retryAt&&Date.parse(p.trial.retryAt)>Date.now()?t("Request another trial from ","អាចសាកល្បងម្ដងទៀតនៅ ")+date(p.trial.retryAt):
        t("Choose a plan below to get started.","ជ្រើសរើសគម្រោងខាងក្រោមដើម្បីចាប់ផ្ដើម។")));
  }
  billing(p);
  try{sessionStorage.removeItem("pn-intent")}catch{}
  if(revealChoice){
    revealChoice=false;
    document.querySelector(".chosen")?.scrollIntoView({block:"center"});
  }
}
async function refresh(){render(await api("/me"))}
$("refresh").onclick=()=>run($("refresh"),refresh);
$("logout").onclick=()=>run($("logout"),async()=>{await api("/logout","POST",{});signedOut();location.replace("/")});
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
