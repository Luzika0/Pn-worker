export const adminStyles=String.raw`
:root{--ink:#102f3b;--text:#506972;--line:#dce9ec;--muted:#f5fafb;--teal:#006963;--orange:#ff9000;--azure:#f0ffff;--radius:17px}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;color:var(--ink);background:linear-gradient(170deg,var(--azure),#f5f9fb 42%) fixed;font:550 14px/1.5 Manrope,Khmer,system-ui,sans-serif;font-variant-numeric:tabular-nums}
button,input,select,textarea{font:inherit;color:inherit;border:1px solid #d1e1e5;border-radius:10px;background:white;min-width:0;min-height:40px;padding:9px 12px}
input,textarea{width:100%}select{max-width:100%;padding-right:6px}
button,select{cursor:pointer}button,.actions,.brand,.who,#sync{display:flex;align-items:center;gap:9px}
button{font-weight:750;justify-content:center;white-space:nowrap}
button:hover:not(:disabled),select:hover{background:#f0fbfb;border-color:#809fa6}
button.primary{background:var(--orange);border-color:var(--orange);color:#2d210f}
button.primary:hover:not(:disabled){background:#ffac40;border-color:var(--orange)}
button.danger,#error,#gatewayWarning{color:#a82d42;border-color:#f3ccd3;background:#fff3f5}
button:disabled{opacity:.48;cursor:default}
:focus-visible{outline:3px solid #ff900080;outline-offset:2px}
h1,h2,h3,p{margin:0;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.25;letter-spacing:-.038em}h1{font-size:clamp(24px,3vw,32px)}h2{font-size:21px}h3{font-size:16px}
p,small{color:var(--text)}small{display:block;font-size:12px}
.brand{font-weight:850;letter-spacing:-.04em;font-size:22px;gap:11px}
.card,dialog,#stats button{border:1px solid var(--line);border-radius:var(--radius);box-shadow:0 4px 14px #173b4605;background:white}
#login{display:grid;place-items:center;min-height:100svh;padding:18px;background:radial-gradient(ellipse,#d9f5f5,transparent 65%)}
#login .card{width:min(420px,100%);padding:clamp(21px,4vw,35px)}
#login img{display:block;margin:10px auto;width:124px;height:124px}
#login h1{font-size:24px;text-align:center;margin-bottom:22px}
#login .brand{justify-content:center}
form,label,.formCard,#detail,.stack{display:grid;gap:15px;min-width:0}
label{font-weight:750;gap:6px;font-size:13px}
input,textarea{font-weight:550}
.formCard{align-content:start;padding:clamp(16px,3vw,26px)}
#createView{max-width:700px}
#traffic{grid-column:1/-1;overflow-wrap:anywhere}
#traffic .actions{justify-content:space-between;flex-wrap:wrap}
#trafficBody{display:grid;gap:14px;min-width:0}
#trafficTotals{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(135px,100%),1fr));gap:10px}
#trafficTotals div{padding:12px;border-radius:12px;background:#edf8f6}
#trafficTotals div:first-child{background:#113d45;color:white}
#trafficTotals strong{display:block;font-size:clamp(17px,2.1vw,24px)}
#trafficBar{width:100%;height:10px;accent-color:var(--teal);border-radius:8px}
#trafficBar.warn{accent-color:var(--orange)}
#trafficBar::-webkit-progress-bar{background:#dfeeee;border-radius:8px}
#trafficBar::-webkit-progress-value{background:var(--teal);border-radius:8px}
#trafficBar.warn::-webkit-progress-value{background:var(--orange)}
#traffic details{min-width:0}
#traffic summary{color:var(--teal);font-weight:800;cursor:pointer}
.trafficRow{display:grid;grid-template-columns:1.4fr 1fr 1fr;text-align:right;gap:6px;border-bottom:1px solid var(--line);padding:9px 0}
.trafficRow :first-child{text-align:left}
#trafficAlert{width:100%;white-space:normal;overflow-wrap:anywhere;justify-content:flex-start;margin-bottom:14px;background:#fff2db;border:1px solid #ffce8e;color:#844400;text-align:left}
@media(max-width:520px){#trafficTotals{grid-template-columns:repeat(2,minmax(0,1fr))}.trafficRow{font-size:12px}#trafficTotals div{padding:8px;font-size:12px}}
#settingsView{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:18px}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:12px}
#panel{display:grid;grid-template-columns:216px minmax(0,1fr);min-height:100svh}
aside{background:#0c2e39;display:flex;flex-direction:column;position:sticky;top:0;height:100dvh;color:white;padding:29px 16px 19px;overflow:auto;isolation:isolate}
aside:before{content:"";position:absolute;bottom:122px;left:0;width:100%;height:min(28vh,220px);background:repeating-radial-gradient(ellipse 145% 88% at 130% 115%,transparent 0 13px,#69cfc627 14px 15px,transparent 16px);mask-image:linear-gradient(transparent,#000 60%,transparent);z-index:-1}
aside .brand{margin:0 10px 44px}
aside button,.sellerEntry{background:none;border:0;justify-content:flex-start;gap:13px;color:#c5dce1;padding:13px 14px}
#views{display:grid;gap:6px}
.sellerEntry{display:flex;align-items:center;font-weight:800;text-decoration:none;border-radius:10px;min-height:40px}
#views .sellerEntry{color:#fff;background:#1b4650}
#views .sellerEntry:hover{background:#2a5962}
.sellerEntry svg{color:var(--orange)}
#reviewSellers{display:flex;gap:12px;align-items:center;background:#fff5e6;border:1px solid #ffca82;color:#723b00;padding:13px 16px;border-radius:14px;margin-bottom:16px;text-decoration:none}
#reviewSellers:hover{background:#ffedcd}
#reviewSellers svg{flex:none}
#reviewSellers span{margin-left:auto;display:flex;align-items:center;font-weight:800}
#reviewSellers span svg{width:16px}
aside button:hover:not(:disabled){color:white;background:#214650}
aside [aria-pressed=true]{color:#fff;background:#204752;box-shadow:inset 3px 0 var(--orange)}
aside [aria-pressed=true] svg{color:var(--orange)}
#badge,#sellerBadge{margin-left:auto;background:var(--orange);color:var(--ink);padding:0 6px;min-width:20px;border-radius:20px;font-size:12px}
.who{margin-top:auto;padding:18px 7px 10px;border-top:1px solid #ffffff21;font-size:13px}
.who small{color:#bbd6de}
.workspace{min-width:0;width:100%;max-width:1500px;margin:0 auto;padding:clamp(22px,3vw,44px)}
header,.tools,footer,.identity,.tag,#detail .split{display:flex;align-items:center;gap:12px}
header,footer,#detail .split{justify-content:space-between}
header{margin-bottom:23px}header button{min-height:44px}
#sync{font-size:12px;color:var(--text);margin-bottom:5px}
i{width:7px;height:7px;display:inline-block;border-radius:100%;background:#12a683;flex:none}
#sync i{box-shadow:0 0 0 4px #d3f5ec;margin-left:3px}
#sync.stale i{background:var(--orange);box-shadow:0 0 0 4px #ffeed9}
#stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:22px}
#stats button{display:grid;grid-template-columns:auto 1fr;grid-template-rows:auto auto;text-align:left;gap:3px 14px;padding:18px;color:var(--text);white-space:normal;font-size:13px}
#stats button:hover,#stats .selected{border-color:#ffad48;box-shadow:0 2px 10px #ff900010}
#stats span{grid-row:1/3;display:grid;place-items:center;height:43px;width:43px;border-radius:13px;color:#2f6eae;background:#e8f3ff}
#stats button:nth-child(2) span,.avatar.c1,.tag.green{color:#076a56;background:#dcf8ef}
#stats button:nth-child(3) span,.avatar.c2,.tag.gold{background:#fff1dc;color:#995000}
#stats button:nth-child(4) span,.avatar.c3,.tag.purple{background:#efebff;color:#6240a7}
#stats strong{grid-column:2;font-size:27px;line-height:1.22;font-weight:800;color:var(--ink);letter-spacing:-.03em}
.list{overflow:hidden}
.tools,footer{padding:16px 20px;gap:10px;font-size:13px;flex-wrap:wrap}
.search{position:relative;flex:1;min-width:min(100%,245px)}
.search svg{position:absolute;left:12px;top:calc(50% - 10px);color:var(--text)}
.search input{padding-left:40px;background:var(--muted)}
input::placeholder{color:#59737e}
table{width:100%;border-collapse:collapse;font-size:13px;text-align:left;table-layout:fixed}
th,td{border-block:1px solid #e4eef0;padding:10px 9px}
th{color:#506872;background:#f5f9fa;font-size:12px;font-weight:700}
th:first-child,td:first-child{padding-left:20px;width:30%}
th:nth-child(2){width:14%}th:nth-child(3){width:13%}
th:nth-child(4){width:15%}th:nth-child(5){width:15%}
td:last-child,th:last-child{padding-right:20px;text-align:right}
td:last-child button{margin-left:auto;font-size:12px;min-height:34px;padding:6px 12px}
tbody tr:hover{background:#f7fcfc}
.identity{min-width:0;gap:11px}
.avatar{display:grid;place-items:center;flex:none;width:36px;height:36px;color:#2e6099;background:#e3f1fc;border-radius:50%;font-weight:800;font-size:13px}
.avatar.c4,.tag.red{background:#ffe9eb;color:#a12942}
.identity div{min-width:0}.identity b,.identity small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.identity b{font-size:14px}
.tag{font-size:12px;gap:6px;font-weight:750;background:#eef3f6;color:#4f6570;border-radius:20px;display:inline-flex;padding:4px 9px;white-space:nowrap}
.tag i{background:currentColor;width:6px;height:6px}
.ip{font-weight:800;color:#126961}.ip.off{color:#627681}
.ip span{font-weight:600;color:var(--text)}
#empty{text-align:center;padding:44px 16px}#empty h2{font-size:18px;margin-bottom:8px}
footer{color:var(--text)}footer #range{margin-right:auto}footer button,footer select{min-height:35px;padding:6px 9px}
#notice,#error,#gatewayWarning{padding:12px 16px;border-radius:12px}
#gatewayWarning{margin-bottom:12px}
#notice{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);width:max-content;max-width:94vw;background:var(--ink);color:white;z-index:10;box-shadow:0 10px 32px #0d293929;overflow-wrap:anywhere}
body:has(dialog[open]){overflow:hidden}
dialog{padding:24px;color:var(--ink);width:min(450px,100%);max-height:95dvh;overflow:auto}
dialog::backdrop{background:#06232e66;backdrop-filter:blur(2px)}
dialog header{margin-bottom:18px}
#drawer{margin:0 0 0 auto;max-width:100%;height:100dvh;max-height:100dvh;border-radius:18px 0 0 18px}
#drawer header{position:sticky;top:-24px;background:white;padding-block:16px;border-bottom:1px solid var(--line);z-index:1}
#detail{gap:17px}
#detail section{display:grid;gap:12px;padding-top:18px;border-top:1px solid var(--line)}
#detail .identity b,#detail .identity small{white-space:normal;overflow-wrap:anywhere}
#detail .actions,#config .actions{flex-wrap:wrap}
#detail .actions button,#config .actions button{flex:1}
#detail p,#detail code{overflow-wrap:anywhere}
#detail .request{background:#fff6e9;border-radius:12px;padding:14px;border:0}
#detail .split{flex-wrap:wrap;gap:4px}
#detail code{font-size:13px;padding:9px;border-radius:8px;background:#edf6f7}
#detail .check{display:flex;align-items:center;font-weight:600}
.check input{min-height:auto;width:17px;height:17px;accent-color:var(--orange)}
#config img{display:block;width:min(100%,260px);margin:12px auto;image-rendering:pixelated}
#config textarea{font-size:12px;resize:none;margin-block:10px}
#config p{margin-top:12px}
#error{position:sticky;bottom:0;margin-top:12px}
@media(max-width:1160px){
 #panel{grid-template-columns:184px minmax(0,1fr)}aside{padding-inline:10px}
 .workspace{padding:22px}
 #stats{gap:9px}#stats button{gap:3px 9px;padding:13px;font-size:12px}#stats span{width:34px;height:34px}
 th:first-child,td:first-child{padding-left:12px;width:27%}
 td:last-child,th:last-child{padding-right:12px}td,th{padding:9px 5px}
}
@media(max-width:1000px){
 #panel{display:block}
 aside{position:static;display:grid;height:auto;padding:12px 20px;grid-template-columns:auto 1fr auto;align-items:center;gap:12px}
 aside .brand{margin:0}.who,aside:before,#logout span{display:none}
 #views{display:flex;justify-content:center}
 aside button,.sellerEntry{gap:6px;font-size:13px;padding:10px}
 aside [aria-pressed=true]{box-shadow:inset 0 -3px var(--orange)}
}
@media(max-width:930px){
 aside{grid-template-columns:1fr auto;gap:4px;padding:8px 14px}#views{grid-column:1/-1;grid-row:2;display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
 aside button,.sellerEntry{justify-content:center;gap:3px;padding:6px}#badge,#sellerBadge{margin:0}
 #views svg{display:none}
}
@media(max-width:790px){
 .workspace{padding:18px 14px 32px}
 .tools{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:12px}
 .search{grid-column:1/-1}.tools select{font-size:12px;padding-inline:5px;width:100%}
 #clear{grid-column:1/-1}
 #stats{grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px}
 #stats button{grid-template-rows:auto;grid-template-columns:auto 1fr auto;gap:8px;padding:11px}
 #stats span{grid-row:auto}#stats strong{grid-column:auto;font-size:21px}
 table,tbody,td{display:block;width:auto!important}
 thead{display:none}
 tbody tr{display:grid;border-top:1px solid var(--line);grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:center;padding:13px}
 td,td:first-child,td:last-child{padding:0;border:0}
 td:nth-child(1){grid-column:1/3;min-width:0}
 td:nth-child(2),td:nth-child(3),td:nth-child(4){font-size:12px;color:var(--text);grid-row:2}
 td:nth-child(3):before{content:"IPs ";font-weight:700}
 td:nth-child(4){text-align:right}
 td:nth-child(5){grid-row:1;grid-column:3;text-align:right}
 td:nth-child(6){grid-column:1/-1}
 td:last-child button{min-height:38px;width:100%;background:var(--muted)}
 tfoot,footer{border-top:1px solid var(--line)}
 footer{padding:12px}
 input,textarea{font-size:16px}
}
@media(max-width:520px){
 header{margin-bottom:16px;gap:6px}header .actions{gap:6px}header button{padding:9px}
 #new{font-size:12px;gap:4px}#stats button{padding:10px;gap:7px}#stats span{width:27px;height:27px;border-radius:9px}
 #stats svg{width:16px}#stats strong{font-size:19px}
 #views{gap:2px}#views button,.sellerEntry{font-size:11px}#sync{font-size:10px}
 .workspace{padding:16px 10px}
 h1{font-size:22px}
 footer .actions{width:100%;justify-content:space-between}footer button,footer select{min-height:40px}
 dialog,#drawer{padding:16px;border-radius:0}#drawer header{top:-16px}
}
@media(max-width:400px){
 #new span,#stats span{display:none}
 #stats button{grid-template-columns:1fr auto;gap:4px;font-size:11px}
 #views button,.sellerEntry{flex-direction:column;gap:1px;padding:4px 2px}#views button:has(b:not([hidden])){flex-direction:row}
 #badge,#sellerBadge{font-size:10px;padding:1px 3px;min-width:14px}
 td:nth-child(4){font-size:11px}
}
@media(max-width:350px){
 #views{grid-template-columns:1fr 1fr}#stats button{padding:7px}
 .tools{grid-template-columns:1fr 1fr}#sort{grid-column:1/-1}
 .tag{font-size:10px;padding:4px 6px}
}
#trialsView{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);align-items:start;gap:22px}
#trialFields,.trialSummary{display:grid;gap:16px;min-width:0;margin:0;border:0;padding:0}
#trialFields small{margin-top:-9px}#trialFields .actions{flex-wrap:wrap}
.trialGrid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.trialHeading,.publish{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.publish{justify-content:flex-start;flex-wrap:nowrap;cursor:pointer;padding:12px;border-radius:10px;background:#f1f8f9}
.publish input{width:18px;min-height:18px;flex:none;accent-color:var(--teal)}
#trialPreview{border-radius:16px;padding:24px;background:radial-gradient(ellipse at 105% 5%,#206774,transparent 58%),#0c2e39;color:white;overflow-wrap:anywhere}
.giftIcon{display:grid;place-items:center;width:44px;height:44px;background:#ff9000;color:var(--ink);border-radius:14px}
.giftIcon svg{width:24px;height:24px}
#trialPreview strong{display:block;font-size:19px;line-height:1.5;margin:16px 0 6px}
#previewQuota{font-weight:800;font-size:clamp(21px,2.4vw,32px);line-height:1.35;color:#ffb351}
#trialPreview p{color:#e1fafb;margin-top:10px;font-size:14px}
#previewRetry{border-top:1px solid #ffffff38;padding-top:13px}
.trialSummary a{color:#00635c;font-weight:750}
#trialFeedback:empty{display:none}
@media(max-width:900px){
 #views svg{display:none}
 #trialsView{grid-template-columns:minmax(0,1fr)}
 .trialSummary{grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));align-items:start}
}
@media(max-width:500px){
 #reviewSellers{font-size:13px;padding:10px;gap:7px}
 #views{grid-template-columns:repeat(3,minmax(0,1fr))}
 #views button,.sellerEntry{min-height:36px;font-size:12px;flex-direction:row}
 .trialGrid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
 #trialPreview{padding:16px}
}
@media(max-width:360px){
 #views{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;
