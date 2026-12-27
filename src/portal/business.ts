import {offersReady} from "./offers";
import { HttpError } from "./accounts";

const offset = 7 * 3600;
const monthOf = (seconds:number) => new Date((seconds+offset)*1000).toISOString().slice(0,7);

function period(value:unknown,now:number){
  const month = value ?? monthOf(now);
  if(typeof month!=="string" || !/^20\d\d-(0[1-9]|1[012])$/.test(month))
    throw new HttpError(400,"Choose a valid month.");
  const start = Date.parse(month+"-01T00:00:00+07:00")/1000;
  const next = monthOf(start+32*86400);
  return {month,start,end:Date.parse(next+"-01T00:00:00+07:00")/1000,next};
}

export async function setCosts(db:D1Database,body:Record<string,unknown>){
  const {cents,month}=body;
  if(typeof month!=="string"||typeof cents!=="number"||!Number.isSafeInteger(cents)||cents<0||cents>1e9)
    throw new HttpError(400,"Enter monthly costs from $0 to $10,000,000.");
  period(month,0);
  await db.prepare(`INSERT INTO business_costs(month,cents,updated_at) VALUES(?,?,unixepoch())
    ON CONFLICT(month) DO UPDATE SET cents=excluded.cents,updated_at=excluded.updated_at`).bind(month,cents).run();
  return {ok:true};
}

export async function resellerUsage(db:D1Database,owner:string,now=Math.floor(Date.now()/1000)){
  const {month,start}=period(null,now);
  // Return the current Cambodia month plus enough history for a rolling 30-day chart.
  const date=(seconds:number)=>new Date((seconds+offset)*1000).toISOString().slice(0,10);
  const today=date(now),first=date(Math.min(start,now-29*86400));
  try{
    const {results:days}=await db.prepare("SELECT day,bytes FROM business_reseller_daily WHERE owner=? AND day BETWEEN ? AND ? ORDER BY day")
      .bind(owner,first,today).all<{day:string;bytes:number}>();
    const bytes=days.reduce((sum,d)=>sum+(d.day.startsWith(month)?d.bytes:0),0);
    return {month,bytes,today,days};
  }catch(e){
    if(/no such table: (main\.)?business_reseller_daily/i.test(String(e)))return null;
    throw e;
  }
}

export async function businessReport(db:D1Database,value:unknown,now=Math.floor(Date.now()/1000)){
  const {month,start,end,next}=period(value,now);
  const [cost,daily,sellers]=await db.batch<Record<string,unknown>>([
    db.prepare("SELECT cents FROM business_costs WHERE month=?").bind(month),
    db.prepare(`SELECT date(paid_at,'unixepoch','+7 hours') AS day,
      sum(CASE WHEN kind='plan' THEN cents ELSE 0 END) AS plans,
      sum(CASE WHEN kind='slots' THEN cents ELSE 0 END) AS slots,count(*) AS sales
      FROM ${await offersReady(db)?"portal_net_sales":"business_sales"} WHERE paid_at>=? AND paid_at<? GROUP BY day ORDER BY day DESC`).bind(start,end),
    db.prepare(`WITH usage AS (SELECT owner,sum(bytes) AS bytes FROM business_reseller_daily
      WHERE day>=? AND day<? GROUP BY owner),
      purchases AS (SELECT owner,sum(quantity*unit_cents) AS cents FROM reseller_orders
      WHERE paid_at>=? AND paid_at<? GROUP BY owner)
      SELECT s.owner,m.display_name AS name,s.enabled,s.purchased,s.allocated,
        coalesce(u.bytes,0) AS bytes,coalesce(p.cents,0) AS cents
      FROM reseller_balance s JOIN portal_members m ON m.telegram_sub=s.owner
      LEFT JOIN usage u ON u.owner=s.owner LEFT JOIN purchases p ON p.owner=s.owner
      ORDER BY bytes DESC,cents DESC,s.owner`).bind(month+"-01",next+"-01",start,end)
  ]);
  let plans=0,slots=0,sales=0;
  for(const d of daily.results){
    plans+=Number(d.plans);slots+=Number(d.slots);sales+=Number(d.sales);
  }
  const costs=cost.results.length?Number(cost.results[0].cents):null;
  return {month,plans,slots,sales,revenue:plans+slots,costs,profit:costs===null?null:plans+slots-costs,
    daily:daily.results,sellers:sellers.results};
}
