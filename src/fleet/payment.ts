import {HttpError} from "../portal/accounts";
import type {AgentRequest,AgentResult} from "../portal/payment-agent";
import {exhausted,time,type Snapshot} from "./model";

export interface PaymentRelay {
  preparePayment(pressure:string):Promise<boolean>;
  sendPayment(request:AgentRequest,pressure:string):Promise<AgentResult>;
}
export type PaymentRoute=ReturnType<typeof paymentRoute>;
const delayed=()=>new HttpError(503,"Payment connection unavailable. Check recent payments before trying again.");
export const pressureHeader=(p:Snapshot["policy"])=>[p.cpu,p.ram,p.sessions].join(",");

async function bounded<T>(pending:Promise<T>,ms:number){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([pending,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(delayed()),ms);
    })]);
  }finally{if(timer!==undefined)clearTimeout(timer)}
}

// Created once per Worker invocation. Do not cache credentials, stubs or
// in-flight requests across users. Loading a dashboard never wakes a Container.
export function paymentRoute(table:()=>Promise<Snapshot>,relay:()=>PaymentRelay){
  let selected:Promise<Snapshot>|undefined;
  const policy=()=>selected??=table();
  async function prepare(){
    try{
      const s=await policy();
      if(!s.policy.paymentContainer)return;
      if(s.policy.mode!=="off"&&exhausted(s,time())){
        console.warn("[KHPAY] Container transfer cutoff or stale reading");
        throw delayed();
      }
      if(!await bounded(relay().preparePayment(pressureHeader(s.policy)),23000))throw delayed();
    }catch{
      console.warn("[KHPAY] Checkout not ready");
      throw new HttpError(503,"Checkout is unavailable. No new QR was requested. Please try again later.");
    }
  }
  async function send(request:AgentRequest):Promise<Response|undefined>{
    const s=await policy();
    // Only an explicit operator opt-out selects the original Worker path.
    if(!s.policy.paymentContainer)return;
    // Keep checking outstanding transactions even if new VPN sessions drain.
    // There is no retry on an ambiguous dispatch or provider error.
    const result=await bounded(relay().sendPayment(request,pressureHeader(s.policy)),33000);
    return new Response([204,205,304].includes(result.status)?null:result.body,{
      status:result.status,headers:{"cf-ray":result.ray,"cf-mitigated":result.mitigated}
    });
  }
  return {prepare,send};
}
