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
   if($("edit").open)$("error").textContent=e.message;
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
function people(){
 const q=$("peopleSearch").value.trim().toLowerCase();
 const list=book.members.filter(m=>(m.name+" "+m.owner).toLowerCase().includes(q));
 $("people").replaceChildren();
 for(const m of paginate(list,peoplePage,"peoplePager",i=>{peoplePage=i;people()})){
   const enrolled=m.enabled!==null;
   const actions=[btn(m.enabled?"Suspend":enrolled?"Restore":"Enable",async()=>{
     if(!confirm((m.enabled?"Suspend the reseller and all their customer VPNs for ":"Enable reseller access for ")+m.name+"?"))return;
     await api(root,"POST",{owner:m.owner,enabled:!m.enabled});await refresh()
   },m.enabled?"danger":"")];
   if(enrolled)actions.unshift(btn("Manage",async()=>{owner=m.owner;recipient=m.name;page=0;$("search").value="";await refresh()}));
   row("people",pair(m.name,"Telegram "+m.owner),tag(m.enabled?"Active":enrolled?"Suspended":"Member",!m.enabled),
    pair(enrolled?m.allocated+" / "+m.purchased:"—","Allocated IPs"),...actions)
 }
 if(!list.length)$("people").append(node("p","No matching Telegram members.","empty"))
}
function quote(){
 const n=Number($("quantity").value),bonus=Math.floor(n/10);
 $("quote").textContent=Number.isInteger(n)&&n>0&&n<=10000?n+" + "+bonus+" bonus = "+(n+bonus)+" slots · "+usd(n*data.price.cents):"Choose 1 to 10,000 IPs"
}
function customers(){
 const q=$("search").value.trim().toLowerCase();
 const list=data.customers.filter(c=>(c.name).toLowerCase().includes(q));
 $("customers").replaceChildren();$("customerCount").textContent="Customers ("+data.customers.length+")";
 page=Math.min(page,Math.max(0,Math.ceil(list.length/10)-1));
 for(const c of paginate(list,page,"customerPager",i=>{page=i;customers()})){
  const state=!data.enabled?"Seller paused":c.blocked?"Paused":c.expires_at&&c.expires_at<=now()?"Expired":c.quota_bytes&&c.used>=c.quota_bytes?"Quota reached":"Active";
  row("customers",pair(c.name,stamp(c.expires_at)),pair(c.live+" / "+c.ip_limit+" IPs",(c.used/1e9).toFixed(2)+" / "+(c.quota_bytes?c.quota_bytes/1e9:"∞")+" GB"),
   tag(state,state!=="Active"),btn("Link & QR",()=>showLink(c.handle)),btn("Edit",()=>edit(c)))
 }
 if(!list.length)$("customers").append(node("p",q?"No matching customers.":"Add a customer to generate a VLESS link.","empty"))
}
function edit(c){
 editing=c;$("editTitle").textContent=c?"Edit customer":"New customer";
 $("name").value=c?.name??"";$("limit").value=c?.ip_limit??1;$("gb").value=(c?.quota_bytes??0)/1e9;
 const d=c?.expires_at?new Date(c.expires_at*1000):null;
 $("expiry").value=d?new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19):"";
 $("status").value=c?.blocked??0;$("remove").hidden=!c;
 $("save").textContent=c?"Save changes":"Create UUID";$("edit").showModal()
}
async function showLink(id){
 const c=await api(endpoint()+"/customers/"+id+"/config");
 $("qr").src=c.image;$("link").value=c.link;$("copy").textContent="Copy link";$("config").showModal()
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
$("priceForm").onsubmit=e=>{e.preventDefault();run(async()=>{
 await api(root,"PUT",{cents:Math.round(Number($("price").value)*100),revision:book.price.revision});
 await refresh();notice("New price saved. Existing orders keep their original price.")
})};
$("purchase").onsubmit=e=>{e.preventDefault();run(async()=>{
 const r=await api(root+"/orders","POST",{quantity:Number($("quantity").value),revision:data.price.revision});
 location.assign(r.payment_url)
})};
async function check(id,tx){
 const r=await api(root+"/orders/"+id+"/check","POST",{transaction_id:tx});
 await refresh();notice(r.state==="paid"?"Payment verified. "+(r.quantity+r.bonus)+" slots credited.":"Payment "+r.state+". Check IP purchases for updates.")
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
   row("orders",pair(o.quantity+" + "+Math.floor(o.quantity/10)+" bonus",stamp(o.created_at)),pair(usd(o.quantity*o.unit_cents),usd(o.unit_cents)+" per IP"),tag(state,state!=="Paid"),...actions)
 }
 if(!data.orders.length)$("orders").append(node("p","No purchases yet.","empty"))
}
async function refresh(){
 if(admin&&!owner){
   book=await api(root);
   $("sellerCount").textContent=book.members.filter(m=>m.enabled).length;
   $("price").value=(book.price.cents/100).toFixed(2);
   $("directory").hidden=false;$("panel").hidden=true;people();return
 }
 data=await api(endpoint());$("directory").hidden=true;$("panel").hidden=false;
 $("back").hidden=$("supervise").hidden=!admin;$("topup").hidden=admin;
 $("sellerName").textContent=recipient+" · "+owner;
 $("sales").textContent=data.enabled?"Reseller enabled":"Reseller suspended";
 const left=data.purchased-data.allocated;
 $("remaining").textContent=left;$("progress").max=data.purchased||1;$("progress").value=data.allocated;
 $("usage").textContent=data.allocated+" allocated out of "+data.purchased+" purchased and bonus slots";
 $("new").disabled=!data.enabled||left<1;
 $("unit").textContent=usd(data.price.cents)+" per IP · 1 bonus for every 10 in this order";
 $("pay").disabled=!data.checkout;
 if(!data.checkout)$("unit").textContent+=" · Checkout unavailable";
 quote();customers();historyRows()
}
$("refresh").onclick=()=>run(refresh);
$("all").onclick=()=>run(async()=>{owner="";await refresh()});
$("peopleSearch").oninput=()=>{peoplePage=0;people()};$("search").oninput=()=>{page=0;customers()};$("quantity").oninput=quote;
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
