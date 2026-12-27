import {offerAdminPanel,offerAdminStyle,offerAdminClient} from "./offer-admin";
import {alertsCard} from "./alerts-ui";

export const businessPanel=`<section id="businessView" hidden aria-label="Business reports">
<div class="bizHeading"><label>Reporting month · Cambodia<input type="month" id="reportMonth" aria-label="Reporting month"></label>
<button id="reloadReport">Load report</button></div>
<p id="reportStatus" role="status"></p>
<div id="reportBody" hidden>
<div class="bizGrid">
<div class="card"><span>Verified revenue</span><strong id="bizRevenue"></strong><small id="bizSales"></small></div>
<div class="card"><span>VPN plans</span><strong id="bizPlans"></strong><small>Direct payments</small></div>
<div class="card"><span>Reseller purchases</span><strong id="bizSlots"></strong><small>Monthly IPs and prepaid credit</small></div>
<div class="card"><span>Estimated profit</span><strong id="bizProfit"></strong><small id="bizCosts"></small></div>
</div>
<div class="bizSplit">
<form class="card formCard" id="costForm">
<h2>Monthly costs</h2>
<p>Include hosting, network fees, payment fees and other expenses. Profit uses only the costs you enter.</p>
<label>Total expenses in USD<input id="monthlyCost" type="number" min="0" max="10000000" step="0.01" inputmode="decimal" placeholder="0.00" required></label>
<button class="primary">Save monthly costs</button>
</form>
<details class="card" id="dailyDetail" open><summary>Daily revenue</summary><div id="dailyRevenue"></div></details>
</div>
<section class="card formCard">
<div class="bizHeading"><h2>Reseller traffic</h2><input type="search" placeholder="Find a reseller" id="bizSearch" aria-label="Find a reseller"></div>
<p>Settled uploads and downloads since tracking began. Sales cover the selected month. Slot counts are current.</p>
<div id="bizSellers"></div>
<div class="bizHeading"><button id="bizPrev">Previous</button><span id="bizRange"></span><button id="bizNext">Next</button></div>
</section>
</div>
${offerAdminPanel}
${alertsCard(true)}
</section>`;

export const businessStyle=`${offerAdminStyle}
#businessView,#reportBody,.bizSplit,.bizGrid{display:grid;gap:16px;min-width:0;grid-template-columns:minmax(0,1fr)}
#businessView h2,#businessView p{margin:0}
#businessView p:empty{display:none}
.bizGrid{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.bizGrid .card,#dailyDetail{padding:clamp(14px,2vw,22px);min-width:0;overflow-wrap:anywhere}
.bizGrid strong{font-size:clamp(20px,2vw,30px);display:block;margin:6px 0;letter-spacing:-.04em}
.bizGrid .card:first-child{background:#103940;color:white}
.bizGrid .card:first-child small{color:#aff3ec}
.bizGrid .card:last-child{background:#fff7e9;border-color:#ffd391}
.bizGrid span,#dailyDetail summary{font-weight:800}
.bizSplit{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)}
.bizHeading{display:flex;align-items:end;justify-content:space-between;flex-wrap:wrap;gap:10px}
.bizHeading input{max-width:240px;min-width:0}
#dailyDetail summary{cursor:pointer;font-size:17px}
#dailyRevenue{max-height:235px;overflow:auto}
.bizDay,.bizSeller{display:grid;align-items:center;gap:10px;padding:13px 0;border-bottom:1px solid var(--line);grid-template-columns:2fr 1fr 1fr 1fr}
.bizSeller>*{overflow-wrap:anywhere;min-width:0}
.bizSeller small{display:block}
.bizDay{grid-template-columns:1fr 1fr auto;font-size:13px}
.bizDay progress{width:100%;accent-color:#008277}
#reportStatus{color:var(--teal)}
@media(max-width:1000px){#views{flex-wrap:wrap}}
@media(max-width:790px){.bizGrid,.bizSeller{grid-template-columns:repeat(2,minmax(0,1fr))}.bizSplit{grid-template-columns:minmax(0,1fr)}}
@media(max-width:500px){.bizGrid{font-size:13px}.bizHeading input,.bizHeading label{max-width:100%}.bizGrid .card{padding:11px}.bizGrid strong{font-size:19px}}
`;

export const businessClient=String.raw`${offerAdminClient}
let reportVersion=0,report=null,bizPage=0;
const dollars=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
function clearReport(){
  reportVersion++;report=null;$("reportBody").hidden=true;
  for(const id of ["dailyRevenue","bizSellers","bizRevenue","bizSales","bizSlots","bizPlans","bizProfit","bizCosts","reportStatus"])$(id).replaceChildren();
  $("monthlyCost").value=$("bizSearch").value="";
}
function showSellers(){
  if(!report)return;
  const q=$("bizSearch").value.toLowerCase().trim();
  const list=report.sellers.filter(s=>s.name.toLowerCase().includes(q)||s.owner.includes(q));
  const pageSize=8,start=bizPage*pageSize,box=$("bizSellers");
  box.replaceChildren();
  for(const s of list.slice(start,start+pageSize)){
    const row=el("div",null,"bizSeller");
    const cell=(text,hint)=>{const wrap=el("div");wrap.append(el("strong",text),el("small",hint));row.append(wrap)};
    cell(s.name,(s.enabled?"ID ":"Suspended · ")+s.owner);
    cell(trafficSize(s.bytes),"Traffic");cell(dollars(s.cents),"Reseller payments");cell(s.allocated+" / "+s.purchased,"Slots allocated");
    box.append(row);
  }
  $("bizRange").textContent=list.length?(start+1)+"–"+Math.min(start+pageSize,list.length)+" of "+list.length:"No resellers";
  $("bizPrev").disabled=!bizPage;$("bizNext").disabled=start+pageSize>=list.length;
}
async function loadReport(){
  const version=++reportVersion,month=$("reportMonth").value;
  report=null;$("reportBody").hidden=true;$("reportStatus").textContent="Loading report…";
  try{
    const r=await api("admin/business"+(month?"?month="+encodeURIComponent(month):""));
    if(version!==reportVersion||!active)return;
    report=r;$("reportMonth").value=r.month;
    $("bizRevenue").textContent=dollars(r.revenue);$("bizSales").textContent=r.sales+" verified payments";
    $("bizPlans").textContent=dollars(r.plans);$("bizSlots").textContent=dollars(r.slots);
    $("bizProfit").textContent=r.profit===null?"—":dollars(r.profit);
    $("bizCosts").textContent=r.costs===null?"Enter expenses below":dollars(r.costs)+" in costs";
    $("monthlyCost").value=r.costs===null?"":(r.costs/100).toFixed(2);
    const box=$("dailyRevenue"),peak=Math.max(1,...r.daily.map(d=>d.plans+d.slots));
    box.replaceChildren();
    for(const day of r.daily){
      const row=el("div",null,"bizDay"),bar=el("progress");
      bar.max=peak;bar.value=day.plans+day.slots;bar.setAttribute("aria-label","Revenue relative to best day");
      row.append(el("span",day.day.slice(5)),bar,el("strong",dollars(day.plans+day.slots)));
      box.append(row)
    }
    if(!r.daily.length)box.append(el("p","No verified payments this month."));
    bizPage=0;showSellers();$("reportBody").hidden=false;$("reportStatus").textContent="";
  }catch(e){if(version===reportVersion)$("reportStatus").textContent=e.message}
}
$("bizSearch").oninput=()=>{bizPage=0;showSellers()};
$("bizPrev").onclick=()=>{bizPage--;showSellers()};
$("bizNext").onclick=()=>{bizPage++;showSellers()};
$("reportMonth").onchange=$("reloadReport").onclick=()=>loadReport();
$("costForm").onsubmit=action(async()=>{
  if(!report||report.month!==$("reportMonth").value)throw Error("Reload the selected month.");
  const month=report.month,cents=Math.round(Number($("monthlyCost").value)*100);
  await api("admin/business","PUT",{month,cents});
  if(!active)return;
  notice("Monthly costs saved for "+month+".");
  if(month===$("reportMonth").value)await loadReport()
});
`;
