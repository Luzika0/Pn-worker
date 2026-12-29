import {sameSecret, randomHex} from "../portal/crypto";
import {configured, hostname, mac, nodeKey, release, time, unavailable, type FleetEnv} from "./model";
import {inRollout, routingTable} from "./routing";

export type HybridFallback = {node:string; generation:number; rollout:number};

// An alias is scoped to one node and enrollment. Never accept the normal
// VPN UUID, a revoked enrollment, or an account outside the rollout.
export async function hybridAccount(db:D1Database, alias:string, route:HybridFallback){
  const uuid=await db.prepare(`SELECT p.uuid FROM pn_direct_profiles p
    JOIN pn_nodes n ON n.id=p.node AND n.generation=p.generation
    WHERE p.alias=? AND p.node=? AND p.generation=? AND n.state IN ('active','drain')`)
    .bind(alias,route.node,route.generation).first<string>("uuid");
  if(!uuid||!inRollout("direct",uuid,route.rollout))throw Error("blocked");
  return uuid
}

// Authenticate a private upgrade before committing the client's response.
// No customer headers, cookies, account identifiers or payload are copied.
// Returning the unaccepted socket lets the runtime forward both directions.
export async function hybridUpgrade(db:D1Database,env:FleetEnv,id:string,ip:string,
  allowProxy:boolean,send:typeof fetch=(input,init)=>fetch(input,init)):Promise<Response|HybridFallback|null>{
  if(!configured(env))return null;
  const s=await routingTable(db),n=s.nodes.find(r=>r.id===id);
  if(!n||!["active","drain"].includes(n.state)||s.policy.mode==="off"||!s.policy.directRollout)return null;
  const fallback={node:id,generation:n.generation,rollout:s.policy.directRollout};
  if(!allowProxy||n.version!==release||n.beat_ms<((s.updated??0)+1)*1000||unavailable(n,s.policy,time()))return fallback;
  const key=await nodeKey(env,n);
  const stamp=time(),nonce=randomHex(16);
  const token=stamp+"."+nonce+"."+await mac(key,["hybrid",ip,id,stamp,nonce].join(":"));
  let response:Response|undefined;
  const deadline=new AbortController();
  // This timer bounds only setup. An AbortSignal.timeout left attached to
  // fetch could otherwise interrupt a successful long-lived WebSocket.
  const timeout=setTimeout(()=>deadline.abort(),Math.min(1500,s.policy.timeout));
  try{
    response=await send("https://"+hostname(n.host,env)+"/hybrid",{
      headers:{Upgrade:"websocket","X-PN-Auth":token,"X-PN-Peer":ip,"Cache-Control":"no-store"},
      signal:deadline.signal,redirect:"manual"
    });
    if(response.status===101&&response.webSocket&&!deadline.signal.aborted&&
        await sameSecret(response.headers.get("X-PN-Proof")??"",await mac(key,"proof:"+token))){
      return new Response(null,{status:101,webSocket:response.webSocket})
    }
  }catch{
    // No application bytes have been read. Only this initial upgrade can fall back.
  }finally{clearTimeout(timeout)}
  try{response?.webSocket?.accept();response?.webSocket?.close(1000,"closed")}catch{}
  await response?.body?.cancel().catch(()=>{});
  return fallback
}
