import {paymentWaitScript} from "./payment-wait";
export const sellerScript=String.raw`
"use strict";
const $=id=>document.getElementById(id), admin=document.body.dataset.admin==="1";
${paymentWaitScript}
const root="/api/portal/"+(admin?"admin/resellers":"reseller");
const now=()=>Date.now()/1000, usd=n=>"$"+(n/100).toFixed(2);
const stamp=t=>t?new Date(t*1000).toLocaleString():"No expiry";
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
let book,data,owner="",editing,recipient="",busy=false,peoplePage=0,page=0;
const endpoint=()=>root+(owner?"/"+owner:"");
function notice(msg){$("note").hidden=!msg;$("note").textContent=msg}
async function run(action){
 if(busy)return;
 busy=true;notice("");$("error").textContent="";
 try{await action()}catch(e){
   if(e.status===401){location.replace(admin?"/admin":"/portal");return}
   if($("rateDialog").open){
     $("rateError").textContent=e.message;
     $("rateError").scrollIntoView({block:"nearest"})
   }else if($("edit").open){
     $("error").textContent=e.message;
     $("error").scrollIntoView({block:"nearest"})
   }
   else if($("config").open){
     $("shareNotice").textContent=e.message;
     $("shareNotice").scrollIntoView({block:"nearest"})
   }
   else {notice(e.message);$("note").scrollIntoView({block:"nearest"})}
 }finally{busy=false}
}
async function api(url,method="GET",body,signal){
 const res=await fetch(url,{method,signal,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error"});
 if(res.status===401){location.replace(admin?"/admin":"/portal");throw Error("Please sign in.")}
 if(res.headers.get("cf-mitigated")==="challenge")throw Error("Cloudflare challenged this request. Open PN-CAM in your browser and check your payment history before retrying.");
 const x=await res.json().catch(()=>{throw Error("Unable to read the server response. Check recent orders before retrying.")});
 if(!res.ok){
   if(res.status===403){$("panel").hidden=$("directory").hidden=true;$("config").close();$("edit").close()}
   throw Error(x.error||"Unable to load dashboard.");
 }
 return x;
}
function btn(text,fn,cls){const b=node("button",text,cls);b.type="button";b.onclick=()=>run(fn);return b}
if(!admin){
 const panel=$("cardSettings"),field=$("brandName"),feedback=$("brandNote");
 let revision=0,saving=false,loadId=0;
 function waitBrand(wait){
   field.disabled=$("brandReset").disabled=$("brandSave").disabled=wait
 }
 function brandStatus(text,error=false){
   feedback.dataset.error=String(error);feedback.textContent=text
 }
 function preview(){
   const name=field.value.trim().replace(/ +/g," ");
   $("brandSample").textContent=name||"My VPN card";
   $("brandProfile").textContent=(name||"VPN")+" · Dara";
   field.setCustomValidity(Array.from(name.normalize("NFC")).length>48?"Use up to 48 characters.":"")
 }
 function applySettings(s){
   revision=s.revision;field.value=s.cardName;preview();waitBrand(!!s.unavailable);
   brandStatus(s.unavailable?"Ask your administrator to update customer cards.":"",!!s.unavailable)
 }
 panel.ontoggle=async()=>{
   if(!panel.open||saving)return;
   const id=++loadId;
   waitBrand(true);brandStatus("Loading card settings…");
   try{const s=await api(root+"/card-settings");if(id===loadId)applySettings(s)}
   catch(e){if(id===loadId)brandStatus(e.message,true)}
 };
 field.oninput=()=>{preview();brandStatus("")};
 $("brandReset").onclick=()=>{field.value="";preview();brandStatus("Save to remove the name from all shared cards.");field.focus()};
 $("brandForm").onsubmit=async e=>{
   e.preventDefault();if(saving||field.disabled)return;
   saving=true;waitBrand(true);brandStatus("Saving…");
   try{
     const s=await api(root+"/card-settings","PUT",{cardName:field.value,revision});
     applySettings(s);brandStatus("Saved. Existing card links still work. Customers can reimport to update the name in their VPN app.")
   }catch(e){waitBrand(false);brandStatus(e.message,true)}
   finally{saving=false}
 };
}
function pair(a,b){const e=node("div");e.append(node("strong",a),node("small",b));return e}
function tag(text,warn){const e=node("div");e.append(node("span",text,warn?"tag warn":"tag"));return e}
function row(id,a,b,c,...buttons){
 const d=node("div",undefined,"row"),actions=node("div",undefined,"bar");
 actions.append(...buttons);d.append(a,b,c,actions);$(id).append(d)
}
function paginate(list,index,id,change){
 const pager=$(id),max=Math.ceil(list.length/10);pager.replaceChildren();
 if(max>1){
  const a=btn("Previous",()=>change(index-1)),b=btn("Next",()=>change(index+1));
  a.disabled=!index;b.disabled=index>=max-1;
  pager.append(a,node("small","Page "+(index+1)+" of "+max),b)
 }
 return list.slice(index*10,index*10+10)
}
const pending=m=>m.enabled==null&&m.request_id&&!m.declined_at;
let filter=new URLSearchParams(location.search).get("view")==="requests"?"requests":"";
// Search only the rows already authorized for this view. Keep IDs as strings.
const normalized=value=>value.normalize("NFKC").toLowerCase().trim();
function matchesSearch(input){
 const words=normalized(input).split(/\s+/);
 return (name,id="")=>{
   const text=normalized(name);
   return words.every(word=>text.includes(word))||id.includes(words.join(""))
 }
}
function reportResults(id,count,total,page,label){
 const range=count>10?(10*page+1)+"–"+Math.min(10*page+10,count)+" of ":"";
 const matches=(count===1?"match":"matches")+" · "+total+" total";
 const noun=total===1?label.slice(0,-1):label;
 $(id).textContent=range+count+" "+(count===total?noun:matches)
}
for(const [button,panel] of [["peopleMore","directoryTools"],["customerMore","tools"]]){
 $(button).onclick=()=>$(button).setAttribute("aria-expanded",String($(panel).classList.toggle("open")))
}
function filterLabel(id,fields){
 const n=fields.filter(Boolean).length;
 $(id).textContent=n?"Filters ("+n+")":"Filters"
}
const directoryFields=["peopleStatus","peopleRate","peopleSlots","peopleSort"];
let lowOnly=false;
function selectList(value){
 filter=value;peoplePage=0;lowOnly=false;
 for(const id of directoryFields)$(id).value="";
 people()
}
$("resetPeople").onclick=()=>{$("peopleSearch").value="";selectList(filter);$("peopleSearch").focus()};
$("lowWallet").onclick=()=>{lowOnly=!lowOnly;peoplePage=0;people()};
for(const b of $("sellerFilters").children)b.onclick=()=>selectList(b.dataset.list);
async function decide(m,decision){
 const approve=decision==="approve";
 if(!confirm((approve?"Approve reseller access for ":"Decline the reseller request from ")+m.name+" (Telegram "+m.owner+")?"))return;
 try{await api(root,"PATCH",{owner:m.owner,requestId:m.request_id,decision})}
 catch(e){if(e.status===409)await refresh();throw e}
 await refresh();
 notice(m.name+(approve?" can now open the reseller dashboard.":"’s request was declined."))
}
let targetRate;
function previewRate(){
 const input=$("rateInput");
 $("sampleRate").textContent=input.checkValidity()?"10 paid IPs + 1 bonus · "+usd(Math.round(Number(input.value)*100)*10)+" per month":"Enter $0.01 to $1,000.00.";
}
function editRate(m){
 targetRate=m;
 $("priceTarget").textContent=m.name;$("priceOwner").textContent="Telegram "+m.owner;
 $("priceCurrent").textContent=(m.custom?"Custom rate":"Using default")+" · "+usd(m.cents)+"/IP";
 $("priceDefault").textContent="Default rate · "+usd(book.price.cents)+" per IP per month";
 $("rateInput").value=(m.cents/100).toFixed(2);
 $("resetRate").hidden=!m.custom;$("rateError").textContent="";
 previewRate();openDialog($("rateDialog"));
 $("rateInput").scrollIntoView({block:"nearest"})
}
async function saveRate(cents){
 const m=targetRate;
 if(cents===null&&!confirm("Use the default price of "+usd(book.price.cents)+" per IP for "+m.name+"? Future default price changes will also apply."))return;
 const body={cents,revision:m.price_revision,defaultRevision:book.price.revision};
 await api(root+"/"+m.owner+"/price","PUT",body);
 $("rateDialog").close();
 if(owner)book=await api(root);
 await refresh();
 notice(m.name+" · "+(cents===null?"Default":"Custom")+" price saved at "+usd(cents??book.price.cents)+" per IP per month.")
}
$("rateInput").oninput=previewRate;
$("closeRate").onclick=()=>$("rateDialog").close();
$("rateForm").onsubmit=e=>{e.preventDefault();run(()=>saveRate(Math.round(Number($("rateInput").value)*100)))};
$("resetRate").onclick=()=>run(()=>saveRate(null));
$("editRate").onclick=()=>editRate({name:recipient,owner,custom:data.price.custom,cents:data.price.cents,price_revision:data.price.revision});
function memberState(m){
 return m.enabled?"active":m.enabled!=null?"suspended":pending(m)?"pending":m.declined_at?"declined":"member"
}
function capacity(m){
 return m.allocated>m.purchased?"short":!m.purchased?"empty":m.allocated===m.purchased?"full":"open"
}
function people(){
 const matches=matchesSearch($("peopleSearch").value);
 const requests=book.members.filter(pending).sort((a,b)=>a.requested_at-b.requested_at);
 const sellers=book.members.filter(m=>m.enabled!=null);
 if(!filter)filter=requests.length?"requests":sellers.length?"sellers":"all";
 if(book.applications===false&&filter==="requests")filter="all";
 $("requestCount").textContent=requests.length;
 for(const b of $("sellerFilters").children){
   b.hidden=b.dataset.list==="requests"&&book.applications===false;
   b.setAttribute("aria-pressed",String(b.dataset.list===filter))
 }
 const pool=filter==="requests"?requests:filter==="sellers"?sellers:book.members;
 const sellerView=filter==="sellers";
 $("peopleMore").hidden=$("directoryTools").hidden=filter==="requests";
 $("lowWallet").hidden=$("priceFilter").hidden=$("slotFilter").hidden=!sellerView;
 $("memberStatus").disabled=$("memberStatus").hidden=sellerView;
 $("sellerSort").disabled=$("sellerSort").hidden=!sellerView;
 $("lowCount").textContent=sellers.filter(m=>m.shortfall_cents>0).length;
 $("lowWallet").setAttribute("aria-pressed",String(lowOnly));
 const status=$("peopleStatus").value,rate=$("peopleRate").value,slots=$("peopleSlots").value,sort=$("peopleSort").value;
 filterLabel("peopleMore",[status,rate,slots,sort]);
 const restricted=!!($("peopleSearch").value.trim()||status||rate||slots||lowOnly);
 const list=pool.filter(m=>matches(m.name,m.owner)&&(!status||memberState(m)===status)&&
   (!sellerView||((!lowOnly||m.shortfall_cents>0)&&(!rate||(m.custom?"custom":"default")===rate)&&(!slots||capacity(m)===slots))));
 if(sort==="name")list.sort((a,b)=>a.name.localeCompare(b.name));
 if(sort==="allocated")list.sort((a,b)=>b.allocated-a.allocated);
 if(sort==="available")list.sort((a,b)=>Math.max(0,b.purchased-b.allocated)-Math.max(0,a.purchased-a.allocated));
 if(sort==="gap")list.sort((a,b)=>(b.shortfall_cents||0)-(a.shortfall_cents||0));
 if(sort==="price")list.sort((a,b)=>a.cents-b.cents);
 peoplePage=Math.min(peoplePage,Math.max(0,Math.ceil(list.length/10)-1));
 reportResults("peopleResults",list.length,pool.length,peoplePage,filter==="all"?"members":filter==="requests"?"requests":"resellers");
 $("resetPeople").hidden=!restricted&&!sort;
 $("people").replaceChildren();
 for(const m of paginate(list,peoplePage,"peoplePager",i=>{peoplePage=i;people()})){
   const person=pair(m.name,"Telegram "+m.owner);
   if(pending(m)){
     row("people",person,tag("Pending",true),pair(stamp(m.requested_at),"Requested"),
       btn("Approve",()=>decide(m,"approve"),"primary"),btn("Decline",()=>decide(m,"decline"),"danger"));
     continue
   }
   const enrolled=m.enabled!=null;
   const actions=[btn(m.enabled?"Suspend":enrolled?"Restore":"Enable",async()=>{
     if(!confirm((m.enabled?"Suspend the reseller and all their customer VPNs for ":"Enable reseller access for ")+m.name+"?"))return;
     await api(root,"POST",{owner:m.owner,enabled:!m.enabled});await refresh()
   },m.enabled?"danger":"")];
   if(enrolled)actions.unshift(btn("Price",()=>editRate(m)));
   if(enrolled)actions.unshift(btn("Manage",async()=>{
     selectedTask="";
     owner=m.owner;recipient=m.name;page=0;$("customerIPs").value=$("customerSort").value=$("customerFilter").value=$("search").value="";
     try{await refresh()}catch(e){owner="";throw e}
   },"primary"));
   if(enrolled)person.append(node("small",usd(m.cents)+"/IP · "+(m.custom?"Custom":"Default"),m.custom?"personal":""));
   const allocation=pair(enrolled?m.allocated+" / "+m.purchased:"—","Allocated IPs");
   if(m.shortfall_cents>0)allocation.append(node("small","Wallet short "+usd(m.shortfall_cents)+" next month","balanceWarn"));
   row("people",person,tag(m.enabled?"Active":enrolled?"Suspended":m.declined_at?"Declined":"Member",!m.enabled),allocation,...actions)
 }
 if(!list.length)$("people").append(node("p",restricted?"No matches. Try another search or clear the filters.":filter==="requests"?"No pending reseller requests.":filter==="sellers"?"No resellers yet. Enable someone from All members.":"No Telegram members yet.","empty"))
}
const slots=n=>n+Math.floor(n/10);
const slotCount=n=>n+(n===1?" slot":" slots");
const ipCount=n=>n+(n===1?" paid IP":" paid IPs");
const purchaseLabel=n=>n<10?slotCount(n):n+" + "+Math.floor(n/10)+" bonus = "+slotCount(slots(n));
const localDay=t=>new Date(t*1000).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Phnom_Penh"});
let suggested=false;
let selectedTask="";
const tasks=Array.from(document.querySelectorAll("[data-tab]"));
function showTask(name,scroll=false){
 const target=tasks.find(t=>t.dataset.tab===name&&!t.hidden)||tasks[0];
 selectedTask=target.dataset.tab;
 if(selectedTask==="customers")void syncPresence();
 for(const tab of tasks){
   const active=tab===target;
   tab.setAttribute("aria-pressed",String(active));
   $("view-"+tab.dataset.tab).hidden=!active
 }
 if(scroll){
   if(!admin)history.replaceState(null,"","#"+selectedTask);
   if($("taskNav").getBoundingClientRect().top>innerHeight*.42||$("taskNav").getBoundingClientRect().top<0)
     $("taskNav").scrollIntoView({block:"start"})
 }
}
for(const tab of tasks)tab.onclick=()=>showTask(tab.dataset.tab,true);
$("quickUsage").onclick=()=>showTask("usage",true);
$("pendingAction").onclick=()=>{showTask("wallet",true);$("history").scrollIntoView({block:"start"})};
// The first outstanding invoice may already be overdue. For next month's
// warning use the Cambodia month boundary from D1, never the device date.
function nextInvoice(){
 const b=data.billing;
 return b?.invoices.find(v=>v.due_at===b.following&&v.quantity>v.paid)
}
function balanceFor(v){
 const amount=(v.quantity-v.paid)*data.price.cents;
 return {amount,missing:Math.max(0,amount-data.billing.credit_cents)}
}
let depositBill;
function depositFor(v,prefill){
 const input=$("fundQty"),b=data.billing;
 if(!b)return;
 depositBill=v;
 const {amount,missing}=v?balanceFor(v):{amount:0,missing:0};
 const manual=v&&(v.paid>0||b.observed>=v.due_at+172800||b.max_cents==null);
 const guidance=manual?"Choose Renew to pay this bill.":b.max_cents<data.price.cents?
   "Approve the new price to resume auto-renew.":"Auto-renew needs the full balance.";
 $("walletHint").textContent=v?(missing?"Add "+usd(missing)+" to cover ":"Your wallet covers ")+
   usd(amount)+" due "+localDay(v.due_at)+". "+guidance:"Unused funds carry over each month.";
 const chunk=Math.min(100000,missing);
 if(prefill||(!input.matches(":focus")&&!input.dataset.edited)){
   input.value=chunk?(chunk/100).toFixed(2):Math.min(1000,data.price.cents/10).toFixed(2);
   delete input.dataset.edited
 }
 $("shortfall").hidden=!missing;
 $("shortfall").textContent=chunk<missing?"Add up to $1,000 per payment":"Fill the difference · "+usd(missing);
 $("shortfall").onclick=()=>{input.value=(chunk/100).toFixed(2);fundQuote();input.focus()};
 fundQuote()
}
function showCoverage(bill){
 const b=data.billing,next=nextInvoice();
 const v=next||(bill&&bill.due_at<=b.observed?bill:null);
 const bar=$("walletCoverage"),pay=$("coverNow");
 bar.hidden=!v||!data.enabled;
 if(bar.hidden)return;
 const {amount,missing}=balanceFor(v);
 const credit=b.credit_cents,when=localDay(v.due_at);
 const title=missing?"Wallet short by "+usd(missing):"Wallet covers "+usd(amount);
 const status=v.paid||b.max_cents==null||b.observed>=v.due_at+172800?"Manual renewal":
   b.max_cents<data.price.cents?"Price approval required":missing?"Auto-renew will wait":"Auto-renew ready";
 bar.classList.toggle("low",missing>0);
 $("coverageTitle").textContent=title+" · "+when;
 $("coverageDetail").textContent=usd(credit)+" in wallet · "+usd(amount)+" due · "+status;
 const meter=$("coverageMeter");
 meter.max=amount;meter.value=Math.min(credit,amount);
 meter.setAttribute("aria-valuetext",usd(meter.value)+" of "+usd(amount));
 pay.hidden=admin||!missing||!data.checkout||!$("pendingPayment").hidden;
 pay.textContent="Top up "+usd(Math.min(missing,100000));
 pay.onclick=()=>{depositFor(v,true);showTask("wallet",true)}
}
function overview(){
 const b=data.billing,rate=data.price.cents;
 const bill=b?.invoices.find(v=>v.quantity>v.paid);
 const due=bill?.due_at,open=bill&&due<=b.observed+259200;
 const locked=bill&&b.observed>=due+172800,grace=bill&&b.observed>=due&&!locked;
 const {amount,missing:shortfall}=bill?balanceFor(bill):{amount:0,missing:0};
 const auto=bill&&b.max_cents>=rate&&!bill.paid&&!locked;
 $("walletTotal").textContent=b?usd(b.credit_cents):"—";
 $("quickWallet").textContent=admin?"Wallet details":"Top up wallet";
 $("monthTotal").textContent=data.usage?volume(data.usage.bytes):"—";
 $("rateBadge").textContent=(data.price.custom?"Custom":"Default")+" · "+usd(rate)+"/IP per month";
 $("renewFunds").textContent=usd(b?.credit_cents??0)+" in wallet";
 $("billRate").textContent=usd(rate)+" per IP per month";
 $("renewStrip").classList.toggle("attention",!!(locked||grace||open&&(!auto||shortfall)));
 $("toWallet").hidden=admin;
 $("toWallet").textContent=shortfall&&shortfall<=100000?"Top up "+usd(shortfall):"Top up wallet";
 $("toWallet").onclick=()=>{depositFor(bill,true);showTask("wallet",true)};
 $("pendingPayment").hidden=admin||!data.orders.some(o=>!o.paid_at&&!o.closed&&o.transaction_id&&o.expires_at>now());
 const label=locked?"Unpaid IPs locked":grace?"Payment due":"Next renewal";
 $("nextBill").textContent=bill?label+" · "+usd(amount):data.purchased?"No payment due":"No active IPs";
 const hint=bill?(locked?"Restore your slots":grace?"Pay before "+localDay(due+172800):localDay(due))+" · "+ipCount(bill.quantity-bill.paid):"";
 const status=locked||bill?.paid?"Manual renewal":auto?"Auto-renew on":b?.max_cents!=null&&b.max_cents<rate?"Approve price change":"Auto-renew off";
 const later=(b?.coverage||[]).filter(g=>g.ends_at>due).reduce((sum,g)=>sum+g.slots,0);
 $("billHint").textContent=bill?hint+" · "+status+(later?" · "+slotCount(later)+" already funded beyond this date":""):data.purchased?"No outstanding monthly bill.":admin?"The reseller can buy IPs to get started.":"Buy IPs before adding your first customer.";
 $("billAction").textContent=!bill&&!admin?"Buy IPs":admin?"View billing":locked?"Restore IPs":open?"Renew IPs":"Review bill";
 $("billAction").onclick=()=>showTask(!bill&&!admin?"buy":"renew",true);
 const target=nextInvoice()||bill;
 showCoverage(bill);
 depositFor(target,false);
 $("quickWallet").onclick=()=>{depositFor(target,true);showTask("wallet",true)};
 for(const t of tasks)t.hidden=(admin&&t.dataset.tab==="buy")||(!b&&["buy","wallet","renew"].includes(t.dataset.tab));
 $("taskNav").classList.toggle("adminTasks",admin);
 $("quickWallet").hidden=$("billAction").hidden=!b;
 const first=admin?"customers":open?"renew":!data.purchased&&!bill?"buy":"customers";
 showTask(selectedTask||(!admin&&location.hash.slice(1))||first)
}
function viewCustomers(filter="",sort=""){
 $("customerFilter").value=filter;$("customerSort").value=sort;$("customerIPs").value=$("search").value="";
 selection.clear();page=0;customers();showTask("customers",true)
}
function volume(bytes){
 if(!bytes)return "0 GB";
 if(bytes<1000)return bytes+" B";
 if(bytes<1e6)return (bytes/1e3).toFixed(1)+" KB";
 if(bytes<1e9)return (bytes/1e6).toFixed(1)+" MB";
 return (bytes/1e9).toFixed(2)+" GB"
}
function traffic(){
 const u=data.usage;
 $("trafficDetail").hidden=$("trafficPeriod").hidden=!u?.today;
 if(!u?.today)return;
 const count=Number($("trafficPeriod").value)||Number(u.today.slice(-2));
 const totals=new Map(u.days.map(d=>[d.day,d.bytes]));
 const last=Date.parse(u.today+"T00:00:00Z");
 const points=Array.from({length:count},(_,i)=>{
   const day=new Date(last-(count-1-i)*86400000).toISOString().slice(0,10);
   return {day,bytes:totals.get(day)||0}
 });
 const peak=Math.max(...points.map(p=>p.bytes)),total=points.reduce((n,p)=>n+p.bytes,0);
 $("trafficSummary").replaceChildren(pair(volume(total),"Period total"),pair(volume(points.at(-1).bytes),"Today"),pair(volume(peak),"Peak day"));
 const chart=$("trafficChart"),rows=$("dailyRows");chart.replaceChildren();rows.replaceChildren();
 const item=(name,attrs)=>{
   const el=document.createElementNS(chart.namespaceURI,name);
   for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));
   return el
 };
 const width=600/count;
 points.forEach(({day,bytes},i)=>{
   const h=peak&&bytes?Math.max(3,bytes*118/peak):0;
   const x=i*width+width*.13,w=width*.74;
   chart.append(item("rect",{x,y:0,width:w,height:120,rx:4,fill:"#eef6f6"}));
   if(h)chart.append(item("rect",{x,y:120-h,width:w,height:h,rx:Math.min(4,h/2),fill:i===count-1?"#ff9000":"#087c74"}));
   const line=node("div",undefined,"line");line.append(node("span",day),node("strong",volume(bytes)));rows.prepend(line)
 });
 $("trafficStart").textContent=points[0].day;$("trafficEnd").textContent="Today · "+u.today
}
function insights(){
 const all=data.customers,stats=$("usageStats");stats.replaceChildren();
 const online=all.filter(c=>c.live>0),live=online.reduce((n,c)=>n+c.live,0);
 const soon=all.filter(c=>!c.blocked&&c.expires_at>now()&&c.expires_at<=now()+604800);
 const reduced=all.filter(c=>(!c.expires_at||c.expires_at>now())&&c.funded<c.ip_limit);
 for(const [count,label,filter] of [[online.length,"Online · "+live+" IPs in use","online"],[soon.length,"Expire in 7 days","soon"],[reduced.length,"Billing restrictions","billing"]]){
   const action=btn(undefined,()=>viewCustomers(filter));action.append(node("strong",count),node("span",label));stats.append(action)
 }
 const top=$("topRows");top.replaceChildren();
 for(const c of [...all].sort((a,b)=>b.used-a.used).slice(0,5)){
   const row=node("div",undefined,"line");
   row.append(pair(c.name,c.live+" / "+(c.funded??c.ip_limit)+" IPs in use"),
      node("strong",volume(c.used)+" / "+(c.quota_bytes?volume(c.quota_bytes):"Unlimited")),btn("View",()=>{
       viewCustomers("","usage");$("search").value=c.name;customers()
      }));
   top.append(row)
 }
 if(!all.length)top.append(node("p","No customers yet.","empty"));
 traffic()
}
$("trafficPeriod").onchange=traffic;
$("seeAllUsers").onclick=()=>viewCustomers("","usage");
function quote(){
 const n=Number($("quantity").value),rate=data.price.cents,valid=$("quantity").checkValidity();
 $("quote").textContent=valid?purchaseLabel(n)+" · "+usd(n*rate):"Choose 1 to 10,000 IPs";
 $("afterBuy").textContent=valid?"Capacity after purchase · "+data.purchased+" → "+slotCount(data.purchased+slots(n))+
   " · "+Math.max(0,data.purchased+slots(n)-data.allocated)+" available":"";
 $("walletBuy").disabled=admin||!valid||!data.billing||n*rate>data.billing.credit_cents;
 const next=nextInvoice(),purchase=n*rate;
 const newBill=(next?balanceFor(next).amount:0)+purchase;
 const gap=data.billing?newBill+purchase-data.billing.credit_cents:0;
 $("purchaseImpact").textContent=!$("walletBuy").disabled&&gap>0?
   "Buying with the wallet leaves "+usd(data.billing.credit_cents-purchase)+". You’ll need "+usd(gap)+" more for the "+usd(newBill)+" renewal on "+localDay(data.billing.following)+".":"";
 $("walletBuy").classList.toggle("primary",!$("walletBuy").disabled);
 $("pay").classList.toggle("primary",$("walletBuy").disabled);
 $("walletBuy").textContent="Buy with wallet · "+usd(data.billing?.credit_cents??0)+" available";
 $("buyUntil").textContent=data.billing?"Full price now. New IPs renew on "+localDay(data.billing.following)+" even if bought mid-month.":""
}
async function resumeQR(id){
 const r=await paymentPost("/reseller/orders/"+encodeURIComponent(id)+"/resume",{},"resume");
 hostedCheckout(r);
}
async function openQR(body){
 const r=await paymentPost("/reseller/orders",{...body,revision:data.price.revision});
 if(!r.qrImage){hostedCheckout(r);return}
 const dialog=$("checkout"),verify=$("verifyQR"),image=$("paymentQR");
 const end=Date.now()+r.expires_in*1000;
 $("qrStatus").textContent="Waiting for payment";
 $("qrAmount").textContent=usd(r.amountCents);
 $("hostedQR").disabled=false;
 $("hostedQR").onclick=()=>run(async()=>{
   if(checking)return;
   try{await resumeQR(r.id)}catch(error){$("qrStatus").textContent=error.message}
 });
 $("dismissQR").onclick=()=>dialog.close();
 image.hidden=false;image.src=r.qrImage;
 const tick=()=>{
   const left=Math.max(0,Math.ceil((end-Date.now())/1000));
   $("qrTime").textContent=left?"Expires in "+left+"s":"QR expired. Check payment before placing another order.";
   if(!left){image.hidden=true;$("hostedQR").disabled=true;clearInterval(timer)}
 };
 const timer=setInterval(tick,1000);tick();
 let checking=false,paid;
 verify.disabled=false;
 async function verifyOrder(){
   if(busy||checking||!dialog.open)return;
   checking=true;verify.disabled=$("hostedQR").disabled=true;
   $("qrStatus").textContent="Checking payment…";
   try{
     const result=await api(root+"/orders/"+r.id+"/check","POST",{transaction_id:r.transaction_id});
     if(!dialog.open||verify.onclick!==verifyOrder)return;
     if(result.state==="paid"){
       paid=result;dialog.close()
     }else $("qrStatus").textContent="Payment "+result.state+". If charged, do not pay again."
   }catch(e){if(dialog.open&&verify.onclick===verifyOrder)$("qrStatus").textContent=e.message}
   finally{checking=false;if(verify.onclick===verifyOrder){verify.disabled=false;$("hostedQR").disabled=Date.now()>=end}}
 }
 verify.onclick=verifyOrder;
 // Returning from the banking app can trigger a status check, never a new
 // purchase. Do not poll KHPAY while the user is away.
 let lastReturn=0;
 function onReturn(){
   if(document.visibilityState!=="visible"||Date.now()-lastReturn<5000)return;
   lastReturn=Date.now();
   void verifyOrder()
 }
 document.addEventListener("visibilitychange",onReturn);
 dialog.onclose=()=>{
   document.removeEventListener("visibilitychange",onReturn);
   clearInterval(timer);image.removeAttribute("src");verify.onclick=$("hostedQR").onclick=null;
   run(async()=>{await refresh();if(paid)showPayment(paid)})
 };
 openDialog(dialog)
}
function fundQuote(){
 const input=$("fundQty"),amount=Math.round(Number(input.value)*100);
 $("fundPay").textContent=input.checkValidity()?"Add "+usd(amount)+" with QR":"Add money";
 $("fundPay").disabled=!data.checkout||!input.checkValidity();
 const preview=$("fundForecast");
 preview.textContent="";
 if(!input.checkValidity()||!data.billing||!depositBill)return;
 const balance=data.billing.credit_cents+amount,left=balance-balanceFor(depositBill).amount;
 preview.classList.toggle("low",left<0);
 preview.textContent="After top-up · "+usd(balance)+" in wallet · "+(left<0?usd(-left)+" still needed":left===0?"Full renewal covered":usd(left)+" left after renewal")
}
$("fundQty").oninput=()=>{$("fundQty").dataset.edited="1";fundQuote()};
$("fundForm").onsubmit=e=>{e.preventDefault();run(()=>openQR({kind:"credit",amountCents:Math.round(Number($("fundQty").value)*100)}))};
async function walletAction(action,body,question){
 if(!confirm(question))return;
 await api(root+"/billing","POST",{...body,action,revision:data.price.revision,requestId:crypto.randomUUID()});
 await refresh();
 notice(({buy:"IPs added from your wallet.",renew:"Renewal paid from your wallet.",enable:"Full auto-renewal enabled.",disable:"Auto-renewal stopped."})[action])
}
$("walletBuy").onclick=()=>run(()=>{
 const quantity=Number($("quantity").value),until=data.billing.following;
 return walletAction("buy",{quantity,until},"Spend "+usd(quantity*data.price.cents)+" from your wallet to add "+slotCount(slots(quantity))+" now? They renew on "+localDay(until)+".")
});
function invoiceCard(v){
 const box=node("article",undefined,"term"),head=node("div",undefined,"line");
 const {observed,credit_cents}=data.billing,rate=data.price.cents,n=v.quantity-v.paid;
 const due=v.due_at,deadline=due+172800,locked=observed>=deadline,grace=observed>=due&&!locked;
 head.append(pair(usd(n*rate)+" · "+(locked?"Outstanding":grace?"Due now":"Due "+localDay(due)),
   ipCount(n)+" × "+usd(rate)+(v.quantity>=10?" · "+Math.floor(v.quantity/10)+" bonus on full renewal":"")),
   tag(locked?"Unpaid slots locked":grace?"Grace period":"Upcoming",locked||grace));
 box.append(head);
 if(v.paid)box.append(node("small",slotCount(slots(v.paid))+" renewed out of "+slots(v.quantity)+". The remaining IPs can be renewed separately."));
 if(due>observed+259200)box.append(node("small","Payment opens "+localDay(due-259200)+"."));
 if(!admin&&due<=observed+259200){
   const actions=node("div",undefined,"billingActions"),label=node("label","Paid IPs to renew"),input=node("input");
   input.type="number";input.min=1;input.max=Math.min(n,10000);input.required=true;input.value=input.max;
   const selected=()=>({quantity:Number(input.value),due,paid:v.paid});
   const question=()=>{const q=selected().quantity;
     return "Renew "+ipCount(q)+" for "+usd(rate*q)+"?"+(q<n?" Only "+slotCount(slots(v.paid+q))+" will be funded. The unpaid portion "+(locked?"stays locked.":"locks on "+localDay(deadline)+".")+" No automatic payment will follow for this bill.":"")};
   const fromWallet=btn("Renew with wallet",()=>walletAction("renew",selected(),question()));
   const qr=btn("Renew with QR",()=>{
     if(!confirm(question()))return;
     return openQR({kind:"renew",...selected()})
   },"primary");
   const info=node("small");info.setAttribute("aria-live","polite");
   input.oninput=()=>{
     const quantity=Number(input.value),valid=input.checkValidity(),total=quantity*rate;
     info.textContent=valid?slotCount(slots(v.paid+quantity)-slots(v.paid))+" for "+usd(total)+(locked?" · Restored on payment":" · Unpaid slots lock "+localDay(deadline)):"Enter 1 to "+input.max+" IPs.";
     fromWallet.disabled=!valid||total>credit_cents;qr.disabled=!valid||!data.checkout;
     fromWallet.classList.toggle("primary",!fromWallet.disabled);qr.classList.toggle("primary",fromWallet.disabled)
   };
   input.oninput();label.append(input);actions.append(label,qr,fromWallet);box.append(actions,info);
   const affordable=Math.floor(credit_cents/rate);
   if(affordable>0&&affordable<Number(input.max))box.append(btn("Use wallet balance for "+ipCount(affordable),()=>{
      input.value=affordable;input.oninput();input.focus()
   }))
 }
 return box
}
function billing(){
 const b=data.billing;$("billing").hidden=!b;
 if(!b){if(b===null)notice("Install the reseller billing migrations to enable billing.");return}
 const {invoices,credit_cents,lifetime,charges,observed,max_cents}=b,rate=data.price.cents;
 const auto=max_cents!=null,changed=auto&&max_cents<rate;
 const current=invoices.find(v=>v.due_at<=observed&&v.quantity>v.paid);
 const outstanding=invoices.filter(v=>v.quantity>v.paid),warnings=[];
 const short=Math.max(0,data.allocated-data.purchased);
 if(short)warnings.push(short+" assigned IPs locked. Renew or buy slots to restore access.");
 if(current&&observed<current.due_at+172800)
   warnings.push("Your grace period ends "+localDay(current.due_at+172800)+" at 00:00 in Cambodia. "+slotCount(b.monthly-b.confirmed)+" will lock unless renewed.");
 if(changed)warnings.push("Approve the new price to restart auto-renewal.");
 const nextDebit=current&&observed<current.due_at+172800?current:nextInvoice();
 if(nextDebit&&balanceFor(nextDebit).missing)
   warnings.push("Add "+usd(balanceFor(nextDebit).missing)+" for full renewal on "+localDay(nextDebit.due_at)+". "+(auto&&!changed&&!nextDebit.paid?"A low wallet balance is never charged automatically.":"You can renew manually."));
 $("billNotice").hidden=!warnings.length;$("billNotice").textContent=warnings.join(" ");
 $("creditInfo").textContent=usd(credit_cents)+" in wallet";
 $("billPolicy").textContent="Payment opens 3 days before the 1st. Unpaid IPs lock at 00:00 on the 3rd in Cambodia. Partial renewals keep the oldest assignments funded first.";
 $("alertHint").hidden=$("funding").hidden=admin;
 const terms=$("terms");terms.replaceChildren();
 const summary=$("paidThrough");summary.replaceChildren();
 for(const g of b.coverage||[]){
   summary.append(node("p",slotCount(g.slots)+" funded until "+localDay(g.ends_at)+" · "+ipCount(g.quantity)+
     (g.slots>g.quantity?" + "+(g.slots-g.quantity)+" bonus":"")));
 }
 if(lifetime)summary.append(node("p",slotCount(lifetime)+" with lifetime access · no renewal"));
 if(b.monthly>b.confirmed)summary.append(node("p",slotCount(b.monthly-b.confirmed)+" temporarily available in grace"));
 summary.hidden=!summary.childElementCount;
 for(const invoice of outstanding)terms.append(invoiceCard(invoice));
 if(!outstanding.length)terms.append(node("p",b.monthly?"No outstanding monthly bill.":"No monthly IPs to renew."));
 const controls=$("autoControls");controls.replaceChildren();
 controls.append(node("small",changed?"Auto-renew paused · price changed":auto?"Auto-renew on · full balance only, up to "+usd(max_cents)+" per IP":"Auto-renew off · you can pay from your wallet or by QR."));
 if(!admin){
   if(!auto||changed)controls.append(btn(changed?"Approve new price":"Enable auto-renew",()=>walletAction("enable",{},
     "Authorize full wallet payment on the 1st for all monthly IPs, including future purchases, at up to "+usd(rate)+" per IP? If funds are low, we retry through the 2nd. Partial payments are manual only.")));
   if(auto)controls.append(btn("Stop auto-renew",()=>walletAction("disable",{},"Stop automatic renewal for all IPs?")))
 }
 $("charges").replaceChildren();$("debits").hidden=!charges.length;
 for(const c of charges){
  const line=node("div",undefined,"line");
  line.append(pair((c.method==="buy"?"Purchase":c.method==="auto"?"Auto-renew":"Renewal")+" · "+ipCount(c.quantity),stamp(c.charged_at)),
    pair(usd(c.quantity*c.unit_cents),"Until "+localDay(c.ends_at)));$("charges").append(line)
 }
}
// Only poll the visible customer list. Never reload orders, selection or
// billing while a reseller is editing or reviewing a payment.
let presenceAt=0,presenceBusy=false,stale=false;
const filters=Array.from(document.querySelectorAll("[data-connection]"));
function presenceSummary(){
 const total=data.customers.length,online=data.customers.filter(c=>c.live>0).length;
 $("allTotal").textContent=total;$("onlineTotal").textContent=online;$("offlineTotal").textContent=total-online;
 const filter=$("customerFilter").value;
 for(const button of filters)button.setAttribute("aria-pressed",String(filter===button.dataset.connection));
 const time=new Date(presenceAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"});
 $("presenceTime").textContent=(stale?"Last known · ":"Updated ")+time;
 $("presenceTime").dataset.stale=String(stale);
 $("presenceHelp").textContent=stale?"Status may be out of date. Refresh to try again.":
   "Online means a VPN connection is open. Status refreshes every 30 seconds."
}
function connection(el,c){
 el.dataset.state=c.live?"online":"offline";
 el.textContent=c.live?"Online":"Offline"
}
const ipUsage=c=>c.live+" / "+(c.funded??c.ip_limit)+" IPs in use";
const expiryDisplay=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
async function syncPresence(manual=false){
 if(presenceBusy||!data||busy||document.hidden||selectedTask!=="customers"||$("panel").hidden||
   document.querySelector("dialog[open]")||(!manual&&(!data.customers.length||Date.now()-presenceAt<29000)))return;
 const current=data,path=endpoint(),button=$("presenceRefresh");
 presenceBusy=button.disabled=true;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
 try{
  const update=await api(path+"/presence","GET",undefined,controller.signal);
  if(data!==current||path!==endpoint()||$("panel").hidden)return;
  const counts=new Map(update.customers.map(c=>[c.handle,c.live]));
  if(counts.size!==current.customers.length||current.customers.some(c=>!Number.isSafeInteger(counts.get(c.handle))||counts.get(c.handle)<0)){
    stale=true;presenceSummary();$("presenceHelp").textContent="Customer list changed. Refresh the dashboard to reload customers.";return
  }
  const changed=current.customers.some(c=>c.live!==counts.get(c.handle));
  for(const c of current.customers)c.live=counts.get(c.handle);
  stale=false;presenceAt=Date.now();presenceSummary();
  if(!changed)return;
  // Keep keyboard focus and checkboxes in place unless the visible list changes.
  if(["online","offline"].includes($("customerFilter").value)||$("customerSort").value==="live")customers();
  else for(const c of current.customers){
    const fields=visibleStatus.get(c.handle);
    if(fields){connection(fields.badge,c);fields.count.textContent=ipUsage(c)}
  }
  insights()
 }catch{
  if(data===current&&path===endpoint()){stale=true;presenceSummary()}
 }finally{clearTimeout(timeout);presenceBusy=button.disabled=false;schedulePresence()}
}
const visibleStatus=new Map();
for(const button of filters)button.onclick=()=>{
 $("customerFilter").value=button.dataset.connection;page=0;selection.clear();customers()
};
$("presenceRefresh").onclick=()=>syncPresence(true);
// Reset the countdown after each snapshot so one slow response cannot
// turn every subsequent refresh into a skipped interval.
let presenceTimer;
function schedulePresence(){
 clearTimeout(presenceTimer);
 presenceTimer=setTimeout(()=>{schedulePresence();void syncPresence()},30000)
}
document.addEventListener("visibilitychange",()=>syncPresence());
const selection=new Map();
const renewable=c=>!!data.enabled&&!c.blocked&&!!c.expires_at;
function bulkState(){
 $("bulkForm").hidden=!selection.size;
 $("renewSelected").textContent="Extend access ("+selection.size+")"
}
function customers(){
 visibleStatus.clear();presenceSummary();
 const matches=matchesSearch($("search").value),filter=$("customerFilter").value,ips=$("customerIPs").value;
 const restricted=!!($("search").value.trim()||filter||ips),at=now();
 const list=data.customers.filter(c=>{
  if(!matches(c.name))return false;
  if(ips&&(c.ip_limit===1?"one":c.ip_limit<=3?"few":"many")!==ips)return false;
  const expired=!!c.expires_at&&c.expires_at<=at,quota=!!c.quota_bytes&&c.used>=c.quota_bytes;
  const active=data.enabled&&!c.blocked&&!expired&&!quota&&c.funded!==0;
  if(filter==="billing")return !expired&&c.funded<c.ip_limit;
  const expiring=!c.blocked&&c.expires_at>at;
  return !filter||{online:c.live>0,offline:c.live===0,active,today:expiring&&c.expires_at<=at+86400,
    soon:expiring&&c.expires_at<=at+604800,unlimited:!c.expires_at,
    expired,paused:!!c.blocked,nearly:c.quota_bytes>0&&!quota&&c.used>=c.quota_bytes*.8,quota}[filter]
 });
 const order=$("customerSort").value;
 if(order==="name")list.sort((a,b)=>a.name.localeCompare(b.name));
 if(order==="usage")list.sort((a,b)=>b.used-a.used);
 if(order==="live")list.sort((a,b)=>b.live-a.live);
 if(order==="limit")list.sort((a,b)=>b.ip_limit-a.ip_limit);
 if(order==="expiry")list.sort((a,b)=>(a.expires_at??Infinity)-(b.expires_at??Infinity));
 $("customers").replaceChildren();$("customerCount").textContent="Customers ("+data.customers.length+")";
 page=Math.min(page,Math.max(0,Math.ceil(list.length/10)-1));
 filterLabel("customerMore",[filter,ips,order]);
 reportResults("customerResults",list.length,data.customers.length,page,"customers");
 $("resetCustomers").hidden=!restricted&&!order;
 const visible=paginate(list,page,"customerPager",i=>{page=i;customers()});
 $("selectPage").disabled=!visible.some(renewable);
 $("selectPage").onclick=()=>{
  for(const c of visible)if(renewable(c)&&selection.size<50)selection.set(c.handle,c);
  customers()
 };
 bulkState();
 for(const c of visible){
  const state=!data.enabled?"Seller paused":c.blocked?"Paused":c.expires_at&&c.expires_at<=now()?"Expired":c.quota_bytes&&c.used>=c.quota_bytes?"Quota reached":c.funded===0?"Billing locked":c.funded<c.ip_limit?"Reduced IPs":"Active";
  const label=node("label",undefined,"choose"),pick=node("input");
  pick.type="checkbox";pick.disabled=!renewable(c);pick.checked=selection.has(c.handle);
  pick.setAttribute("aria-label","Select "+c.name);
  pick.onchange=()=>{
   if(!pick.checked)selection.delete(c.handle);
   else if(selection.size>=50){pick.checked=false;notice("Select up to 50 at once.")}
   else selection.set(c.handle,c);
   bulkState()
  };
  const expiry=c.expires_at?(c.expires_at<=now()?"Expired ":"Expires ")+expiryDisplay.format(c.expires_at*1000):"No expiry";
  label.append(pick,pair(c.name,expiry+(c.funded<c.ip_limit&&state!=="Expired"?" · "+c.ip_limit+" assigned":"")));
  const usage=pair(ipUsage(c),(c.used/1e9).toFixed(2)+" / "+(c.quota_bytes?c.quota_bytes/1e9:"∞")+" GB");
  const access=node("div",undefined,"accountAccess"),badge=node("span",undefined,"connection");
  connection(badge,c);
  access.append(badge,state==="Active"?node("span","Plan active","accessOk"):node("span",state,"tag warn"));
  visibleStatus.set(c.handle,{badge,count:usage.firstElementChild});
  row("customers",label,usage,access,btn("Card & QR",()=>showLink(c.handle)),btn("Edit",()=>edit(c)))
 }
 if(!list.length)$("customers").append(node("p",restricted?"No matching customers.":"Add a customer to generate a VLESS link.","empty"))
}
$("clearSelected").onclick=()=>{selection.clear();customers()};
$("bulkForm").onsubmit=e=>{
 e.preventDefault();
 run(async()=>{
  const days=Number($("extendDays").value),list=[...selection.values()];
  if(!list.length||!confirm("Extend "+list.length+" customer(s) by "+days+" days?\n"+list.map(c=>c.name).join(", ")))return;
  const result=await api(endpoint()+"/customers/renew","POST",{days,customers:list.map(c=>({handle:c.handle,revision:c.revision}))});
  await refresh();notice("Renewed "+result.renewed+" customer(s).")
 })
};
function activity(){
 const box=$("activityRows");box.replaceChildren();$("activity").hidden=!Array.isArray(data.history);
 if(!data.history)return;
 for(const h of data.history){
  const line=node("div",undefined,"line");
  line.append(pair(h.action+" · "+(h.name||"Deleted customer"),stamp(h.occurred_at)),
   pair(h.ip_limit+(h.ip_limit===1?" IP · ":" IPs · ")+(h.quota_bytes?h.quota_bytes/1e9+" GB":"Unlimited"),stamp(h.expires_at)));
  box.append(line)
 }
 if(!data.history.length)box.append(node("p","No customer changes recorded yet."))
}
// Some mobile browsers resize only the visual viewport for the keyboard.
const viewport=window.visualViewport;
function fitDialog(){
 const dialog=document.querySelector("dialog[open]");
 if(!dialog||!viewport||viewport.scale!==1)return;
 dialog.style.setProperty("--visible-height",viewport.height+"px");
 dialog.style.setProperty("--visible-top",viewport.offsetTop+"px");
 dialog.style.setProperty("--visible-bottom",Math.max(0,innerHeight-viewport.height-viewport.offsetTop)+"px");
}
function openDialog(dialog){
 dialog.showModal();
 dialog.querySelector(".dialogBody").scrollTop=0;
 fitDialog()
}
viewport?.addEventListener("resize",()=>{
 fitDialog();
 const field=document.activeElement;
 if(field?.matches("dialog[open] .fields input,dialog[open] select"))field.scrollIntoView({block:"nearest"})
});
viewport?.addEventListener("scroll",fitDialog);
function edit(c){
 editing=c;$("editTitle").textContent=c?"Edit customer":"New customer";
 $("name").value=c?.name??"";$("limit").value=c?.ip_limit??1;$("gb").value=(c?.quota_bytes??0)/1e9;
 const d=c?.expires_at?new Date(c.expires_at*1000):null;
 $("expiry").value=d?new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19):"";
 $("status").value=c?.blocked??0;$("remove").hidden=!c;
 $("save").textContent=c?"Save changes":"Create UUID";openDialog($("edit"))
}
let sharing="";
function shareTab(card){
 $("showCard").setAttribute("aria-pressed",String(card));
 $("showVpn").setAttribute("aria-pressed",String(!card));
 $("cardDetails").hidden=!card||!$("cardUrl").value;
 $("vpnDetails").hidden=card;
 $("shareNotice").textContent=card&&!$("cardUrl").value?"Card unavailable. Use VPN link & QR or ask the administrator to check the card upgrade.":"";
 $("config").querySelector(".dialogBody").scrollTop=0
}
function setCard(url){
 $("cardUrl").value=url||"";
 if(url)$("openCard").href=url;else $("openCard").removeAttribute("href");
 $("copyCard").textContent="Copy customer link";
 shareTab(true)
}
async function showLink(id,fresh){
 const item=endpoint()+"/customers/"+id;
 const c=fresh??await api(item+"/card");
 sharing=item;$("shareName").textContent=c.name;
 setCard(c.cardUrl);openDialog($("config"))
}
$("showCard").onclick=()=>shareTab(true);
$("showVpn").onclick=()=>run(async()=>{
 const item=sharing;
 if(!$("link").value){
   $("shareNotice").textContent="Loading VPN link…";
   const c=await api(item+"/config");
   if(item!==sharing||!$("config").open)return;
   $("qr").src=c.image;$("link").value=c.link;$("copy").textContent="Copy VLESS link"
 }
 shareTab(false)
});
$("rotateCard").onclick=()=>run(async()=>{
 if(!confirm("Replace this link? The old page will stop working. VPN profiles already copied will still work."))return;
 const item=sharing,token=new URL($("cardUrl").value).hash.slice(1);
 const c=await api(item+"/card","POST",{token});
 if(item!==sharing||!$("config").open)return;
 setCard(c.cardUrl);$("shareNotice").textContent="Link replaced. Send the new link to this customer."
});
$("config").onclose=()=>{
 sharing="";$("shareName").textContent="";$("cardUrl").value="";$("openCard").removeAttribute("href");
 $("link").value="";$("qr").removeAttribute("src");$("shareNotice").textContent=""
};
async function copyPrivate(field,button){
 try{await navigator.clipboard.writeText($(field).value);$(button).textContent="Copied"}
 catch{$(field).focus();$(field).select();$(button).textContent="Copy selected link"}
}
$("copy").onclick=()=>copyPrivate("link","copy");
$("copyCard").onclick=()=>copyPrivate("cardUrl","copyCard");
$("hide").onclick=()=>$("config").close();$("close").onclick=()=>$("edit").close();
$("new").onclick=()=>run(()=>edit(null));
$("customer").onsubmit=e=>{e.preventDefault();run(async()=>{
 const x=await api(endpoint()+"/customers"+(editing?"/"+editing.handle:""),editing?"PATCH":"POST",{
   name:$("name").value,ipLimit:Number($("limit").value),gb:Number($("gb").value),
   expiresAt:$("expiry").value?Math.floor(new Date($("expiry").value).valueOf()/1000):null,
   blocked:$("status").value==="1",revision:editing?.revision
 });
 const created=!editing,customerName=$("name").value.trim();
 $("edit").close();await refresh();if(created)await showLink(x.handle,{name:customerName,cardUrl:x.cardUrl})
})};
$("remove").onclick=()=>run(async()=>{
 if(!confirm("Permanently delete "+editing.name+" and revoke this UUID?"))return;
 await api(endpoint()+"/customers/"+editing.handle,"DELETE",{revision:editing.revision});
 $("edit").close();await refresh()
});
function setEditor(open){
 $("priceForm").hidden=!open;
 $("editPrice").setAttribute("aria-expanded",String(open));
 $("editPrice").textContent=open?"Cancel":"Edit default";
 $("price").value=(book.price.cents/100).toFixed(2);
 if(open)$("price").focus()
}
$("editPrice").onclick=()=>setEditor($("priceForm").hidden);
$("priceForm").onsubmit=e=>{e.preventDefault();run(async()=>{
 await api(root,"PUT",{cents:Math.round(Number($("price").value)*100),revision:book.price.revision});
 await refresh();setEditor(false);notice("Default price saved. Custom rates and paid periods stay unchanged.")
})};
$("purchase").onsubmit=e=>{e.preventDefault();run(async()=>{
 await openQR({quantity:Number($("quantity").value)})
})};
async function check(id,tx){
 const r=await paymentPost("/reseller/orders/"+encodeURIComponent(id)+"/check",{transaction_id:tx},"check");
 await refresh();showPayment(r)
}
function showPayment(r){
 if(r.state!=="paid"){notice("Payment "+r.state+". Check QR payments for updates.");return}
 const deposit=r.kind==="credit",renewal=r.kind==="renew";
 const due=data.billing?.invoices.some(v=>v.quantity>v.paid&&v.due_at<=data.billing.observed+259200);
 showTask(deposit?(due?"renew":"wallet"):renewal?"renew":"customers");
 notice(deposit?usd(r.amount)+" added to your wallet. Choose Renew to pay a bill or Buy IPs for new slots.":
   renewal?"Renewal payment verified.":"Payment verified. "+slotCount(r.quantity+r.bonus)+" added.");
 $("note").scrollIntoView({block:"nearest"})
}
function historyRows(){
 $("orders").replaceChildren();
 for(const o of data.orders){
   const state=o.paid_at?"Paid":o.closed||(o.expires_at<=now()?"Expired":"Pending");
   const actions=[];
   if(!admin&&state==="Pending"&&o.transaction_id){
     actions.push(btn("Resume",()=>resumeQR(o.id)),btn("Check",()=>check(o.id)));
   }
   row("orders",pair(o.kind==="credit"?"Wallet deposit":o.kind==="renew"?"Renewal · "+ipCount(o.quantity):purchaseLabel(o.quantity),stamp(o.created_at)),pair(usd(o.quantity*o.unit_cents),o.kind==="credit"?"Wallet funds":usd(o.unit_cents)+" per IP"),tag(state,state!=="Paid"),...actions)
 }
 if(!data.orders.length)$("orders").append(node("p","No purchases yet.","empty"))
}
async function refresh(){
 if(admin&&!owner){
   book=await api(root);
   $("sellerCount").textContent=book.members.filter(m=>m.enabled).length;
   $("priceLabel").textContent=usd(book.price.cents);setEditor(false);
   $("directory").hidden=false;$("panel").hidden=true;people();
   if(book.applications===false)notice("Apply upgrade-reseller-requests.sql to receive customer requests.");
   return
 }
 data=await api(endpoint());presenceAt=Date.now();stale=false;schedulePresence();$("directory").hidden=true;$("panel").hidden=false;
 $("back").hidden=$("supervise").hidden=!admin;$("topup").hidden=admin;
 $("sellerName").textContent=recipient+" · "+owner;
 $("sales").textContent=data.enabled?"Reseller enabled":"Reseller suspended";
 const left=data.purchased-data.allocated;
 $("remaining").textContent=Math.max(0,left)+" available";$("progress").max=data.purchased||1;$("progress").value=data.allocated;
 $("usage").textContent=data.allocated+" assigned · "+data.purchased+" usable slots"+(left<0?" · "+(-left)+" unfunded":"")+(data.billing&&data.billing.monthly>data.billing.confirmed?" (includes grace)":"");
 $("monthlyData").hidden=false;
 $("monthlyData").textContent=data.usage?volume(data.usage.bytes)+" in "+data.usage.month:"Traffic tracking is unavailable.";
 $("new").disabled=!data.enabled||left<1;
 $("unit").textContent=usd(data.price.cents)+" per IP per month · 1 bonus for every 10 in this order";
 $("pay").disabled=!data.checkout;
 if(!data.checkout)$("unit").textContent+=" · Checkout unavailable";
 if(!admin&&!suggested&&data.billing){
   suggested=true;
   if(data.billing.credit_cents>=data.price.cents&&data.billing.credit_cents<10*data.price.cents)$("quantity").value=1
 }
 selection.clear();quote();billing();customers();activity();historyRows();overview();insights()
}
$("refresh").onclick=()=>run(refresh);
$("all").onclick=()=>run(async()=>{owner="";await refresh()});
for(const id of ["peopleSearch",...directoryFields])$(id).oninput=()=>{peoplePage=0;people()};
for(const id of ["search","customerFilter","customerIPs","customerSort"])$(id).oninput=()=>{page=0;selection.clear();customers()};
$("resetCustomers").onclick=()=>{viewCustomers();$("search").focus()};
$("quantity").oninput=quote;
run(async()=>{
 await refresh();
 if(admin)return;
 const params=new URLSearchParams(location.search),id=params.get("order");
 if(id&&/^rs_[a-f0-9]{20}$/.test(id)){
   history.replaceState(null,"","/reseller");showTask("wallet");
   if(params.get("khpay")==="cancel")notice("Checkout closed. Resume a pending order in QR payments.");
   else await check(id,params.get("transaction_id")||undefined)
 }
});
`;
