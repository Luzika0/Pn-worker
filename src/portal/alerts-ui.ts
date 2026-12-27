export function alertsCard(admin:boolean){
  return `<section id="alertsCard" class="card formCard" hidden aria-labelledby="alertsTitle">
<div class="alertFlex"><h2 id="alertsTitle" data-km="ការជូនដំណឹង Telegram">Telegram alerts</h2>
<strong id="alertsState" role="status"></strong></div>
<p>${admin?"Get payment, new member, IP request, reseller application and network budget updates.":'<span data-km="ទទួលព័ត៌មានការទូទាត់ និងការរំលឹក ៣ ថ្ងៃ និង ១ ថ្ងៃ មុនគម្រោងបង់ប្រាក់ផុតកំណត់។">Get payment and reseller updates, plus reminders 3 days and 1 day before your paid plan expires.</span>'}</p>
<div id="pairBot" hidden>
<p data-km="ចុច Start ក្នុង Telegram រួចបញ្ចូលកូដនៅទីនេះក្នុងរយៈពេល ១០ នាទី។">Tap Start in Telegram, then enter the private code here within 10 minutes.</p>
<div class="alertFlex"><a id="openBot" target="_blank" rel="noopener noreferrer" data-km="បើក Telegram">Open Telegram</a>
<input id="pairCode" aria-label="Telegram code" autocomplete="one-time-code" maxlength="16" placeholder="Telegram code" autocapitalize="off" spellcheck="false">
<button id="enableAlerts" type="button" class="primary" data-km="បើកការជូនដំណឹង">Enable alerts</button></div></div>
<button id="stopAlerts" class="soft" type="button" hidden data-km="បិទការជូនដំណឹង">Turn off alerts</button>
<p id="alertNote" role="status"></p></section>`;
}
export const alertsStyle=`
#alertsCard{min-width:0;display:grid;gap:12px;align-content:start}
#alertsCard p,#alertsCard h2{margin:0}
#alertsCard .alertFlex{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
#alertsCard a{color:#006460;font-weight:800;text-decoration:underline}
#alertsCard input{flex:1 1 170px;width:100%;min-width:0;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #b5d5d7;border-radius:10px}
#alertsState{border-radius:18px;padding:4px 12px;font-size:13px;color:#0a5253;background:#e1f7f7}
#alertNote:empty{display:none}#alertNote{color:#92380a}#pairBot p{margin-bottom:10px}
@media(max-width:540px){#pairBot .alertFlex>*{flex-basis:100%}}
`;
export const alertsClient=String.raw`
let alertsVersion=0;
function clearAlerts(){
  alertsVersion++;$("alertsCard").hidden=true;$("pairCode").value="";
  $("alertNote").textContent="";$("openBot").removeAttribute("href");
}
async function loadAlerts(action){
  const version=++alertsVersion,admin=!!$("businessView");
  const path=admin?"admin/alerts":"/alerts";
  const local=(en,kh)=>admin?en:t(en,kh);
  const submit=$("enableAlerts"),stop=$("stopAlerts");
  submit.disabled=stop.disabled=true;
  try{
    const data=action?await api(path,"POST",action==="enable"?{action,code:$("pairCode").value.trim()}:{action}):await api(path);
    if(version!==alertsVersion)return;
    $("alertNote").textContent="";
    const available=data.available&&/^[a-z0-9_]{2,29}bot$/i.test(data.bot);
    $("alertsCard").hidden=!admin&&!available&&!data.enabled;
    $("alertsState").textContent=!available?local("Unavailable","មិនអាចប្រើបាន"):data.enabled?local("On","បើក"):local("Off","បិទ");
    if(admin&&!available)$("alertNote").textContent="Configure the Telegram bot and webhook to enable alerts.";
    $("pairBot").hidden=!available||data.enabled;
    $("stopAlerts").hidden=!data.enabled;
    if(available)$("openBot").href="https://t.me/"+data.bot+"?start=alerts";
    if(action||data.enabled)$("pairCode").value="";
  }catch(e){
    if(version===alertsVersion)$("alertNote").textContent=e.message;
  }finally{
    if(version===alertsVersion)submit.disabled=stop.disabled=false;
  }
}
$("enableAlerts").onclick=()=>loadAlerts("enable");
$("stopAlerts").onclick=()=>loadAlerts("disable");
`;
