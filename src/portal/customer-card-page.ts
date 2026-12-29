import {randomHex} from "./crypto";
import {launchClientScript} from "./vpn-apps";
import manrope from "./fonts/manrope.woff2?inline";
import khmer from "./fonts/khmer.woff2?inline";

// Public shell only. Never embed the customer, a card secret or a VPN profile.
export function customerCardPage(){
  const nonce=randomHex(20);
  return new Response(`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="theme-color" content="#f0ffff">
<title>VPN card</title><link rel="icon" href="data:,">
<style nonce="${nonce}">
@font-face{font-family:Manrope;src:url("${manrope}") format("woff2");font-weight:200 800;font-display:swap}
@font-face{font-family:Khmer;src:url("${khmer}") format("woff2");font-display:swap}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at top,#d6f7f4,transparent 65%),#f0ffff;color:#10363c;font:550 15px/1.55 Manrope,Khmer,sans-serif;min-height:100vh}
main{width:min(94%,540px);margin:auto;padding:clamp(12px,4vh,42px) 0 32px;overflow-wrap:anywhere}
header,.row,.brand,.tools{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
header{margin:0 4px 16px;flex-wrap:nowrap;gap:14px}header button{margin-left:auto;flex-shrink:0}
.brand{display:block;font-size:21px;font-weight:850;letter-spacing:-.025em;min-width:0;overflow-wrap:anywhere}
button,select,input{min-height:46px;min-width:0;max-width:100%;font:inherit;border-radius:13px;padding:10px 14px;border:1px solid #cce4e4;color:inherit;background:white}
button,select{cursor:pointer;font-weight:800}button:hover{filter:brightness(.96)}button:disabled{opacity:.58;cursor:wait}
button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #008179;outline-offset:2px}
article,#notice{border-radius:24px;background:white;box-shadow:0 14px 45px #0a444812;border:1px solid #cde4e3;overflow:hidden}
#notice{padding:20px;margin-bottom:12px}h1,p,h2{margin:0}h1{font-size:clamp(24px,6vw,32px);line-height:1.35;letter-spacing:-.035em;margin:8px 0 24px}h2{font-size:18px}
.hero{background:radial-gradient(ellipse at top right,#0c7772,transparent 65%),#0b343f;color:#f0ffff;padding:clamp(16px,5vw,28px)}
.hero small{color:#c4e7e8}.eyebrow{font-weight:800;font-size:13px;letter-spacing:.06em;text-transform:uppercase}
#status{background:#aef3db;color:#074e3e;font-weight:800;font-size:13px;border-radius:18px;padding:5px 12px}
#status.warn{background:#ffebcf;color:#823600}#remaining{font-weight:800;font-size:clamp(30px,9vw,44px);letter-spacing:-.045em;line-height:1.3;display:block}
progress{width:100%;height:9px;border:0;margin:14px 0 6px;display:block;border-radius:10px;background:#ffffff36;accent-color:#ff9000;overflow:hidden}
progress::-webkit-progress-bar{background:transparent}progress::-webkit-progress-value{background:#ff9000;border-radius:10px}progress::-moz-progress-bar{background:#ff9000}
.body{padding:clamp(16px,5vw,28px)}.stat+.stat,#setup{border-top:1px solid #dfeded;margin-top:18px;padding-top:18px}
small,.hint,footer{font-size:14px;color:#4a666c}small{display:block;margin-top:4px}.stat strong{font-size:18px}
.accent{color:#007169}.primary{width:100%;background:#ff9000;color:#2c1d07;border-color:transparent}
.secondary{background:#e5f7f5;color:#045d59;border-color:transparent}#setup{display:grid;gap:12px}
#setup img{display:block;width:min(100%,256px);aspect-ratio:1;height:auto;image-rendering:pixelated;margin:0 auto}
#setup input{width:100%;font-size:16px}.tools>*{flex:1 1 130px}.tools{gap:8px}
footer{margin:16px 4px 0}.hint{margin-top:6px}#reason{color:#893518}#privacy{text-align:center;margin:15px 0}
[hidden]{display:none!important}@media(max-width:340px){header button{padding:8px}.brand{font-size:18px}}
</style></head><body><main>
<header><div class="brand" id="cardBrand" dir="auto"></div><button id="language" lang="km">ភាសាខ្មែរ</button></header>
<div id="notice" role="status">Loading your VPN card…</div>
<article id="card" hidden>
<section class="hero">
<div class="row"><span class="eyebrow" id="title"></span><span id="status"></span></div>
<h1 id="name" dir="auto"></h1>
<span id="dataLabel"></span><strong id="remaining"></strong>
<progress id="meter" aria-labelledby="dataLabel" hidden></progress><small id="usage"></small>
</section>
<div class="body">
<div class="stat"><div class="row"><span id="expiryLabel"></span><strong id="days"></strong></div><small id="expiry"></small></div>
<div class="stat"><div class="row"><span id="ipsLabel"></span><strong id="ips"></strong></div><small id="slots" class="accent"></small><small id="ipHint"></small></div>
<section id="setup">
<p id="reason" hidden></p>
<button id="connect" class="primary" aria-controls="connection" aria-expanded="false"></button>
<button class="secondary" id="direct" aria-controls="connection" hidden></button>
<small id="directTip" hidden></small>
<div id="connection" hidden>
<h2 id="scan"></h2><p id="instructions" class="hint"></p>
<img alt="VLESS QR" id="qr">
<div class="tools"><select id="app" aria-label="VPN app"><option value="happ">Happ</option><option value="v2box">V2Box</option><option value="v2rayng">v2rayNG</option></select><button id="open" class="secondary"></button></div>
<p id="copyHint" class="hint"></p><input id="link" aria-label="VLESS" autocomplete="off" readonly spellcheck="false">
<button id="copy" class="primary"></button>
</div></section>
</div></article>
<footer class="row"><span id="asOf"></span><button id="refresh"></button></footer><p id="privacy" class="hint"></p>
<noscript>Enable JavaScript to view this private card.</noscript>
</main><script nonce="${nonce}">${launchClientScript}${cardScript}</script></body></html>`,{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer",
    "X-Robots-Tag":"noindex, nofollow, noarchive","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  }});
}

const cardScript=String.raw`
"use strict";
const $=id=>document.getElementById(id),put=(id,s)=>$(id).textContent=s;
let km=navigator.language.startsWith("km"),data=null,loaded=0,generation=0,timer,problem="loading";
const t=(en,kh)=>km?kh:en;
function bytes(n){
 if(n===null)return t("Unlimited","មិនកំណត់");
 if(!n)return "0 GB";
 const units=["B","KB","MB","GB","TB"],i=Math.min(4,Math.floor(Math.log10(n)/3));
 return Number((n/1000**i).toFixed(2))+" "+units[i]
}
function date(seconds){
 return new Date(seconds*1000).toLocaleString("en-GB",{timeZone:"Asia/Phnom_Penh",day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})+" GMT+7"
}
function clearConnection(){
 if(data)delete data.profile;
 $("connection").hidden=true;$("qr").removeAttribute("src");$("link").value="";
 $("connect").setAttribute("aria-expanded","false")
}
function clearCard(){
 clearTimeout(timer);clearConnection();data=null;$("card").hidden=true;
 put("cardBrand","");document.title="VPN card";
 for(const id of ["name","status","days","expiry","remaining","usage","ips","slots","asOf"])put(id,"");
 $("meter").removeAttribute("value");$("meter").removeAttribute("max")
}
function render(){
 clearTimeout(timer);
 document.documentElement.lang=km?"km":"en";$("language").lang=km?"en":"km";
 put("language",t("ភាសាខ្មែរ","English"));put("refresh",t("Refresh","ធ្វើបច្ចុប្បន្នភាព"));
 put("privacy",t("Keep this page, your VPN link and QR code private.","សូមរក្សាទំព័រ តំណ VPN និងកូដ QR នេះជាសម្ងាត់។"));
 $("notice").hidden=!problem;
 if(problem)put("notice",problem==="loading"?t("Loading your VPN card…","កំពុងទាញយកព័ត៌មាន VPN…"):problem==="missing"?
  t("This private link is incomplete or no longer works. Ask your reseller for the full link, including everything after #.","តំណនេះមិនពេញលេញ ឬលែងដំណើរការ។ សូមស្នើសុំតំណពេញលេញដែលមានផ្នែកបន្ទាប់ពី # ពីអ្នកលក់។"):
  t("Unable to load your card. Check your connection and tap Refresh.","មិនអាចបើកកាតបានទេ។ សូមពិនិត្យការតភ្ជាប់ ហើយព្យាយាមម្ដងទៀត។"));
 if(!data)return;
 put("cardBrand",data.cardName||"");
 document.title=(data.cardName?data.cardName+" · ":"")+t("VPN card","កាត VPN");
 const d=data,seconds=d.expiresAt===null?null:Math.ceil(d.expiresAt-d.asOf-(Date.now()-loaded)/1000);
 if(seconds!==null&&seconds<=0){
   d.status="expired";d.availableIps=d.usableIps=0;clearConnection()
 }
 if(seconds>0)timer=setTimeout(render,Math.min(60000,seconds*1000));
 const states={active:t("Active","កំពុងដំណើរការ"),paused:t("Paused","បានផ្អាក"),expired:t("Expired","ផុតកំណត់"),
  exhausted:t("Data used up","អស់ទិន្នន័យ"),unfunded:t("IP access locked","បានចាក់សោ IP")};
 const active=d.status==="active",days=Math.ceil(seconds/86400);
 $("card").hidden=false;put("title",t("My VPN card","កាត VPN របស់ខ្ញុំ"));put("name",d.name);
 put("status",states[d.status]);$("status").classList.toggle("warn",!active);
 put("dataLabel",t("Data remaining","ទិន្នន័យនៅសល់"));put("remaining",bytes(d.remainingBytes));
 $("meter").hidden=d.limitBytes===null;
 if(d.limitBytes){$("meter").max=d.limitBytes;$("meter").value=d.remainingBytes}
 put("usage",bytes(d.usedBytes)+(d.limitBytes?" / "+bytes(d.limitBytes):"")+t(" used or reserved"," បានប្រើ ឬបានបម្រុងទុក"));
 put("expiryLabel",t("Expiry","កាលបរិច្ឆេទផុតកំណត់"));
 put("days",seconds===null?t("No expiry","មិនផុតកំណត់"):seconds<=0?states.expired:seconds<86400?t("Less than a day","តិចជាងមួយថ្ងៃ"):days+t(days===1?" day left":" days left"," ថ្ងៃទៀត"));
 put("expiry",d.expiresAt===null?"":date(d.expiresAt));
 put("ipsLabel",t("Public IPs in use","IP សាធារណៈកំពុងប្រើ"));put("ips",d.activeIps+" / "+d.usableIps);
 put("slots",d.availableIps+t(" available · "," អាចប្រើបាន · ")+d.fundedIps+t(" funded · "," បានបង់ · ")+d.assignedIps+t(" assigned"," បានកំណត់"));
 put("ipHint",t("Devices on the same public IP share one slot.","ឧបករណ៍ប្រើ IP សាធារណៈដូចគ្នារាប់ជាមួយ។"));
 put("asOf",t("Updated ","បានធ្វើបច្ចុប្បន្នភាព ")+date(d.asOf));
 $("reason").hidden=active;put("reason",t("Contact your reseller to restore access.","សូមទាក់ទងអ្នកលក់ដើម្បីប្រើប្រាស់ឡើងវិញ។"));
 $("connect").hidden=!active;
 $("direct").hidden=!active||!d.directAvailable||!!d.profile;
 $("directTip").hidden=$("direct").hidden;
 put("directTip",t("Keep your regular profile as a backup. Both profiles share your data and IP limits.",
   "រក្សាតំណធម្មតាទុកបម្រុង។ តំណទាំងពីរប្រើទិន្នន័យ និងកម្រិត IP រួមគ្នា។"));
 put("direct",t("Optional direct VPS profile","ជម្រើសភ្ជាប់ផ្ទាល់ទៅ VPS"));
 put("connect",d.profile?t("Hide VPN details","លាក់ព័ត៌មាន VPN"):t("Show QR code & VPN link","បង្ហាញកូដ QR និងតំណ VPN"));
 if(!d.profile)return;
 $("connect").setAttribute("aria-expanded","true");$("connection").hidden=false;
 put("scan",d.profile.server?"Direct · "+d.profile.server:t("Connect your device","ភ្ជាប់ឧបករណ៍របស់អ្នក"));
 put("instructions",t("On another device, scan this code in your VPN app.","ប្រើកម្មវិធី VPN លើឧបករណ៍មួយទៀត ដើម្បីស្កេនកូដនេះ។"));
 $("qr").src=d.profile.image;$("link").value=d.profile.link;
 put("open",t("Open in app","បើកក្នុងកម្មវិធី"));
 put("copyHint",t("On this device, open the app or copy the link and import it from the clipboard. Then tap Connect.","បើកកម្មវិធី ឬចម្លងតំណ ហើយនាំចូលពីក្ដារតម្បៀតខ្ទាស់ រួចចុចភ្ជាប់។"));
 put("copy",t("Copy VLESS link","ចម្លងតំណ VLESS"))
}
async function load(connect=false,direct=false){
 const id=++generation,handle=location.pathname.slice(6),token=location.hash.slice(1);
 $("refresh").disabled=$("connect").disabled=$("direct").disabled=true;
 if(!connect)clearCard();
 problem="loading";render();
 try{
   if(!/^[a-f0-9]{64}$/.test(token)){problem="missing";return}
   const r=await fetch("/api/portal/customer-card",{method:"POST",credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"origin",
     headers:{"Content-Type":"application/json"},body:JSON.stringify({handle,token,connect,...(direct?{direct:true}:{})}),signal:AbortSignal.timeout(12000)});
   if(id!==generation)return;
   if(!r.ok){clearCard();problem=r.status===404?"missing":"error";return}
   const snapshot=await r.json();
   if(id!==generation)return;
   data=snapshot;loaded=Date.now();problem="";
 }catch{if(id===generation){clearCard();problem="error"}}
 finally{
  if(id===generation){
   $("refresh").disabled=$("connect").disabled=$("direct").disabled=false;render();
   if(direct&&data?.status==="active"&&!data.profile){
     $("notice").hidden=false;put("notice",t("Direct server unavailable. Use the regular link.","VPS មិនអាចប្រើបានទេ។ សូមប្រើតំណធម្មតា។"))
   }
   if(connect)(data?.profile?$("connection"):$("notice").hidden?$("status"):$("notice")).scrollIntoView({block:"nearest"})
  }
 }
}
$("connect").onclick=()=>{if(data?.profile){clearConnection();render()}else load(true)};
$("direct").onclick=()=>load(true,true);
$("refresh").onclick=()=>load();
$("language").onclick=()=>{km=!km;render()};
$("open").onclick=()=>{if(data?.profile)launchClient($("app").value,data.profile.link)};
$("copy").onclick=async()=>{
 if(!data?.profile)return;
 try{await navigator.clipboard.writeText(data.profile.link);put("copy",t("Copied","បានចម្លង"))}
 catch{$("link").focus();$("link").select();put("copy",t("Copy selected link","ចម្លងតំណដែលបានជ្រើស"))}
};
window.addEventListener("hashchange",()=>load());
window.addEventListener("pagehide",()=>{generation++;clearCard()});
window.addEventListener("pageshow",e=>{if(e.persisted)load()});
load();
`;
