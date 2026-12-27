import { supportLink, supportStyles } from "./support";
import {brandIcon,favicon} from "./brand";
import {randomHex} from "./crypto";
import manrope from "./fonts/manrope.woff2?inline";
import khmer from "./fonts/khmer.woff2?inline";
import {sellerScript} from "./reseller-client";

export function resellerPage(admin:boolean){
  const nonce=randomHex(20);
  const home=admin?"/admin":"/portal";
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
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
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.hero{background:radial-gradient(ellipse at top right,#106b6c,transparent 65%),#0c353d;color:white;overflow:hidden;position:relative;border:0}
.hero:after{content:"";position:absolute;right:-42px;top:-95px;width:250px;height:250px;border:1px solid #a8ffef29;box-shadow:0 0 0 24px #baffe90b,0 0 0 56px #baffe90a,0 0 0 98px #baffe90a;border-radius:50%;pointer-events:none}
.hero small,.hero p{color:#c4eae8}.big{font-size:clamp(36px,6vw,54px);letter-spacing:-.055em;margin-right:6px}
progress{display:block;appearance:none;width:100%;border:0;background:#37616a;accent-color:#ff9000;height:8px;margin:14px 0;border-radius:8px;overflow:hidden}progress::-webkit-progress-bar{background:#37616a}progress::-webkit-progress-value{background:#ff9000}
#quote{font-weight:800;color:#006e66}.line input[type=search]{max-width:300px}#priceForm{display:flex;align-items:end;flex-wrap:wrap}#priceForm label{flex:1;min-width:130px}
.row{display:grid;grid-template-columns:minmax(0,1.3fr) 1fr 1fr auto;align-items:center;gap:15px;padding:16px 0;border-top:1px solid #e4eeee;overflow-wrap:anywhere}
.row:first-child{margin-top:16px}.row:last-child{padding-bottom:0}.bar{gap:8px;flex-wrap:wrap}.row button{font-size:14px;padding:8px 12px}.tag{display:inline-block;border-radius:99px;padding:4px 10px;font-weight:800;font-size:12px;background:#dbf8ec;color:#006047}.warn{background:#fff1d9;color:#853c06}
#note{padding:12px 16px;background:white;border-left:4px solid #ff9000;margin:16px 0;overflow-wrap:anywhere}.empty{padding:28px 0;text-align:center}
details summary{cursor:pointer;font-weight:800;font-size:18px}.pager{margin-top:16px}.pager:empty{display:none}
#program{padding:16px 20px}
#program>.line{gap:8px}
#program .figures{display:flex;gap:clamp(16px,5vw,48px)}
#program strong{font-size:24px;letter-spacing:-.04em}
#program small{font-weight:650}
#editPrice{color:#fff;background:#ffffff12;border:1px solid #ffffff70;padding:8px 12px}
#priceForm{border-top:1px solid #ffffff38;margin-top:14px;padding-top:14px}
#priceForm input{color:#102f36}
#priceForm small{width:100%}
@media(max-width:440px){#program{padding:14px}#program small{font-size:12px}#program strong{font-size:20px}#editPrice{font-size:13px;padding:6px 10px}}
@media(max-width:360px){#editPrice{width:100%;min-height:36px}}
#sellerFilters{display:flex;flex-wrap:wrap;gap:6px;margin-top:18px}
#sellerFilters button{display:flex;align-items:center;justify-content:center;gap:8px;background:#edf5f5;padding:9px 13px;font-size:14px}
#sellerFilters button[aria-pressed=true]{background:#103640;color:white}
#sellerFilters b{background:#ff9000;color:#281901;border-radius:12px;min-width:21px;padding:2px 6px;font-size:12px}
:focus-visible{outline:3px solid #ff9000;outline-offset:3px}
@media(max-width:560px){#sellerFilters button{flex:1;padding:8px;font-size:13px}#sellerFilters button:last-child{flex-basis:100%}}
/* Keep long names, native date fields and action rows within their cards. */
#sellerName,.figures,.row>*,.grid>*,form,label{min-width:0;overflow-wrap:anywhere}
#sellerName{flex:1 1 180px}
#purchase{margin-top:14px;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;align-items:stretch}
#purchase label,#quote{grid-column:1/-1}
#quote{margin-top:6px}
#quantity,#pay{min-height:46px;font-size:16px}
#quantity{padding-inline:10px}
#pay{display:flex;align-items:center;justify-content:center;gap:8px;font-size:14px;white-space:nowrap}
#pay svg{flex:none}
#customersHeading{display:grid;grid-template-columns:auto minmax(0,1fr) auto;margin-bottom:10px}
#customersHeading input{justify-self:end}
@media(max-width:730px){
 .grid{grid-template-columns:1fr;gap:0}
 .card,dialog{padding:18px;border-radius:18px}
 .line input[type=search]{max-width:none}
 main{padding-top:22px}
 .brand{font-size:18px}
 nav div{font-size:13px}
 .bar{gap:6px}
 h2{font-size:19px}
 input,select{font-size:16px}
 #customersHeading{grid-template-columns:1fr auto;gap:10px}
 #customersHeading input{grid-column:1/-1;grid-row:2}
 #new,#refresh{padding-inline:12px;font-size:14px}
 .row{grid-template-columns:minmax(0,1fr) auto;gap:10px;font-size:14px}
 .row .bar{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(105px,100%),1fr));gap:8px}
 .row .bar:empty{display:none}
 .row>div:nth-child(2){text-align:right}
 .row>div:nth-child(3){grid-area:2/1/3/-1}
 #customers .row>div:nth-child(3),#orders .row>div:nth-child(3){grid-area:1/2/2/3;text-align:right}
 #customers .row>div:nth-child(2),#orders .row>div:nth-child(2){grid-area:2/1/3/-1;text-align:left;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px}
 .row button{padding:8px}
}
@media(max-width:380px){
 main>div:first-child{gap:6px}
 h1{font-size:clamp(19px,6.2vw,23px)}
 #refresh{padding-inline:10px}
 #customersHeading{grid-template-columns:1fr}
 #customersHeading input{grid-column:1}
 #customersHeading #new{grid-row:3}
}
@media(max-width:380px),(min-width:731px) and (max-width:830px){
 #pay{padding-inline:10px}
 #pay svg{display:none}
}
@media(max-width:310px){#purchase{grid-template-columns:minmax(0,1fr)}}
/* The dialog owns its header and actions. Only its content scrolls. */
html:has(dialog[open]){overflow:hidden;overscroll-behavior:none}
dialog{
 --pad:clamp(14px,4vw,22px);
 position:fixed;inset:0;margin:auto;padding:0;
 width:min(470px,calc(100% - 24px));max-width:100%;
 max-height:calc(100vh - 24px);max-height:calc(var(--visible-height,100dvh) - 24px);
 top:var(--visible-top,0px);bottom:var(--visible-bottom,0px);
 overflow:hidden;box-shadow:0 20px 70px #061f3145
}
dialog::backdrop{background:#031e31a1}
dialog[open],#customer{display:flex;flex-direction:column;min-height:0;gap:0}
.dialogHead,.dialogActions{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px var(--pad)}
.dialogHead{border-bottom:1px solid #e2ecee}
.dialogHead button{padding:8px 12px}
.dialogActions{border-top:1px solid #e2ecee}
.dialogActions .primary{margin-left:auto}
.dialogBody{min-height:0;overflow:auto;overscroll-behavior:contain;padding:var(--pad);scroll-padding:12px}
.fields,.fieldPair{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);align-content:start}
.fieldPair{grid-template-columns:repeat(2,minmax(0,1fr));align-items:end;gap:10px}
.fields small{font-weight:500}
.fields input,.fields select,#link{display:block;min-width:0;max-width:100%;height:46px;padding:8px 10px;font-size:16px}
.fields label{grid-template-columns:minmax(0,1fr);gap:4px}
#expiry::-webkit-date-and-time-value{text-align:left}
#error{color:#a33219;overflow-wrap:anywhere;font-size:14px}
#error:empty{display:none}
#qr{display:block;width:min(100%,252px);height:auto;aspect-ratio:1;margin:0 auto;image-rendering:pixelated}
.share{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.share div{display:grid;gap:10px;align-content:center;min-width:0}
#copy{width:100%;font-weight:800}
@media(max-width:360px){
 .fieldPair label{font-size:13px}
 .dialogHead h2{font-size:17px}
 .dialogActions button{font-size:14px;padding-inline:10px}
 #expiry{padding-inline:5px}
}
@media(max-height:680px){
 dialog{--pad:14px}
 .dialogHead,.dialogActions{padding-block:8px}
 .fields{gap:10px}
}
@media(min-width:320px) and (max-height:530px){
 #config{width:min(580px,calc(100% - 24px))}
 .share{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
 #qr{width:min(100%,clamp(150px,calc(100dvh - 128px),240px))}
}
#tools{display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin:16px 0}
#tools label{flex:1 1 144px}
#customers .choose{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:10px}
#customers .choose input{min-height:20px;width:20px;margin:0;accent-color:#06746c}
#bulkForm{background:#effafa;padding:14px;border-radius:14px;display:flex;gap:12px;align-items:end;flex-wrap:wrap}
#bulkForm label{flex:1 1 135px}#bulkForm button{flex:1 1 125px}
#activityRows{max-height:380px;overflow:auto}
#activityRows .line{border-top:1px solid #d6e7e7;padding:12px 0;overflow-wrap:anywhere}
@media(max-width:480px){#tools>*,#tools label{flex-basis:100%}#customers .row{grid-template-columns:minmax(0,1fr) minmax(0,auto)}}
#billing{display:grid;gap:12px;overflow-wrap:anywhere}
#billing>*,.term>*,.billingActions>*{min-width:0}
#creditInfo{font-size:16px;font-weight:800;color:#00645f}
#billNotice{background:#fff4e5;color:#7a3500;padding:12px 16px;border-radius:12px}
#fundForm,.billingActions{display:flex;align-items:end;gap:8px;flex-wrap:wrap}
#fundForm{margin-top:14px}#fundForm label,.billingActions label{flex:1 1 112px;max-width:200px}
.billingActions button,#fundForm button{font-size:14px}
.term{border-top:1px solid #dce9e9;padding:16px 0;display:grid;gap:10px}
.term:last-child{padding-bottom:0}
#billing summary{font-size:15px;color:#00645f}
#terms:empty{display:none}
#capacityPanel>.hero{padding-block:18px}
#capacityPanel .big{line-height:1.25}
#supervise{padding:8px 4px 0}
#walletBuy,#buyUntil,#afterBuy{grid-column:1/-1}
#walletBuy{margin-top:8px;white-space:normal}
#billing details{border-top:1px solid #dce9e9;padding-top:12px}
#autoControls{border-top:1px solid #dce9e9;padding-top:12px}
#autoControls small{flex:1 1 220px}
#autoControls button{font-size:14px}
#creditInfo{padding:7px 12px;background:#e5f8f3;border-radius:12px}
#terms .term strong{font-size:17px}
#terms .term input{font-variant-numeric:tabular-nums}
#billPolicy{max-width:84ch}
@media(min-width:760px){
 #purchase{grid-template-columns:minmax(120px,1fr) minmax(180px,auto) minmax(198px,auto)}
 #walletBuy{grid-column:3;grid-row:2;margin:0}
 #quantity,#pay{grid-row:2}
 #quote{grid-row:3}
}
#charges .line{padding:10px 0;border-bottom:1px solid #dce9e9}
@media(max-width:540px){
 .billingActions>*,#fundForm>*{flex:1 1 auto}
 .billingActions label,#fundForm label{max-width:none;flex-basis:100%}
 .billingActions button{padding-inline:10px}
}
${supportStyles}
</style></head><body data-admin="${Number(admin)}"><nav><div><a class="brand" href="${home}">${brandIcon}PN-CAM</a><a href="${home}">← ${admin?"Admin":"My account"}</a></div></nav>
<main><div class="line"><h1>${admin?"Resellers":"Reseller dashboard"}</h1><div${admin?"":' class="support-actions"'}>${admin?"":supportLink}<button id="refresh">Refresh</button></div></div>
<p id="note" role="status">Loading your dashboard…</p>
<section id="directory" hidden>
<div class="card hero" id="program">
<div class="line"><div class="figures">
<div><small>Active resellers</small><strong id="sellerCount"></strong></div>
<div><small>Monthly price per IP</small><strong id="priceLabel"></strong></div>
</div><button id="editPrice" aria-controls="priceForm" aria-expanded="false">Edit price</button></div>
<form id="priceForm" hidden><label>Monthly price per IP in USD<input id="price" type="number" required step=".01" min=".01" max="1000"></label><button class="primary">Save price</button><small>One bonus slot per 10 IPs in a purchase. New purchases and renewals use this price. A higher rate pauses auto-renewal until approved.</small></form></div>
<div class="card"><div class="line"><h2>Manage resellers</h2><input id="peopleSearch" type="search" placeholder="Search by name or Telegram ID" aria-label="Find member"></div>
<div id="sellerFilters" role="group" aria-label="Show members">
<button data-list="requests">Requests <b id="requestCount">0</b></button>
<button data-list="sellers">Resellers</button>
<button data-list="all">All members</button>
</div>
<div id="people"></div><div class="line pager" id="peoplePager"></div></div></section>
<section id="panel" hidden>
<div id="back" hidden class="card line"><strong id="sellerName"></strong><button id="all">All resellers</button></div>
<div id="capacityPanel"><div class="card hero"><small>IP CAPACITY</small><div><b id="remaining" class="big"></b> available</div>
<progress id="progress" aria-label="Allocated IPs"></progress><p id="usage"></p><p id="monthlyData" hidden></p><small>Monthly IPs renew together on the 1st. Unpaid slots lock on the 3rd at 00:00 in Cambodia.</small></div>
<section id="topup" class="card"><h2>Buy more IPs</h2><p id="unit"></p>
<form id="purchase">
<label for="quantity">Quantity</label>
<input type="number" id="quantity" min="1" max="10000" required value="10" aria-describedby="quote afterBuy">
<button class="primary" id="pay" type="submit"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 11v4h3v4m3-8v3m-7 4h2m4 0h2"/></svg>Pay with QR code</button>
<output id="quote" for="quantity"></output><small id="afterBuy" aria-live="polite"></small>
<button id="walletBuy" type="button">Buy with wallet</button><small id="buyUntil"></small></form></section>
<div id="supervise" hidden><small id="sales"></small></div></div>
<section id="billing" class="card" hidden aria-labelledby="billingTitle">
<div class="line"><h2 id="billingTitle">Wallet &amp; renewal</h2><span id="creditInfo"></span></div>
<p id="billNotice" role="status" hidden></p>
<small id="billPolicy"></small>
<details id="funding"><summary>Top up wallet with QR</summary>
<form id="fundForm"><label>Amount in USD<input type="number" inputmode="decimal" min="0.01" max="1000" step="0.01" value="1.50" required id="fundQty"></label>
<button class="primary" id="fundPay" type="submit">Add money</button></form>
<small>This adds money only. To add IPs now, choose Buy with wallet above. Unused money carries over.</small></details>
<div id="terms"></div><div class="line" id="autoControls"></div>
<details id="debits" hidden><summary>Wallet spending</summary><div id="charges"></div></details>
<small id="alertHint">Get a reminder 3 days before expiry. <a href="/portal#alertsCard">Set up Telegram alerts →</a></small>
</section>
<section class="card"><div class="line" id="customersHeading"><h2 id="customerCount">Customers</h2><input type="search" id="search" placeholder="Search by name" aria-label="Find customer"><button class="primary" id="new">+ Add customer</button></div>
<small>Expired or deleted accounts return their slots when any open connections finish. Paused accounts keep theirs.</small>
<div id="tools">
<label>Show customers<select id="customerFilter"><option value="">All customers</option><option value="online">Online</option><option value="active">Active</option><option value="soon">Expires in 7 days</option><option value="expired">Expired</option><option value="paused">Paused</option><option value="billing">Billing lock or reduced IPs</option><option value="quota">Quota reached</option></select></label>
<label>Sort by<select id="customerSort"><option value="">Newest</option><option value="expiry">Earliest expiry</option><option value="name">Name</option><option value="usage">Highest usage</option></select></label>
<button id="selectPage">Select this page</button></div>
<form id="bulkForm" hidden><label>Extend by days<input type="number" required min="1" max="365" step="1" id="extendDays" value="30"></label>
<button class="primary" id="renewSelected">Renew selected</button><button id="clearSelected" type="button">Clear selection</button>
<small>Expired accounts restart today and need available slots. Active accounts extend from expiry. Usage stays the same.</small></form>
<div id="customers"></div><div class="line pager" id="customerPager"></div></section>
<details class="card" id="activity" hidden><summary>Customer activity</summary><small>Latest 50 changes · current names</small><div id="activityRows"></div></details>
<details class="card" id="history"><summary>QR payments</summary><div id="orders"></div></details></section>
<dialog id="edit" aria-labelledby="editTitle"><form id="customer"><div class="dialogHead"><h2 id="editTitle"></h2><button type="button" id="close">Close</button></div>
<div class="dialogBody fields">
<label>Customer name<input id="name" required maxlength="64"></label><div class="fieldPair"><label>Public IP slots<input type="number" id="limit" required min="1" max="65535"></label><label>Status<select id="status"><option value="0">Active</option><option value="1">Paused</option></select></label></div>
<label>Bandwidth limit in GB<input type="number" min="0" max="1000000" step=".1" required id="gb"><small>Enter 0 for unlimited data. Edits keep existing usage.</small></label>
<label>Expires at (local time)<input type="datetime-local" id="expiry" step="1"><small>Leave blank for no expiry.</small></label>
<p id="error" role="alert"></p></div><div class="dialogActions"><button class="danger" type="button" id="remove">Delete</button><button class="primary" id="save">Save customer</button></div></form></dialog>
<dialog id="config" aria-label="VPN configuration"><div class="dialogHead"><h2>Private VLESS link</h2><button id="hide">Close</button></div>
<div class="dialogBody share"><img id="qr" alt="VLESS configuration QR"><div><input id="link" aria-label="Private VLESS link" readonly><small>Share only with this customer.</small><button id="copy" class="primary">Copy link</button></div></div></dialog>
</main><script nonce="${nonce}">${sellerScript}</script></body></html>`,{headers:{
  "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
}});
}
