import {HttpError} from "./accounts";

type Body=Record<string,unknown>;
type Term={id:string;root_id:string;owner:string;quantity:number;ends_at:number;anchor_day:number};
type Order={id:string;transaction_id:string|null;owner:string;quantity:number;unit_cents:number};
const offset=7*3600;

export async function billingReady(db:D1Database){
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name='reseller_invoices'").first();
}
export async function sellerPrice(db:D1Database,owner:string){
  const row=await db.prepare("SELECT cents,revision,custom FROM reseller_rates WHERE owner=?")
    .bind(owner).first<{cents:number;revision:string|number;custom:number}>();
  if(!row)throw new HttpError(404,"Reseller not found.");
  return row;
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

// The customer portal also uses monthlyPeriod for its independent 1-month plan.
// Reseller purchases instead end at the next midnight on the first in Cambodia.
export function nextFirst(at:number){
  const d=new Date((at+offset)*1000);
  return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)/1000-offset;
}

// Only paid IPs roll into the invoice. Keep reminders and the account card
// on the same balance, including partial payments and individual rates.
export const renewalBalances=`SELECT v.owner,v.due_at,v.paid,v.quantity-v.paid AS outstanding,
    (v.quantity-v.paid)*r.cents AS amount_cents,w.credit_cents,r.cents,a.max_cents
  FROM reseller_invoices v JOIN reseller_wallet w USING(owner) JOIN reseller_rates r USING(owner)
  LEFT JOIN reseller_wallet_rules a USING(owner)
  WHERE w.enabled=1 AND v.quantity>v.paid AND NOT EXISTS (
    SELECT 1 FROM reseller_orders o JOIN reseller_intents i ON i.order_id=o.id
    WHERE o.owner=v.owner AND o.paid_at IS NULL AND o.closed IS NULL AND o.expires_at>unixepoch()
    AND (i.kind='credit' OR i.previous_id='bill:'||v.due_at||':'||v.paid)
  )`;

export const upcomingShortfalls=`SELECT owner,due_at,amount_cents,credit_cents FROM (${renewalBalances})
  WHERE due_at=(SELECT following FROM reseller_clock) AND credit_cents<amount_cents`;

export async function upcomingShortfall(db:D1Database,owner:string){
  return db.prepare(`SELECT due_at,amount_cents,credit_cents FROM (${upcomingShortfalls}) WHERE owner=?`)
    .bind(owner).first<{due_at:number;amount_cents:number;credit_cents:number}>();
}

export async function billingDashboard(db:D1Database,owner:string){
  const [account,invoices,charges,coverage]=await db.batch<Record<string,unknown>>([
    db.prepare(`SELECT w.credit_cents,c.lifetime,c.confirmed,c.monthly,c.observed,c.first_day,k.following,r.max_cents
      FROM reseller_wallet w JOIN reseller_capacity c USING(owner) CROSS JOIN reseller_clock k
      LEFT JOIN reseller_wallet_rules r ON r.owner=w.owner WHERE w.owner=?`).bind(owner),
    db.prepare(`SELECT due_at,quantity,paid FROM reseller_invoices WHERE owner=? AND quantity>0 ORDER BY due_at`).bind(owner),
    db.prepare(`SELECT quantity,unit_cents,method,charged_at,ends_at FROM reseller_debits
      WHERE owner=? AND method<>'qr' UNION ALL
      SELECT p.quantity,p.unit_cents,p.method,p.charged_at,p.ends_at FROM reseller_periods p
      JOIN reseller_orders o ON o.id=p.root_id WHERE o.owner=? AND p.method IN ('credit','auto')
      ORDER BY charged_at DESC LIMIT 25`).bind(owner,owner),
    // Active coverage and invoices are different. A migrated term may
    // already be funded past next month's boundary. Never re-price it.
    db.prepare(`SELECT ends_at,sum(quantity) AS quantity,sum(slots) AS slots FROM (
      SELECT p.ends_at,p.quantity,p.slots FROM reseller_coverage p CROSS JOIN reseller_clock k
        WHERE p.owner=? AND p.starts_at<=k.observed AND k.observed<p.ends_at
      UNION ALL
      SELECT d.ends_at,d.quantity,d.quantity+d.quantity/10 FROM reseller_debits d CROSS JOIN reseller_clock k
        WHERE d.owner=? AND d.method='buy' AND d.ends_at=k.following
      UNION ALL
      SELECT d.ends_at,sum(d.quantity),sum(d.quantity)+sum(d.quantity)/10 FROM reseller_debits d CROSS JOIN reseller_clock k
        WHERE d.owner=? AND d.method<>'buy' AND d.ends_at=k.following GROUP BY d.ends_at
    ) GROUP BY ends_at ORDER BY ends_at`).bind(owner,owner,owner)
  ]);
  return {...account.results[0],invoices:invoices.results,charges:charges.results,coverage:coverage.results};
}

export function validQuantity(n:unknown):number{
  if(typeof n!=="number"||!Number.isSafeInteger(n)||n<1||n>10000)
    throw new HttpError(400,"Choose 1 to 10,000 IPs.");
  return n;
}
export function invoiceKey(b:Body){
  if(typeof b.due!=="number"||!Number.isSafeInteger(b.due)||b.due<1||
     typeof b.paid!=="number"||!Number.isSafeInteger(b.paid)||b.paid<0)
    throw new HttpError(400,"Refresh the monthly invoice.");
  return "bill:"+b.due+":"+b.paid;
}
export const invoiceSQL=`SELECT 1 FROM reseller_invoices v WHERE v.owner=?
  AND 'bill:'||v.due_at||':'||v.paid=? AND v.quantity-v.paid>=? AND v.due_at<=v.observed+259200`;
const noPending=`NOT EXISTS(SELECT 1 FROM reseller_intents i JOIN reseller_orders r ON r.id=i.order_id
  WHERE r.owner=v.owner AND i.previous_id='bill:'||v.due_at||':'||v.paid AND r.paid_at IS NULL
    AND r.closed IS NULL AND r.expires_at>unixepoch())`;

// A QR payment for a stale or already-paid bill stays in the wallet. Otherwise
// the credit and matching debit commit together, exactly once per QR order.
export async function settlePurchase(db:D1Database,o:Order){
  const ready=await billingReady(db);
  const hasTerms=ready||await db.prepare("SELECT 1 FROM sqlite_master WHERE name='reseller_intents'").first();
  const intent=hasTerms?await db.prepare(`SELECT i.kind,i.previous_id,p.id,p.root_id,p.ends_at,p.anchor_day
    FROM reseller_intents i LEFT JOIN reseller_periods p ON p.id=i.previous_id WHERE i.order_id=?`)
    .bind(o.id).first<Term & {kind:string;previous_id:string|null}>():null;
  const paid=ready?await db.prepare("SELECT observed FROM reseller_clock").first<number>("observed"):Math.floor(Date.now()/1000);
  if(!paid)throw new HttpError(503,"Billing clock unavailable.");
  const batch=[db.prepare(`UPDATE reseller_orders SET paid_at=?,checked_at=unixepoch(),closed=NULL
      WHERE id=? AND transaction_id=? AND quantity=? AND unit_cents=? AND paid_at IS NULL`)
      .bind(paid,o.id,o.transaction_id,o.quantity,o.unit_cents)];
  if(intent?.kind==="renew"&&intent.previous_id?.startsWith("bill:")){
    const due=Number(intent.previous_id.split(":")[1]);
    batch.push(db.prepare(`INSERT INTO reseller_debits(id,owner,quantity,unit_cents,method,starts_at,ends_at,charged_at)
      SELECT o.id,o.owner,o.quantity,o.unit_cents,'qr',v.due_at,?,o.paid_at
      FROM reseller_orders o JOIN reseller_intents i ON i.order_id=o.id JOIN reseller_invoices v ON v.owner=o.owner
      WHERE o.id=? AND o.paid_at=? AND v.quantity-v.paid>=o.quantity
        AND i.previous_id='bill:'||v.due_at||':'||v.paid
      ON CONFLICT(id) DO NOTHING`).bind(nextFirst(due),o.id,paid));
  }else if(intent&&intent.kind!=="credit"){
    // Keep in-flight old QR renewals valid during rollout.
    const previous=intent.kind==="renew"?intent:undefined;
    if(previous&&!previous.id)throw new HttpError(409,"Renewal reference unavailable.");
    const {start,end,day}=previous||!ready?monthlyPeriod(paid,previous):{start:paid,end:nextFirst(paid),day:1};
    batch.push(db.prepare(`INSERT INTO reseller_periods
      (id,root_id,previous_id,starts_at,ends_at,anchor_day,quantity,unit_cents,method,charged_at)
      SELECT o.id,?,?,?,?,?,o.quantity,o.unit_cents,i.kind,o.paid_at
      FROM reseller_orders o JOIN reseller_intents i ON o.id=i.order_id
      WHERE o.id=? AND o.paid_at=? AND (i.kind='new' OR EXISTS(
        SELECT 1 FROM reseller_terms t WHERE t.id=i.previous_id AND t.owner=o.owner AND t.quantity>=o.quantity))
      ON CONFLICT DO NOTHING`).bind(previous?.root_id??o.id,previous?.id??null,start,end,day,o.id,paid));
  }
  await db.batch(batch);
}

export async function billingAction(db:D1Database,owner:string,b:Body){
  if(b.action==="disable"){
    await db.prepare("DELETE FROM reseller_wallet_rules WHERE owner=?").bind(owner).run();
    return {enabled:false};
  }
  const p=await sellerPrice(db,owner);
  if(b.revision!==p.revision)throw new HttpError(409,"Price changed. Refresh before paying.");
  if(b.action==="enable"){
    const saved=await db.prepare(`INSERT INTO reseller_wallet_rules(owner,max_cents)
      SELECT owner,? FROM reseller_rates WHERE owner=? AND enabled=1 AND revision=?
      ON CONFLICT(owner) DO UPDATE SET max_cents=excluded.max_cents RETURNING owner`)
      .bind(p.cents,owner,p.revision).first();
    if(!saved)throw new HttpError(409,"Refresh before enabling auto-renewal.");
    return {enabled:true};
  }
  const n=validQuantity(b.quantity);
  if((b.action!=="buy"&&b.action!=="renew")||typeof b.requestId!=="string"||!/^[-a-f0-9]{36}$/i.test(b.requestId))
    throw new HttpError(400,"Invalid wallet request.");
  const renew=b.action==="renew";
  const key=renew?invoiceKey(b):null;
  if(!renew&&(typeof b.until!=="number"||!Number.isSafeInteger(b.until)))throw new HttpError(400,"Check purchase date.");
  // Validate the displayed period, version, and remaining USD in the same write.
  const saved=await db.prepare(`INSERT INTO reseller_debits(id,owner,quantity,unit_cents,method,starts_at,ends_at,charged_at)
    SELECT ?,w.owner,?,?,?,${renew?"v.due_at,?":"k.observed,k.following"},k.observed
    FROM reseller_wallet w JOIN reseller_rates r ON r.owner=w.owner CROSS JOIN reseller_clock k
    ${renew?"JOIN reseller_invoices v ON v.owner=w.owner":""}
    WHERE w.owner=? AND w.enabled=1 AND w.credit_cents>=?
      AND r.revision=?
      AND ${renew?`'bill:'||v.due_at||':'||v.paid=? AND v.quantity-v.paid>=? AND v.due_at<=k.observed+259200 AND ${noPending}`:"k.following=?"}
    ON CONFLICT(id) DO NOTHING RETURNING quantity,unit_cents`)
    .bind("wallet:"+b.requestId,n,p.cents,b.action,...(renew?[nextFirst(b.due as number)]:[]),
      owner,n*p.cents,p.revision,...(renew?[key,n]:[b.until])).first();
  if(!saved)throw new HttpError(409,"Refresh your balance and check any pending payment.");
  return saved;
}

export async function autoRenew(db:D1Database){
  if(!await billingReady(db))return;
  // Retry throughout grace, including after a top-up. A deliberate partial
  // renewal suppresses automation for that month. Never spend a partial balance.
  await db.prepare(`INSERT INTO reseller_debits(id,owner,quantity,unit_cents,method,starts_at,ends_at,charged_at)
    SELECT 'auto:'||v.owner||':'||v.due_at,v.owner,v.quantity,r.cents,'auto',v.due_at,k.following,k.observed
    FROM reseller_invoices v JOIN reseller_wallet_rules a ON a.owner=v.owner
    JOIN reseller_wallet w ON w.owner=v.owner JOIN reseller_rates r ON r.owner=v.owner CROSS JOIN reseller_clock k
    WHERE v.due_at=k.first_day AND k.observed<k.first_day+172800 AND v.paid=0 AND v.quantity>0
      AND w.enabled=1 AND a.max_cents>=r.cents AND w.credit_cents>=v.quantity*r.cents AND ${noPending}
    ORDER BY v.owner LIMIT 100
    ON CONFLICT(id) DO NOTHING`).run();
}
