export const performancePanel=String.raw`
<section id="performanceView" hidden>
 <div class="pfBar"><p id="pfTime" role="status">Loading…</p><a href="/admin/infrastructure">Relay health →</a></div>
 <div id="pfBody"></div>
</section>`;

export const performanceStyle=String.raw`
@media(min-width:931px) and (max-width:1000px){#views{flex-wrap:wrap}}
#performanceView,#pfBody,.pfSection{display:grid;gap:16px;min-width:0}
#performanceView{overflow-wrap:anywhere}
.pfBar{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.pfBar a{font-weight:800;color:var(--teal)}
.pfSection{padding:clamp(14px,2vw,23px);align-content:start}
.pfSection h2{font-size:18px}
.pfMetrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(145px,100%),1fr));gap:10px}
.pfStat{background:var(--muted);padding:13px;border-radius:12px;min-width:0}
.pfStat strong{display:block;letter-spacing:-.035em;font-size:clamp(19px,2vw,26px);margin:3px 0}
.pfStat:first-child{background:#0c4249;color:white}
.pfStat:first-child small{color:#c7eeeb}
.pfRow{display:grid;grid-template-columns:minmax(115px,1.45fr) repeat(3,minmax(0,1fr));gap:12px;align-items:center;border-top:1px solid var(--line);padding:11px 0}
.pfRow strong{display:block}
.pfRow>div:not(:first-child){text-align:right}
.pfList .pfRow:last-child{padding-bottom:0}
.pfSection select{max-width:100%;font-weight:700}
.pfChart{width:100%;height:110px;display:block}
.pfKey{display:flex;flex-wrap:wrap;gap:5px 18px}
.pfKey b{font-size:13px}.pfKey b:before{content:"";display:inline-block;width:9px;height:9px;border-radius:2px;background:#00857d;margin-right:5px}
.pfKey b:nth-child(2):before{background:#284b71}.pfKey b:last-child:before{background:#ee942b}
.pfDim{color:var(--text);font-size:12px}
@media(max-width:620px){
 .pfMetrics{grid-template-columns:repeat(2,minmax(0,1fr))}
 .pfRow{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
 .pfRow>div:first-child{grid-column:1/-1;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
 .pfRow>div:not(:first-child){text-align:left}
 .pfRow strong{font-size:13px}.pfRow small{font-size:11px}
 .pfStat{padding:10px}.pfSection{gap:12px}
}
@media(max-width:345px){.pfStat strong{font-size:16px}.pfRow{gap:4px}}
`;

export const performanceClient=String.raw`
let perfVersion=0,perfSort="bytes";
function clearPerformance(){
 perfVersion++;$("pfBody").replaceChildren();$("pfTime").textContent="";
}
async function loadPerformance(){
 const version=++perfVersion;
 $("pfTime").textContent="Checking sessions…";
 try{
  const d=await api("admin/performance");
  if(!active||version!==perfVersion||view!=="performance")return;
  renderPerformance(d);
  $("pfTime").textContent="Session data updated "+date(d.now,true)+" · GMT+7";
 }catch{
  if(active&&version===perfVersion){
   $("pfTime").textContent="Could not refresh performance. Try again.";
   $("pfBody").replaceChildren()
  }
 }
}
function renderPerformance(d){
 const body=$("pfBody"),h=d.history;
 body.replaceChildren();
 const number=(n,digits=1)=>n==null?"—":n.toLocaleString("en-US",{maximumFractionDigits:digits});
 const ms=n=>n==null?"—":number(n,2)+" ms";
 const size=n=>n<1000?number(n)+" B":n<1e6?number(n/1e3)+" KB":n<1e9?number(n/1e6)+" MB":number(n/1e9,2)+" GB";
 function section(title){
  const node=el("section",null,"card pfSection"),bar=el("div",null,"pfBar");
  bar.append(el("h2",title));node.append(bar);body.append(node);return node
 }
 function metrics(node,items){
  const group=el("div",null,"pfMetrics");
  for(const [label,value,caption] of items){
   const stat=el("div",null,"pfStat");stat.append(el("small",label),el("strong",value),el("small",caption));group.append(stat)
  }
  node.append(group)
 }
 function row(list,cells){
  const line=el("div",null,"pfRow");
  for(const [caption,value] of cells){
   const cell=el("div");cell.append(el("small",caption),el("strong",value));line.append(cell)
  }
  list.append(line)
 }
 const live=section("VPN sessions");
 metrics(live,[["Open sessions",number(d.active),"Active reservations"],["Sessions per second",number(d.closes/300,2),"Estimated from closes"],["Closed sessions",number(d.closes),"Last 5 min"],["D1 statements",number(d.statements,2),"Est. per session"]]);
 live.append(el("small","Recent totals use settled leases by deadline. The D1 estimate includes admission, renewal and settlement. It excludes retries and other queries."));
 const top=section("Most active accounts"),sort=el("select");
 sort.setAttribute("aria-label","Rank accounts by");
 for(const [key,title] of [["bytes","Most bandwidth"],["closes","Most closed sessions"],["active","Most open sessions"]])sort.add(new Option(title,key));
 sort.value=perfSort;top.firstChild.append(sort);
 const accountsList=el("div",null,"pfList");top.append(accountsList);
 function drawAccounts(){
  accountsList.replaceChildren();perfSort=sort.value;
  for(const a of d.top[perfSort])row(accountsList,[[a.kind,a.name],["Data · 5 min",size(a.bytes)],["Closes · 5 min",number(a.closes)],["Open",number(a.active)]]);
  if(!accountsList.children.length)accountsList.append(el("p","No matching sessions in this window."))
 }
 sort.onchange=drawAccounts;drawAccounts();
 top.append(el("small","High session counts may include parallel connections from one device. Cloudflare CPU is measured per request and cannot be attributed to individual accounts here."));
 const relays=section("Relay servers"),q=d.quality;
 metrics(relays,[["Early UDP 443 closes",number(q.early??0),"Last 15 min"],["Early DNS closes",number(q.dns??0),"Last 15 min"],["Relay switches",number(q.switches??0),"Last 15 min"],["Failed upgrades",number(q.failures??0),"Last 15 min"]]);
 const nodes=el("div",null,"pfList");
 for(const n of d.nodes)row(nodes,[[n.fresh?n.region:"Check heartbeat",n.name],["VPS CPU",n.fresh&&n.cpu!=null?number(n.cpu)+"%":"—"],["Sessions",n.fresh?number(n.sessions):"—"],["Throughput",n.fresh?number(n.speed)+" Mbps":"—"]]);
 if(nodes.children.length)relays.append(nodes);
 const history=section("Worker CPU · 24 hours");
 if(!h){history.append(el("p","No Cloudflare snapshot yet. Run the performance report to import a completed day."));return}
 history.append(el("p","Snapshot ending "+date(d.end,true)+" GMT+7. Refresh updates sessions and relay data. CPU changes on the next report import."));
 const w=h.ws,rate=(n,total)=>total?number(100*n/total,2)+"%":"—";
 metrics(history,[["CPU per GB",d.cpuPerGB==null?"—":number(d.cpuPerGB/1000,2)+" s","VPN CPU ÷ settled GB"],["Average CPU",ms(w.cpuMs/w.count),"/ws requests"],["Median CPU",ms(w.median),"50th percentile"],["P99 CPU",ms(w.p99),"99th percentile"]]);
 history.append(el("small",number(w.count)+" /ws CPU observations · "+number(h.outcomes.exceededCpu)+" CPU limit events · "+number(h.outcomes.exception)+" exceptions · "+number(h.outcomes.loadShed)+" load shed. Estimates include previous releases in the same window."));
 const network=section("Settled traffic · "+size(d.bytes));
 const chart=document.createElementNS("http://www.w3.org/2000/svg","svg");
 chart.setAttribute("class","pfChart");chart.setAttribute("role","img");chart.setAttribute("aria-label","Hourly settled data by route");chart.setAttribute("viewBox","0 0 720 110");chart.setAttribute("preserveAspectRatio","none");
 const peak=Math.max(1,...d.hours.map(x=>x.bytes)),totals=[0,0,0];
 for(const x of d.hours){
  const amounts=[x.worker,x.vps,x.bytes-x.worker-x.vps];let y=110;
  amounts.forEach((bytes,i)=>{
   totals[i]+=bytes;const rect=document.createElementNS(chart.namespaceURI,"rect"),height=bytes/peak*108;y-=height;
   for(const [key,v] of Object.entries({x:3+30*((x.hour-h.start)/3600),y,width:24,height,fill:["#00857d","#284b71","#ee942b"][i]}))rect.setAttribute(key,String(v));
   const label=document.createElementNS(chart.namespaceURI,"title");label.textContent=date(x.hour,true)+" · "+["Worker","VPS","Container"][i]+" · "+size(bytes);
   rect.append(label);chart.append(rect)
  })
 }
 const key=el("div",null,"pfKey");["Worker","VPS","Container"].forEach((k,i)=>key.append(el("b",k+" "+size(totals[i]))));
 const axis=el("div",null,"pfBar pfDim");axis.append(el("span",date(h.start,true)),el("span",date(d.end,true)));
 network.append(key,chart,axis,el("small","Each bar is one hour. VPS includes UDP and fallback. The traffic split does not measure CPU."));
 const issues=section("Session quality · 24 hours");
 const samples=Object.values(h.sessions),sum=k=>samples.reduce((s,x)=>s+x[k],0),count=sum("count");
 metrics(issues,[["Mean session",count?number(sum("duration")/count/1000)+" s":"—",number(count)+" sampled closes"],["No data transferred",rate(sum("empty"),count),"Sampled closes"],["TCP timeout logs",number(h.timeouts),"/ws"],["WebSocket error logs",number(h.wsErrors),"/ws"]]);
 if(h.reasons)issues.append(el("p","Zero-byte sample · "+number(h.reasons.peer_closed)+" peer closes · "+number(h.reasons.timeout)+" timeouts · "+number(h.reasons.websocket_error)+" WebSocket errors"));
 issues.append(el("small","Log entries can be sampled or suppressed. A zero-byte session can indicate a retry, a canceled request or a connection that never received data."));
 const places=section("Cloudflare locations");
 const list=el("div",null,"pfList");
 for(const x of h.edges)row(list,[[number(x.count)+" requests",x.name],["Median CPU",ms(x.median)],["Admission",ms(x.timing?.admissionMs)],["Setup",ms(x.timing?.totalMs)]]);
 places.append(list,el("small","Admission and setup show elapsed time from sampled connections under one second, including network waits. A dash means no timing sample."));
}
`;
