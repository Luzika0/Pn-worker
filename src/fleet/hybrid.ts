import {sameSecret, randomHex, sha256} from "../portal/crypto";
import {canonicalIp} from "../security/destination";
import {trustedTcp,type RelayNode,hybridEnabled,type Policy,configured, hostname, mac, nodeKey, release, time, unavailable, type FleetEnv} from "./model";
import {sampleDiagnostic} from "../network/diagnostics";
import {hybridEligible, rank, retryBurst, skipEmptyTcp, routingTable} from "./routing";

export type HybridFallback = {node:string; generation:number; policy:Policy};

// An alias is scoped to one node and enrollment. Never accept the normal
// VPN UUID, a revoked enrollment, or an account outside the rollout.
export async function hybridAccount(db:D1Database, alias:string, route:HybridFallback){
  const uuid=await db.prepare(`SELECT p.uuid FROM pn_direct_profiles p
    JOIN pn_nodes n ON n.id=p.node AND n.generation=p.generation
    WHERE p.alias=? AND p.node=? AND p.generation=? AND n.state IN ('active','drain')`)
    .bind(alias,route.node,route.generation).first<string>("uuid");
  if(!uuid||!await hybridEligible(route.policy,uuid))throw Error("blocked");
  return uuid
}

// Resolve an imported alias locally, without contacting the VPS.
export async function legacyAlias(db:D1Database,env:FleetEnv,id:string):Promise<HybridFallback|null>{
  if(!configured(env))return null;
  const s=await routingTable(db),n=s.nodes.find(r=>r.id===id);
  if(!n||!["active","drain"].includes(n.state)||!hybridEnabled(s.policy))return null;
  return {node:id,generation:n.generation,policy:s.policy}
}

// Authenticate a private upgrade before committing the client's response.
// No customer headers, cookies, account identifiers or payload are copied.
// Returning the unaccepted socket lets the runtime forward both directions.
export async function hybridUpgrade(db:D1Database,env:FleetEnv,id:string,ip:string,
  allowProxy:boolean,send:typeof fetch=(input,init)=>fetch(input,init)):Promise<Response|HybridFallback|null>{
  if(!configured(env))return null;
  const s=await routingTable(db),n=s.nodes.find(r=>r.id===id);
  if(!n||!["active","drain"].includes(n.state)||!hybridEnabled(s.policy))return null;
  const fallback={node:id,generation:n.generation,policy:s.policy};
  if(!allowProxy||n.version!==release||n.beat_ms<((s.updated??0)+1)*1000||unavailable(n,s.policy,time()))return fallback;
  return await openSigned(env,n,ip,s.policy.timeout,send)??fallback
}
async function openSigned(env:FleetEnv,n:RelayNode,ip:string,limit:number,send:typeof fetch){
  const id=n.id,key=await nodeKey(env,n);
  const stamp=time(),nonce=randomHex(16);
  const token=stamp+"."+nonce+"."+await mac(key,["hybrid",ip,id,stamp,nonce].join(":"));
  let response:Response|undefined;
  const deadline=new AbortController();
  // This timer bounds only setup. An AbortSignal.timeout left attached to
  // fetch could otherwise interrupt a successful long-lived WebSocket.
  const timeout=setTimeout(()=>deadline.abort(),Math.min(1500,limit));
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
  return null
}

// The installed agent echoes only a canonical IP-shaped field in its signed
// callback. Reserve a private prefix for a random, single-use correlation ID.
// This is never an address for admission, destination routing or a socket.
export const isTicket=(peer:string)=>peer.startsWith("fd71:");
// Scheduled HTTPS probes can originate far from a customer's edge. Only
// compare local setup times after all candidates have fresh signed samples.
type Timing={ms:number;count:number;until:number};
const timings=new Map<string,Timing>();
const sampleKey=(colo:string,n:RelayNode)=>colo+":"+n.id+":"+n.generation;
export function noteUpgrade(colo:string,n:RelayNode,ms:number,now:number){
  const key=sampleKey(colo,n),prior=timings.get(key);
  const prev=prior&&prior.until>now?prior:null;
  if(!prior&&timings.size>=256)timings.delete(timings.keys().next().value!);
  timings.set(key,{ms:prev?Math.round(prev.ms*.75+ms*.25):ms,count:(prev?.count??0)+1,until:now+120});
}
export function localLatency(nodes:RelayNode[],colo:string,now:number){
  if(nodes.length<2)return nodes;
  const samples=nodes.map(n=>timings.get(sampleKey(colo,n)));
  if(!samples.every(t=>t&&t.count>=3&&t.until>now))return nodes;
  return nodes.map((n,i)=>({...n,rtt:Math.max(1,samples[i]!.ms)}))
}
const cooldown=new Map<string,number>();
export async function automaticUpgrade(db:D1Database,env:FleetEnv,ip:string,colo:string,
  send:typeof fetch=(input,init)=>fetch(input,init),sample=Math.random()){
  if(!configured(env)||isTicket(ip))return null;
  if(skipEmptyTcp(ip)){
    const suppressed=sampleDiagnostic("quick-retry");
    if(suppressed!==undefined)console.info("[VPN Retry] local setup",{suppressed});
    return null
  }
  const s=await routingTable(db),p=s.policy;
  if(!p.vpsTcpPercent||p.mode==="off"||sample*100>=p.vpsTcpPercent||retryBurst(s,ip))return null;
  const now=time();
  const nodes=s.nodes.filter(n=>trustedTcp(p,n)&&n.beat_ms>=((s.updated??0)+1)*1000&&
    (cooldown.get(n.id)??0)<=now);
  const available=nodes.filter(n=>!unavailable(n,p,now));
  const n=rank({...s,nodes:localLatency(available,colo,now)},ip,colo,now).find(n=>n!==null);
  if(!n)return null;
  const ticket=canonicalIp("fd71:"+randomHex(14).match(/.{4}/g)!.join(":"))!;
  const start=Date.now();
  const response=await openSigned(env,n,ticket,Math.min(1000,p.timeout),send);
  const opened=Date.now(),upgradeMs=Math.max(1,opened-start);
  if(!response){
    const suppressed=sampleDiagnostic("hybrid-fallback:"+n.id);
    if(suppressed!==undefined)console.info("[VPN Handoff] fallback",{colo,region:n.region,node:n.id.slice(0,8),upgradeMs,suppressed});
    if(cooldown.size>=256)cooldown.clear();
    cooldown.set(n.id,time()+5);
    return null
  }
  try{
    // Re-check enrollment and policy before any customer bytes can leave.
    // Only a successful, authenticated upgrade allocates a short-lived ticket.
    const ok=await db.prepare(`INSERT INTO pn_tcp_handoffs(ticket,node,generation,ip,expires)
      SELECT ?,n.id,n.generation,?,unixepoch()+20 FROM pn_nodes n JOIN pn_policy p ON p.id=1
      WHERE n.id=? AND n.generation=? AND n.version=? AND p.revision=? AND n.state='active'
        AND n.ready=1 AND n.beat_ms>=(unixepoch()-60)*1000 RETURNING 1 AS ok`)
      .bind(ticket,ip,n.id,n.generation,release,s.revision).first();
    if(ok){
      noteUpgrade(colo,n,upgradeMs,now);
      const ticketMs=Date.now()-opened;
      if(Math.random()<.01||upgradeMs+ticketMs>=750&&sampleDiagnostic("hybrid-slow:"+n.id)!==undefined)
        console.info("[VPN Handoff] ready",{colo,region:n.region,node:n.id.slice(0,8),upgradeMs,ticketMs,probeMs:nodes.find(x=>x.id===n.id)?.rtt});
      return response
    }
  }catch{
    console.warn("[Fleet] TCP handoff unavailable")
  }
  try{response.webSocket!.accept();response.webSocket!.close(1000,"closed")}catch{}
  return null
}
export async function consumeTicket(db:D1Database,ticket:string,node:string,generation:number){
  if(!isTicket(ticket))throw Error("blocked");
  const ip=await db.prepare(`DELETE FROM pn_tcp_handoffs
    WHERE ticket=?1 AND node=?2 AND generation=?3 AND expires>unixepoch() AND EXISTS(
      SELECT 1 FROM pn_nodes WHERE id=?2 AND generation=?3 AND version=?4
        AND state='active' AND ready=1 AND beat_ms>=(unixepoch()-60)*1000)
    RETURNING ip`).bind(ticket,node,generation,release).first<string>("ip");
  if(!ip||isTicket(ip)||canonicalIp(ip)!==ip)throw Error("blocked");
  return ip
}
export async function autoAllowed(p:Policy,uuid:string){
  return !Object.keys(p.hybridRules).length||p.hybridRules[await sha256(uuid.toLowerCase())]!=="exclude"
}
