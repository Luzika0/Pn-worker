import { HttpError } from "./accounts";
import { randomHex } from "./crypto";
import * as khpay from "./khpay";
import {dueForCheck,sweep} from "./reconciliation";
import {billingReady,sellerPrice,invoiceKey,invoiceSQL,validQuantity,settlePurchase} from "./reseller-billing";

type Order={kind?:string;id:string;owner:string;quantity:number;unit_cents:number;transaction_id:string|null;
  expires_at:number;paid_at:number|null;closed:string|null;checked_at:number};
const now=()=>Math.floor(Date.now()/1000);
function summary(o:Order){
  return {id:o.id,kind:o.kind,quantity:o.quantity,bonus:o.kind==="credit"?0:Math.floor(o.quantity/10),amount:o.unit_cents*o.quantity,
    state:o.paid_at?"paid":o.closed??(o.expires_at<=now()?"expired":"pending")};
}

async function find(db:D1Database,id:string,owner?:string){
  const sql=await billingReady(db)?`SELECT o.*,CASE WHEN i.kind='renew' AND o.paid_at IS NOT NULL AND p.id IS NULL AND d.id IS NULL
    THEN 'credit' ELSE i.kind END AS kind FROM reseller_orders o LEFT JOIN reseller_intents i ON i.order_id=o.id
    LEFT JOIN reseller_periods p ON p.id=o.id LEFT JOIN reseller_debits d ON d.id=o.id WHERE o.id=?`:"SELECT * FROM reseller_orders WHERE id=?";
  const order=await db.prepare(sql).bind(id).first<Order>();
  if(!order||(owner!==undefined&&order.owner!==owner))throw new HttpError(404,"Unknown purchase");
  return order;
}
export async function buy(db:D1Database,key:khpay.Merchant,base:string,owner:string,b:Record<string,unknown>){
  if(!await billingReady(db))throw new HttpError(503,"Calendar billing upgrade required.");
  const kind=b.kind===undefined?"new":b.kind;
  if(kind!=="new"&&kind!=="renew"&&kind!=="credit")throw new HttpError(400,"Invalid order type.");
  const p=await sellerPrice(db,owner);
  if(b.revision!==p.revision)throw new HttpError(409,"Pricing changed. Refresh to see the new quote.");
  const previous=kind==="renew"?invoiceKey(b):null;
  const deposit=kind==="credit"&&b.amountCents!==undefined;
  const n=deposit?1:validQuantity(b.quantity);
  const unit=deposit?b.amountCents:p.cents;
  if(typeof unit!=="number"||!Number.isSafeInteger(unit)||unit<1||unit>100000)
    throw new HttpError(400,"Top up between $0.01 and $1,000.");
  await key.route?.prepare();
  const id="rs_"+randomHex(10);
  const [order]=await db.batch([db.prepare(`INSERT INTO reseller_orders(id,owner,quantity,unit_cents,created_at,expires_at)
    SELECT ?,owner,?,?,unixepoch(),unixepoch()+60 FROM reseller_rates WHERE owner=? AND enabled=1
    AND revision=?
    AND NOT EXISTS(SELECT 1 FROM reseller_orders WHERE owner=? AND closed IS NULL AND paid_at IS NULL AND expires_at>unixepoch())
    AND (? IS NULL OR EXISTS(${invoiceSQL}))
    RETURNING id`).bind(id,n,unit,owner,p.revision,owner,previous,owner,previous,n),
    db.prepare("INSERT INTO reseller_intents(order_id,kind,previous_id) SELECT id,?,? FROM reseller_orders WHERE id=?")
      .bind(kind,previous,id)]);
  if(!order.results.length)throw new HttpError(409,"Refresh and finish any pending payment first.");
  try{
    const qr=await khpay.generate(key,base,id,{label:kind==="credit"?"Reseller wallet deposit":(kind==="renew"?"Renew ":"Buy ")+n+" reseller IPs",cents:n*unit},"/reseller");
    const bound=await db.prepare(`UPDATE reseller_orders SET transaction_id=?,expires_at=unixepoch()+?
      WHERE id=? AND transaction_id IS NULL AND closed IS NULL
      AND NOT EXISTS(SELECT 1 FROM portal_khpay WHERE transaction_id=?) RETURNING id`)
      .bind(qr.transaction_id,qr.expires_in,id,qr.transaction_id).first();
    if(!bound)throw new HttpError(409,"Payment registration failed");
    return {id,...qr};
  }catch(error){
    await db.prepare("UPDATE reseller_orders SET closed='failed' WHERE id=? AND transaction_id IS NULL").bind(id).run();
    throw error;
  }
}
async function verify(db:D1Database,key:khpay.Merchant,o:Order,scheduled=false){
  if(o.paid_at)return summary(o);
  if(!o.transaction_id)throw new HttpError(409,"Payment registration pending");
  const state=await khpay.check(key,o.transaction_id,o.id,o.quantity*o.unit_cents).catch(async error=>{
    if(scheduled)await db.prepare(`UPDATE reseller_orders SET checked_at=unixepoch()
      WHERE id=? AND checked_at=? AND transaction_id=? AND paid_at IS NULL AND closed IS NULL`)
      .bind(o.id,o.checked_at,o.transaction_id).run();
    throw error;
  });
  if(state==="paid"){
    await settlePurchase(db,o);
  }else{
    await db.prepare(`UPDATE reseller_orders SET checked_at=unixepoch(),closed=coalesce(closed,?)
      WHERE id=? AND paid_at IS NULL`).bind(state==="pending"?(now()>o.expires_at+600?"expired":null):state,o.id).run();
  }
  return summary(await find(db,o.id));
}
export async function resumePurchase(db:D1Database,key:khpay.Merchant,id:string,owner:string){
  const order=await find(db,id,owner);
  if(!order.transaction_id||summary(order).state!=="pending")throw new HttpError(409,"This QR is no longer active. Check payment history.");
  await key.route?.prepare();
  // The original QR can settle or expire while the Container wakes up.
  const current=await find(db,id,owner);
  if(current.transaction_id!==order.transaction_id||summary(current).state!=="pending")
    throw new HttpError(409,"This QR is no longer active. Check payment history.");
  return {payment_url:khpay.hostedUrl(order.transaction_id),transaction_id:order.transaction_id};
}
export async function checkPurchase(db:D1Database,key:khpay.Merchant,id:string,owner:string,tx:unknown){
  const o=await find(db,id,owner);
  if(tx!==undefined&&tx!==o.transaction_id)throw new HttpError(409,"Payment reference mismatch");
  return verify(db,key,o);
}
export async function purchaseEvent(db:D1Database,key:khpay.Merchant,event:{id:string;tx:string;amount:number;event:string}){
  const o=await find(db,event.id);
  if(!o.transaction_id)throw new HttpError(503,"Payment registration pending");
  if(o.transaction_id!==event.tx||o.quantity*o.unit_cents!==event.amount)throw new HttpError(409,"Payment mismatch");
  const result=await verify(db,key,o);
  if(event.event==="payment.paid"&&result.state!=="paid")throw new HttpError(503,"Awaiting payment verification");
}
export async function reconcilePurchases(db:D1Database,key:khpay.Merchant){
  const rows=await db.prepare(`SELECT * FROM reseller_orders WHERE paid_at IS NULL AND transaction_id IS NOT NULL
    AND closed IS NULL AND ${dueForCheck("reseller")} AND created_at>unixepoch()-86400
    ORDER BY checked_at,created_at LIMIT 10`).all<Order>();
  const failed=await sweep(rows.results,o=>verify(db,key,o,true));
  if(failed)console.warn("[KHPAY] Reseller payment check pending",{failed});
}
