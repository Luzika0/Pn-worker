import {billingPeriod} from "../network/traffic";
import {sameSecret} from "../portal/crypto";
import {mac,nodeKey,sign,unavailable,cycleUsage,exhausted,time,snapshot,hostname,type Snapshot,type RelayNode,type FleetEnv} from "./model";

type Health={until:number;latency:number;failures:number};
type Cache={stamp:number;value:Snapshot};
const cache=new WeakMap<D1Database,Cache>();
const health=new Map<string,Health>();
export function invalidate(db:D1Database){cache.delete(db)}
export async function routingTable(db:D1Database){
  const entry=cache.get(db),stamp=Date.now();
  if(entry&&stamp-entry.stamp<10000)return entry.value;
  // Don't share Workers I/O promises between unrelated requests.
  const value=await snapshot(db);
  if((cache.get(db)?.stamp??0)<=stamp)cache.set(db,{stamp,value});
  return value
}
function hash(text:string){
  let h=2166136261;
  for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return (((h^(h>>>16))>>>0)+1)/4294967297
}
export type Target=RelayNode|null; // null is a private Container
// Weighted rendezvous keeps a caller on a stable egress for a given health
// snapshot. A failover never replays any data or touches an existing stream.
export function rank(s:Snapshot,caller:string,colo:string,now=time(),history:ReadonlyMap<string,Health>=health,containerKey="container"):Target[]{
  const p=s.policy;
  if(p.mode==="off")return [null];
  const container=p.mode!=="vps-only"&&!exhausted(s,now);
  const healthy=container&&(history.get(containerKey)?.until??0)<=now;
  const control=healthy&&hash("canary:"+caller)*100>=p.canary;
  const scored=[];
  for(const n of s.nodes){
    const stats=history.get(n.id);
    if((stats?.until??0)>now||unavailable(n,p,now))continue;
    const load=Math.max((n.cpu??100)/100,(n.ram??100)/100,n.sessions/n.max_sessions,n.speed/n.mbps);
    const latency=stats?.latency||n.rtt||150;
    const warm=Math.min(1,Math.max(.15,(now-n.activated)/120));
    const distance=n.region===colo?1.8:/^(PNH|SIN|HKG|BKK|SGN|KUL)$/.test(colo)&&/^(PNH|SIN|HKG|BKK|SGN|KUL)$/.test(n.region)?1.2:1;
    const cost=1+n.cost/(n.allowance/1e9);
    const weight=n.weight*warm*distance*(1-load)*(1-cycleUsage(n,now)/n.allowance)*n.mbps/((80+latency)*cost);
    scored.push({node:n,score:-Math.log(hash(caller+":"+n.id))/Math.max(weight,1e-8)})
  }
  const nodes=scored.sort((a,b)=>a.score-b.score).slice(0,2).map(x=>x.node);
  if(!container||!healthy)return nodes;
  const first=control||p.mode==="container"||(p.mode==="balanced"&&hash("mix:"+caller)<1/(nodes.length+1));
  return first?[null,...nodes]:[...nodes,null]
}
export async function signedOpen(env:FleetEnv,n:RelayNode,kind:"relay"|"health",signal:AbortSignal,
  send:typeof fetch=(input,init)=>fetch(input,init)){
  const key=await nodeKey(env,n),token=await sign(key,n.id,kind);
  const headers=new Headers({"X-PN-Auth":token,"Cache-Control":"no-store"});
  if(kind==="relay")headers.set("Upgrade","websocket");
  signal.throwIfAborted();
  const res=await send("https://"+hostname(n.host,env)+"/"+kind,{headers,signal,redirect:"manual"});
  if((kind==="relay"?res.status!==101||!res.webSocket:res.status!==204)||
     !await sameSecret(res.headers.get("X-PN-Proof")??"",await mac(key,"proof:"+token))||signal.aborted){
    try{res.webSocket?.accept();res.webSocket?.close(1000,"closed")}catch{}
    await res.body?.cancel().catch(()=>{});
    throw Error("Relay unavailable")
  }
  return {res,key:(await mac(key,"service")).slice(0,32)}
}
export async function choose<T>(s:Snapshot,caller:string,colo:string,signal:AbortSignal,
  open:(target:Target,signal:AbortSignal)=>Promise<T>,history=health,containerKey="container"){
  const order=rank(s,caller,colo,time(),history,containerKey);
  if(!order.length)throw Error("No eligible relay");
  for(let i=0;i<order.length;i++){
    signal.throwIfAborted();
    const target=order[i],name=target?.id??containerKey,start=Date.now();
    // A last-resort cold Container can take longer than a VPS TLS handshake.
    const deadline=new AbortController();
    const attempt=AbortSignal.any([signal,deadline.signal]);
    const timer=setTimeout(()=>deadline.abort(),!target&&i===order.length-1?19500:s.policy.timeout);
    try{
      const value=await open(target,attempt);
      const elapsed=Math.max(1,Date.now()-start),last=history.get(name)?.latency;
      history.set(name,{failures:0,until:0,latency:last?Math.round(last*.75+elapsed*.25):elapsed});
      return {target,value}
    }catch{
      signal.throwIfAborted();
      const failures=Math.min(5,(history.get(name)?.failures??0)+1);
      if(history.size>256)history.clear();
      if(s.policy.mode!=="off")history.set(name,{failures,until:time()+2**failures,latency:0});
      console.warn("[Fleet] upgrade failed",{backend:name,colo,attempt:i+1,retry:i+1<order.length});
    }finally{clearTimeout(timer)}
  }
  throw Error("Relay unavailable")
}

export async function measureContainer(db:D1Database,s:Snapshot,now:number){
  const start=billingPeriod(now,s.policy.day).start;
  const total=await db.prepare(`SELECT coalesce(sum(uploaded+downloaded),0) AS bytes
    FROM vpn_traffic_hourly WHERE hour>=? AND route NOT IN ('tcp','doh') AND route NOT LIKE 'vps:%'`)
    .bind(start).first<number>("bytes");
  if(total==null)throw Error("Container estimate unavailable");
  await db.prepare("UPDATE pn_policy SET observed=?,start=?,bytes=? WHERE id=1 AND revision=? AND observed<=?")
    .bind(now,start,total,s.revision,now).run();
  invalidate(db);
  return {...s,observed:now,start,bytes:total}
}
