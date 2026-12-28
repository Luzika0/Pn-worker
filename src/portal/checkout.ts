import {couponCode,eligibleCoupon,offersReady,rewardStatements} from "./offers";
import {purchaseEvent,reconcilePurchases} from "./reseller-pay";
import { HttpError } from "./accounts";
import { randomHex } from "./crypto";
import type { Plan } from "./plans";
import * as khpay from "./khpay";
import {dueForCheck,sweep} from "./reconciliation";

export interface CheckoutEnv {
  paymentRoute?:khpay.Merchant["route"];
  KHPAY_MODE?:string;
  KHPAY_API_KEY?:string;
  KHPAY_WEBHOOK_SECRET?:string;
}

export function configured(env:CheckoutEnv){
  return !!env.KHPAY_API_KEY?.trim() && !!env.KHPAY_WEBHOOK_SECRET?.trim();
}
export function merchant(env:CheckoutEnv):khpay.Merchant{
  if(!configured(env))throw new HttpError(503,"KHPAY is not configured");
  return {key:env.KHPAY_API_KEY!.trim(),route:env.paymentRoute};
}

type Order={
  id:string;list_cents:number;coupon:string|null;offers:number;telegram_sub:string;state:"pending"|"paid";amount_cents:number;transaction_id:string|null;
  expires_at:number;closed:"expired"|"failed"|"cancelled"|null;checked_at:number;
};
const selectOrder=(offers:boolean)=>`SELECT ${offers?"c.coupon,c.list_cents,1":"NULL AS coupon,c.amount_cents AS list_cents,0"} AS offers,c.id,c.telegram_sub,c.amount_cents,c.state,c.checked_at,k.transaction_id,k.expires_at,k.closed
  FROM ${offers?"portal_priced":"portal_checkouts"} c JOIN portal_khpay k ON k.order_id=c.id WHERE c.environment='live'`;
const now=()=>Math.floor(Date.now()/1000);
async function find(db:D1Database,id:string,owner?:string):Promise<Order>{
  const order=await db.prepare(selectOrder(await offersReady(db))+" AND c.id=?").bind(id).first<Order>();
  if(!order||(owner!==undefined&&order.telegram_sub!==owner))throw new HttpError(404,"Order not found");
  return order;
}

export async function createOrder(db:D1Database,env:CheckoutEnv,owner:string,plan:Plan,origin:string,rawCoupon?:unknown){
  if(plan.id==="1m"&&!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='portal_stamp_month'").first())
    throw new HttpError(503,"Calendar-month checkout is unavailable until the database upgrade.");
  const code=rawCoupon===undefined?null:couponCode(rawCoupon);
  if(code&&!await offersReady(db))throw new HttpError(503,"Offers unavailable.");
  const key=merchant(env);
  await key.route?.prepare();
  const id=randomHex(10),t=now();
  // Reserve before requesting a QR. Concurrent taps for the same plan share
  // one outstanding order. The local order ID also keys KHPAY idempotency.
  const statements=[
    db.prepare(`INSERT INTO portal_checkouts(id,telegram_sub,plan_id,amount_cents,created_at,callback_hash,candidate_uuid,environment)
      SELECT ?,telegram_sub,?,?,?,'khpay',?,'live' FROM portal_members m
      WHERE telegram_sub=? AND vpn_uuid IS NULL
      AND NOT EXISTS (SELECT 1 FROM portal_managed p WHERE p.telegram_sub=m.telegram_sub AND p.blocked=1)
      AND NOT EXISTS (SELECT 1 FROM portal_checkouts c JOIN portal_khpay k ON c.id=k.order_id
        WHERE c.telegram_sub=m.telegram_sub AND c.plan_id=? AND c.state='pending'
        AND k.closed IS NULL AND k.expires_at>?)
      ${code?"AND EXISTS("+eligibleCoupon+" AND p.plan IN ('all',?) AND p.cents<?)":""} RETURNING id`)
      .bind(id,plan.id,plan.cents,t,crypto.randomUUID(),owner,plan.id,t,...(code?[code,owner,plan.id,plan.cents]:[])),
    db.prepare("INSERT INTO portal_khpay(order_id,expires_at) SELECT id,? FROM portal_checkouts WHERE id=?").bind(t+30,id)
  ];
  if(code)statements.push(db.prepare(`INSERT INTO portal_coupon_orders(order_id,code,discount)
    SELECT c.id,p.code,p.cents FROM portal_checkouts c CROSS JOIN portal_coupons p
    WHERE c.id=? AND p.code=? RETURNING discount`).bind(id,code));
  const batch=await db.batch<{discount:number}>(statements);
  if(!batch[0].results.length){
    const old=await db.prepare(selectOrder(await offersReady(db))+` AND c.telegram_sub=? AND c.plan_id=? AND c.state='pending'
      AND k.closed IS NULL AND k.expires_at>? AND NOT EXISTS(SELECT 1 FROM portal_managed WHERE telegram_sub=? AND blocked=1)
      AND EXISTS(SELECT 1 FROM portal_members WHERE telegram_sub=? AND vpn_uuid IS NULL)`)
      .bind(owner,plan.id,t,owner,owner).first<Order>();
    if(old&&old.coupon!==code)throw new HttpError(409,"A QR with different pricing is pending. Check or cancel it first.");
    if(code&&!old)throw new HttpError(409,"Coupon unavailable for this plan or already used.");
    if(!old?.transaction_id)throw new HttpError(409,"Checkout unavailable or already starting. Refresh before retrying.");
    return {id:old.id,transaction_id:old.transaction_id,payment_url:khpay.hostedUrl(old.transaction_id),expires_in:old.expires_at-t};
  }
  try {
    const cents=plan.cents-(code?batch[2].results[0].discount:0);
    if(!Number.isSafeInteger(cents)||cents<=0)throw new HttpError(409,"Invalid checkout price.");
    const qr=await khpay.generate(key,origin,id,{label:plan.label,cents});
    const bound=await db.prepare(`UPDATE portal_khpay SET transaction_id=?,expires_at=?
      WHERE order_id=? AND transaction_id IS NULL AND closed IS NULL RETURNING order_id`)
      .bind(qr.transaction_id,now()+qr.expires_in,id).first();
    if(!bound)throw new HttpError(409,"Could not register payment");
    return {id,...qr};
  } catch(error) {
    await db.prepare("UPDATE portal_khpay SET closed='failed' WHERE order_id=? AND transaction_id IS NULL").bind(id).run();
    throw error;
  }
}

function summary(order:Order){
  return {id:order.id,state:order.state==="paid"?"paid":order.closed??(order.expires_at<=now()?"expired":"pending")};
}

async function verify(db:D1Database,env:CheckoutEnv,order:Order,scheduled=false){
  if(order.state==="paid")return summary(order);
  if(!order.transaction_id)throw new HttpError(409,"Checkout has no transaction yet");
  const state=await khpay.check(merchant(env),order.transaction_id,order.id,order.amount_cents).catch(async error=>{
    if(scheduled)await db.prepare(`UPDATE portal_checkouts SET checked_at=unixepoch()
      WHERE id=? AND checked_at=? AND state='pending' AND EXISTS
      (SELECT 1 FROM portal_khpay WHERE order_id=? AND transaction_id=? AND closed IS NULL)`)
      .bind(order.id,order.checked_at,order.id,order.transaction_id).run();
    throw error;
  });
  const t=now();
  // The existing D1 trigger grants or renews exactly once in this same write.
  if(state==="paid"){
    const settle=db.prepare(`UPDATE portal_checkouts SET state='paid',paid_at=?,checked_at=?
      WHERE id=? AND state='pending' AND environment='live' AND amount_cents=?
      AND EXISTS(SELECT 1 FROM portal_khpay WHERE order_id=? AND transaction_id=?)`)
      .bind(t,t,order.id,order.list_cents,order.id,order.transaction_id);
    if(order.offers)await db.batch([settle,...rewardStatements(db,order.id,t)]);
    else await settle.run();
  }else{
    await db.prepare("UPDATE portal_checkouts SET checked_at=? WHERE id=? AND state='pending'").bind(t,order.id).run();
    if(state!=="pending"||t>order.expires_at+600)
      await db.prepare("UPDATE portal_khpay SET closed=? WHERE order_id=? AND closed IS NULL")
        .bind(state==="cancelled"?"cancelled":"expired",order.id).run();
  }
  return summary(await find(db,order.id));
}

export async function customerOrder(db:D1Database,env:CheckoutEnv,id:string,owner:string,action:string,tx?:unknown){
  const order=await find(db,id,owner);
  if(tx!==undefined && tx!==order.transaction_id)throw new HttpError(409,"Payment reference mismatch");
  if(order.state==="paid"||order.closed)return summary(order);
  const result=await verify(db,env,order);
  if(action==="expire"&&result.state==="pending"&&order.transaction_id){
    await khpay.expire(merchant(env),order.transaction_id);
    await db.prepare("UPDATE portal_khpay SET closed='cancelled' WHERE order_id=? AND closed IS NULL").bind(id).run();
    return summary(await find(db,id,owner));
  }
  return result;
}

// Some hosted returns include only the provider transaction ID. Never check an
// arbitrary provider transaction or disclose another customer's order.
export async function customerReturn(db:D1Database,env:CheckoutEnv,owner:string,tx:unknown){
  if(typeof tx!=="string"||!khpay.transactionId.test(tx))throw new HttpError(400,"Invalid transaction ID");
  const order=await db.prepare(selectOrder(await offersReady(db))+" AND c.telegram_sub=? AND k.transaction_id=?").bind(owner,tx).first<Order>();
  if(!order)throw new HttpError(404,"Order not found");
  return customerOrder(db,env,order.id,owner,"check",tx);
}

export async function webhook(db:D1Database,env:CheckoutEnv,headers:Headers,raw:Uint8Array<ArrayBuffer>){
  merchant(env);
  const event=await khpay.signedEvent(headers,raw,env.KHPAY_WEBHOOK_SECRET!);
  if(!event)return;
  if(event.id.startsWith("rs_"))return purchaseEvent(db,merchant(env),event);
  const order=await find(db,event.id);
  if(!order.transaction_id)throw new HttpError(503,"Payment registration pending");
  if(order.transaction_id!==event.tx||order.amount_cents!==event.amount)throw new HttpError(409,"Payment mismatch");
  if(order.state==="paid")return;
  // Never trust a callback or a return query as proof, even for signed events.
  const result=await verify(db,env,order);
  if(event.event==="payment.paid"&&result.state!=="paid")throw new HttpError(503,"Awaiting payment verification");
}

export async function reconcilePayments(db:D1Database,env:CheckoutEnv){
  if(!configured(env))return;
  const t=now();
  const rows=await db.prepare(selectOrder(await offersReady(db))+` AND c.state='pending' AND k.closed IS NULL AND k.transaction_id IS NOT NULL
    AND ${dueForCheck("customer")} AND c.created_at>? ORDER BY c.checked_at,c.created_at LIMIT 10`).bind(t-86400).all<Order>();
  const failed=await sweep(rows.results,row=>verify(db,env,row,true));
  if(failed)console.warn("[KHPAY] Pending transaction verification failed",{failed});
  await reconcilePurchases(db,merchant(env)).catch(error=>{if(!/no such table: (main\.)?reseller_orders/i.test(String(error)))throw error;});
}
