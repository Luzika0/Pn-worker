export const sellerScript=String.raw`
"use strict";
const $=id=>document.getElementById(id), admin=document.body.dataset.admin==="1";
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
   if($("edit").open){
     $("error").textContent=e.message;
     $("error").scrollIntoView({block:"nearest"})
   }
   else {notice(e.message);$("note").scrollIntoView({block:"nearest"})}
 }finally{busy=false}
}
async function api(url,method="GET",body){
 const res=await fetch(url,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error"});
 if(res.status===401){location.replace(admin?"/admin":"/portal");throw Error("Please sign in.")}
 const x=await res.json();
 if(!res.ok){
   if(res.status===403){$("panel").hidden=$("directory").hidden=true;$("config").close();$("edit").close()}
   throw Error(x.error||"Unable to load dashboard.");
 }
 return x;
}
function btn(text,fn,cls){const b=node("button",text,cls);b.type="button";b.onclick=()=>run(fn);return b}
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
function selectList(value){
 filter=value;peoplePage=0;$("peopleSearch").value="";
 people()
}
for(const b of $("sellerFilters").children)b.onclick=()=>selectList(b.dataset.list);
async function decide(m,decision){
 const approve=decision==="approve";
 if(!confirm((approve?"Approve reseller access for ":"Decline the reseller request from ")+m.name+" (Telegram "+m.owner+")?"))return;
 try{await api(root,"PATCH",{owner:m.owner,requestId:m.request_id,decision})}
 catch(e){if(e.status===409)await refresh();throw e}
 await refresh();
 notice(m.name+(approve?" can now open the reseller dashboard.":"’s request was declined."))
}
function people(){
 const q=$("peopleSearch").value.trim().toLowerCase();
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
 const list=pool.filter(m=>(m.name+" "+m.owner).toLowerCase().includes(q));
 peoplePage=Math.min(peoplePage,Math.max(0,Math.ceil(list.length/10)-1));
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
   if(enrolled)actions.unshift(btn("Manage",async()=>{
     owner=m.owner;recipient=m.name;termPage=0;page=0;$("customerSort").value=$("customerFilter").value=$("search").value="";
     try{await refresh()}catch(e){owner="";throw e}
   },"primary"));
   row("people",person,tag(m.enabled?"Active":enrolled?"Suspended":m.declined_at?"Declined":"Member",!m.enabled),
    pair(enrolled?m.allocated+" / "+m.purchased:"—","Allocated IPs"),...actions)
 }
 if(!list.length)$("people").append(node("p",q?"No matching Telegram members.":filter==="requests"?"No pending reseller requests.":filter==="sellers"?"No resellers yet. Enable someone from All members.":"No Telegram members yet.","empty"))
}
function quote(){
 const n=Number($("quantity").value),bonus=Math.floor(n/10);
 $("quote").textContent=Number.isInteger(n)&&n>0&&n<=10000?n+" + "+bonus+" bonus = "+(n+bonus)+" slots · "+usd(n*data.price.cents):"Choose 1 to 10,000 IPs"
}
let termPage=0;
const slots=n=>n+Math.floor(n/10);
async function openQR(kind,quantity,period){
 const r=await api(root+"/orders","POST",{kind,quantity,period,revision:data.price.revision});
 location.assign(r.payment_url)
}
function fundQuote(){
 const n=Number($("fundQty").value);
 $("fundPay").textContent=$("fundQty").checkValidity()?"Add "+usd(n*data.price.cents)+" with QR":"Add credit"
}
$("fundQty").oninput=fundQuote;
$("fundForm").onsubmit=e=>{e.preventDefault();run(()=>openQR("credit",Number($("fundQty").value)))};
async function payCredit(action,t,quantity){
 const total=usd((quantity||t.quantity)*data.price.cents);
 const question=action==="enable"?"Use prepaid credit every month for this purchase? Up to "+total+" at "+usd(data.price.cents)+" per IP. Charges run within 5 minutes of expiry. Low credit renews only the IPs it covers and reduces future quantities. A higher price needs new approval.":
  action==="disable"?"Stop automatic payments for this purchase? Your paid slots remain until expiry.":
  "Spend "+total+" of prepaid credit for "+slots(quantity)+" slots for one month?"+(quantity<t.quantity?" Unpaid slots will lock.":"");
 if(!confirm(question))return;
 await api(root+"/billing","POST",{action,period:t.id,quantity,revision:data.price.revision});
 await refresh();notice(action==="renew"?"Renewed with prepaid credit.":action==="enable"?"Auto-renewal enabled.":"Auto-renewal stopped.")
}
function termCard(t){
 const box=node("article",undefined,"term"),head=node("div",undefined,"line");
 const expired=t.ends_at<=now(),soon=t.ends_at<=now()+259200,queued=t.starts_at>now();
 const rate=data.price.cents,auto=t.max_cents!=null,changed=auto&&rate>t.max_cents;
 head.append(pair(t.quantity+" paid + "+Math.floor(t.quantity/10)+" bonus · "+usd(t.quantity*rate)+" / month",
   "Purchased "+stamp(t.purchased_at)),tag(expired?"Expired":queued?"Renewed in advance":soon?"Due soon":"Active",soon));
 box.append(head,node("p",(queued?slots(t.previous_quantity)+" slots until "+stamp(t.starts_at)+". Then ":"")+
   slots(t.quantity)+" slots · "+(expired?"Expired ":"Due ")+stamp(t.ends_at)));
 const controls=node("div",undefined,"line");
 controls.append(node("small",changed?"Auto-renew paused · price changed":auto?(expired?"Expired · renew manually to restart":"Auto-renew on · credit only, up to "+usd(t.max_cents)+" per IP"):"Auto-renew off"));
 if(!admin){
   if(!expired&&(!auto||changed))controls.append(btn(changed?"Approve new price":"Enable auto-renew",()=>payCredit("enable",t)));
   if(auto)controls.append(btn("Stop auto-renew",()=>payCredit("disable",t)));
 }
 box.append(controls);
 if(!admin&&soon){
   const actions=node("div",undefined,"billingActions"),label=node("label","IPs to renew"),input=node("input");
   input.type="number";input.min=1;input.max=t.quantity;input.required=true;input.value=t.quantity;
   const fromWallet=btn("Use credit",()=>payCredit("renew",t,Number(input.value)));
   const qr=btn("Renew with QR",()=>{
     const n=Number(input.value);
     if(n<t.quantity&&!confirm("Renew only "+slots(n)+" slots? Unpaid slots will lock. Buy extra slots separately."))return;
     return openQR("renew",n,t.id)
   },"primary");
   const quote=node("small");quote.setAttribute("aria-live","polite");
   input.oninput=()=>{
     const n=Number(input.value),valid=input.checkValidity(),total=n*rate;
     quote.textContent=valid?slots(n)+" slots for "+usd(total)+(expired?" · Starts on payment":" · Starts at expiry"):"Enter 1 to "+t.quantity+" IPs.";
     fromWallet.disabled=!valid||total>data.billing.credit_cents;
     qr.disabled=!valid||!data.checkout
   };
   input.oninput();label.append(input);actions.append(label,qr,fromWallet);box.append(actions,quote)
 }
 return box
}
function billing(){
 const b=data.billing;$("billing").hidden=!b;
 if(!b){if(b===null)notice("Monthly billing is unavailable until the database is upgraded.");return}
 const {terms,credit_cents,lifetime,charges}=b,short=Math.max(0,data.allocated-data.purchased);
 const due=terms.filter(t=>t.ends_at>now()&&t.ends_at<=now()+259200);
 const total=due.reduce((sum,t)=>sum+t.quantity*data.price.cents,0);
 const warnings=[];
 if(short)warnings.push(short+" assigned IPs locked. Renew or buy slots to restore access.");
 if(total)warnings.push(due.length+" purchase(s) due within 3 days · "+usd(total)+" to renew all.");
 if(due.some(t=>t.max_cents!=null&&t.max_cents<data.price.cents))warnings.push("Approve the new price to restart auto-renewal.");
 const automatic=due.filter(t=>t.max_cents>=data.price.cents).reduce((sum,t)=>sum+t.quantity*data.price.cents,0);
 if(automatic>credit_cents)warnings.push("Add "+usd(automatic-credit_cents)+" for full automatic renewal. Only funded IPs will renew.");
 $("billNotice").hidden=!warnings.length;$("billNotice").textContent=warnings.join(" ");
 $("creditInfo").textContent=usd(credit_cents)+" prepaid";
 $("billPolicy").textContent=(lifetime?lifetime+" lifetime slots. ":"")+"Renew from 3 days before expiry. Oldest customer assignments get available IPs first. Partial payment reduces the next monthly quantity.";
 $("alertHint").hidden=$("funding").hidden=admin;
 fundQuote();$("fundPay").disabled=!data.checkout;
 $("terms").replaceChildren();
 termPage=Math.min(termPage,Math.max(0,Math.ceil(terms.length/10)-1));
 const at=now();
 const ordered=[...terms].sort((a,b)=>Number(a.ends_at<=at)-Number(b.ends_at<=at)||(a.ends_at<=at?b.ends_at-a.ends_at:a.ends_at-b.ends_at));
 for(const t of paginate(ordered,termPage,"termsPager",i=>{termPage=i;billing()}))$("terms").append(termCard(t));
 if(!terms.length)$("terms").append(node("p","No monthly purchases yet."));
 $("charges").replaceChildren();$("debits").hidden=!charges.length;
 for(const c of charges){
  const line=node("div",undefined,"line");
  line.append(pair((c.method==="auto"?"Automatic":"Manual")+" · "+slots(c.quantity)+" slots",stamp(c.charged_at)),
    pair(usd(c.quantity*c.unit_cents),"Until "+stamp(c.ends_at)));$("charges").append(line)
 }
}
const selection=new Map();
const renewable=c=>!!data.enabled&&!c.blocked&&!!c.expires_at;
function bulkState(){
 $("bulkForm").hidden=!selection.size;
 $("renewSelected").textContent="Renew selected ("+selection.size+")"
}
function customers(){
 const q=$("search").value.trim().toLowerCase(),filter=$("customerFilter").value;
 const list=data.customers.filter(c=>{
  if(!c.name.toLowerCase().includes(q))return false;
  const expired=!!c.expires_at&&c.expires_at<=now(),quota=!!c.quota_bytes&&c.used>=c.quota_bytes;
  const active=data.enabled&&!c.blocked&&!expired&&!quota&&c.funded!==0;
  if(filter==="billing")return !expired&&c.funded<c.ip_limit;
  return !filter||{online:c.live>0,active,soon:!c.blocked&&!expired&&!!c.expires_at&&c.expires_at<=now()+604800,
    expired,paused:!!c.blocked,quota}[filter]
 });
 const order=$("customerSort").value;
 if(order==="name")list.sort((a,b)=>a.name.localeCompare(b.name));
 if(order==="usage")list.sort((a,b)=>b.used-a.used);
 if(order==="expiry")list.sort((a,b)=>(a.expires_at??Infinity)-(b.expires_at??Infinity));
 $("customers").replaceChildren();$("customerCount").textContent="Customers ("+data.customers.length+")";
 page=Math.min(page,Math.max(0,Math.ceil(list.length/10)-1));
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
  label.append(pick,pair(c.name,stamp(c.expires_at)+(c.funded<c.ip_limit&&state!=="Expired"?" · "+c.ip_limit+" assigned":"")));
  row("customers",label,pair(c.live+" / "+(c.funded??c.ip_limit)+" IPs",(c.used/1e9).toFixed(2)+" / "+(c.quota_bytes?c.quota_bytes/1e9:"∞")+" GB"),
   tag(state,state!=="Active"),btn("Link & QR",()=>showLink(c.handle)),btn("Edit",()=>edit(c)))
 }
 if(!list.length)$("customers").append(node("p",q||filter?"No matching customers.":"Add a customer to generate a VLESS link.","empty"))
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
   pair(h.ip_limit+" IPs · "+(h.quota_bytes?h.quota_bytes/1e9+" GB":"Unlimited"),stamp(h.expires_at)));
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
async function showLink(id){
 const c=await api(endpoint()+"/customers/"+id+"/config");
 $("qr").src=c.image;$("link").value=c.link;$("copy").textContent="Copy link";openDialog($("config"))
}
$("config").onclose=()=>{$("link").value="";$("qr").removeAttribute("src")};
$("copy").onclick=async()=>{try{await navigator.clipboard.writeText($("link").value);$("copy").textContent="Copied"}catch{$("link").select();$("copy").textContent="Copy selected link"}};
$("hide").onclick=()=>$("config").close();$("close").onclick=()=>$("edit").close();
$("new").onclick=()=>run(()=>edit(null));
$("customer").onsubmit=e=>{e.preventDefault();run(async()=>{
 const x=await api(endpoint()+"/customers"+(editing?"/"+editing.handle:""),editing?"PATCH":"POST",{
   name:$("name").value,ipLimit:Number($("limit").value),gb:Number($("gb").value),
   expiresAt:$("expiry").value?Math.floor(new Date($("expiry").value).valueOf()/1000):null,
   blocked:$("status").value==="1",revision:editing?.revision
 });
 $("edit").close();await refresh();if(!editing)await showLink(x.handle)
})};
$("remove").onclick=()=>run(async()=>{
 if(!confirm("Permanently delete "+editing.name+" and revoke this UUID?"))return;
 await api(endpoint()+"/customers/"+editing.handle,"DELETE",{revision:editing.revision});
 $("edit").close();await refresh()
});
function setEditor(open){
 $("priceForm").hidden=!open;
 $("editPrice").setAttribute("aria-expanded",String(open));
 $("editPrice").textContent=open?"Cancel":"Edit price";
 $("price").value=(book.price.cents/100).toFixed(2);
 if(open)$("price").focus()
}
$("editPrice").onclick=()=>setEditor($("priceForm").hidden);
$("priceForm").onsubmit=e=>{e.preventDefault();run(async()=>{
 await api(root,"PUT",{cents:Math.round(Number($("price").value)*100),revision:book.price.revision});
 await refresh();setEditor(false);notice("Price saved. Paid periods stay unchanged. Renewals use the new price.")
})};
$("purchase").onsubmit=e=>{e.preventDefault();run(async()=>{
 const r=await api(root+"/orders","POST",{quantity:Number($("quantity").value),revision:data.price.revision});
 location.assign(r.payment_url)
})};
async function check(id,tx){
 const r=await api(root+"/orders/"+id+"/check","POST",{transaction_id:tx});
 await refresh();notice(r.state==="paid"?(r.kind==="credit"?usd(r.amount)+" added to prepaid credit.":(r.kind==="renew"?"Renewed ":"Payment verified. ")+(r.quantity+r.bonus)+" slots."):"Payment "+r.state+". Check IP purchases for updates.")
}
function historyRows(){
 $("orders").replaceChildren();
 for(const o of data.orders){
   const state=o.paid_at?"Paid":o.closed||(o.expires_at<=now()?"Expired":"Pending");
   const actions=[];
   if(!admin&&state==="Pending"&&o.transaction_id){
     actions.push(btn("Resume",()=>location.assign("https://khpay.site/pay/"+o.transaction_id)),btn("Check",()=>check(o.id)));
     $("history").open=true
   }
   row("orders",pair(o.kind==="credit"?"Prepaid credit":(o.kind==="renew"?"Renewal · ":"")+o.quantity+" + "+Math.floor(o.quantity/10)+" bonus",stamp(o.created_at)),pair(usd(o.quantity*o.unit_cents),usd(o.unit_cents)+" per IP"),tag(state,state!=="Paid"),...actions)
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
 data=await api(endpoint());$("directory").hidden=true;$("panel").hidden=false;
 $("back").hidden=$("supervise").hidden=!admin;$("topup").hidden=admin;
 $("sellerName").textContent=recipient+" · "+owner;
 $("sales").textContent=data.enabled?"Reseller enabled":"Reseller suspended";
 const left=data.purchased-data.allocated;
 $("remaining").textContent=Math.max(0,left);$("progress").max=data.purchased||1;$("progress").value=data.allocated;
 $("usage").textContent=data.allocated+" assigned · "+data.purchased+" funded slots";
 $("monthlyData").hidden=!data.usage;
 $("monthlyData").textContent=data.usage?"Customer traffic · "+(data.usage.bytes/1e9).toFixed(2)+" GB in "+data.usage.month+" (settled since tracking began)":"";
 $("new").disabled=!data.enabled||left<1;
 $("unit").textContent=usd(data.price.cents)+" per IP per month · 1 bonus for every 10 in this order";
 $("pay").disabled=!data.checkout;
 if(!data.checkout)$("unit").textContent+=" · Checkout unavailable";
 selection.clear();quote();billing();customers();activity();historyRows()
}
$("refresh").onclick=()=>run(refresh);
$("all").onclick=()=>run(async()=>{owner="";await refresh()});
$("peopleSearch").oninput=()=>{peoplePage=0;people()};for(const id of ["search","customerFilter","customerSort"])$(id).oninput=()=>{page=0;selection.clear();customers()};$("quantity").oninput=quote;
run(async()=>{
 await refresh();
 if(admin)return;
 const params=new URLSearchParams(location.search),id=params.get("order");
 if(id&&/^rs_[a-f0-9]{20}$/.test(id)){
   history.replaceState(null,"","/reseller");$("history").open=true;
   if(params.get("khpay")==="cancel")notice("Checkout closed. Resume a pending order in IP purchases.");
   else await check(id,params.get("transaction_id")||undefined)
 }
});
`;
