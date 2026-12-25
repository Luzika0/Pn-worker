import { base64, hmac512 } from "./crypto";
import type { Plan } from "./plans";
export const PAYWAY_SANDBOX="https://checkout-sandbox.payway.com.kh";
export const PAYWAY_LIVE="https://checkout.payway.com.kh";
export type PaymentEnvironment="sandbox"|"live";
const paywayOrigin=(mode:PaymentEnvironment)=>mode==="live"?PAYWAY_LIVE:PAYWAY_SANDBOX;
const PAYMENT_PATH="/api/payment-gateway/v1/payments/";
const ORDER_ID=/^[a-f0-9]{20}$/;
const PURCHASE_FIELDS=["req_time","merchant_id","tran_id","amount","items","shipping","firstname","lastname","email","phone","type","payment_option","return_url","cancel_url","continue_success_url","return_deeplink","currency","custom_fields","return_params","payout","lifetime","additional_params","google_pay_token","skip_success_page","credit_narration","debit_narration"] as const;
export function requestTime(date=new Date()):string {return date.toISOString().replace(/[-:T]/g,"").slice(0,14);}
export function dollars(cents:number):string{return (cents/100).toFixed(2);}
export async function purchaseForm(merchant:string,secret:string,orderId:string,plan:Plan,origin:string,callbackKey:string,date=new Date(),mode:PaymentEnvironment="sandbox"){
  if(!ORDER_ID.test(orderId)||!merchant||!secret||!callbackKey)throw new Error("payments unavailable");
  const fields:Record<string,string>={req_time:requestTime(date),merchant_id:merchant,tran_id:orderId,amount:dollars(plan.cents),type:"purchase",payment_option:"abapay_khqr",currency:"USD",return_url:base64(new TextEncoder().encode(origin+"/api/portal/payway/notify/"+orderId+"/"+callbackKey)),cancel_url:origin+"/portal",continue_success_url:origin+"/portal",lifetime:"15"};
  fields.hash=await hmac512(secret,PURCHASE_FIELDS.map(k=>fields[k]??"").join(""));
  return {action:paywayOrigin(mode)+PAYMENT_PATH+"purchase",fields};
}
function cents(value:unknown):number{
  if(typeof value!=="number"&&typeof value!=="string")return -1;
  const text=String(value);
  if(!/^\d+(?:\.\d{1,2})?$/.test(text))return -1;
  const [a,b=""]=text.split(".");
  const n=Number(a)*100+Number(b.padEnd(2,"0"));
  return Number.isSafeInteger(n)?n:-1;
}
export function approvedPayment(value:unknown,id:string,expectedCents:number):boolean{
  if(!value||typeof value!=="object")return false;
  const result=value as {status?:{code?:unknown;tran_id?:unknown};data?:{payment_status_code?:unknown;payment_status?:unknown;original_amount?:unknown;total_amount?:unknown;payment_amount?:unknown;payment_currency?:unknown;refund_amount?:unknown;discount_amount?:unknown}};
  const d=result.data;
  return result.status?.code==="00"&&result.status.tran_id===id&&!!d&&d.payment_status_code===0&&d.payment_status==="APPROVED"&&d.payment_currency==="USD"&&cents(d.original_amount)===expectedCents&&cents(d.total_amount)===expectedCents&&cents(d.payment_amount)===expectedCents&&cents(d.refund_amount)===0&&cents(d.discount_amount)===0;
}
export async function checkPayment(merchant:string,secret:string,id:string,amount:number,request:typeof fetch=fetch,mode:PaymentEnvironment="sandbox"):Promise<boolean>{
  if(!ORDER_ID.test(id))return false;
  const req_time=requestTime();
  const hash=await hmac512(secret,req_time+merchant+id);
  const r=await request(paywayOrigin(mode)+PAYMENT_PATH+"check-transaction-2",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({req_time,merchant_id:merchant,tran_id:id,hash}),redirect:"manual",signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw new Error("PayWay verification unavailable");
  return approvedPayment(await r.json(),id,amount);
}
