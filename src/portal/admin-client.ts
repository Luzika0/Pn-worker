// Runs in the browser under the admin page's nonce. Insert member data as text only.
export const adminScript=String.raw`
const $=id=>document.getElementById(id);
function el(tag,text,cls){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
let accounts=[],members=[],plans=[],ips=new Map(),view="accounts",page=1,active=false,ready=false;
let liveVersion=0,loadVersion=0,timer,selected,configId,loading=false,polling=false;
const titles={performance:"Performance",business:"Business",trials:"Free trial",accounts:"VPN accounts",members:"Telegram members",requests:"IP requests",settings:"Settings",create:"New account"};
const now=()=>Math.floor(Date.now()/1000);
const date=(t,full=false)=>new Date(t*1000).toLocaleString("en-GB",{timeZone:"Asia/Phnom_Penh",day:"numeric",month:"short",year:"numeric",...(full?{hour:"2-digit",minute:"2-digit"}:{})});
const planName=id=>id==="trial"?"Free trial":plans.find(p=>p.id===id)?.label||"Manual";
const pending=m=>m?.request_kind==="ips"&&!m.declined;
const activeIps=a=>ips.get(a?.uuid)||[];
const expires=a=>!!a?.expires_at&&a.expires_at<=now();
const soon=a=>a?.expires_at>now()&&a.expires_at<=now()+604800&&!a.blocked;
const capped=a=>!!a?.quota_bytes&&a.used>=a.quota_bytes;
const status=a=>!a?["No VPN",""]:a.blocked?["Suspended","red"]:expires(a)?["Expired","red"]:capped(a)?["Quota used","gold"]:activeIps(a).length?["Online","green"]:["Offline",""];
const expiry=(a,full=false)=>!a?"—":a.expires_at?date(a.expires_at,full):a.validity_days?"First use":"No expiry";
const gb=n=>Number((n/1e9).toFixed(2))+" GB";
const accountPath=a=>"admin/accounts/"+a.uuid;
const memberPath=m=>"admin/members/"+encodeURIComponent(m.telegram_sub);
function notice(message){
  const n=$("notice");n.textContent=message;n.hidden=!message;
  clearTimeout(timer);timer=setTimeout(()=>n.hidden=true,5500);
}
function signOut(){
  clearPerformance();clearReport();clearAlerts();clearOffers();
  savedOffer=null;$("trialEditor").reset();$("trialFields").disabled=true;
  trafficVersion++;$("trafficBody").hidden=$("trafficAlert").hidden=true;
  active=false;loadVersion++;liveVersion++;accounts=[];members=[];ips.clear();
  $("drawer").close();$("config").close();
  for(const id of ["accounts","members","requests","detail"])$(id).replaceChildren();
  $("panel").hidden=true;$("login").hidden=false;
}
async function api(path,method="GET",body){
  const r=await fetch("/api/portal/"+path,{method,credentials:"same-origin",cache:"no-store",
    headers:body?{"Content-Type":"application/json"}:{},body:JSON.stringify(body)});
  if(r.status===401||r.status===403)signOut();
  const data=await r.json();
  if(!r.ok)throw Object.assign(Error(data.error||"Request failed"),{status:r.status});
  return data;
}
function error(e){
  if($("config").open)$("configError").textContent=e.message;
  else if($("drawer").open){$("error").hidden=false;$("error").textContent=e.message}
  else notice(e.message);
}
const action=fn=>async e=>{
  e.preventDefault();
  const b=e.submitter||e.currentTarget;
  if(b.disabled)return;
  b.disabled=true;$("error").hidden=true;
  try{await fn()}catch(e){error(e)}finally{b.disabled=false}
};
function btn(text,fn,cls){
  const b=el("button",text,cls);b.type="button";b.onclick=action(fn);return b;
}
function tag(text,color){
  const t=el("span",null,"tag "+color);
  if(color==="green")t.append(el("i"));
  t.append(text);return t;
}
function identity(name,hint){
  const item=el("div",null,"identity");
  const initials=name.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join("").toUpperCase();
  item.append(el("span",initials||"?", "avatar c"+(name.charCodeAt(0)%5)));
  const title=el("div");title.append(el("b",name),el("small",hint));item.append(title);return item;
}
function entries(){
  const byAccount=new Map(accounts.map(a=>[a.uuid,a])),byMember=new Map(members.filter(m=>m.vpn_uuid).map(m=>[m.vpn_uuid,m]));
  if(view==="accounts")return accounts.map(a=>({a,m:byMember.get(a.uuid),name:a.name||"VPN account"}));
  const people=view==="requests"?members.filter(pending).sort((a,b)=>a.requested_at-b.requested_at):members;
  return people.map(m=>({a:byAccount.get(m.vpn_uuid),m,name:m.display_name||"Telegram member"}));
}
function rowFor(item){
  const {a,m,name}=item,req=view==="requests";
  const row=el("tr"),count=activeIps(a).length;
  const cell=node=>{const c=el("td");c.append(node);row.append(c)};
  cell(identity(name,m?"ID "+m.telegram_sub:"Manual · "+a.uuid.slice(0,8)));
  cell(req?"More IPs":a?planName(a.plan_id||m?.plan_id):"No plan");
  if(a){
    const ip=el("span",count,count?"ip":"ip off");
    ip.append(el("span"," / "+(a.ip_limit||"∞")));
    ip.title=count+" active public IPs · "+(a.ip_limit||"Unlimited")+" allowed";cell(ip);
  }else cell("—");
  cell(req?date(m.requested_at):expiry(a));
  cell(req?tag("Pending","gold"):pending(m)?tag("Request","purple"):tag(...status(a)));
  const manage=btn(req?"Review":"Manage",()=>openMember(item),req?"primary":"");
  manage.setAttribute("aria-label",manage.textContent+" "+name);
  manage.dataset.key=m?.telegram_sub||a?.uuid;
  cell(manage);
  return row;
}
function render(){
  if(!active||!["accounts","members","requests"].includes(view))return;
  const n=members.filter(pending).length;
  $("pending").textContent=$("badge").textContent=n;$("badge").hidden=!n;
  $("total").textContent=accounts.length;$("online").textContent=accounts.filter(a=>activeIps(a).length).length;
  $("soon").textContent=accounts.filter(soon).length;
  const term=$("search").value.trim().toLowerCase(),plan=$("plan").value,filter=$("filter").value;
  const filtered=entries().filter(({a,m,name})=>{
    if(term&&![name,a?.name,m?.display_name,m?.telegram_sub,a?.uuid,m?.vpn_uuid,...activeIps(a)].some(x=>x?.toLowerCase().includes(term)))return false;
    const type=a?a.plan_id||m?.plan_id||"manual":"none";
    if(plan&&(plan==="paid"?!plans.some(p=>p.id===type):type!==plan))return false;
    if(!filter)return true;
    return {online:activeIps(a).length>0,offline:a&&!activeIps(a).length,soon:soon(a),expired:expires(a),
      blocked:a?.blocked,eligible:m?.trial_eligible,quota:capped(a)}[filter];
  });
  const sort=$("sort").value;
  if(sort==="name")filtered.sort((x,y)=>x.name.localeCompare(y.name));
  if(sort==="expiry")filtered.sort((x,y)=>(x.a?.expires_at??Infinity)-(y.a?.expires_at??Infinity));
  if(sort==="ips")filtered.sort((x,y)=>activeIps(y.a).length-activeIps(x.a).length);
  $("clear").hidden=!(filter||term||plan);
  const size=Number($("size").value),pages=Math.max(1,Math.ceil(filtered.length/size));
  page=Math.max(1,Math.min(page,pages));
  const start=(page-1)*size,end=Math.min(start+size,filtered.length);
  $("range").textContent=(filtered.length?start+1:0)+"–"+end+" of "+filtered.length;
  $("prev").disabled=page===1;$("next").disabled=page===pages;
  if($("page").options.length!==pages){
    $("page").replaceChildren();
    for(let i=1;i<=pages;i++)$("page").add(new Option("Page "+i+" of "+pages,i));
  }
  $("page").value=page;
  const focused=document.activeElement?.dataset.key;
  $(view).replaceChildren(...filtered.slice(start,end).map(rowFor));
  if(focused)Array.from($(view).querySelectorAll("button")).find(b=>b.dataset.key===focused)?.focus({preventScroll:true});
  $("empty").hidden=!!filtered.length;
  $("emptyText").textContent=!$("clear").hidden?"No matches":view==="requests"?"All caught up":"No "+view+" yet";
  $("emptyHint").textContent=!$("clear").hidden?"Try another search or clear your filters.":view==="requests"?"Requests for extra public IPs will appear here.":"New entries will appear here.";
  for(const card of $("stats").children)card.classList.toggle("selected",
    view==="requests"?card.dataset.filter==="requests":view==="accounts"&&card.dataset.filter===(filter||"all"));
}
function reset(){
  page=1;for(const id of ["search","plan","filter"])$(id).value="";
  $("sort").value="new";
}
function showView(id,filter=""){
  view=id;reset();$("filter").value=filter;
  for(const key of Object.keys(titles))$(key+"View").hidden=key!==id;
  for(const b of $("views").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.getAttribute("aria-controls")===id+"View"));
  $("title").textContent=titles[id];$("directory").hidden=["settings","create","trials","business","performance"].includes(id);
  $("sync").hidden=id==="performance";
  if(id==="performance")void loadPerformance();else clearPerformance();
  $("filter").querySelector('[value="eligible"]').hidden=id==="accounts";
  $("sort").options[0].text=id==="requests"?"Oldest first":"Newest first";
  if(id==="business"){void loadReport();void loadAlerts();void loadOffers()}
  if(id==="settings")void loadTraffic();
  if(id==="trials"&&!savedOffer)loadTrial().catch(error);
  render();window.scrollTo(0,0);
}
for(const b of $("views").querySelectorAll("button"))b.onclick=()=>showView(b.getAttribute("aria-controls").replace("View",""));
for(const b of $("stats").children)b.onclick=()=>{
  const value=b.dataset.filter;
  showView(value==="requests"?"requests":"accounts",["online","soon"].includes(value)?value:"");
};
$("size").value=innerWidth<=790||innerHeight<760?"5":"8";
$("new").onclick=()=>showView("create");
$("clear").onclick=()=>{reset();render()};
for(const id of ["search","plan","filter","sort","size"])$(id).oninput=()=>{page=1;render()};
function go(next){
  page=next;render();
  if(document.querySelector(".tools").getBoundingClientRect().top<0)document.querySelector(".tools").scrollIntoView();
}
$("page").onchange=()=>go(Number($("page").value));
$("prev").onclick=()=>go(page-1);$("next").onclick=()=>go(page+1);
function synced(ok){
  $("sync").classList.toggle("stale",!ok);
  $("syncText").textContent=ok?"Updated "+new Date().toLocaleTimeString("en-GB",{hour12:false}):"Refresh needed";
}
function group(list){
  const groups=new Map();
  for(const item of list){
    if(!groups.has(item.uuid))groups.set(item.uuid,new Set());
    groups.get(item.uuid).add(item.ip);
  }
  ips=new Map(Array.from(groups,([key,values])=>[key,[...values]]));
  renderIps();
}
let trafficVersion=0;
function trafficSize(n){
  if(n===0)return "0 B";
  if(n<1000)return n+" B";
  if(n<1e6)return Number((n/1e3).toFixed(1))+" KB";
  if(n<1e9)return Number((n/1e6).toFixed(2))+" MB";
  return gb(n)
}
async function loadTraffic(){
  const version=++trafficVersion;
  const report=await api("admin/traffic").catch(()=>null);
  if(!active||version!==trafficVersion)return;
  $("trafficBody").hidden=$("trafficAlert").hidden=true;
  if(!report?.available){
    $("trafficPeriod").textContent=report?.reason==="migration"?"Apply upgrade-egress.sql to start tracking usage.":
      report?.reason==="disabled"?"Traffic monitoring is off.":"Traffic data unavailable. Try Refresh.";
    return
  }
  const {container,worker,current,budget,warning,spike,routes,alerts}=report;
  const stamp=t=>new Date(t*1000).toISOString().slice(0,10);
  $("trafficPeriod").textContent="Cycle started "+stamp(report.start)+" UTC · Resets "+stamp(report.end);
  const totals=$("trafficTotals");totals.replaceChildren();
  for(const [label,value] of [["Container",container],["Worker",worker],["Remaining",Math.max(0,budget-container)],["This hour · relay",current]]){
    const cell=el("div",label);cell.append(el("strong",trafficSize(value)));totals.append(cell)
  }
  const percent=container/budget*100;
  $("trafficBar").max=budget;$("trafficBar").value=Math.min(container,budget);
  $("trafficBar").classList.toggle("warn",percent>=warning);
  $("budgetNote").textContent=Number(percent.toFixed(1))+"% of "+trafficSize(budget)+" estimated container budget · Alerts at "+warning+"% and "+trafficSize(spike)+"/hour.";
  const warnings=[];
  if(percent>=warning)warnings.push("Container usage at "+Math.floor(percent)+"% of budget");
  if(alerts.some(a=>a.kind==="spike"))warnings.push("High hourly traffic");
  if(warnings.length){
    $("trafficAlert").textContent=warnings.join(" · ")+" — View usage";
    $("trafficAlert").hidden=false
  }
  const list=$("trafficRoutes");list.replaceChildren();
  for(const item of routes){
    const row=el("div",null,"trafficRow");
    row.append(el("span",item.label),el("span",trafficSize(item.uploaded)),el("span",trafficSize(item.downloaded)));
    list.append(row)
  }
  $("trafficBody").hidden=false
}
$("trafficAlert").onclick=()=>{showView("settings");$("traffic").scrollIntoView({block:"start"})};
$("reloadTraffic").onclick=action(loadTraffic);
async function load(){
  const version=++loadVersion;liveVersion++;loading=true;
  try{
    const [data,people,state]=await Promise.all([api("admin/accounts"),api("admin/members"),api("admin/live")]);
    if(!active||version!==loadVersion)return;
    accounts=data.accounts;members=people.members;plans=people.plans;ready=people.managed;
    const count=people.resellerRequests||0;
    $("sellerBadge").hidden=$("reviewSellers").hidden=!count;
    $("sellerBadge").textContent=count>99?"99+":count;
    $("sellerSummary").textContent=count+" reseller request"+(count===1?"":"s")+" waiting for review";
    $("gatewayWarning").hidden=ready;group(state.live);render();synced(true);
  }catch(e){synced(false);throw e}finally{if(version===loadVersion)loading=false}
}
async function refreshLive(){
  if(!active||document.hidden||polling||loading||$("directory").hidden)return;
  const version=++liveVersion;polling=true;
  try{
    const state=await api("admin/live");
    if(!active||version!==liveVersion)return;
    const old=JSON.stringify([...ips]);group(state.live);
    if(old!==JSON.stringify([...ips]))render();
    if(!$("sync").classList.contains("stale"))synced(true);
  }catch(e){synced(false)}finally{polling=false}
}
function renderIps(){
  if(!selected?.a||!$("activeIps"))return;
  const list=activeIps(selected.a);
  $("activeIps").replaceChildren(...list.map(ip=>el("code",ip)));
  $("usedIps").textContent=list.length+" / "+(selected.a.ip_limit||"Unlimited");
  if(!list.length)$("activeIps").append(el("small","No public IPs in use"));
}
async function update(path,method,data,message){
  await api(path,method,data);
  $("drawer").close();notice(message);await load();
}
function field(label,value,type="text",min=0,max=65535,step=1){
  const wrap=el("label",label),input=el("input");
  input.type=type;input.value=value;input.required=true;
  if(type==="number"){input.min=min;input.max=max;input.step=step}
  wrap.append(input);return {wrap,input};
}
function section(title,cls){
  const s=el("section",null,cls);s.append(el("h3",title));$("detail").append(s);return s;
}
function controls(...list){
  const box=el("div",null,"actions");box.append(...list);return box;
}
function submit(form,label,fn){
  form.append(el("button",label,"primary"));form.onsubmit=action(fn);return form;
}
function info(parent,label,value){
  const line=el("div",null,"split");line.append(el("p",label),el("b",value));parent.append(line);
}
function openMember(item){
  selected=item;
  const {name,m,a}=item;
  $("detailTitle").textContent=pending(m)?"Review request":"Account details";
  $("error").hidden=true;
  $("detail").replaceChildren(identity(name,m?"Telegram ID "+m.telegram_sub:"Manual account"));
  if(m&&(pending(m)||m.trial_eligible)){
    const box=section(pending(m)?"More IPs requested":"Grant a trial",pending(m)?"request":"");
    if(pending(m))box.append(el("small",date(m.requested_at,true)+" GMT+7"));
    if(m.trial_eligible&&!pending(m)){
      const days=m.trial_days??3,gb=(m.trial_bytes??30000000000)/1e9,wait=m.trial_cooldown??7;
      const terms=days+(days===1?" day":" days")+" · "+gb+" GB · 1 public IP";
      box.append(el("p",terms),el("small","Starts immediately. "+waitText(wait,false)));
      const grant=btn("Grant trial",async()=>{
        if(confirm("Grant "+name+" a trial now? "+terms))
          await update(memberPath(m)+"/trial","POST",{revision:m.offer_revision},"Trial granted for "+days+(days===1?" day.":" days."));
      },"primary");
      grant.disabled=!ready;box.append(grant);
    }else if(m.request_kind==="ips")box.append(el("p","Set the new public IP limit below to approve."));
    else box.append(el("p","This member is no longer eligible."));
    if(pending(m))box.append(btn("Decline request",async()=>{
      if(confirm("Decline the request from "+name+"?"))await update(memberPath(m)+"/decline","POST",{kind:m.request_kind,requestedAt:m.requested_at},"Request declined.");
    }));
  }
  if(m&&!m.trial_eligible&&m.trial_retry_at>now())info($("detail"),"Trial available after",date(Math.max(m.trial_retry_at,m.expires_at||0),true));
  if(a)accountDetails(a,m,name);
  if(m&&m.revision==null)linkMember(m);
  $("drawer").showModal();$("drawer").scrollTop=0;renderIps();
}
function accountDetails(a,m,name){
  const path=accountPath(a),manual=a.telegram_sub==null;
  const access=section("Public IPs");
  const usage=el("b");usage.id="usedIps";
  const activeList=el("div",null,"stack");activeList.id="activeIps";
  access.append(usage,activeList,el("small","Devices sharing a public IP use one slot. A slot frees when the last session ends."));
  if(manual||a.plan_id!=="trial"){
    const form=el("form");
    const limit=field(manual?"IP limit (0 for unlimited)":"Public IP limit",a.ip_limit,"number",manual?0:1);
    form.append(limit.wrap);
    access.append(submit(form,"Save IP limit",async()=>{
      const value=limit.input.valueAsNumber;
      if(pending(m)&&m.request_kind==="ips"&&value<=a.ip_limit)throw Error("Enter a higher limit or decline the request.");
      await update(path,"PATCH",{clientIpLimit:value},"IP limit updated.");
    }));
  }
  const plan=section(planName(a.plan_id||m?.plan_id));
  info(plan,"Status",status(a)[0]);info(plan,"Expiry (GMT+7)",expiry(a,true));
  info(plan,"Used + reserved",gb(a.used)+" / "+(a.quota_bytes?gb(a.quota_bytes):"Unlimited"));
  plan.append(btn("Config / QR",()=>showConfig(a)));
  if(manual)editManual(a);
  const tools=section("Access controls");
  tools.append(controls(...["Reset IPs","Disconnect all"].map((text,index)=>btn(text,async()=>{
    if(confirm("End current sessions for "+name+"? IP slots may take up to 30 seconds to release. Clients can reconnect.")){
      await update(path+(index?"/disconnect":"/reset-ips"),"POST",{},"Session renewals stopped.");
    }
  }))));
  tools.append(btn(a.blocked?"Resume account":"Suspend account",async()=>{
    if(!confirm((a.blocked?"Resume ":"Suspend ")+name+"?"))return;
    const text=a.blocked?"Account resumed.":"Account suspended.";
    if(manual)await update(path,"PATCH",{enabled:!!a.blocked},text);
    else await update("admin/members/"+a.telegram_sub+"/suspension","POST",{blocked:!a.blocked},text);
  }));
  if(manual)tools.append(btn("Delete account",async()=>{
    if(confirm("Permanently delete "+name+" and revoke the VPN link?"))await update(path,"DELETE",{},"Account removed.");
  },"danger"));
}
function editManual(a){
  const form=el("form"),name=field("Name",a.name),days=field("Days from first use",a.validity_days,"number",0,36500),
    quota=field("Data in GB",a.quota_bytes/1e9,"number",0,1000000,0.1);
  name.input.maxLength=64;
  form.append(name.wrap,days.wrap,quota.wrap,el("small","Use 0 for no expiry or unlimited data."));
  const restart=el("input");restart.type="checkbox";
  if(a.first_used){
    const label=el("label","Restart validity on next use","check");label.prepend(restart);form.append(label);
  }
  section("Manual settings").append(submit(form,"Save account",()=>update(accountPath(a),"PATCH",
    {name:name.input.value,validityDays:days.input.valueAsNumber,bandwidthLimitGb:quota.input.valueAsNumber,restartValidity:restart.checked},"Account saved.")));
}
function linkMember(m){
  const box=section("Link a manual account"),choices=el("select"),plan=el("select");
  choices.setAttribute("aria-label","Manual account");plan.setAttribute("aria-label","Plan to link");
  choices.add(new Option("Choose an account",""));
  const linked=new Set(members.filter(other=>other.telegram_sub!==m.telegram_sub).map(other=>other.vpn_uuid));
  for(const a of accounts)if(!a.telegram_sub&&!linked.has(a.uuid))choices.add(new Option(a.name+" · "+a.uuid.slice(0,8),a.uuid));
  for(const p of plans)plan.add(new Option(p.label,p.id));
  choices.value=m.vpn_uuid||"";plan.value=m.plan_id||"14d";
  box.append(choices,plan,btn("Link account",async()=>{
    if(!choices.value)throw Error("Select an account first.");
    if(confirm("Link the selected account to "+m.display_name+"?"))
      await update(memberPath(m)+"/link","POST",{uuid:choices.value,planId:plan.value},"Account linked.");
  }));
}
async function showConfig(a){
  const data=await api(accountPath(a)+"/config");
  if(!active||!$("drawer").open||selected?.a!==a)return;
  configId=a.uuid;
  $("configName").textContent=a.name;$("code").src=data.image;$("link").value=data.link;
  $("configError").textContent="";$("config").showModal();
}
$("closeConfig").onclick=()=>$("config").close();
$("config").onclose=()=>{configId="";$("link").value="";$("code").removeAttribute("src")};
$("close").onclick=()=>$("drawer").close();
$("drawer").onclose=()=>{selected=null;$("detail").replaceChildren()};
for(const id of ["copyUuid","copyConfig"])$(id).onclick=action(async()=>{
  await navigator.clipboard.writeText(id==="copyUuid"?configId:$("link").value);
  $("configError").textContent="Copied";
});
let savedOffer=null,previewKhmer=false;
function waitText(n,km){
  if(!n)return km?"អាចសាកល្បងម្ដងទៀតភ្លាមៗបន្ទាប់ពីផុតកំណត់។":"Start another trial as soon as the trial expires.";
  return km?"អាចសាកល្បងម្ដងទៀត "+n+" ថ្ងៃក្រោយផុតកំណត់។":"Start another trial "+n+(n===1?" day":" days")+" after expiry.";
}
function draft(){
  return {
    revision:savedOffer?.revision,days:$("trialDays").valueAsNumber,dataGb:$("trialGb").valueAsNumber,
    cooldownDays:$("trialWait").valueAsNumber,published:$("trialPublished").checked,
    headline:$("trialHeadline").value.trim(),headlineKm:$("trialHeadlineKm").value.trim()
  };
}
function previewTrial(){
  const t=draft(),km=previewKhmer;
  $("previewLang").textContent=km?"English":"ខ្មែរ";
  $("previewTitle").textContent=km?t.headlineKm||t.headline||"សាកល្បងឥតគិតថ្លៃ":t.headline||"Free trial";
  $("previewQuota").textContent=(t.dataGb||"—")+" GB · "+(t.days||"—")+(km?" ថ្ងៃ":t.days===1?" day":" days");
  $("previewTerms").textContent=km?"IP សាធារណៈមួយ · ចាប់ផ្ដើមភ្លាមៗ":"One public IP · Starts instantly";
  $("previewRetry").textContent=Number.isFinite(t.cooldownDays)?waitText(t.cooldownDays,km):"";
  $("trialHint").textContent=t.published?"Once published, eligible customers can start immediately and get their VPN link.":"When hidden, only you can grant new trials. Active trials keep their original terms.";
  $("saveTrial").textContent=t.published?"Save and publish":"Save as hidden";
}
function populateTrial(offer){
  savedOffer=offer;
  $("trialFields").disabled=false;
  $("trialState").textContent=offer.published?"Published":"Hidden";
  $("trialState").className="tag "+(offer.published?"green":"gold");
  $("trialDays").value=offer.days;$("trialGb").value=offer.bytes/1e9;
  $("trialWait").value=offer.cooldownDays;$("trialPublished").checked=offer.published;
  $("trialHeadline").value=offer.headline;$("trialHeadlineKm").value=offer.headlineKm;
  previewTrial();
}
async function loadTrial(){
  $("trialFeedback").textContent="";
  try{
    const data=await api("admin/trial-offer");
    if(active)populateTrial(data);
  }catch(e){$("trialFeedback").textContent=e.message;throw e}
}
$("trialMembers").onclick=()=>showView("members","eligible");
$("previewLang").onclick=()=>{previewKhmer=!previewKhmer;previewTrial()};
$("trialEditor").oninput=()=>{previewTrial();$("trialFeedback").textContent="Unsaved changes"};
$("reloadTrial").onclick=action(loadTrial);
$("trialEditor").onsubmit=action(async()=>{
  if(!savedOffer)return;
  const body=draft();
  $("trialFields").disabled=true;
  try{
    const saved=await api("admin/trial-offer","PUT",body);
    populateTrial(saved);
    $("trialFeedback").textContent=saved.published?"Trial published. Refresh the plans page to see it.":"Trial hidden. Existing trials stay active.";
    await load();
  }catch(e){$("trialFeedback").textContent=e.message;throw e}
  finally{$("trialFields").disabled=!active}
});
async function boot(){
  await api("admin/me");
  active=true;$("login").hidden=true;$("panel").hidden=false;
  const cfg=await api("admin/settings");
  $("vpnAddress").value=cfg.address;$("vpnSniHost").replaceChildren();
  for(const host of cfg.hosts)$("vpnSniHost").add(new Option(host,host));
  $("vpnSniHost").value=cfg.host;
  showView("accounts");await Promise.all([load(),loadTraffic()]);
}
$("adminForm").onsubmit=action(async()=>{
 await api("login/admin","POST",{username:$("username").value,password:$("password").value});
 $("password").value="";await boot();
});
$("logout").onclick=action(async()=>{await api("admin/logout","POST",{});location.reload()});
$("generateUuid").onclick=()=>$("uuid").value=crypto.randomUUID();
$("generateUuid").click();
$("testKhpayQr").onclick=action(async()=>{
  const line=$("khpayQrStatus");
  line.textContent="Testing QR API…";
  try{
    const result=await api("admin/khpay/qr-test","POST",{});
    line.textContent=result.dryRun===true
      ?"QR API reached. Dry run passed. Live ABA payments and webhooks still need verification."
      :"KHPAY did not confirm dry-run mode.";
  }catch(error){line.textContent="QR API check failed. "+error.message}
});
$("checkKhpay").onclick=action(async()=>{
  const line=$("khpayStatus");
  line.textContent="Checking KHPAY account status…";
  try{
    const data=await api("admin/khpay");
    const issues=[];
    if(!data.payway_link_set)issues.push("Add a PayWay link in KHPAY");
    if(!data.aba_available)issues.push("ABA unavailable");
    if(!data.webhookConfigured)issues.push("Missing webhook secret");
    if(!data.migrated)issues.push("Apply upgrade-khpay.sql");
    if(!data.live)issues.push("Checkout disabled");
    line.textContent=["Connected",data.plan,"Today "+(data.usage.today??"—"),"This month "+(data.usage.month??"—"),
      ...(issues.length?issues:["Live checkout enabled"]),"Webhook URL "+data.callback].filter(Boolean).join(" · ");
  }catch(error){line.textContent="Account check failed. "+error.message+" Test QR API separately.";}
});
$("vpnSettings").onsubmit=action(async()=>{
 await api("admin/settings","PUT",{address:$("vpnAddress").value.trim().toLowerCase(),host:$("vpnSniHost").value});
 notice("Settings saved for new links and QR codes.");
});
$("createForm").onsubmit=action(async()=>{
 const data={name:$("name").value.trim(),uuid:$("uuid").value.trim()||crypto.randomUUID()};
 for(const k of ["clientIpLimit","validityDays","bandwidthLimitGb"])data[k]=Number($(k).value);
 await api("admin/accounts","POST",data);
 $("createForm").reset();$("generateUuid").click();$("search").value="";await load();showView("accounts");notice("Account created.");
});
$("refresh").onclick=action(()=>view==="performance"?loadPerformance():view==="business"?loadReport():Promise.all([load(),loadTraffic()]));
// Full directory loads already include live IPs. Keep only one poll clock.
let ticks=0;
function pollDirectory(full){
  if(!active||loading||polling||document.hidden||$("directory").hidden)return;
  ticks=full?0:ticks+1;
  if(full)return load().catch(error);
  return refreshLive();
}
document.addEventListener("visibilitychange",()=>pollDirectory(true));
setInterval(()=>pollDirectory(ticks>=3),15000);
boot().catch(e=>{if(e.status!==401){if(!active)signOut();notice(e.message)}});
`;
