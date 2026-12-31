import { randomHex } from "../portal/crypto";

export function payPage(admin: boolean, mode: string) {
  const nonce = randomHex(18);
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>PN-CAM Pay</title><style nonce="${nonce}">
 *{box-sizing:border-box}body{margin:0;background:#f2f6f6;color:#11373d;font:15px/1.5 system-ui,sans-serif}
 header{background:#083c43;color:white}header div,main{width:min(1100px,94%);margin:auto}header div,nav,.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
 header div{padding:20px 0}header a{color:#c6f5e6;margin-left:auto}strong{font-size:19px}h1{font-size:clamp(26px,5vw,39px);margin:24px 0 15px;letter-spacing:-1px}
 h2{font-size:18px;margin:0 0 12px}p{margin:8px 0;color:#52696a}main{padding-bottom:60px;overflow-wrap:anywhere}
 nav{margin-bottom:18px}section,article{min-width:0;background:white;padding:20px;border:1px solid #d7e4e3;border-radius:16px;margin:12px 0}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:14px;align-items:start}
 article{padding:14px;margin:12px 0}.tag{font-size:12px;letter-spacing:.6px;background:#dbf6e9;color:#156153;border-radius:7px;padding:5px 9px}
 form{display:grid;gap:12px}label{display:grid;gap:5px;font-weight:600;font-size:13px}button,a,input,select{font:inherit}
 button,input,select,.link{border:1px solid #bed3d1;border-radius:10px;background:white;color:#123d41;min-height:43px;padding:9px 13px;max-width:100%}
 button,.link{cursor:pointer;font-weight:650;text-decoration:none}button:hover{border-color:#137768}button:disabled{opacity:.5;cursor:wait}
 form button,button.active,.link{background:#08665e;color:white;border-color:#08665e}input,select{width:100%;font-size:16px;font-weight:400}
 img{display:block;width:min(100%,340px);margin:15px auto}#notice:not(:empty),#secret:not(:empty){display:block;padding:14px;background:#ffedc9;border-radius:12px;margin:12px 0;white-space:pre-wrap}
 #notice:not(:empty){position:sticky;top:4px;z-index:2}.total{font-size:28px;color:#08665e;font-weight:750}
 .scroll{overflow:auto}table{border-collapse:collapse;white-space:nowrap;width:100%;font-size:14px}td,th{text-align:left;border-bottom:1px solid #e1eae9;padding:10px}
 th{color:#42726e}small{color:#597575}button{margin:3px 3px 3px 0}
 @media(max-width:560px){section{padding:14px}nav{gap:4px}.grid{gap:0}header a{font-size:13px}}
 @media print{header,nav,form,button,#history,#notice,.link{display:none}}
 </style></head><body><header><div><strong>PN-CAM Pay</strong><span class="tag">${mode === "sandbox" ? "SANDBOX · NO LIVE ACCESS" : "LIVE"}</span>
 <a href="${admin ? "/admin" : "/portal"}">Back to ${admin ? "admin" : "account"}</a></div></header>
 <main><h1>${admin ? "Payment operations" : "Checkout"}</h1><nav></nav><div role="status" id="notice"></div><output id="secret"></output><div id="content"></div></main>
 <script nonce="${nonce}">const staff=${admin};${client}</script></body></html>`,
    {
      headers: {
        "Content-Type": "text/html;charset=UTF-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      },
    },
  );
}

const client = String.raw`
const $=s=>document.querySelector(s),root=$('#content'),note=$('#notice'),prefix='/api/portal/'+(staff?'admin/':'')+'pay/';
const el=(p,t,v,c)=>{const n=document.createElement(t);if(c)n.className=c;if(v!=null)n.textContent=v;p.append(n);return n};
const date=t=>t?new Date(t*1000).toLocaleString():'—';
const money=(n,c='USD')=>c==='KHR'?n+' KHR':'$'+Math.trunc(n/100)+'.'+String(n%100).padStart(2,'0');
async function call(path,b,method='POST',headers={}){
 const r=await fetch(prefix+path,{method:b===undefined?'GET':method,headers:{'Content-Type':'application/json',...headers},body:b===undefined?undefined:b instanceof File?b:JSON.stringify(b)});
 const d=await r.json();if(!r.ok)throw Error(d.error||'Check payment history before retrying');return d;
}
async function run(task,button){
 if(button)button.disabled=true;note.textContent='';
 try{await task()}catch(e){note.textContent=e.message}finally{if(button)button.disabled=false}
}
function btn(p,name,task,c){const b=el(p,'button',name,c);b.type='button';b.onclick=()=>run(task,b);return b}
function card(p,title){const s=el(p,'section');el(s,'h2',title);return s}
function input(p,label,type='text',v=''){
 const l=el(p,'label',label),n=el(l,Array.isArray(type)?'select':'input');
 if(Array.isArray(type))for(const val of type)n.add(new Option(...(Array.isArray(val)?val:[val,val])));else n.type=type;
 if(v!=='')n.value=v;return n;
}
function form(p,fields,action,task){
 const f=el(p,'form'),inputs={};
 for(const [key,label,type,v] of fields)inputs[key]=input(f,label,type,v);
 const submit=el(f,'button',action);
 f.onsubmit=e=>{e.preventDefault();run(()=>task(Object.fromEntries(Object.entries(inputs).map(([k,n])=>[k,n.type==='number'?Number(n.value):n.value])),inputs),submit)};
 return f
}
function table(p,rows){
 if(!rows.length){el(p,'p','No records yet');return}
 const t=el(el(p,'div',null,'scroll'),'table'),h=el(t,'tr'),keys=Object.keys(rows[0]);
 for(const k of keys)el(h,'th',k.replaceAll('_',' '));
 for(const row of rows){const tr=el(t,'tr');for(const k of keys)el(tr,'td',row[k]??'—')}
}
let tick,refreshTimer,seq=0;
function clear(){root.replaceChildren();clearInterval(tick);clearTimeout(refreshTimer);seq++}
async function history(p,before=''){
 const rows=await call('transactions'+(before?'?before='+before:''));
 if(!rows.length)el(p,'p','No payments yet');
 for(const o of rows){
 const a=el(p,'article');el(a,'b',o.description+' × '+o.quantity+' · '+money(o.amount,o.currency));el(a,'p',o.state+' / '+o.fulfillment.replaceAll('_',' '));
 el(a,'small',date(o.created)+' · '+o.id);
 if(!staff){el(a,'br');btn(a,'View',()=>show(o.id));continue}
 el(a,'p',o.owner+' · '+(o.merchant_name||'Administrator')+' · '+o.provider+' · '+(o.tx||'No provider ID'));
 el(a,'p','Paid '+date(o.paid)+' · Fulfilled '+date(o.completed));
 if(o.current!=null)el(a,'p','IP balance '+o.previous+' → '+o.current);
 if(o.reason)el(a,'p',o.reason);
 if(o.evidence_at){el(a,'p','Submitted reference '+(o.reference||'—'));if(!o.deleted)btn(a,'Show receipt',()=>{el(a,'img').src=prefix+'orders/'+o.id+'/receipt'})}
 const decide=async action=>{
 const b={reason:prompt('Record your reason')};if(!b.reason)return;
 if(action==='approve'){
 b.reference=prompt('Unique reference from bank records');if(!b.reference)return;
 b.merchant_id=o.merchant;b.currency=o.currency;b.amount_minor=o.amount;
 }
 if(action!=='reject'){b.confirm=confirm('Verified in bank records for '+o.merchant_name+' · '+money(o.amount,o.currency)+'? Authorize fulfillment?');if(!b.confirm)return}
 await call('orders/'+o.id+'/'+action,b);await openTab('Transactions')
 };
 if(o.state==='requires_review'){
 if(o.evidence_at)btn(a,'Approve',()=>decide('approve'));
 btn(a,'Reject after checking bank',()=>decide('reject'));
 }
 if(o.state==='paid'&&o.mode==='live'&&o.fulfillment!=='fulfilled')btn(a,'Review and retry grant',()=>decide('retry'));
 }
 if(rows.length===80){const more=btn(p,'Older payments',async()=>{await history(p,rows.at(-1).cursor);more.remove()})}
}
async function checkout(){
 clear();
 const grid=el(root,'div',null,'grid'),s=card(grid,'Choose a purchase');
 const product=input(s,'Product',[['14 days','14d'],['1 month','1m'],['3 months','3m'],['Extra customer IPs','ips'],['Monthly reseller IPs','reseller']],location.search.includes('reseller')?'reseller':'1m');
 const qty=input(s,'IP quantity','number',1);qty.min=1;qty.max=10000;
 const options=await call('methods');
 const method=input(s,'Payment method',options.map(k=>[{link:'ABA PayWay link · bank review',manual:'Static KHQR · bank review',auto:'Automatic QR'}[k],k]));
 if(!options.length)el(s,'p','No payment method is available. Check payment history before retrying.');
 const box=el(s,'div');
 function reset(){qty.parentElement.hidden=!['reseller','ips'].includes(product.value);box.replaceChildren()}
 product.onchange=qty.oninput=method.onchange=reset;reset();
 btn(s,'Review price',async()=>{
 if(!method.value)throw Error('No payment method available. Contact support.');
 const b={product:product.value,quantity:qty.parentElement.hidden?1:Number(qty.value),method:method.value};
 const q=await call('quote',b);box.replaceChildren();el(box,'p',q.quantity+' × '+money(q.unit)+' − '+money(q.discount)+' discount');
 if(q.product==='reseller')el(box,'p','Includes '+Math.floor(q.quantity/10)+' bonus IPs. Valid until the first of next month in Cambodia.');
 el(box,'div',money(q.amount),'total');const id=crypto.randomUUID();
 if(b.method==='link')el(box,'p','Open ABA, enter the exact USD amount, then return here to upload your receipt. Staff will verify your transfer.');
 btn(box,b.method==='link'?'Continue with PayWay':b.method==='manual'?'Show manual payment':'Create payment QR',async()=>{
 const o=await call('checkout',{...b,expected_minor:q.amount},'POST',{'Idempotency-Key':id});await show(o.id,o);
 },'active')
 });
 const h=card(grid,'Payment history');h.id='history';await history(h)
}
async function show(id,o,attempt=0){
 clear();const mine=seq;const path='orders/'+id;
 o=o||await call(path);if(mine!==seq)return;
 const s=card(root,o.receipt?'Receipt '+o.receipt:'Payment '+id);
 el(s,'p',o.product+' · '+o.quantity+' × '+money(o.unit,o.currency)+' − '+money(o.discount,o.currency)+' discount');
 el(s,'div',o.amount+' '+o.currency,'total');el(s,'p',o.status+' / '+o.fulfillment.replaceAll('_',' '));
 el(s,'small','Reference '+(o.transaction_id||id)+' · '+date(o.created_at));
 if(o.status==='paid'&&o.fulfillment==='requires_review')el(s,'p','Funds confirmed. An administrator must review activation. Please do not pay again.');
 if(o.paid_at){el(s,'p',(o.provider==='grant'?'Assigned ':'Paid ')+date(o.paid_at));btn(s,'Print receipt',()=>print())}
 const manual=['link','manual'].includes(o.provider);
 if(o.status==='failed')el(s,'p','Payment failed. Review your bank history before starting a new checkout.');
 if(o.status==='requires_review'||o.status==='created')el(s,'p','Awaiting review. Do not pay again. Check your history or contact support.');
 if(o.status==='pending'){
 const clock=el(s,'p');const update=()=>{const left=Math.max(0,o.expires_at-Math.floor(Date.now()/1000));clock.textContent=(o.provider==='link'?'Local order expires in ':'Expires in ')+Math.floor(left/60)+':'+String(left%60).padStart(2,'0');if(!left){s.querySelectorAll('img,.link').forEach(n=>n.remove());clock.textContent='Expired. Refresh to confirm.';clearInterval(tick)}};
 if(o.provider==='link'){
 el(s,'p','1. Copy '+o.amount+' and enter it as USD on the ABA page. Check the recipient and exact total before continuing.');
 btn(s,'Copy amount',async()=>{await navigator.clipboard.writeText(o.amount_to_enter);note.textContent='Amount copied'});
 el(s,'p','2. Complete payment in ABA. Return here with your bank reference and screenshot.');
 }
 if(manual)el(s,'p','Verify the merchant and exact amount before paying. Submit the screenshot below for bank review.');
 if(o.qr_image){const img=el(s,'img');img.alt='Payment QR';img.src=o.qr_image}
 if(o.payment_url){const a=el(s,'a','Open payment page','link');a.href=o.payment_url;a.target='_blank';a.rel='noopener noreferrer'}
 tick=setInterval(update,1000);update();
 btn(s,'Cancel order',async()=>{if(confirm('Cancelling locally cannot stop a bank transfer. Continue?'))await show(id,await call(path+'/cancel',{}))});
 if(!manual&&attempt<5&&o.expires_at>Date.now()/1000)refreshTimer=setTimeout(()=>run(async()=>{const next=await call(path+'/refresh',{});if(seq===mine)await show(id,next,attempt+1)}),[16000,30000,60000,120000,180000][attempt])
 }
 if(manual&&['pending','cancelled','expired'].includes(o.status)){
 const file=input(s,'Payment screenshot · private for 30 days','file');file.accept='image/png,image/jpeg';
 const ref=input(s,'Bank reference (optional)');
 btn(s,'Submit for review',async()=>{const f=file.files[0];if(!f)throw Error('Choose your screenshot');await call(path+'/receipt',f,'POST',{'Content-Type':f.type,'X-Bank-Reference':ref.value});await show(id)},'active')
 }
 btn(s,'Copy details',async()=>{await navigator.clipboard.writeText([id,o.amount,o.currency,o.transaction_id].join(' '));note.textContent='Copied'});
 btn(s,'Refresh status',async()=>show(id,await call(path+'/refresh',{})));
 btn(s,'Back to payments',checkout)
}
async function openTab(name){
 clear();$('#secret').textContent='';for(const b of document.querySelectorAll('nav button'))b.classList.toggle('active',b.textContent===name);
 if(name==='Transactions')return history(card(root,'Recent payments'));
 if(name==='Overview'){
 const d=await call('metrics');const s=card(root,'Revenue · Cambodia time');
 el(s,'p','Amounts are in minor units. USD uses cents.');table(s,d.sales);
 table(card(root,'By merchant'),d.merchants);
 el(s,'p','Automatic fulfillment '+(d.auto_fulfill?'restricted to verified merchants':'off')+' · Browser sessions '+d.browser_sessions+' · Payment Container calls '+d.container_requests);
 const a=card(root,'Operations · last 24 hours');table(a,d.last24h.map(x=>({...x,success:Math.round(100*x.succeeded/x.requests)+'%'})));el(a,'p','Worker CPU available in Cloudflare telemetry only. Payment Container calls, duration and fallback are zero by design.');
 const c=card(root,'Needs attention');el(c,'p',(d.backlog.review||0)+' awaiting review · '+(d.backlog.pending||0)+' pending fulfillment');
 btn(c,'Review transactions',()=>openTab('Transactions'));return
 }
 const grid=el(root,'div',null,'grid');
 const change=async(path,b,method='POST',headers={})=>{
 const d=await call(path,b,method,headers);
 try{await openTab(name)}finally{if(d.secret)$('#secret').textContent='Copy this secret now. It is shown once.\n'+d.secret}
 note.textContent=d.fulfillment?'Order '+d.id+' · '+d.fulfillment.replaceAll('_',' '):'Saved'
 };
 if(name==='Merchants'){
 const s=card(grid,'Add a merchant');
 el(s,'p','ABA keys belong in Cloudflare Secrets. A link alone requires manual verification.');
 const fields=[['name','Display name'],['provider','Provider',['link','aba','manual','khpay']],['account','ABA merchant ID'],['link','PayWay link'],['qr','Static KHQR text']];
 const limits=[['currencies','Currency',['USD','KHR','USD,KHR']],['priority','Priority (lowest first)','number',10],['min_minor','Minimum in minor units','number',1],['max_minor','Maximum in minor units','number',100000000]];
 const editor=form(s,fields.concat(limits),'Add merchant',(b,inputs)=>{
 if(b.provider!=='link')delete b.link;
 if(b.provider!=='manual')delete b.qr;
 if(b.provider!=='aba')delete b.account;
 return change('merchants',b)
 });
 const controls=editor.querySelectorAll('input,select');
 function updateFields(){
 const k=controls[1].value;
 for(const [i,v] of [[2,'aba'],[3,'link'],[4,'manual']])controls[i].parentElement.hidden=k!==v;
 controls[5].disabled=k!=='aba';if(k!=='aba')controls[5].value='USD';
 }
 controls[1].onchange=updateFields;updateFields();
 const list=card(grid,'Merchant health');
 for(const m of await call('merchants')){
 const a=el(list,'article');el(a,'b',m.name+' · '+m.provider+(m.preferred?' · Default':''));el(a,'p',m.status+' · '+m.id);
 el(a,'p','QR '+date(m.generation)+' · Check '+date(m.verification)+' · Callback hint '+date(m.callbackHint));
 el(a,'p','Last success '+date(m.last_ok)+' · Average '+(m.requests?Math.round(m.elapsed/m.requests)+' ms':'—'));
 if(m.last_error)el(a,'p',m.last_error);
 const path='merchants/'+m.id;
 const checks=el(a,'div');
 for(const [key,value] of Object.entries(m.checks))el(checks,'p',key.charAt(0).toUpperCase()+key.slice(1)+' · '+value);
 if(m.link){
 const link=el(a,'a','Inspect in ABA','link');link.href=m.link;link.target='_blank';link.rel='noopener noreferrer';
 if(m.observed)el(a,'p','Admin observation '+date(m.observed));
 const observe=async(reachable,amount_entry)=>change(path+'/test',{kind:'observation',reachable,amount_entry,currency:amount_entry?'USD':'unknown'});
 btn(a,'I saw the USD field',()=>observe(true,true));
 btn(a,'No custom amount',()=>observe(true,false));
 btn(a,'Link unavailable',()=>observe(false,false));
 }
 btn(a,m.provider==='link'||m.provider==='manual'?'Validate format':'Test connection',async()=>{
 const response=await call(path+'/test',{});await openTab(name);note.textContent=response.scope+' · '+response.status;
 });
 if(m.sandbox&&m.provider==='aba'){
 const key=crypto.randomUUID();
 const trial=async kind=>{
 const result=await call(path+'/test',{kind,order_id:m.sandbox_probe},'POST',{'Idempotency-Key':key});
 await openTab(name);note.textContent='Sandbox · '+result.id+' · '+result.status+' · '+(result.verified?'Verified':'Payment unconfirmed');
 if(result.qr_image){const img=el(note,'img');img.alt='Sandbox QR only';img.src=result.qr_image}
 };
 btn(a,'Test $1 sandbox QR',()=>trial('qr'));
 if(m.sandbox_probe)btn(a,'Check sandbox payment',()=>trial('verify'));
 }
 btn(a,m.enabled?'Disable':'Enable',()=>change(path,{enabled:!m.enabled},'PATCH'));btn(a,'Make default',()=>change(path,{preferred:true},'PATCH'));
 const det=el(a,'details');el(det,'summary','Edit limits');form(det,limits.map(([k,l,t])=>[k,l,t,m[k]]),'Save limits',b=>change(path,b,'PATCH'))
 }return
 }
 const d=await call('settings');
 if(name==='Pricing'){
 const products=['ips','reseller'];
 const s=card(grid,'Add an IP price or promotion');
 form(s,[['product','Product',products],['owner','Account ID (blank for everyone)'],['threshold','Minimum quantity','number',1],['unit','Unit cents (blank for reseller rate)','number'],['discount','Discount cents per IP','number',0],['until_at','End time in Unix seconds (0 for no end)','number',0]],'Save price',b=>change('pricing',b));
 const g=card(grid,'Assign IPs without payment');const token=crypto.randomUUID();
 form(g,[['product','Product',products],['owner','Account ID'],['quantity','Quantity','number',1],['reason','Required reason']],'Assign IPs',b=>{if(confirm('Grant '+b.quantity+' IPs to '+b.owner+'?'))return change('assign',b,'POST',{'Idempotency-Key':token})});
 const p=card(root,'Pricing rules');for(const x of d.prices){table(p,[x]);if(x.enabled)btn(p,'Disable rule',()=>change('pricing',{disable:x.id}))}return
 }
 if(name==='Audit'){table(card(root,'Administrator activity'),d.audits);return}
 const keys=card(grid,'Developer API keys');form(keys,[['name','Key name'],['scopes','Permissions · comma separated','text','read,create']],'Create key',b=>change('keys',b));
 for(const k of d.keys){el(keys,'p',k.name+' · '+k.scopes+(k.revoked?' · Revoked':''));if(!k.revoked)for(const revoke of [false,true])btn(keys,revoke?'Revoke':'Rotate',()=>{if(confirm('Invalidate the current key?'))return change('keys',{id:k.id,revoke})})}
 const hooks=card(grid,'Signed webhooks');
 form(hooks,[['url','Approved HTTPS destination','url']],'Add or rotate secret',b=>change('webhooks',b));
 for(const h of d.hooks){el(hooks,'p',h.url+' · '+h.id);if(h.enabled){btn(hooks,'Test',()=>change('webhooks/test',{hook:h.id}));btn(hooks,'Disable',()=>change('webhooks',{id:h.id,disable:true}))}}
 const s=card(root,'Delivery history');table(s,d.deliveries);
 for(const x of d.deliveries)if(!x.delivered&&x.tries>=6)btn(s,'Retry '+x.event,()=>change('webhooks/retry',{event:x.event,hook:x.hook}))
}
if(staff){for(const name of ['Overview','Transactions','Merchants','Pricing','Developers','Audit'])btn($('nav'),name,()=>openTab(name));run(()=>openTab('Overview'))}else {
 const returning=new URLSearchParams(location.search).get('order');
 run(returning&&/^[a-f0-9]{20}$/.test(returning)?()=>show(returning):checkout);
}
`;
