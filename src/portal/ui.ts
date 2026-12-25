import { PLANS } from "./plans";
import { randomHex } from "./crypto";

// The landscape is embedded so the portal never requests third-party images.
const landscape = `<svg class="sky" viewBox="0 0 720 360" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
<defs>
<linearGradient id="sky" x2=".2" y2="1"><stop stop-color="#293ba1"/><stop offset=".48" stop-color="#5987ef"/><stop offset=".8" stop-color="#f6bdac"/></linearGradient>
<linearGradient id="mist"><stop stop-color="#15276e"/><stop offset="1" stop-color="#15276e" stop-opacity="0"/></linearGradient>
<radialGradient id="sun"><stop stop-color="#fff6d7"/><stop offset=".28" stop-color="#ffecce"/><stop offset=".3" stop-color="#ffc59b" stop-opacity=".68"/><stop offset="1" stop-color="#ffccb4" stop-opacity="0"/></radialGradient>
</defs><path fill="url(#sky)" d="M0 0h720v360H0z"/>
<circle cx="517" cy="133" r="109" fill="url(#sun)"/>
${Array.from({length:62},(_,i)=>'<circle fill="white" opacity=".6" cx="'+(i*127%720)+'" cy="'+(i*i*47%123)+'" r="'+(.45+i%3*.35)+'"/>').join("")}
<path d="M0 215L162 128l46 36 20-7 54 27 63-38 28 22 43-17 58 31 78-17 57-41 111 39v197H0" fill="#8396e9"/>
<path d="M98 265l116-76 32-1 45-37 28 2 64-61 21 29 14 5 23 33 39 18 44 48 88 35v100H0" fill="#3a56c0"/>
<path d="M290 154l29-1 64-61-18 44-16 7-29 40 9-28-30 22zm93-62 21 29 14 5 23 33 39 18 44 48-68-38-25-22-18-10-17-29 2 22-18-28z" fill="#b2d5ff"/>
<path d="M720 92l-43 29-37-3-72 72-22 5-59 38-122 11-84 116h439" fill="#283b9c"/>
<path d="M640 118l-72 72-22 5-59 38 80-27 37-33 9-1zm37 3 43-29-44 57-36 28 22-44z" fill="#7598ef"/>
<path fill="#1c3082" d="M0 216l240-38 84 38 30 2 57 35 122 38 187-74v143H0z"/>
<path d="M0 306l246-40 158 38 123-21 116-55 77-22v154H0" fill="#111e59"/>
<path d="M305 180Q475 23 599 174T770 159" stroke="white" stroke-dasharray="4 6" opacity=".75" fill="none"/>
<g fill="#fff" stroke="#fff5" stroke-width="12"><circle cx="305" cy="180" r="5"/><circle cx="599" cy="174" r="5"/></g>
<path fill="url(#mist)" d="M0 0h361v360H0z"/></svg>`;

const css=`
*{box-sizing:border-box}body{margin:0;color:#172044;background:#f4f6fc;font:15px/1.55 system-ui,"Noto Sans Khmer",sans-serif}
[hidden]{display:none!important}button,a,summary{cursor:pointer}button,a{font:inherit;text-decoration:none;font-weight:650;color:inherit}
button,.btn{min-height:44px;padding:11px 17px;display:inline-flex;align-items:center;justify-content:center;gap:9px;background:#364fda;color:white;border:0;border-radius:12px}
button:hover,.btn:hover{filter:brightness(.94)}button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:3px solid #f3a742;outline-offset:3px}
header{background:white;border-bottom:1px solid #e6eaf4}
nav,main{width:min(94%,1000px);margin:auto}nav,.row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
nav{height:74px;gap:8px}.brand{display:flex;align-items:center;gap:9px;margin-right:auto;font-size:21px;letter-spacing:-.7px;font-weight:850}
nav button,.soft{background:#edf1ff;color:#3046b9}nav button{padding:8px 13px;font-size:14px}#logout{background:none;color:#515e78}
main{padding:34px 0 65px}.spread{justify-content:space-between}
h1,h2,h3,p{margin:0}h1{font-size:clamp(24px,4vw,32px);overflow-wrap:anywhere;line-height:1.35}h2{font-size:21px}h3{font-size:17px}
:lang(en) h1,:lang(en) h2{letter-spacing:-.65px}
p,small{color:#596583}small{font-size:13px}
.card,.pass,dialog{border-radius:22px;background:white;border:1px solid #e0e6f3;box-shadow:0 5px 15px #182b6606;padding:25px}
.pass{background:#15276e;color:white;position:relative;overflow:hidden;isolation:isolate;border:none}
.sky{position:absolute;right:0;top:0;width:76%;height:100%;z-index:-2}
.sky+div{position:relative}
#signin{max-width:850px;margin:6vh auto 0;display:grid;grid-template-columns:1fr 1fr;padding:0;overflow:hidden}
#signin .pass{border-radius:0;display:flex;align-items:flex-end;min-height:390px}
#signin .sky{width:100%}
#signin h2{font-size:28px}#signin .intro{align-self:center;padding:36px}
.intro a:not(.btn){color:#3046b9}.plan.chosen{outline:3px solid #245cff;outline-offset:3px;scroll-margin:85px}
.intro p{margin:14px 0 25px}.intro small{display:block;margin-top:15px;text-align:center}
.btn{width:100%;background:#0974bc}
#notice{position:sticky;top:10px;z-index:3;padding:14px;background:#152451;color:white;border-radius:12px;margin-bottom:18px}
#overview{display:grid;grid-template-columns:1.35fr 1fr;gap:18px;margin:22px 0 35px}
#overview .pass{min-height:265px;display:flex;flex-direction:column;justify-content:center;gap:16px}
#overview .pass:before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,#15276e 20%,#15276ed9 44%,#15276e88 61%,transparent 83%)}
.pill{display:inline-flex;padding:5px 12px;border-radius:100px;align-items:center;font-size:13px;font-weight:650;background:#eaf0ff;color:#2840a1}
.good{color:#005947;background:#b9f7dd}.warn{background:#ffefd7;color:#884307}
#currentPlan{font-size:29px;line-height:1.32}#expiry{color:#eef4ff;margin-top:5px}
#usage{background:#111e55a8;border-radius:12px;padding:11px 15px;font-size:14px}
progress{display:block;width:100%;height:7px;border:none;border-radius:8px;overflow:hidden;margin-top:9px;background:#ffffff45}
progress::-webkit-progress-bar{background:#ffffff45}progress::-webkit-progress-value{background:#86f8dd}
#task{display:flex;flex-direction:column;justify-content:center;gap:14px;min-width:0}
#actions>*{flex:1}#actions{gap:8px}summary{font-weight:650;color:#334fc0;padding:8px 0}ol{padding-left:22px;color:#52617c}li{margin:6px 0}
textarea{padding:10px;width:100%;border:1px solid #cfd7e8;background:#f8faff;border-radius:10px}
#plans{display:grid;grid-template-columns:repeat(3,1fr);gap:15px;margin:16px 0 30px}
.plan{padding:21px;display:flex;flex-direction:column;gap:9px}.best{border:2px solid #6175ed;background:#f0f3ff}
.price{font-size:30px;font-weight:750;letter-spacing:-1px}.plan button{margin-top:auto;width:100%}
#orders .row{border-top:1px solid #e7ebf5;margin-top:16px;padding-top:16px}
#orders small{display:block}#orders p{margin-top:8px}
dialog{color:inherit;max-width:min(93vw,405px);text-align:center}dialog::backdrop{background:#0b153caa}
dialog img{display:block;margin:14px auto;width:min(100%,260px);image-rendering:pixelated}dialog button{margin-top:16px}
@media(max-width:780px){#overview,#signin{grid-template-columns:1fr}#signin{margin:0 auto;max-width:460px}#signin .pass{min-height:200px}#signin .intro{padding:24px}#overview .pass{min-height:210px}#plans{grid-template-columns:1fr;gap:10px}.plan{display:grid;grid-template-columns:1fr auto;align-items:center}.price{grid-row:1;grid-column:2;font-size:25px}.plan button{grid-column:1/-1}.plan small{grid-column:1/-1}}
@media(max-width:520px){nav,main{width:92%}nav{min-height:65px;height:auto;gap:4px}nav button{padding:7px;font-size:13px}.brand{font-size:17px;gap:5px}main{padding-top:22px}.card,.pass{padding:18px;border-radius:17px}#overview{gap:12px;margin:16px 0 24px}#actions button{padding:10px 8px;flex:auto}.sky{width:90%}#currentPlan{font-size:24px}#refresh{font-size:13px}}
`;

export function customerPage(){
  const nonce=randomHex(24);
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>My VPN · PN-CAM</title><style nonce="${nonce}">${css}</style></head><body>
<header><nav><a href="/" class="brand"><svg width="31" height="34" viewBox="0 0 32 36" aria-hidden="true"><path fill="#364fda" d="M16 0 31 6V16Q30 28 16 36 2 28 1 16V6Z"/><path fill="white" d="M6 22 15 8 26 22H21L15 15 11 22Z"/></svg>PN-CAM</a>
<button id="lang">ភាសាខ្មែរ</button><button hidden id="logout" data-km="ចាកចេញ">Sign out</button></nav></header>
<main><div hidden id="notice" role="status"></div><p id="loading" data-km="កំពុងផ្ទុក…">Loading your account…</p>
<section id="signin" class="card" hidden><div class="pass">${landscape.replaceAll('id="','id="login').replaceAll('url(#','url(#login')}
<div><span id="passTitle" class="pill good" data-km="សាកល្បងឥតគិតថ្លៃ">Free trial</span><h2 id="passTerms" data-km="៣ ថ្ងៃ • ៣០ GB">3 days · 30 GB</h2></div></div>
<div class="intro"><h1 data-km="សូមស្វាគមន៍មកកាន់ PN-CAM">Welcome to PN-CAM</h1>
<p data-km="ចូលដើម្បីសាកល្បង VPN ឥតគិតថ្លៃ ភ្ជាប់ឧបករណ៍ ឬបន្តគម្រោងរបស់អ្នក។">Sign in to start a free trial, connect your device or renew your VPN plan.</p>
<a class="btn" href="/api/portal/login/telegram"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="white" d="M2 11 22 3 18 21 11 16 17 9 8 14Z"/></svg><span data-km="ចូលតាម Telegram">Continue with Telegram</span></a>
<small data-km="ប្រើគណនី Telegram ដដែលរាល់ពេល។">Use the same Telegram account each time.</small><small><a href="/#plans" data-km="មើលគម្រោងទាំងអស់">View all plans</a></small></div></section>
<section id="member" hidden><div class="row spread"><h1 id="greeting"></h1><button class="soft" id="refresh" data-km="ផ្ទុកឡើងវិញ">Refresh</button></div>
<div id="overview"><div class="pass">${landscape}<div><span id="status" class="pill"></span></div>
<div><h2 id="currentPlan"></h2><p id="expiry"></p></div><div id="usage" hidden></div></div>
<div id="task" class="card"></div></div>
<h2 id="plansTitle"></h2><p id="payment"></p><div id="plans"></div>
<section class="card"><h2 data-km="ការទូទាត់ថ្មីៗ">Recent payments</h2><div id="orders"></div></section></section>
</main><dialog id="qr" aria-labelledby="scan"><h2 id="scan" data-km="ស្កេនដោយកម្មវិធី VPN">Scan with your VPN app</h2>
<img id="code" alt="VLESS QR"><p data-km="រក្សាកូដនេះជាសម្ងាត់។ អ្នកដែលមានកូដនេះអាចប្រើ VPN របស់អ្នក។">Keep this code private. Anyone who scans it can use your VPN.</p>
<button id="close" data-km="បិទ">Close</button></dialog>
<script nonce="${nonce}">${script}</script></body></html>`;
  return new Response(html,{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src data:; connect-src 'self'; form-action https://checkout-sandbox.payway.com.kh https://checkout.payway.com.kh; frame-ancestors 'none'; base-uri 'none'"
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
async function checkout(planId){const result=await api("/orders","POST",{planId});if(!["https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase","https://checkout.payway.com.kh/api/payment-gateway/v1/payments/purchase"].includes(result.action))throw Error("Invalid payment destination");const form=document.createElement("form");form.method="POST";form.action=result.action;form.enctype="multipart/form-data";for(const [name,value] of Object.entries(result.fields)){const input=document.createElement("input");input.type="hidden";input.name=name;input.value=String(value);form.append(input)}document.body.append(form);form.submit()}
function notice(msg=""){$("notice").textContent=msg;$("notice").hidden=!msg}
function language(){
  document.documentElement.lang=km?"km":"en";
  $("lang").textContent=t("ភាសាខ្មែរ","English");
  for(const el of document.querySelectorAll("[data-km]")){
    el.dataset.en??=el.textContent;
    el.textContent=t(el.dataset.en,el.dataset.km);
  }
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
  const sandbox=p.paymentMode==="sandbox";
  $("plansTitle").textContent=p.vless?t("Renew or upgrade","បន្ត ឬដំឡើងគម្រោង"):t("Choose a plan","ជ្រើសរើសគម្រោង");
  $("payment").textContent=!p.paymentsEnabled?t("Online payments are currently unavailable.","ការទូទាត់តាមអ៊ីនធឺណិតមិនទាន់អាចប្រើបានទេ។"):
    sandbox?t("Test checkout only. Test payments do not activate VPN access.","ការទូទាត់សាកល្បងមិនបើកដំណើរការ VPN ទេ។"):
    t("Unlimited data on paid plans. Pay securely with ABA PayWay.","គម្រោងបង់ប្រាក់មានទិន្នន័យគ្មានកំណត់។ ទូទាត់តាម ABA PayWay។");
  $("plans").replaceChildren();
  for(const plan of p.plans){
    const best=plan.id==="3m",card=element("article",undefined,"plan card"+(best?" best":""));
    const title=element("div",undefined,"row");
    title.append(element("h3",planName(plan)));
    if(choice?.id===plan.id){
      card.classList.add("chosen");
      title.append(element("span",t("Selected","បានជ្រើស"),"pill good"));
    }else if(best)title.append(element("span",t("Best value","ចំណេញបំផុត"),"pill"));
    card.append(title,element("div",money(plan.cents),"price"),element("small",plan.days+t(" days · Unlimited data"," ថ្ងៃ · ទិន្នន័យគ្មានកំណត់")));
    if(p.paymentsEnabled){
      const buy=button(sandbox?t("Test checkout","សាកល្បងទូទាត់"):t("Pay with ABA","ទូទាត់តាម ABA"),()=>checkout(plan.id),best?"":"soft");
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
    const state={pending:t("Pending","កំពុងរង់ចាំ"),paid:t("Paid","បានទូទាត់"),paid_sandbox:t("Test payment","ការទូទាត់សាកល្បង")}[order.state]||order.state;
    item.append(info,element("span",state,"pill "+(order.state==="paid"?"good":"warn")));
    if(order.state==="pending"&&!order.legacy)item.append(button(t("Check payment","ពិនិត្យការទូទាត់"),async()=>{
      await api("/orders/"+encodeURIComponent(order.id)+"/check","POST",{});await refresh();
    },"soft"));
    $("orders").append(item);
  }
}
function render(p){
  clearPrivate();profile=p;
  $("signin").hidden=true;$("member").hidden=$("logout").hidden=false;
  $("greeting").textContent=t("Hello, ","សួស្តី ")+p.name;
  const trial=!!p.usage?.limitBytes,plan=p.plans.find(x=>x.label===p.plan);
  const labels={"Active":"កំពុងប្រើ","Disabled":"បានបិទ","Expired":"ផុតកំណត់","No subscription":"មិនទាន់មានគម្រោង","Starts on first use":"ចាប់ផ្តើមពេលប្រើលើកដំបូង","Quota reached":"អស់ទិន្នន័យ","Provisioning":"កំពុងរៀបចំ","Account unavailable":"គណនីមិនអាចប្រើបាន","VPN backend unavailable":"សេវា VPN មិនអាចប្រើបាន"};
  $("status").textContent=t(p.status,labels[p.status]||p.status);
  $("status").className="pill "+(p.vless?"good":"warn");
  $("currentPlan").textContent=trial?t("Free trial","សាកល្បងឥតគិតថ្លៃ"):plan?planName(plan):p.plan||"PN-CAM VPN";
  $("expiry").textContent=p.expiresAt?(p.status==="Expired"?t("Expired ","ផុតកំណត់នៅ "):t("Expires ","ផុតកំណត់នៅ "))+date(p.expiresAt):"";
  const usage=$("usage");usage.hidden=!trial;usage.replaceChildren();
  if(trial){
    const {usedBytes,limitBytes}=p.usage;
    if(usedBytes!=null){
      const meter=element("progress");meter.max=limitBytes;meter.value=usedBytes;
      meter.setAttribute("aria-label",t("Trial data","ទិន្នន័យសាកល្បង"));
      usage.append((usedBytes/1e9).toFixed(2)+" / "+limitBytes/1e9+t(" GB used or reserved"," GB បានប្រើ ឬបានបម្រុងទុក"),meter);
    }else usage.append(t("Usage unavailable","មិនមានព័ត៌មានការប្រើប្រាស់"));
    usage.append(element("div",t("One public IP at a time","អាសយដ្ឋាន IP សាធារណៈមួយក្នុងពេលតែមួយ")));
  }
  const task=$("task");
  if(p.vless)setup(task,p.vless);
  else if(p.trial?.eligible&&p.trial.available){
    task.append(element("h2",t("Try PN-CAM for free","សាកល្បង PN-CAM ឥតគិតថ្លៃ")),element("p",t("30 GB for 3 days on one public IP at a time. Your trial starts immediately.","៣០ GB សម្រាប់ ៣ ថ្ងៃ។ ប្រើ IP សាធារណៈមួយក្នុងពេលតែមួយ។ ចាប់ផ្តើមភ្លាមៗ។")),
    button(t("Start free trial","ចាប់ផ្ដើមសាកល្បង"),async()=>render(await api("/trial","POST",{}))));
  }else{
    const retry=["Provisioning","VPN backend unavailable","Account unavailable"].includes(p.status);
    task.append(element("h2",retry?t("Check again shortly","សូមពិនិត្យម្ដងទៀតបន្តិចទៀត"):t("VPN access","ការប្រើប្រាស់ VPN")),
      element("p",retry?t("Refresh to check if your VPN link is ready.","ផ្ទុកឡើងវិញដើម្បីពិនិត្យតំណ VPN។"):
        p.status==="Disabled"?t("Contact support about your account.","សូមទាក់ទងផ្នែកជំនួយ។"):
        p.trial?.retryAt&&Date.parse(p.trial.retryAt)>Date.now()?t("Next trial available ","អាចសាកល្បងម្ដងទៀតនៅ ")+date(p.trial.retryAt):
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
run(null,async()=>{try{await refresh()}catch(e){signedOut();throw e}});
`;
