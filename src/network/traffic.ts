// Byte counts are directional application payload estimates. A route never
// contains a UUID, hostname, client IP or application fingerprint.
const names = {
  tcp:"Worker TCP", doh:"Worker DNS",
  "tcp-fallback":"TCP fallback", udp:"UDP · other", "udp-443":"UDP · 443",
  "udp-dns":"UDP · DNS port", xudp:"XUDP · other", "xudp-443":"XUDP · 443",
} as const;
export type Transport=keyof typeof names;
export interface TrafficOptions {
  EGRESS_MONITOR_ENABLED?:string;
  EGRESS_MONTHLY_BUDGET_GB?:string;
  EGRESS_WARNING_PERCENT?:string;
  EGRESS_BILLING_DAY?:string;
  EGRESS_HOURLY_ALERT_GB?:string;
}
const GB=1_000_000_000;
export function routeFor(port:number,xudp=false):Transport {
  if(xudp)return port===443?"xudp-443":"xudp";
  return port===443?"udp-443":port===53?"udp-dns":"udp";
}
function setting(raw:string|undefined,min:number,max:number,fallback:number) {
  const n=Number(raw);
  return Number.isFinite(n)&&n>=min&&n<=max?n:fallback;
}

// UTC, with short months clamped to the last day of the month.
export function billingPeriod(now:number,day:number){
  const d=new Date(now*1000),y=d.getUTCFullYear(),m=d.getUTCMonth();
  const start=(month:number)=>Date.UTC(y,month,Math.min(day,new Date(Date.UTC(y,month+1,0)).getUTCDate()))/1000;
  const month=now<start(m)?m-1:m;
  return {start:start(month),end:start(month+1)};
}
type Row={route:Transport;uploaded:number;downloaded:number;current:number;previous:number};
export async function trafficReport(db:D1Database,env:TrafficOptions,now=Math.floor(Date.now()/1000)){
  if(env.EGRESS_MONITOR_ENABLED==="false")return {available:false,reason:"disabled"} as const;
  const period=billingPeriod(now,Math.floor(setting(env.EGRESS_BILLING_DAY,1,31,1)));
  const hour=Math.floor(now/3600)*3600;
  const budget=Math.round(setting(env.EGRESS_MONTHLY_BUDGET_GB,0.01,1e6,500)*GB);
  const warning=setting(env.EGRESS_WARNING_PERCENT,1,100,80);
  const spike=Math.round(setting(env.EGRESS_HOURLY_ALERT_GB,0.001,1e6,2)*GB);
  let rows:Row[];
  try{
    rows=(await db.prepare(`SELECT route,
      sum(CASE WHEN hour>=?1 THEN uploaded ELSE 0 END) AS uploaded,
      sum(CASE WHEN hour>=?1 THEN downloaded ELSE 0 END) AS downloaded,
      sum(CASE WHEN hour=?2 THEN uploaded+downloaded ELSE 0 END) AS current,
      sum(CASE WHEN hour=?3 THEN uploaded+downloaded ELSE 0 END) AS previous
      FROM vpn_traffic_hourly WHERE hour>=min(?1,?3) AND hour<=?2 GROUP BY route`)
      .bind(period.start,hour,hour-3600).all<Row>()).results;
  }catch(e){
    if(e instanceof Error&&/no such table: (?:main\.)?vpn_traffic_hourly/.test(e.message+" "+String(e.cause)))
      return {available:false,reason:"migration"} as const;
    throw e;
  }
  const vps=rows.filter(row=>row.route.startsWith("vps:")).reduce((sum,row)=>sum+row.downloaded+row.uploaded,0);
  let container=0,worker=0,current=0,previous=0;
  const routes=(Object.keys(names) as Transport[]).map(route=>{
    const row=rows.find(r=>r.route===route);
    const uploaded=row?.uploaded??0,downloaded=row?.downloaded??0;
    if(route==="tcp"||route==="doh")worker+=uploaded+downloaded;
    else{
      container+=uploaded+downloaded;
      current+=row?.current??0;
      previous+=row?.previous??0;
    }
    return {route,label:names[route],uploaded,downloaded};
  });
  const alerts:{kind:string;period:number;bytes:number}[]=[];
  if(container*100>=warning*budget)alerts.push({kind:container>=budget?"budget":"warning",period:period.start,bytes:container});
  if(current>=spike)alerts.push({kind:"spike",period:hour,bytes:current});
  if(previous>=spike)alerts.push({kind:"spike",period:hour-3600,bytes:previous});
  return {available:true,...period,container,worker,vps,current,routes,budget,warning,spike,alerts} as const;
}

export async function checkTraffic(db:D1Database,env:TrafficOptions,now:number){
  const report=await trafficReport(db,env,now);
  if(!report.available)return;
  for(const alert of report.alerts){
    const added=await db.prepare("INSERT OR IGNORE INTO vpn_traffic_alerts(period,kind,raised) VALUES(?,?,?) RETURNING kind")
      .bind(alert.period,alert.kind,now).first();
    if(added)console.warn("[VPN Egress]",alert.kind,{period:alert.period,bytes:alert.bytes});
  }
  if(now%86400<3600){
    const cutoff=now-70*86400;
    await db.batch([db.prepare("DELETE FROM vpn_traffic_hourly WHERE hour<?").bind(cutoff),
      db.prepare("DELETE FROM vpn_traffic_alerts WHERE period<?").bind(cutoff)]);
  }
}
