import {paymentWaitMarkup,paymentWaitStyle} from "./payment-wait";
import { supportLink, supportStyles } from "./support";
import {brandIcon,favicon} from "./brand";
import {randomHex} from "./crypto";
import manrope from "./fonts/manrope.woff2?inline";
import khmer from "./fonts/khmer.woff2?inline";
import {sellerScript} from "./reseller-client";

export function resellerPage(admin:boolean,payEnabled=false){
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
@media(max-width:560px){#sellerFilters button{flex:auto;padding:7px 4px;font-size:13px;gap:4px}}
@media(max-width:360px){#sellerFilters button:last-child{flex-basis:100%}}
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
#shareMenu{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;background:#eef6f6;padding:4px;margin-bottom:16px;border-radius:14px}
#shareMenu button{padding:6px;background:transparent;font-size:14px}
#shareMenu button[aria-pressed=true]{background:white;box-shadow:0 2px 6px #16303f17}
#cardDetails{display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
#shareName,#shareNotice{overflow-wrap:anywhere}
#shareNotice:empty{display:none}
#shareNotice{color:#963d13;margin-top:10px}
#cardTools{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
#cardTools a{padding:11px 0}
#cardTools button{font-size:13px;padding-inline:9px}
#cardUrl{font-size:16px}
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
.findRow{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
#peopleSearch{flex:1 1 220px;font-size:16px}
#lowWallet{display:flex;align-items:center;justify-content:center;gap:8px;color:#924206;background:#fff4e4;border:1px solid #ffd399}
#lowWallet[aria-pressed=true]{background:#984400;color:white;border-color:#984400}
#lowCount{font-variant-numeric:tabular-nums;background:#ff9000;border-radius:16px;color:#301c03;padding:2px 7px;font-size:12px}
.filterButton{display:none}
.filterButton::after{content:"＋";margin-left:6px}
.filterButton[aria-expanded=true]::after{content:"−"}
.filterGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:10px;align-items:end;margin-top:14px}
.filterGrid label{font-size:13px;color:#476369}
.filterGrid select{color:#133940;font-size:14px;padding-inline:10px}
.filterGrid select:has(option:checked:not([value=""])){border-color:#09847e;background:#edfbfa}
.resultLine{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;min-height:44px;margin-top:5px}
.resultLine button{font-size:14px;background:transparent;text-decoration:underline;text-underline-offset:3px;padding:6px 0}
.resultLine small{font-weight:750;font-variant-numeric:tabular-nums}
#people .balanceWarn{color:#984400;font-weight:800}
@media(max-width:760px){
 .filterButton{display:block}
 .filterGrid{grid-template-columns:repeat(2,minmax(0,1fr))}
 #tools label{grid-row:3}
 #tools label:nth-child(2){grid-column:1/-1;grid-row:2}
 #directoryTools:not(.open),#tools:not(.open) label{display:none}
 #lowWallet,.filterButton,#selectPage{flex:auto;font-size:14px;padding:8px 6px}
 #peopleSearch{flex-basis:100%}
 #search{font-size:16px}
 .filterGrid select{padding-inline:6px}
}
@media(max-width:370px){
 .filterGrid{grid-template-columns:minmax(0,1fr)}
 #tools label,#tools label:nth-child(2){grid-row:auto}
 #selectPage{grid-row:2}
}
#customers .choose{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:10px}
#customers .choose input{min-height:20px;width:20px;margin:0;accent-color:#06746c}
#bulkForm{background:#effafa;padding:14px;border-radius:14px;display:flex;gap:12px;align-items:end;flex-wrap:wrap}
#bulkForm label{flex:1 1 135px}#bulkForm button{flex:1 1 125px}
#activityRows{max-height:380px;overflow:auto}
#activityRows .line{border-top:1px solid #d6e7e7;padding:12px 0;overflow-wrap:anywhere}
@media(max-width:480px){#customers .row{grid-template-columns:minmax(0,1fr) minmax(0,auto)}}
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
#paidThrough{background:#effaf9;padding:12px 14px;border-radius:12px;margin:10px 0;overflow-wrap:anywhere}
#paidThrough p{margin:4px 0;font-size:14px}
#paymentQR{width:min(100%,290px);display:block;margin:12px auto;image-rendering:pixelated}
#paymentQR[hidden]{display:none}#checkout .dialogBody{text-align:center}#checkout .dialogActions{flex-wrap:wrap}
#terms:empty{display:none}
#walletBuy,#buyUntil,#afterBuy{grid-column:1/-1}
#walletBuy{margin-top:8px;white-space:normal}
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
/* The overview stays visible as the reseller switches tasks. */
#summary{margin-top:18px;border:1px solid #cde1df;border-radius:22px;overflow:hidden;background:white;box-shadow:0 8px 22px #102f3608}
#capacityPanel{padding:24px;display:grid;grid-template-columns:1.2fr 1fr 1fr;align-items:center;gap:24px;isolation:isolate;font-variant-numeric:tabular-nums}
#capacityPanel:after{z-index:-1}
#capacityPanel>div{min-width:0;overflow-wrap:anywhere}
#capacityPanel>div+div{padding-left:24px;border-left:1px solid #ffffff35}
#capacityPanel .big{display:block;line-height:1.3;font-size:clamp(25px,3.5vw,37px);font-weight:800;letter-spacing:-.03em}
#capacityPanel progress{height:5px;margin:9px 0}
#capacityPanel small{font-size:13px}
#capacityPanel .metricTitle{font-weight:800;color:#d8fffa}
#capacityPanel button{display:flex;align-items:center;gap:6px;background:none;color:#fff;padding:0;min-height:36px;font-size:14px}
#capacityPanel button:hover{text-decoration:underline}
#capacityPanel button:after{content:"→";color:#ffac3e}
#renewStrip{padding:16px 22px;gap:14px}
#renewStrip>div{flex:1 1 210px;overflow-wrap:anywhere}
#renewStrip strong{font-size:17px;letter-spacing:-.02em}
#renewStrip small{margin-top:3px}
#renewStrip.attention{background:#fff5e8}
#renewStrip.attention strong{color:#823d07}
#renewStrip button{min-width:126px}
#walletCoverage{--ink:#075856;--fill:#087b70;display:flex;align-items:center;gap:14px;padding:14px 22px;border-top:1px solid #e2eeee;color:var(--ink);background:#f6fbfa}
#walletCoverage.low{--ink:#873600;--fill:#db6c00;background:#fff6e8;border-color:#f2debd}
#walletCoverage>div{min-width:0;flex:1;overflow-wrap:anywhere}
#walletCoverage strong{display:block;font-size:15px;font-variant-numeric:tabular-nums}
#walletCoverage small{color:var(--ink);font-weight:600}
#coverageMeter{width:min(20%,182px);margin:0;height:8px;accent-color:var(--fill);background:#dceae8}
#coverageMeter::-webkit-progress-bar{background:#dceae8}
#coverageMeter::-webkit-progress-value{background:var(--fill)}
#coverageMeter::-moz-progress-bar{background:var(--fill)}
#coverNow{min-width:126px;background:#fff;border:1px solid #e7b875;color:var(--ink)}
#fundForecast,#purchaseImpact{padding:10px 12px;background:#ecf9f7;color:#075856;border-radius:10px;font-weight:700;grid-column:1/-1}
#fundForecast.low,#purchaseImpact{background:#fff5e8;color:#873600}
#fundForecast:empty,#purchaseImpact:empty{display:none}
@media(max-width:650px){
 #walletCoverage{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:9px 12px;padding:12px 18px}
 #walletCoverage>div{grid-column:1/-1}
 #coverageMeter{width:100%}
 #coverNow{font-size:14px;min-width:100px}
}
#supervise{padding:0}
#rateBadge{font-size:14px;font-weight:800;color:#075856}
#rateForm{display:flex;flex-direction:column;min-height:0;gap:0}
#rateForm .dialogActions{flex-wrap:wrap}
#rateForm .dialogActions button{font-size:14px}
#rateForm .dialogBody{overflow-wrap:anywhere}
#rateError{color:#a33219}
#rateError:empty{display:none}
@media(max-height:540px){
 #rateForm .dialogBody{gap:9px}
 #rateForm .rateInfo{grid-row:4}
 #rateForm .dialogHead,#rateForm .dialogActions{padding-block:6px}
 #rateForm #priceTarget{font-size:15px}
}
@media(min-width:360px) and (max-width:730px){
 #people .row .bar:has(>button:nth-child(3)){grid-template-columns:1fr 1fr 1fr}
}
#priceTarget{font-size:17px;letter-spacing:-.02em}
.rateInfo{padding:14px;border-radius:14px;background:#edf9f8}
#people .personal{color:#00665d}
#people .row{grid-template-columns:minmax(0,1.25fr) auto minmax(0,1fr) auto}
#people .row .bar{justify-content:end}
#taskNav{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;margin-top:20px;padding:5px;background:#e0f0ef;border-radius:17px;scroll-margin-top:8px}
#taskNav.adminTasks{grid-template-columns:repeat(4,minmax(0,1fr))}
#taskNav button{background:transparent;display:flex;align-items:center;justify-content:center;gap:9px;font-size:15px;color:#345a60}
#taskNav button[aria-pressed=true]{background:white;color:#005852;box-shadow:0 2px 6px #17484617}
#taskNav button[aria-pressed=true] svg{color:#be5300}
#taskNav svg{flex:none;stroke-linecap:round;stroke-linejoin:round}
#taskNav button:hover{background:#faffff}
#taskNav button:focus-visible{z-index:1}
#panel .card{margin-top:15px}
#billingTitle+span,#periodTotal{color:#056660;font-weight:800}
#renewWallet{padding:12px 14px;border-radius:13px;background:#e8f8f6}
#renewWallet strong{font-size:15px}
#toWallet{background:white;border:1px solid #c5e0de}
#funding{margin:18px 0}
#funding h3,.insight h3{font-size:17px;margin-bottom:4px;letter-spacing:-.02em}
#funding small{margin-top:8px}
#funding #shortfall{font-size:14px;padding:8px 12px;margin-top:10px}
#debits{border-top:1px solid #dce9e9;padding-top:14px}
#debits summary{font-size:16px}
#history h2{font-size:18px}
#orders:empty{display:none}
#billPolicy{line-height:1.65}
#trafficPeriod{width:auto;max-width:100%}
#trafficChart{width:100%;height:132px;display:block;margin:10px 0}
#trafficSummary{display:flex;gap:16px;align-items:start;justify-content:space-between;margin:18px 0 6px;flex-wrap:wrap}
#trafficSummary strong{display:block;font-size:23px;letter-spacing:-.04em}
#trafficSummary small{font-size:13px}
#usageStats{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}
#usageStats button{flex:1 1 140px;text-align:left;line-height:1.3;padding:14px}
#usageStats strong{font-size:23px;display:block}
#dailyUsage,#topUsers{margin-top:18px}
#dailyUsage summary{font-size:15px}
#dailyRows{max-height:235px;overflow:auto}
#dailyRows .line,#topRows .line{padding:12px 0;border-bottom:1px solid #e4eeee;overflow-wrap:anywhere}
#dailyRows .line:last-child,#topRows .line:last-child{border-bottom:none}
#topUsers small{margin:6px 0}
#topRows .line>div{flex:1 1 150px;min-width:0}
#panel [data-view],#panel [data-view]>*,#taskNav button,#rateBadge{min-width:0;overflow-wrap:anywhere}
#pendingPayment{margin-top:14px;background:#fff4dc;border-radius:14px;padding:12px}
#pendingPayment button{background:white}
@media(max-width:860px){
 #capacityPanel{gap:16px;padding:18px}
 #capacityPanel>div+div{padding-left:16px}
 #taskNav button{flex-direction:column;gap:5px;font-size:13px;padding:9px 2px}
 #people .row{grid-template-columns:minmax(0,1fr) auto}
 #people .row .bar{grid-column:1/-1;justify-content:stretch}
 #people .row .bar button{flex:auto}
}
@media(max-width:650px){
 #capacityPanel{grid-template-columns:1fr 1fr;gap:14px}
 #capacityPanel>div+div{border:0;padding-left:0}
 #capacityPanel>div:last-child{display:flex;grid-column:1/-1;align-items:center;justify-content:space-between;gap:6px;border-top:1px solid #ffffff33;padding-top:10px;flex-wrap:wrap}
 #capacityPanel>div:last-child .big{font-size:16px;margin-right:auto}
 #capacityPanel button{font-size:13px;min-height:34px}
 #capacityPanel small{font-size:12px}
 #renewStrip{padding:14px 18px;gap:10px}
 #renewStrip button{flex:1 1 auto}
 #taskNav{gap:2px;padding:4px;margin-top:14px}
 #taskNav button{font-size:clamp(10px,3vw,13px);letter-spacing:-.025em;min-height:60px}
 #taskNav svg{width:20px;height:20px}
 #taskNav{grid-template-columns:1.28fr 1fr 1fr 1fr 1fr}
 #panel .card{margin-top:12px}
}
@media(max-width:380px){
 #taskNav{grid-template-columns:1.45fr 1fr 1fr 1fr 1fr}
 #capacityPanel{padding:14px;gap:10px}
 #capacityPanel .big{font-size:22px}
 #usageStats button{flex-basis:100px;font-size:13px}
 #usageStats button:last-child{flex-basis:100%}
 #rateForm .dialogActions button{font-size:12px;padding:7px}
}
@media(max-width:340px){
 #taskNav{grid-template-columns:repeat(6,minmax(0,1fr))}
 #taskNav button:nth-child(-n+3){grid-column:span 2}
 #taskNav button:nth-child(n+4){grid-column:span 3}
 #taskNav.adminTasks button{grid-column:span 2}
}
${supportStyles}
#cardSettings{padding:0;overflow:hidden}
#cardSettings summary{cursor:pointer;padding:15px 20px;font-weight:800;color:#095952}
#brandForm{padding:0 20px 18px;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center}
#brandForm input{font-size:16px}
#brandPreview{background:linear-gradient(120deg,#0c353d,#086861);color:#fff;border-radius:15px;padding:16px;overflow-wrap:anywhere}
#brandPreview small{color:#cef6ef;margin:0 0 6px}
#brandPreview strong{font-size:19px}
#brandPreview div{font-size:14px;margin-top:4px}
#brandForm .line,#brandNote{grid-column:1/-1}
#brandNote{font-weight:700;color:#00675e}#brandNote[data-error=true]{color:#982e10}
@media(max-width:600px){#brandForm{grid-template-columns:minmax(0,1fr);padding:0 14px 16px}#brandForm button{flex:1 1 130px}}
.presenceBar,.presenceMeta,.presenceFilters,.connection{display:flex;align-items:center}
.presenceBar,.presenceMeta{flex-wrap:wrap;gap:8px;justify-content:space-between}
.presenceBar{padding:8px 0 4px}
.presenceFilters{border-radius:14px;background:#f0f6f6;padding:4px;gap:2px}
.presenceFilters button{display:flex;align-items:center;justify-content:center;gap:6px;background:none;border:none;min-height:42px;font-size:14px;padding:6px 14px;color:#39565c;border-radius:10px}
.presenceFilters button[aria-pressed=true]{background:#0b4649;color:white}
.presenceFilters b{font-size:13px;font-variant-numeric:tabular-nums;opacity:.9}
.presenceMeta small{margin:0;font-size:13px}
#presenceTime[data-stale=true]{color:#993c0c;font-weight:750}
#presenceRefresh{display:flex;align-items:center;gap:6px;font-size:13px;padding:6px 10px;min-height:42px}
.connection{gap:6px;font-size:13px;line-height:1.6;font-weight:800;color:#52666d}
.connection:before{content:"";width:8px;height:8px;border-radius:50%;background:#84989e}
.connection[data-state=online]{color:#006a53}
.connection[data-state=online]:before{background:#08956d;box-shadow:0 0 0 3px #e0f6ed}
#customerPager:empty{margin:12px 0 0}
#customers+.pager+small{border-top:1px solid #e4eeee;padding-top:12px}
#presenceHelp{font-size:13px;margin:2px 0 6px}
#customers .accountAccess{display:flex;flex-flow:column;align-items:flex-start;gap:5px}
#customers .accessOk{font-size:13px;color:#52666d}
@media(max-width:760px){
 .presenceFilters,.presenceMeta{width:100%}
 .presenceFilters button{flex:1;padding:5px 3px}
 #customers .accountAccess{align-items:flex-end}
 .presenceBar{gap:4px}
}
@media(max-width:370px){
 .presenceFilters button{flex-direction:column;gap:0;font-size:13px}
 .presenceMeta{gap:3px}
 #presenceTime{font-size:12px}
 #customers .accountAccess{max-width:96px}
}
${paymentWaitStyle}</style></head><body data-admin="${Number(admin)}"><nav><div><a class="brand" href="${home}">${brandIcon}PN-CAM</a>${payEnabled?'<a href="'+(admin?'/admin/pay':'/pay?reseller=1')+'">PN-CAM Pay</a>':""}<a href="${home}">← ${admin?"Admin":"My account"}</a></div></nav>
<main><div class="line"><h1>${admin?"Resellers":"Reseller dashboard"}</h1><div${admin?"":' class="support-actions"'}>${admin?"":supportLink}<button id="refresh">Refresh</button></div></div>
<p id="note" role="status">Loading your dashboard…</p>
<section id="directory" hidden>
<div class="card hero" id="program">
<div class="line"><div class="figures">
<div><small>Active resellers</small><strong id="sellerCount"></strong></div>
<div><small>Default monthly price per IP</small><strong id="priceLabel"></strong></div>
</div><button id="editPrice" aria-controls="priceForm" aria-expanded="false">Edit default</button></div>
<form id="priceForm" hidden><label>Default monthly price per IP in USD<input id="price" type="number" required step=".01" min=".01" max="1000"></label><button class="primary">Save price</button><small>Only resellers who use the default price are affected. Custom prices stay the same.</small></form></div>
<div class="card"><h2>Manage resellers</h2>
<div id="sellerFilters" role="group" aria-label="Show members">
<button data-list="requests">Requests <b id="requestCount">0</b></button>
<button data-list="sellers">Resellers</button>
<button data-list="all">All members</button>
</div>
<div class="findRow">
<input id="peopleSearch" type="search" placeholder="Name or Telegram ID" aria-label="Find member" autocomplete="off" aria-controls="people">
<button id="peopleMore" class="filterButton" aria-controls="directoryTools" aria-expanded="false" hidden>Filters</button>
<button id="lowWallet" aria-pressed="false" hidden>Low wallet <b id="lowCount"></b></button>
</div>
<div id="directoryTools" class="filterGrid">
<label>Status<select id="peopleStatus"><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><optgroup label="Other members" id="memberStatus"><option value="pending">Pending</option><option value="declined">Declined</option><option value="member">Member only</option></optgroup></select></label>
<label id="priceFilter">Price per IP<select id="peopleRate"><option value="">All prices</option><option value="custom">Custom</option><option value="default">Default</option></select></label>
<label id="slotFilter">IP capacity<select id="peopleSlots"><option value="">Any capacity</option><option value="open">Available</option><option value="full">Fully assigned</option><option value="short">IP shortage</option><option value="empty">No IPs yet</option></select></label>
<label>Sort by<select id="peopleSort"><option value="">Default order</option><option value="name">Name A–Z</option><optgroup label="Resellers" id="sellerSort"><option value="allocated">Most assigned</option><option value="available">Most available</option><option value="gap">Largest shortfall</option><option value="price">Lowest price</option></optgroup></select></label>
</div>
<div class="resultLine"><small id="peopleResults" role="status"></small><button id="resetPeople" hidden>Clear filters</button></div>
<div id="people"></div><div class="line pager" id="peoplePager"></div></div></section>
<section id="panel" hidden>
<div id="back" hidden class="card">
<div class="line"><strong id="sellerName"></strong><button id="all">All resellers</button></div>
<div id="supervise" class="line"><small id="sales"></small><span id="rateBadge"></span><button id="editRate">Edit reseller price</button></div></div>
<div id="summary">
<div id="capacityPanel" class="hero">
<div><small class="metricTitle">Available IPs</small><b id="remaining" class="big"></b>
<progress id="progress" aria-label="Allocated IPs"></progress><small id="usage"></small></div>
<div><small class="metricTitle">Wallet balance</small><b id="walletTotal" class="big"></b>
<button id="quickWallet">Top up</button></div>
<div><small class="metricTitle">Data this month</small><b class="big" id="monthTotal"></b>
<button id="quickUsage">View usage</button></div>
</div>
<div id="renewStrip" class="line"><div><strong id="nextBill"></strong><small id="billHint"></small></div><button class="primary" id="billAction">Review bill</button></div>
<div id="walletCoverage" hidden>
<div role="status" aria-live="polite"><strong id="coverageTitle"></strong><small id="coverageDetail"></small></div>
<progress id="coverageMeter" aria-label="Wallet coverage for renewal"></progress>
<button id="coverNow" hidden></button></div>
</div>
<div id="pendingPayment" class="line" hidden><strong>QR payment pending</strong><button id="pendingAction">Check payment</button></div>
<div id="taskNav" role="group" aria-label="Reseller tasks">
<button type="button" data-tab="customers" aria-controls="view-customers"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M15 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 6.5 M22 20v-2a4 4 0 0 0-3-3.9"/></svg>Customers</button>
<button type="button" data-tab="renew" aria-controls="view-renew"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l3 2"/></svg>Renew</button>
<button type="button" data-tab="buy" aria-controls="view-buy"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M3 3h2l3 12h11l2-9H7 M11 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0 M19 20a1 1 0 1 1-2 0 1 1 0 1 1 2 0"/></svg>Buy IPs</button>
<button type="button" data-tab="wallet" aria-controls="view-wallet"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M20 9V7H5a2 2 0 0 1 0-4h12v4 M3 5v13a2 2 0 0 0 2 2h15v-4 M21 11h-5a2.5 2.5 0 0 0 0 5h5z"/></svg>Wallet</button>
<button type="button" data-tab="usage" aria-controls="view-usage"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M4 3v17h17 M9 15v-4 M14 15V6 M19 15V9"/></svg>Usage</button>
</div>
<div data-view="customers" id="view-customers" hidden>
${admin?"":`<details id="cardSettings" class="card">
<summary>Customer card settings</summary>
<form id="brandForm">
<label>Card name<input id="brandName" dir="auto" placeholder="Your business name" autocomplete="off" maxlength="96" disabled>
<small>Up to 48 characters. This name appears on all your shared cards and new VPN imports. Leave it empty for a plain card.</small></label>
<div id="brandPreview"><small>Customer preview</small><strong id="brandSample" dir="auto">My VPN card</strong><div id="brandProfile" dir="auto">VPN · Dara</div></div>
<div class="line"><button type="button" id="brandReset" disabled>Clear name</button><button id="brandSave" class="primary" disabled>Save card name</button></div>
<small id="brandNote" role="status"></small>
</form></details>`}
<section class="card"><div class="line" id="customersHeading"><h2 id="customerCount">Customers</h2><input type="search" id="search" placeholder="Search by name" aria-label="Find customer"><button class="primary" id="new">+ Add customer</button></div>
<div class="presenceBar">
<div class="presenceFilters" role="group" aria-label="Filter by VPN connection">
<button type="button" data-connection="">All <b id="allTotal"></b></button>
<button type="button" data-connection="online">Online <b id="onlineTotal"></b></button>
<button type="button" data-connection="offline">Offline <b id="offlineTotal"></b></button>
</div>
<div class="presenceMeta"><small id="presenceTime"></small>
<button type="button" id="presenceRefresh" aria-label="Refresh connection status"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-1.4 5M20 5v6h-6"/></svg>Refresh</button></div></div>
<small id="presenceHelp">Online means a VPN connection is open. Status refreshes every 30 seconds.</small>
<div id="tools" class="filterGrid">
<button id="customerMore" class="filterButton" aria-controls="customerFilter customerIPs customerSort" aria-expanded="false">Filters</button>
<label>Show customers<select id="customerFilter"><option value="">All customers</option><option value="online">Online</option><option value="offline">Offline</option><option value="active">Active</option><option value="today">Expires in 24 hours</option><option value="soon">Expires in 7 days</option><option value="unlimited">No expiry</option><option value="expired">Expired</option><option value="paused">Paused</option><option value="billing">Billing lock or reduced IPs</option><option value="nearly">80–99% quota used</option><option value="quota">Quota reached</option></select></label>
<label>Assigned IPs<select id="customerIPs"><option value="">Any limit</option><option value="one">1 IP</option><option value="few">2–3 IPs</option><option value="many">4+ IPs</option></select></label>
<label>Sort by<select id="customerSort"><option value="">Newest</option><option value="expiry">Earliest expiry</option><option value="name">Name</option><option value="usage">Highest usage</option><option value="live">Most IPs online</option><option value="limit">Most assigned IPs</option></select></label>
<button id="selectPage">Select this page</button></div>
<div class="resultLine"><small id="customerResults" role="status"></small><button id="resetCustomers" hidden>Clear filters</button></div>
<form id="bulkForm" hidden><label>Extend by days<input type="number" required min="1" max="365" step="1" id="extendDays" value="30"></label>
<button class="primary" id="renewSelected">Renew selected</button><button id="clearSelected" type="button">Clear selection</button>
<small>This extends customer access only. It does not pay your IP bill. Active accounts extend from expiry and expired accounts restart today.</small></form>
<div id="customers"></div><div class="line pager" id="customerPager"></div>
<small>Expired or deleted accounts return their slots when open connections finish. Paused accounts keep theirs.</small></section>
<details class="card" id="activity" hidden><summary>Customer activity</summary><small>Latest 50 changes · current names</small><div id="activityRows"></div></details>
</div>
<div data-view="buy" id="view-buy" hidden>
<section id="topup" class="card"><h2>Buy more IPs</h2><p id="unit"></p>
<form id="purchase">
<label for="quantity">Quantity</label>
<input type="number" id="quantity" min="1" max="10000" required value="10" aria-describedby="quote afterBuy">
<button class="primary" id="pay" type="submit"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 11v4h3v4m3-8v3m-7 4h2m4 0h2"/></svg>Pay with QR code</button>
<output id="quote" for="quantity"></output><small id="afterBuy" aria-live="polite"></small>
<button id="walletBuy" type="button">Buy with wallet</button><small id="buyUntil"></small><small id="purchaseImpact" aria-live="polite"></small></form></section>
</div>
<div data-view="renew" id="view-renew" hidden>
<section id="billing" class="card" hidden aria-labelledby="billingTitle">
<div class="line"><h2 id="billingTitle">Renew IPs</h2><span id="billRate"></span></div>
<p id="billNotice" role="status" hidden></p>
<div class="line" id="renewWallet"><strong id="renewFunds"></strong><button id="toWallet">Top up wallet</button></div>
<div id="paidThrough" hidden></div><div id="terms"></div><div class="line" id="autoControls"></div>
<small id="billPolicy"></small>
<small id="alertHint">Telegram can warn you 7 days and 1 day before renewal if your balance is low. <a href="/portal#alertsCard">Set up Telegram alerts →</a></small>
</section></div>
<div data-view="wallet" id="view-wallet" hidden>
<section class="card"><div class="line"><h2>Wallet</h2><span id="creditInfo"></span></div>
<p id="walletHint"></p>
<div id="funding"><h3>Top up wallet with QR</h3>
<p>Add money now to cover future renewals or IP purchases.</p><button id="shortfall" hidden></button>
<form id="fundForm"><label>Amount in USD<input type="number" inputmode="decimal" min="0.01" max="1000" step="0.01" value="1.50" required id="fundQty"></label>
<button class="primary" id="fundPay" type="submit">Add money</button></form>
<small id="fundForecast" aria-live="polite"></small>
<small>A deposit adds money only. For more IPs, open Buy IPs and choose Buy with wallet. Unused funds carry over.</small></div>
<details id="debits" hidden open><summary>Wallet spending</summary><div id="charges"></div></details>
</section>
<section class="card" id="history"><h2>QR payments</h2><small>Latest 25 deposits, IP purchases and renewals</small><div id="orders"></div></section></div>
<div data-view="usage" id="view-usage" hidden>
<section class="card insight">
<div id="usageStats"></div>
<div class="line"><h2>Customer traffic</h2><select id="trafficPeriod" aria-label="Traffic period"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="0">This month</option></select></div>
<p id="monthlyData"></p>
<div id="trafficDetail"><div id="trafficSummary"></div>
<svg id="trafficChart" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true"></svg>
<div class="line"><small id="trafficStart"></small><small id="trafficEnd"></small></div>
<details id="dailyUsage"><summary>Daily breakdown</summary><div id="dailyRows"></div></details>
</div>
<small>Totals include completed traffic records since tracking began. Days follow Cambodia time.</small>
</section>
<section id="topUsers" class="card insight"><div class="line"><h2>Highest usage</h2><button id="seeAllUsers">All customers</button></div>
<small>Each customer’s total includes reserved data across their account, independent of the chart dates.</small>
<div id="topRows"></div></section>
</div></section>
<dialog id="rateDialog" aria-labelledby="rateTitle">
<form id="rateForm">
<div class="dialogHead"><h2 id="rateTitle">Reseller price</h2><button id="closeRate" type="button">Close</button></div>
<div class="dialogBody fields">
<div><strong id="priceTarget"></strong><small id="priceOwner"></small></div>
<div class="rateInfo"><strong id="priceCurrent"></strong><small id="priceDefault"></small></div>
<label>Monthly USD per paid IP<input id="rateInput" type="number" inputmode="decimal" step="0.01" min="0.01" max="1000" required></label>
<small id="sampleRate"></small>
<small>Only this reseller’s future purchases and renewals change. Existing QR quotes stay valid. Auto-renew pauses if the rate exceeds their approved price.</small>
<p id="rateError" role="alert"></p>
</div>
<div class="dialogActions"><button id="resetRate" type="button">Use default</button><button class="primary" id="saveRate">Save price</button></div>
</form></dialog>
<dialog id="edit" aria-labelledby="editTitle"><form id="customer"><div class="dialogHead"><h2 id="editTitle"></h2><button type="button" id="close">Close</button></div>
<div class="dialogBody fields">
<label>Customer name<input id="name" required maxlength="64"></label><div class="fieldPair"><label>Public IP slots<input type="number" id="limit" required min="1" max="65535"></label><label>Status<select id="status"><option value="0">Active</option><option value="1">Paused</option></select></label></div>
<label>Bandwidth limit in GB<input type="number" min="0" max="1000000" step=".1" required id="gb"><small>Enter 0 for unlimited data. Edits keep existing usage.</small></label>
<label>Expires at (local time)<input type="datetime-local" id="expiry" step="1"><small>Leave blank for no expiry.</small></label>
<p id="error" role="alert"></p></div><div class="dialogActions"><button class="danger" type="button" id="remove">Delete</button><button class="primary" id="save">Save customer</button></div></form></dialog>
<dialog id="checkout" aria-labelledby="checkoutTitle">
<div class="dialogHead"><h2 id="checkoutTitle">Pay with QR</h2><button id="dismissQR" type="button">Close</button></div>
<div class="dialogBody"><strong id="qrAmount"></strong><img id="paymentQR" alt="KHPAY payment QR code">
<p id="qrTime"></p><p id="qrStatus" role="status"></p>
<small>Scan in ABA Mobile. Confirm the merchant and amount before paying. Use the payment page on this phone.</small></div>
<div class="dialogActions"><button id="hostedQR">Open payment page</button><button id="verifyQR" class="primary">Check payment</button></div>
</dialog>
<dialog id="config" aria-label="Share VPN access"><div class="dialogHead"><h2>Share access</h2><button id="hide">Close</button></div>
<div class="dialogBody">
<div id="shareMenu"><button id="showCard" aria-pressed="true">Customer card</button><button id="showVpn" aria-pressed="false">VPN link &amp; QR</button></div>
<section id="cardDetails">
<strong id="shareName"></strong>
<p>Send this private page to your customer. They can check usage, expiry and IP slots, then import their VPN.</p>
<label>Private customer URL<input id="cardUrl" type="text" readonly autocomplete="off" spellcheck="false"></label>
<button id="copyCard" class="primary">Copy customer link</button>
<small>Anyone with the full link can use this VPN. Keep the part after # when sharing.</small>
<div id="cardTools"><a id="openCard" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Open card ↗</a><button id="rotateCard" class="danger">Replace link</button></div>
</section>
<section class="share" id="vpnDetails" hidden><img id="qr" alt="VLESS configuration QR"><div><input id="link" aria-label="Private VLESS link" readonly><small>Share only with this customer.</small><button id="copy" class="primary">Copy VLESS link</button></div></section>
<p id="shareNotice" role="status"></p></div></dialog>
</main>${paymentWaitMarkup}<script nonce="${nonce}">${sellerScript}</script></body></html>`,{headers:{
  "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
}});
}
