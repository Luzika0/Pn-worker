export const offerAdminPanel=`<p id="offerAdminStatus" role="status"></p>
<div id="offerAdmin" hidden>
<div class="bizSplit">
<form class="card formCard" id="createCoupon"><h2>Discount codes</h2>
<p>Take a fixed USD amount off one paid plan per member.</p>
<label>Code<input required id="couponName" pattern="[a-zA-Z0-9_\\-]{3,24}" maxlength="24" placeholder="WELCOME"></label>
<label>Applies to<select id="couponPlan"><option value="all">All paid plans</option><option value="14d">14 days</option><option value="1m">1 month</option><option value="3m">3 months</option></select></label>
<div class="offerPair"><label>Discount (USD)<input type="number" id="couponCents" min="0.01" max="0.88" step="0.01" required placeholder="0.20"></label>
<label>Total uses<input id="couponLimit" type="number" min="1" max="100000" required value="10"></label></div>
<label>Last valid date · Cambodia<input type="date" required id="couponUntil"></label>
<button class="primary">Create and enable code</button></form>
<form class="card formCard" id="referralForm"><h2>Refer a friend</h2>
<p>Both members earn extra VPN days after the friend’s first verified plan payment. Existing invitations that were accepted keep their terms.</p>
<label class="refSwitch"><input id="referralOn" type="checkbox"> Accept new referrals</label>
<div class="offerPair">
<label>Inviter days<input id="inviterDays" type="number" min="1" max="90" required></label>
<label>Friend days<input id="friendDays" type="number" min="1" max="90" required></label></div>
<small>Choose 1–90 days each. If the inviter’s subscription expires, their reward waits for their next paid plan.</small>
<button class="primary">Save referral settings</button>
<strong id="referralStats"></strong></form>
</div>
<section class="card formCard"><h2>Coupon usage</h2><p>Pending QR codes reserve a use. Pausing a code keeps existing payment amounts unchanged.</p><div id="couponRows"></div></section>
</div>`;
export const offerAdminStyle=`
#offerAdmin,.offerPair{display:grid;gap:14px;min-width:0;grid-template-columns:minmax(0,1fr)}
.offerPair{grid-template-columns:repeat(2,minmax(0,1fr))}
#offerAdmin .refSwitch{display:flex;align-items:center;gap:10px}
#referralOn{width:20px;min-height:20px;accent-color:var(--teal)}
#couponName{text-transform:uppercase}
#couponRows{max-height:360px;overflow:auto}
.couponLine{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.couponLine small{display:block}
#offerAdmin input,#offerAdmin select{min-width:0;max-width:100%}
#offerAdmin button{white-space:normal}
@media(max-width:370px){.offerPair{grid-template-columns:minmax(0,1fr)}}
`;
export const offerAdminClient=String.raw`
let programVersion=0,offerRequest=0;
function clearOffers(){
  offerRequest++;$("offerAdmin").hidden=true;$("couponRows").replaceChildren();
  $("createCoupon").reset();$("referralForm").reset();$("offerAdminStatus").textContent="";
}
function showPrograms(data,updateProgram=true){
  const box=$("couponRows");box.replaceChildren();
  for(const c of data.coupons){
    const line=el("div",null,"couponLine"),info=el("div"),expired=c.expires_at<=now();
    info.append(el("strong",c.code+" · "+dollars(c.cents)+" off"),
      el("small",(c.plan==="all"?"All paid plans":planName(c.plan))+" · "+date(c.expires_at-1)+" · "+(expired?"Expired":c.enabled?"Enabled":"Paused")));
    const count=el("div");
    count.append(el("strong",c.paid+" / "+c.max_uses+" paid"),el("small",(c.reserved-c.paid)+" pending"));
    line.append(info,count);
    if(!expired)line.append(btn(c.enabled?"Pause":"Enable",()=>saveOfferAction({action:"toggle",code:c.code,enabled:!c.enabled})));
    box.append(line);
  }
  if(!data.coupons.length)box.append(el("p","No codes yet."));
  const s=data.program;
  if(updateProgram){
    programVersion=s.revision;$("referralOn").checked=!!s.enabled;
    $("inviterDays").value=s.inviter_days;$("friendDays").value=s.friend_days;
  }
  $("referralStats").textContent=data.stats.accepted+" accepted · "+data.stats.paid+" paid";
  $("offerAdmin").hidden=false;$("offerAdminStatus").textContent="";
}
async function loadOffers(){
  const n=++offerRequest;
  try{
    const data=await api("admin/offers");
    if(active&&n===offerRequest&&data.program)showPrograms(data);
  }catch(e){
    if(n===offerRequest){$("offerAdmin").hidden=true;$("offerAdminStatus").textContent=e.message}
  }
}
async function saveOfferAction(body){
  const n=++offerRequest,data=await api("admin/offers","POST",body);
  if(active&&n===offerRequest){
    showPrograms(data,body.action==="settings");
    notice(body.action==="settings"?"Referral settings saved.":"Discount code saved.")
  }
}
$("couponPlan").onchange=()=>{
  $("couponCents").max=({"1m":"1.48","3m":"3.98"})[$("couponPlan").value]||"0.88";
};
$("createCoupon").onsubmit=action(async()=>{
  const expiresAt=Date.parse($("couponUntil").value+"T00:00:00+07:00")/1000+86400;
  await saveOfferAction({action:"create",code:$("couponName").value,plan:$("couponPlan").value,expiresAt,
    limit:Number($("couponLimit").value),cents:Math.round(Number($("couponCents").value)*100)});
  $("createCoupon").reset();$("couponPlan").onchange();
});
$("referralForm").onsubmit=action(()=>saveOfferAction({action:"settings",revision:programVersion,
  enabled:$("referralOn").checked,inviterDays:Number($("inviterDays").value),friendDays:Number($("friendDays").value)}));
`;
