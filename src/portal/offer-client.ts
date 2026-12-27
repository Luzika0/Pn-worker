export const offerCards=`
<section class="card" id="inviteCard" hidden aria-live="polite"></section>
<div id="dealBox" hidden>
<label for="dealCode" data-km="កូដបញ្ចុះតម្លៃ">Discount code</label>
<div class="dealLine">
<input id="dealCode" maxlength="24" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="WELCOME">
<button id="applyCode" class="soft" data-km="ប្រើកូដ">Apply code</button>
<button id="dropCode" class="soft" hidden data-km="ដកចេញ">Remove</button>
</div><p id="dealInfo" role="status"></p>
</div>`;
export const offerStyles=`
#inviteCard{background:linear-gradient(110deg,#fff7e9,white);display:grid;gap:12px}
#inviteCard h2,#inviteCard p,#dealBox p{margin:0}
#inviteCard button{justify-self:start}
#dealBox{padding:18px;border:1px solid #c7e1e3;background:white;border-radius:18px}
#dealBox label{font-weight:800}
.dealLine{display:flex;align-items:center;flex-wrap:wrap;gap:9px;margin-top:10px}
#dealBox input,#inviteCard input{min-width:0;width:100%;flex:1 1 165px;border:1px solid #bdd9d7;border-radius:12px;background:white;font:inherit;font-size:16px;padding:10px 12px}
#dealCode{text-transform:uppercase}#dealInfo:not(:empty){margin-top:12px;color:#00645f}
.plan .was{color:#85501a;font-size:14px}.plan del{margin-right:8px}
`;
export const offerClient=String.raw`
let deal=null,invitation="";
function readInvitation(){
try{
 const code=new URLSearchParams(location.hash.slice(1)).get("invite");
 if(code&&/^[a-f0-9]{24}$/.test(code)){
  sessionStorage.setItem("pn-invite",JSON.stringify({code,until:Date.now()+3600000}));
  history.replaceState(null,"",location.pathname+location.search)
 }
 const saved=JSON.parse(sessionStorage.getItem("pn-invite")||"null");
 if(saved?.until>Date.now()&&/^[a-f0-9]{24}$/.test(saved.code))invitation=saved.code;
}catch{}
}
readInvitation();
window.addEventListener("hashchange",()=>{
 if(!location.hash.startsWith("#invite="))return;
 readInvitation();
 if(profile)showBenefits(profile);
});
function forgetInvite(){invitation="";try{sessionStorage.removeItem("pn-invite")}catch{}}
function clearDeals(){
 deal=null;$("dealCode").value="";$("dealInfo").textContent="";
 $("inviteCard").replaceChildren();$("dealBox").hidden=$("inviteCard").hidden=true
}
const applies=id=>deal&&(deal.plan==="all"||deal.plan===id);
function showBenefits(p){
 const o=p.offers,section=$("inviteCard");section.replaceChildren();section.hidden=true;
 $("dealBox").hidden=!p.paymentsEnabled||(!o?.coupons&&!deal);
 $("dealCode").disabled=!!deal;$("applyCode").hidden=!!deal;$("dropCode").hidden=!deal;
 $("dealInfo").textContent=deal?deal.code+" · "+money(deal.cents)+t(" off "," បញ្ចុះតម្លៃ ")+
   (deal.plan==="all"?t("all paid plans","គ្រប់គម្រោងបង់ប្រាក់"):planName(p.plans.find(a=>a.id===deal.plan))):"";
 if(!o)return;
 const s=o.program;
 if(o.paid||o.promised)forgetInvite();
 const share=s.enabled&&o.paid&&o.active,accept=s.enabled&&!o.paid&&!o.promised&&invitation;
 if(!share&&!accept&&!o.promised&&!o.earned&&!o.banked)return;
 section.hidden=false;
 section.append(element("h2",accept?t("You’re invited","អ្នកត្រូវបានអញ្ជើញ"):t("Referral rewards","រង្វាន់ណែនាំមិត្តភក្តិ")));
 const terms=(a,b)=>t("You get "+a+" extra VPN days. Your friend gets "+b+" after the first verified plan payment.",
   "អ្នកទទួលបាន "+a+" ថ្ងៃបន្ថែម។ មិត្តរបស់អ្នកទទួលបាន "+b+" ថ្ងៃ ក្រោយការទូទាត់គម្រោងលើកដំបូងបានជោគជ័យ។");
 if(accept){
  section.append(element("p",terms(s.friend_days,s.inviter_days)));
  const actions=element("div",undefined,"dealLine");
  actions.append(button(t("Accept invitation","ទទួលការអញ្ជើញ"),async()=>{
    p.offers=await api("/offers","POST",{action:"accept",code:invitation,revision:s.revision});forgetInvite();showBenefits(p)
  }),button(t("Dismiss","បិទ"),()=>{forgetInvite();showBenefits(p)},"soft"));
  section.append(actions)
 }
 if(o.promised)section.append(element("p",t("Invitation accepted. Extra days on your first paid plan · ","បានទទួលការអញ្ជើញ។ ចំនួនថ្ងៃបន្ថែមលើគម្រោងបង់ប្រាក់ដំបូង · ")+o.promised));
 if(share){
  section.append(element("p",terms(s.inviter_days,s.friend_days)));
  if(!o.invite)section.append(button(t("Create invitation link","បង្កើតតំណអញ្ជើញ"),async()=>{
   p.offers=await api("/offers","POST",{action:"invite"});showBenefits(p)
  }));
  else{
   const line=element("div",undefined,"dealLine"),input=element("input");
   input.value=location.origin+"/portal#invite="+o.invite;input.readOnly=true;input.setAttribute("aria-label","Invitation link");
   line.append(input,button(t("Copy invitation","ចម្លងតំណអញ្ជើញ"),async()=>{
    try{await navigator.clipboard.writeText(input.value);notice(t("Invitation copied.","បានចម្លងតំណអញ្ជើញ។"))}catch{input.select()}
   }));
   section.append(line)
  }
 }
 if(o.earned||o.banked||share)section.append(element("small",o.friends+t(" paid referrals · "," មិត្តបានបង់ប្រាក់ · ")+o.earned+t(" days added · "," ថ្ងៃបានបន្ថែម · ")+o.banked+t(" waiting for your next paid plan"," ថ្ងៃសម្រាប់គម្រោងបង់ប្រាក់បន្ទាប់")));
}
$("applyCode").onclick=()=>run($("applyCode"),async()=>{
 deal=await api("/offers","POST",{action:"quote",code:$("dealCode").value});
 $("dealCode").value=deal.code;billing(profile)
});
$("dealCode").onkeydown=e=>{if(e.key==="Enter")$("applyCode").click()};
$("dropCode").onclick=()=>{if(!busy){deal=null;$("dealCode").value="";billing(profile)}};
`;
