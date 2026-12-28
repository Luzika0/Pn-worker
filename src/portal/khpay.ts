import qr from "qrcode-generator";
import { HttpError } from "./accounts";


const API = "https://khpay.site/api/v1";
export const webhookPath = "/api/portal/khpay/webhook";
export const transactionId = /^txn_[a-zA-Z0-9_-]{1,120}$/;
type Json = Record<string,unknown>;
const object = (x:unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);
const invalid = () => new HttpError(502,"Invalid response from KHPAY. Check your payment history before trying again.");

export function cents(input:unknown):number {
  if (typeof input!=="number" && typeof input!=="string") return -1;
  const parts=/^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(input));
  return parts ? Number(parts[1])*100 + Number((parts[2]??"").padEnd(2,"0")) : -1;
}

function rejectProvider(data:Json,status:number):never {
  const code=data.code ?? data.error_code;
  // Only expose known errors. Provider payloads can contain credentials.
  if(status===429 || code==="RATE_LIMIT_EXCEEDED" || code==="PLAN_LIMIT_REACHED")
    throw new HttpError(429,"KHPAY limit reached. Try again later.");
  if(status===401 || code==="INVALID_API_KEY")
    throw new HttpError(503,"KHPAY credentials rejected. Contact the administrator.");
  if(code==="TRANSACTION_NOT_FOUND") throw new HttpError(502,"KHPAY could not find this transaction.");
  if(code==="CURRENCY_MUST_BE_USD") throw new HttpError(502,"KHPAY requires USD.");
  if(code==="GATEWAY_UNAVAILABLE")throw new HttpError(503,"KHPAY reports that ABA QR is unavailable. Try again later.");
  if(code==="MERCHANT_NOT_ALLOWED")throw new HttpError(503,"KHPAY merchant access denied. Contact the administrator.");
  if(status===403)throw new HttpError(503,"KHPAY rejected the server request. Contact the administrator.");
  throw new HttpError(503,"KHPAY is unavailable. Try again later.");
}

async function call(key:string,path:string,body?:Json,idempotency?:string):Promise<Json>{
  // Never include a provider response, credentials, transaction, or customer
  // identifiers in logs. The stage distinguishes API errors from client egress.
  const stage=path.split("/").slice(1,3).join("/");
  let status=0;
  let data:unknown, response:Response;
  try{
    response=await fetch(API+path,{
      method:body?"POST":"GET",
      headers:{Authorization:"Bearer "+key,Accept:"application/json","Content-Type":"application/json",
        ...(idempotency?{"Idempotency-Key":"pncam-"+idempotency}:{})},
      body:body?JSON.stringify(body):undefined,redirect:"manual",signal:AbortSignal.timeout(8500)
    });
    status=response.status;
    if(response.headers.get("cf-mitigated")==="challenge"){
      await response.body?.cancel();
      throw new HttpError(503,"KHPAY challenged the server request. Contact the administrator.");
    }
    if(!response.ok) {
      const error=await response.json().catch(()=>null);
      rejectProvider(object(error)?error:{},response.status);
    }
    data=await response.json();
    if(!object(data)) throw invalid();
    if(data.success===false || data.error) rejectProvider(data,response.status);
    const result=data.data??data;
    if(!object(result))throw invalid();
    return result;
  }catch(error){
    console.warn("[KHPAY] API failure",{stage,status,reason:error instanceof HttpError?error.message:status?"response":"network"});
    if(error instanceof HttpError)throw error;
    throw new HttpError(503,"KHPAY is unavailable. Check your payment history before retrying.");
  }

}

// Return an explicit allowlist only. /me can include a copy of the API key.
export async function accountStatus(key:string){
  const data=await call(key,"/me");
  const usage=object(data.usage)?data.usage:{};
  return {
    payway_link_set:data.payway_link_set===true, aba_available:data.aba_available===true,
    plan:typeof data.plan==="string"?data.plan.slice(0,60):null,
    usage:{today:typeof usage.today==="number"?usage.today:null,month:typeof usage.month==="number"?usage.month:null}
  };
}

export function hostedUrl(tx:string):string {
  if(!transactionId.test(tx))throw invalid();
  return "https://khpay.site/pay/"+tx;
}

// Use only QR data from the authenticated generate response. No arbitrary
// image URLs, remote QR generators, scripts or provider-supplied markup.
function paymentImage(data:Json){
  const image=data.qr_image??data.qr;
  if(typeof image==="string"&&image.length<=150000&&/^(?:data:image\/png;base64,)?iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(image))
    return "data:image/png;base64,"+image.slice(image.indexOf(",")+1);
  if(typeof data.qr_string==="string"&&/^000201[ -~]{10,1024}$/.test(data.qr_string)){
    try{
      const code=qr(0,"M");code.addData(data.qr_string);code.make();
      return code.createDataURL(4,16);
    }catch{ /* Keep the verified hosted URL as the fallback. */ }
  }
}

export async function generate(key:string,origin:string,id:string,plan:{label:string;cents:number},page:"/portal"|"/reseller"="/portal"){
  const result=await call(key,"/qr/generate",{
    amount:plan.cents/100,currency:"USD",note:"PN-CAM "+plan.label+" #"+id,
    success_url:origin+page+"?khpay=return&order="+id,
    cancel_url:origin+page+"?khpay=cancel&order="+id,
    callback_url:origin+webhookPath,metadata:{order_id:id}
  },id);
  const tx=result.transaction_id;
  if(typeof tx!=="string" || result.payment_url!==hostedUrl(tx) ||
    (result.amount!==undefined && cents(result.amount)!==plan.cents) ||
    (result.currency!==undefined && result.currency!=="USD") ||
    (result.source==="test" || result.test_mode===true))throw invalid();
  const expires=Number(result.expires_in??180);
  if(!Number.isInteger(expires)||expires<1||expires>3600)throw invalid();
  return {transaction_id:tx,payment_url:hostedUrl(tx),expires_in:expires,
    ...(page==="/reseller"?{qrImage:paymentImage(result),amountCents:plan.cents}:{})};
}

export async function check(key:string,tx:string,id:string,amount:number){
  if(!transactionId.test(tx))throw invalid();
  const data=await call(key,"/qr/check/"+tx);
  if((data.transaction_id!==undefined&&data.transaction_id!==tx) ||
     (object(data.metadata)&&data.metadata.order_id!==undefined&&String(data.metadata.order_id)!==id) ||
     data.currency!=="USD" || cents(data.amount)!==amount || data.source==="test" || data.test_mode===true)
    throw invalid();
  if(data.action==="approved" && (data.paid===undefined||data.paid===true) &&
     (data.status===undefined||data.status==="paid"||data.status==="approved"))return "paid";
  if(data.action==="approved"||data.paid===true||data.status==="paid")throw invalid();
  if(data.status==="expired"||data.action==="expired")return "expired";
  if(data.status==="cancelled"||data.status==="canceled")return "cancelled";
  return "pending";
}

export async function expire(key:string,tx:string){
  if(!transactionId.test(tx))throw invalid();
  const result=await call(key,"/qr/expire/"+tx,{});
  if(result.success!==true && result.status!=="expired" && result.expired!==true)throw invalid();
}

// Both the flat callback and registered webhook sign the exact request bytes.
export async function signedEvent(headers:Headers,raw:Uint8Array<ArrayBuffer>,secret:string){
  const signature=headers.get("X-KHPAY-Signature")??headers.get("X-Webhook-Signature")?.replace(/^sha256=/,"");
  const reject=()=>new HttpError(401,"Invalid KHPAY signature");
  if(!secret||!signature||!/^[a-f0-9]{64}$/i.test(signature))throw reject();
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const bytes=Uint8Array.from(signature.match(/../g)!,pair=>parseInt(pair,16));
  if(!await crypto.subtle.verify("HMAC",key,bytes,raw))throw reject();
  let body:unknown;
  try{body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}
  catch{throw new HttpError(400,"Invalid webhook JSON");}
  if(!object(body)||typeof body.event!=="string")throw new HttpError(400,"Missing event");
  if(body.event!=="payment.paid" && body.event!=="payment.expired")return null;
  const data=object(body.data)?body.data:body;
  const tx=data.transaction_id;
  if(typeof tx!=="string"||!transactionId.test(tx)||!object(data.metadata)||typeof data.metadata.order_id!=="string"||
     !/^(?:rs_)?[a-f0-9]{20}$/.test(data.metadata.order_id)||data.currency!=="USD"||cents(data.amount)<1||
     (body.event==="payment.paid"&&data.status!==undefined&&data.status!=="paid"))
    throw new HttpError(400,"Invalid KHPAY event");
  return {event:body.event,id:data.metadata.order_id,tx,amount:cents(data.amount)};
}
