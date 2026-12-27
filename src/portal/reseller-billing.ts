import {HttpError} from "./accounts";

type Body=Record<string,unknown>;
type Term={id:string;root_id:string;owner:string;quantity:number;ends_at:number;anchor_day:number};
type Order={id:string;transaction_id:string|null;owner:string;quantity:number;unit_cents:number};
const time=()=>Math.floor(Date.now()/1000);
const offset=7*3600;
const priceSQL="coalesce((SELECT cents FROM reseller_pricing WHERE id=1),15)";

export async function billingReady(db:D1Database){
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name='reseller_funding'").first();
}
export async function price(db:D1Database){
  return await db.prepare("SELECT cents,revision FROM reseller_pricing WHERE id=1")
    .first<{cents:number;revision:number}>()??{cents:15,revision:0};
}

// Use Phnom Penh calendar dates. Keep a Jan 31 anchor through a short February.
// An unpaid gap restarts the anniversary on the day access is restored.
export function monthlyPeriod(paid:number,previous?:Pick<Term,"ends_at"|"anchor_day">){
  const continuing=previous&&paid<=previous.ends_at;
  const start=continuing?previous.ends_at:paid;
  const local=new Date((start+offset)*1000);
  const day=continuing?previous.anchor_day:local.getUTCDate();
  local.setUTCMonth(local.getUTCMonth()+2,0);
  local.setUTCDate(Math.min(day,local.getUTCDate()));
  return {start,end:local.getTime()/1000-offset,day};
}

export async function billingDashboard(db:D1Database,owner:string){
  const [account,terms,charges]=await db.batch<Record<string,unknown>>([
    db.prepare(`SELECT w.credit_cents,c.lifetime FROM reseller_wallet w JOIN reseller_capacity c USING(owner)
      WHERE w.owner=?`).bind(owner),
    db.prepare(`SELECT t.id,t.quantity,t.starts_at,t.ends_at,t.max_cents,t.unit_cents,
      o.paid_at AS purchased_at,p.quantity AS previous_quantity
      FROM reseller_terms t JOIN reseller_orders o ON t.root_id=o.id
      LEFT JOIN reseller_periods p ON p.id=t.previous_id
      WHERE t.owner=? ORDER BY t.ends_at,t.id`).bind(owner),
    db.prepare(`SELECT p.quantity,p.unit_cents,p.method,p.charged_at,p.ends_at FROM reseller_periods p
      JOIN reseller_orders o ON o.id=p.root_id WHERE o.owner=? AND p.method IN ('credit','auto')
      ORDER BY p.charged_at DESC,p.id LIMIT 25`).bind(owner)
  ]);
  return {...account.results[0],terms:terms.results,charges:charges.results};
}

export async function renewalTarget(db:D1Database,owner:string,id:unknown,quantity:number){
  if(typeof id!=="string"||id.length>64)throw new HttpError(400,"Choose a monthly purchase.");
  const term=await db.prepare(`SELECT * FROM reseller_terms WHERE id=? AND owner=?
    AND ends_at<=unixepoch()+259200 AND quantity>=?`).bind(id,owner,quantity).first<Term>();
  if(!term)throw new HttpError(409,"Check quantity and renewal date. Renewals open 3 days before expiry.");
  return term;
}

// A legacy checkout has no intent and remains lifetime. Commit a verified
// payment and its term together, even on concurrent webhook and return requests.
export async function settlePurchase(db:D1Database,o:Order){
  const intent=await billingReady(db)?await db.prepare(`SELECT i.kind,p.id,p.root_id,p.ends_at,p.anchor_day
    FROM reseller_intents i LEFT JOIN reseller_periods p ON p.id=i.previous_id WHERE i.order_id=?`)
    .bind(o.id).first<Term & {kind:string}>():null;
  const paid=time();
  const batch=[db.prepare(`UPDATE reseller_orders SET paid_at=?,checked_at=unixepoch(),closed=NULL
      WHERE id=? AND transaction_id=? AND quantity=? AND unit_cents=? AND paid_at IS NULL`)
      .bind(paid,o.id,o.transaction_id,o.quantity,o.unit_cents)];
  if(intent&&intent.kind!=="credit"){
    const previous=intent.kind==="renew"?intent:undefined;
    if(previous&&!previous.id)throw new HttpError(409,"Renewal reference unavailable.");
    const {start,end,day}=monthlyPeriod(paid,previous);
    batch.push(db.prepare(`INSERT INTO reseller_periods
      (id,root_id,previous_id,starts_at,ends_at,anchor_day,quantity,unit_cents,method,charged_at)
      SELECT o.id,?,?,?, ?,?,o.quantity,o.unit_cents,i.kind,o.paid_at
      FROM reseller_orders o JOIN reseller_intents i ON o.id=i.order_id
      WHERE o.id=? AND o.paid_at=? AND (i.kind='new' OR EXISTS(
        SELECT 1 FROM reseller_terms t WHERE t.id=i.previous_id AND t.owner=o.owner AND t.quantity>=o.quantity))
      ON CONFLICT DO NOTHING`).bind(previous?.root_id??o.id,previous?.id??null,start,end,day,o.id,paid));
  }
  await db.batch(batch);
}

// No mutable balance. The conditional append checks consent, current price,
// ownership, available cents and the unique predecessor in the same write.
const noPending=`NOT EXISTS(SELECT 1 FROM reseller_intents i JOIN reseller_orders r ON r.id=i.order_id
  WHERE i.previous_id=t.id AND r.paid_at IS NULL AND r.closed IS NULL AND r.expires_at>unixepoch())`;
function charge(db:D1Database,t:Term,paid:number,manual?:{quantity:number;cents:number;revision:number}){
  const {start,end,day}=monthlyPeriod(paid,t);
  const quantity=manual?"?":`min(t.quantity,w.credit_cents / ${priceSQL})`;
  const eligibility=manual?
    `t.ends_at<=unixepoch()+259200 AND ?<=t.quantity AND w.credit_cents>=?
    AND ${priceSQL}=? AND coalesce((SELECT revision FROM reseller_pricing WHERE id=1),0)=?`:
    `t.ends_at BETWEEN unixepoch()-300 AND unixepoch()+300 AND t.max_cents>=${priceSQL} AND w.credit_cents>=${priceSQL}`;
  return db.prepare(`INSERT INTO reseller_periods
    (id,root_id,previous_id,starts_at,ends_at,anchor_day,quantity,unit_cents,method,charged_at)
    SELECT ?,t.root_id,t.id,?,?,?,${quantity},${priceSQL},?,? FROM reseller_terms t JOIN reseller_wallet w USING(owner)
    WHERE t.id=? AND t.owner=? AND w.enabled=1 AND ${eligibility} AND ${noPending}
    ON CONFLICT(previous_id) DO NOTHING RETURNING quantity,unit_cents`)
    .bind(crypto.randomUUID(),start,end,day,...(manual?[manual.quantity]:[]),manual?"credit":"auto",
      paid,t.id,t.owner,...(manual?[manual.quantity,manual.quantity*manual.cents,manual.cents,manual.revision]:[]));
}

export async function billingAction(db:D1Database,owner:string,b:Body){
  if(typeof b.period!=="string"||b.period.length>64)throw new HttpError(400,"Choose a purchase.");
  if(b.action==="disable"){
    const removed=await db.prepare(`DELETE FROM reseller_autopay WHERE root_id IN
      (SELECT root_id FROM reseller_terms WHERE id=? AND owner=?) RETURNING root_id`).bind(b.period,owner)
      .first();
    if(!removed)throw new HttpError(409,"Refresh this purchase.");
    return {enabled:false};
  }
  const p=await price(db);
  if(b.revision!==p.revision)throw new HttpError(409,"Price changed. Refresh before paying.");
  if(b.action==="enable"){
    const saved=await db.prepare(`INSERT INTO reseller_autopay(root_id,max_cents)
      SELECT t.root_id,? FROM reseller_terms t JOIN portal_resellers s USING(owner)
      WHERE t.id=? AND t.owner=? AND s.enabled=1 AND t.ends_at>unixepoch()
        AND coalesce((SELECT revision FROM reseller_pricing WHERE id=1),0)=?
      ON CONFLICT(root_id) DO UPDATE SET max_cents=excluded.max_cents RETURNING root_id`)
      .bind(p.cents,b.period,owner,p.revision).first();
    if(!saved)throw new HttpError(409,"Refresh this purchase before enabling auto-renewal.");
    return {enabled:true};
  }
  const n=b.quantity;
  if(b.action!=="renew"||typeof n!=="number"||!Number.isSafeInteger(n)||n<1||n>10000)
    throw new HttpError(400,"Choose a renewal quantity.");
  const term=await renewalTarget(db,owner,b.period,n);
  const row=await charge(db,term,time(),{quantity:n,...p}).first();
  if(!row)throw new HttpError(409,"Check available credit, pending payments and renewal date.");
  return row;
}

export async function autoRenew(db:D1Database){
  if(!await billingReady(db))return;
  // Run on the existing five-minute schedule. Each write rechecks the
  // remaining balance so two purchases cannot spend the same credit.
  const select=db.prepare(`SELECT t.* FROM reseller_terms t JOIN reseller_wallet w USING(owner)
    WHERE t.ends_at BETWEEN unixepoch()-300 AND unixepoch()+300 AND t.max_cents>=${priceSQL}
      AND w.enabled=1 AND w.credit_cents>=${priceSQL} AND ${noPending}
    ORDER BY t.ends_at,t.root_id LIMIT 50`);
  for(let batch=0;batch<4;batch++){
    const due=await select.all<Term>();
    if(!due.results.length)return;
    const paid=time();
    await db.batch(due.results.map(t=>charge(db,t,paid)));
    if(due.results.length<50)return;
  }
}
