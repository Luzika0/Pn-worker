import {brandIcon,favicon} from "./brand";
import {randomHex} from "./crypto";
import manrope from "./fonts/manrope.woff2?inline";
import khmer from "./fonts/khmer.woff2?inline";
import {sellerScript} from "./reseller-client";

export function resellerPage(admin:boolean){
  const nonce=randomHex(20);
  const home=admin?"/admin":"/portal";
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PN-CAM · ${admin?"Resellers":"Reseller dashboard"}</title>${favicon}
<style nonce="${nonce}">
@font-face{font-family:Manrope;src:url("${manrope}") format("woff2");font-weight:200 800;font-display:swap}
@font-face{font-family:Khmer;src:url("${khmer}") format("woff2");font-display:swap}
*{box-sizing:border-box}body{margin:0;color:#102f36;background:linear-gradient(#f0ffff,#f5f9f9 580px);min-height:100vh;font:500 15px/1.5 Manrope,Khmer,sans-serif}
[hidden]{display:none!important}a{color:#006862;text-decoration:none;font-weight:800}nav{background:white;border-bottom:1px solid #dce9e9}
main,nav div{width:min(1080px,92%);margin:auto}nav div,.line,.brand,.bar{display:flex;align-items:center;gap:12px}nav div,.line{justify-content:space-between;flex-wrap:wrap}nav div{min-height:72px;padding:12px 0}.brand{color:#10333b;font-size:21px;letter-spacing:-1px;gap:7px}
main{padding:36px 0 72px}h1,h2,h3,p{margin:0}h1{font-size:clamp(26px,4vw,38px);letter-spacing:-.045em}h2{font-size:21px;letter-spacing:-.035em}p,small{color:#526d73}small{display:block;font-size:13px}
button,input,select{font:inherit;color:inherit;border-radius:12px;min-height:44px;padding:10px 15px}input,select{width:100%;border:1px solid #c8dcdc;background:white;min-width:0}button{border:0;cursor:pointer;font-weight:800;background:#e6f7f6;color:#075856}button:hover{filter:brightness(.96)}button:disabled{cursor:default;opacity:.55}
.primary{background:#ff9000;color:#2d1a00}.danger{background:#ffefeb;color:#a33219}label{display:grid;gap:6px;font-size:14px;font-weight:750;min-width:0}form{display:grid;gap:16px}
.card,dialog{border:1px solid #d6e7e7;border-radius:22px;padding:24px;background:#fff;box-shadow:0 8px 24px #18484906;color:inherit}.card{margin-top:20px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.hero{background:radial-gradient(ellipse at top right,#106b6c,transparent 65%),#0c353d;color:white;overflow:hidden;position:relative;border:0}
.hero:after{content:"";position:absolute;right:-42px;top:-95px;width:250px;height:250px;border:1px solid #a8ffef29;box-shadow:0 0 0 24px #baffe90b,0 0 0 56px #baffe90a,0 0 0 98px #baffe90a;border-radius:50%;pointer-events:none}
.hero small,.hero p{color:#c4eae8}.big{font-size:clamp(36px,6vw,54px);letter-spacing:-.055em;margin-right:6px}
progress{display:block;appearance:none;width:100%;border:0;background:#37616a;accent-color:#ff9000;height:8px;margin:14px 0;border-radius:8px;overflow:hidden}progress::-webkit-progress-bar{background:#37616a}progress::-webkit-progress-value{background:#ff9000}
#quote{font-weight:800;color:#006e66}.line input[type=search]{max-width:300px}#priceForm{display:flex;align-items:end;flex-wrap:wrap}#priceForm label{flex:1;min-width:130px}
.row{display:grid;grid-template-columns:minmax(0,1.3fr) 1fr 1fr auto;align-items:center;gap:15px;padding:16px 0;border-top:1px solid #e4eeee;overflow-wrap:anywhere}
.row:first-child{margin-top:16px}.row:last-child{padding-bottom:0}.bar{gap:8px;flex-wrap:wrap}.row button{font-size:14px;padding:8px 12px}.tag{display:inline-block;border-radius:99px;padding:4px 10px;font-weight:800;font-size:12px;background:#dbf8ec;color:#006047}.warn{background:#fff1d9;color:#853c06}
#note{padding:12px 16px;background:white;border-left:4px solid #ff9000;margin:16px 0;overflow-wrap:anywhere}.empty{padding:28px 0;text-align:center}
dialog{width:min(460px,94vw);max-height:90dvh}dialog::backdrop{background:#092e3977}#qr{display:block;width:min(100%,250px);margin:10px auto}#link{font-size:13px;margin-bottom:10px}#error{color:#a33219}
details summary{cursor:pointer;font-weight:800;font-size:18px}.pager{margin-top:16px}.pager:empty{display:none}
@media(max-width:730px){.grid{grid-template-columns:1fr;gap:0}.row{grid-template-columns:1fr 1fr;gap:10px}.card,dialog{padding:18px;border-radius:18px}.line input[type=search]{max-width:none}.row .bar{justify-content:flex-end}main{padding-top:22px}.brand{font-size:18px}nav div{font-size:13px}.row button{min-height:42px;padding:8px}.row{font-size:14px}form .bar>*{flex:1}.bar{gap:6px}h2{font-size:19px}}
</style></head><body data-admin="${Number(admin)}"><nav><div><a class="brand" href="${home}">${brandIcon}PN-CAM</a><a href="${home}">← ${admin?"Admin":"My account"}</a></div></nav>
<main><div class="line"><h1>${admin?"Resellers":"Reseller dashboard"}</h1><button id="refresh">Refresh</button></div>
<p id="note" role="status">Loading your dashboard…</p>
<section id="directory" hidden>
<div class="grid"><div class="card hero"><small>RESELLER PROGRAM</small><div><b class="big" id="sellerCount"></b> active resellers</div>
<p>Enable a Telegram member to let them buy IP slots. Suspending a reseller pauses access for all their customers.</p></div>
<form id="priceForm" class="card"><label>Price per IP in USD<input id="price" type="number" required step=".01" min=".01" max="1000"></label><button class="primary">Save price</button><small>One bonus slot per 10 IPs in a purchase. Price changes apply to new orders only.</small></form></div>
<div class="card"><div class="line"><h2>Telegram members</h2><input id="peopleSearch" type="search" placeholder="Search by name or Telegram ID" aria-label="Find member"></div>
<div id="people"></div><div class="line pager" id="peoplePager"></div></div></section>
<section id="panel" hidden>
<div id="back" hidden class="card line"><strong id="sellerName"></strong><button id="all">All resellers</button></div>
<div class="grid"><div class="card hero"><small>IP CAPACITY</small><div><b id="remaining" class="big"></b> available</div>
<progress id="progress" aria-label="Allocated IPs"></progress><p id="usage"></p><small>Reusable slots never expire.</small></div>
<section id="topup" class="card"><h2>Buy IP slots</h2><p id="unit"></p>
<form id="purchase"><div class="bar"><label>Quantity<input type="number" id="quantity" min="1" max="10000" required value="10"></label><button class="primary" id="pay">Pay with ABA</button></div><output id="quote"></output></form></section>
<section id="supervise" class="card" hidden><h2>Seller activity</h2><p id="sales"></p><p>Customer payments are handled by the reseller. Only IP purchases go through KHPAY.</p></section></div>
<section class="card"><div class="line"><h2 id="customerCount">Customers</h2><input type="search" id="search" placeholder="Search by name" aria-label="Find customer"><button class="primary" id="new">+ Add customer</button></div>
<small>Expired or deleted accounts return their slots when any open connections finish. Paused accounts keep theirs.</small>
<div id="customers"></div><div class="line pager" id="customerPager"></div></section>
<details class="card" id="history"><summary>IP purchases</summary><div id="orders"></div></details></section>
<dialog id="edit" aria-labelledby="editTitle"><form id="customer"><div class="line"><h2 id="editTitle"></h2><button type="button" id="close">Close</button></div>
<label>Customer name<input id="name" required maxlength="64"></label><label>Public IP slots<input type="number" id="limit" required min="1" max="65535"></label>
<label>Bandwidth limit in GB<input type="number" min="0" max="1000000" step=".1" required id="gb"><small>Enter 0 for unlimited data. Edits keep existing usage.</small></label>
<label>Expires at (local time)<input type="datetime-local" id="expiry" step="1"><small>Leave blank for no expiry.</small></label>
<label>Status<select id="status"><option value="0">Active</option><option value="1">Paused</option></select></label>
<p id="error" role="alert"></p><div class="line"><button class="danger" type="button" id="remove">Delete</button><button class="primary" id="save">Save customer</button></div></form></dialog>
<dialog id="config" aria-label="VPN configuration"><div class="line"><h2>Private VLESS link</h2><button id="hide">Close</button></div>
<img id="qr" alt="VLESS configuration QR"><input id="link" aria-label="Private VLESS link" readonly><button id="copy">Copy link</button><small>Share only with this customer.</small></dialog>
</main><script nonce="${nonce}">${sellerScript}</script></body></html>`,{headers:{
  "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
}});
}
