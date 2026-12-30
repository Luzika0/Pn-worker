import type {UdpHint} from "./quality";
import {classifyHost,type Profile} from "./profiles";
import {sampleDiagnostic} from "../network/diagnostics";
import {billingPeriod} from "../network/traffic";
import {sameSecret,sha256} from "../portal/crypto";
import {hybridEnabled,type Policy,sessionCap,mac,nodeKey,sign,unavailable,cycleUsage,exhausted,time,snapshot,hostname,type Snapshot,type RelayNode,type FleetEnv} from "./model";

type Health={until:number;latency:number;failures:number;probing?:boolean};
export class RelayUnavailable extends Error {
  constructor(message:"No eligible relay"|"Relay unavailable",readonly retryAfter:number){
    super(message);
  }
}
function remember(history:Map<string,Health>,name:string,next:Health){
  if(history.size>=256&&!history.has(name))history.delete(history.keys().next().value!);
  history.set(name,next);
}
type Cache={stamp:number;value:Snapshot};
const cache=new WeakMap<D1Database,Cache>();
const health=new Map<string,Health>();
// A shared NAT may influence the initial route, never admission. Only the
// exact authenticated account can engage destination-specific backoff.
const bursts=new WeakMap<Snapshot,Set<number>>();
export function severeBurst(s:Snapshot,ip:string,uuid:string){
  return bursts.get(s)?.has(hash("severe:"+uuid+":"+ip))??false
}
export function retryBurst(s:Snapshot,ip:string,uuid?:string){
  return bursts.get(s)?.has(hash(uuid?"account:"+uuid+":"+ip:"peer:"+ip))??false
}
// Sequential reconnects can clear vpn_meter.ip before the next routing
// snapshot. Short-lived hints cover the gap on this isolate. They only
// select the standard gateway, never reject a connection or skip admission.
const emptyRuns=new Map<number,{count:number;until:number}>();
export function rememberEmptyTcp(ip:string,empty:boolean,now=time()){
  const key=hash("quick:"+ip);
  if(!empty){emptyRuns.delete(key);return}
  const previous=emptyRuns.get(key);
  if(previous&&previous.until>now){
    if(previous.count<4&&++previous.count===4)previous.until=now+10;
    return
  }
  if(emptyRuns.size>=512&&!previous)emptyRuns.delete(emptyRuns.keys().next().value!);
  emptyRuns.set(key,{count:1,until:now+8})
}
export function skipEmptyTcp(ip:string,now=time()){
  if(!emptyRuns.size)return false;
  const key=hash("quick:"+ip),previous=emptyRuns.get(key);
  if(!previous)return false;
  if(previous.until<=now){emptyRuns.delete(key);return false}
  return previous.count>=4
}
const warming=new WeakMap<D1Database,object>();
const generations=new WeakMap<D1Database,number>();
export function invalidate(db:D1Database){
  cache.delete(db);warming.delete(db);
  generations.set(db,(generations.get(db)??0)+1);
}
export function freshRoute(db:D1Database){
  const entry=cache.get(db);
  return entry&&Date.now()-entry.stamp<10000?entry.value:undefined;
}
// Single speculative refresh per binding. No request-owned I/O promise
// crosses a Worker request. A demand miss may still read independently.
export function warmRoute(db:D1Database){
  if(freshRoute(db)||warming.has(db))return;
  const marker={};warming.set(db,marker);
  return routingTable(db).then(()=>{},()=>{}).finally(()=>{
    if(warming.get(db)===marker)warming.delete(db);
  });
}
export async function routingTable(db:D1Database){
  const entry=cache.get(db),stamp=Date.now(),generation=generations.get(db);
  if(entry&&stamp-entry.stamp<10000)return entry.value;
  // Don't share Workers I/O promises between unrelated requests.
  const value=await snapshot(db,(table,rows)=>{
    if(!rows.length)return;
    const keys=new Set<number>();
    for(const {ip,uuid,severe} of rows){
      if(severe)keys.add(hash("severe:"+uuid+":"+ip));
      keys.add(hash("peer:"+ip));keys.add(hash("account:"+uuid+":"+ip))
    }
    bursts.set(table,keys)
  });
  if(generation===generations.get(db)&&(cache.get(db)?.stamp??0)<=stamp)cache.set(db,{stamp,value});
  return value
}
function hash(text:string){
  let h=2166136261;
  for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return (((h^(h>>>16))>>>0)+1)/4294967297
}
export function inRollout(group:"reader"|"direct"|"serverless"|"v3bulk",uuid:string,percent:number){
  return percent>=100||percent>0&&hash(group+":"+uuid.toLowerCase())*100<percent;
}
// Only optional profiles need this decision. Ordinary /ws never hashes a UUID here.
export async function hybridEligible(p:Policy,uuid:string){
  if(!hybridEnabled(p))return false;
  if(Object.keys(p.hybridRules).length){
    const rule=p.hybridRules[await sha256(uuid.toLowerCase())];
    if(rule)return rule==="include"
  }
  return !p.hybridManual&&inRollout("direct",uuid,p.directRollout)
}
// Select a profile before attempting direct TCP. DNS itself always keeps
// its normal resolver, and a canary exclusion keeps the old game path.
export function profileFor(s:Snapshot,caller:string,host:string,port:number):Profile|undefined{
  const p=s.policy;
  if(port===53)return;
  const kind=classifyHost(p,host);
  if(kind==="payment")return kind;
  if(p.mode==="off")return;
  if(kind==="game"&&(p.mode==="vps-only"||hash("canary:"+caller)*100<p.canary))return kind;
}

// A bounded, isolate-local preference for subsequent connections. No sockets,
// destination names or credentials are retained. Eligibility is always rechecked.
const affinity=new Map<number,{id:string;until:number}>();
const affinityKey=(s:Snapshot,caller:string)=>hash("game:"+s.revision+":"+caller);
export type Target=RelayNode|null; // null is a private Container
// Weighted rendezvous keeps a caller on a stable egress for a given health
// snapshot. A failover never replays any data or touches an existing stream.
export function rank(s:Snapshot,caller:string,colo:string,now=time(),history:ReadonlyMap<string,Health>=health,containerKey="container",profile?:Profile):Target[]{
  const p=s.policy;
  if(p.mode==="off")return [null];
  // Payment is a strict exception to VPS only. Never try another egress
  // after a failed payment upgrade, even for accounts outside the canary.
  if(profile==="payment")return p.paymentContainer&&!exhausted(s,now)&&
    (history.get(containerKey)?.until??0)<=now?[null]:[];
  const container=p.mode!=="vps-only"&&!exhausted(s,now);
  const healthy=container&&(history.get(containerKey)?.until??0)<=now;
  const control=healthy&&hash("canary:"+caller)*100>=p.canary;
  const scored:{node:RelayNode;score:number;gameDelay:number}[]=[];
  for(const n of s.nodes){
    const stats=history.get(n.id);
    if((stats?.until??0)>now||unavailable(n,p,now))continue;
    const load=Math.max((n.cpu??100)/100,(n.ram??100)/100,n.sessions/sessionCap(n),n.speed/n.mbps);
    const latency=stats?.latency||n.rtt||150;
    const warm=Math.min(1,Math.max(.15,(now-n.activated)/120));
    const distance=n.region===colo?1.8:/^(PNH|SIN|HKG|BKK|SGN|KUL)$/.test(colo)&&/^(PNH|SIN|HKG|BKK|SGN|KUL)$/.test(n.region)?1.2:1;
    const cost=1+n.cost/(n.allowance/1e9);
    const weight=n.weight*warm*distance*(1-load)*(1-cycleUsage(n,now)/n.allowance)*n.mbps/((80+latency)*cost);
    // Prefer low setup latency for games, distribute close candidates
    // consistently by account and capacity instead of changing on every beat.
    const gameDelay=latency/distance+load*35;
    scored.push({node:n,gameDelay,score:-Math.log(hash(caller+":"+n.id))/Math.max(weight,1e-8)})
  }
  const game=profile==="game";
  const sticky=game?affinity.get(affinityKey(s,caller)):undefined;
  const preferred=game&&p.gameTarget==="auto"&&sticky&&sticky.until>now?sticky.id:game?p.gameTarget:"";
  const fastest=Math.min(...scored.map(x=>x.gameDelay));
  function priority(x:typeof scored[number]){
    if(!game)return 0;
    if(preferred===x.node.id)return -1;
    return Math.floor((x.gameDelay-fastest)/25)
  }
  const nodes=scored.sort((a,b)=>priority(a)-priority(b)||a.score-b.score).slice(0,2).map(x=>x.node);
  if(!container||!healthy)return nodes;
  if(game&&p.gameTarget==="container")return [null,...nodes];
  if(game)return [...nodes,null];
  const first=control||p.mode==="container"||(p.mode==="balanced"&&hash("mix:"+caller)<1/(nodes.length+1));
  return first?[null,...nodes]:[...nodes,null]
}
export async function signedOpen(env:FleetEnv,n:RelayNode,kind:"relay"|"health",signal:AbortSignal,
  send:typeof fetch=(input,init)=>fetch(input,init)){
  const key=await nodeKey(env,n),token=await sign(key,n.id,kind);
  const headers=new Headers({"X-PN-Auth":token,"Cache-Control":"no-store"});
  if(kind==="relay")headers.set("Upgrade","websocket");
  signal.throwIfAborted();
  const start=kind==="health"?Date.now():0;
  const res=await send("https://"+hostname(n.host,env)+"/"+kind,{headers,signal,redirect:"manual"});
  const httpMs=kind==="health"?Math.max(1,Date.now()-start):undefined;
  if((kind==="relay"?res.status!==101||!res.webSocket:res.status!==204)||
     !await sameSecret(res.headers.get("X-PN-Proof")??"",await mac(key,"proof:"+token))||signal.aborted){
    try{res.webSocket?.accept();res.webSocket?.close(1000,"closed")}catch{}
    await res.body?.cancel().catch(()=>{});
    throw Error("Relay unavailable")
  }
  return {res,key:(await mac(key,"service")).slice(0,32),httpMs}
}
// Upgrade health alone misses an upstream which accepts the WebSocket
// but repeatedly drops it before returning payload. Limit that
// feedback to this account, policy revision and colo. Never replay traffic.
const losses=new Map<number,{name:string;until:number;repeated:boolean}>();
export function tcpPreference(s:Snapshot,caller:string,colo:string,containerKey:string,profile?:Profile){
  return relayPreference(s,caller,colo,containerKey,profile,false)
}
export function udp443Preference(s:Snapshot,caller:string,colo:string,containerKey:string,profile?:Profile,shared?:UdpHint,dns=false){
  if(profile)return;
  return relayPreference(s,caller,colo,containerKey,profile,true,shared,dns)
}
function relayPreference(s:Snapshot,caller:string,colo:string,containerKey:string,profile:Profile|undefined,udp:boolean,shared?:UdpHint,dns=false){
  const p=s.policy;
  if(p.mode==="off"||profile==="payment"||profile==="game"&&p.gameTarget!=="auto"||
    p.mode!=="vps-only"&&hash("canary:"+caller)*100>=p.canary)return;
  const key=hash((dns?"dns:":udp?"udp443:":"loss:")+s.revision+":"+colo+":"+caller);
  const backend=(target:Target)=>target?(udp?target.id+":"+target.generation:target.id):containerKey;
  let alternate:string|undefined;
  return {
    switched(target:Target){return !!target&&target.id===alternate},
    order(order:Target[],now=time()){
      const last=losses.get(key);
      alternate=undefined;
      const first=order[0];
      const local=(!!first||!udp)&&last?.repeated&&last.until>now&&last.name===backend(first);
      const recent=shared&&first&&shared.expires>now&&shared.node===first.id&&shared.generation===first.generation;
      if(order.length>1&&(local||recent)){
        if(udp){
          // Never turn a UDP failure into an extra Container attempt or
          // route around a pinned choice. Only swap two eligible VPSs.
          if(!order[0]||!order[1])return order;
          alternate=order[1].id;
          const suppressed=sampleDiagnostic((dns?"dns-switch:":"udp443-switch:")+order[0].id+":"+colo);
          if(suppressed!==undefined)console.info(dns?"[VPN Relay] DNS alternate":"[VPN Relay] UDP 443 alternate",{colo,suppressed});
          return [order[1],order[0],...order.slice(2)]
        }
        return [...order.slice(1),order[0]];
      }
      return order;
    },
    observe(target:Target,code:number|undefined,receivedBytes:number,elapsedMs:number,now=time()){
      // The internal VLESS service sends a two-byte acknowledgement.
      if(code!==1006||receivedBytes>2||elapsedMs>(udp?1000:5000)||(udp&&!target))return;
      const name=backend(target),last=losses.get(key);
      const repeated=!!last&&last.name===name&&last.until>now;
      if(losses.size>=2048&&!last)losses.delete(losses.keys().next().value!);
      losses.set(key,{name,until:now+15,repeated});
      return true
    }
  };
}
export async function choose<T>(s:Snapshot,caller:string,colo:string,signal:AbortSignal,
  open:(target:Target,signal:AbortSignal)=>Promise<T>,history=health,containerKey="container",profile?:Profile,
  preference?:ReturnType<typeof tcpPreference>){
  const ranked=rank(s,caller,colo,time(),history,containerKey,profile);
  const order=preference?.order(ranked)??ranked;
  signal.throwIfAborted();
  let attempted=false;
  for(let i=0;i<order.length;i++){
    signal.throwIfAborted();
    const target=order[i],name=target?.id??containerKey,start=Date.now();
    const enabled=s.policy.mode!=="off";
    const previous=history.get(name);
    // Another request can open a circuit while our first choice is pending.
    // Reserve just one recovery attempt locally. The deadline also bounds
    // the reservation if the owning Worker invocation disappears.
    if(enabled&&previous&&previous.until>time())continue;
    const timeout=!target&&i===order.length-1?19500:s.policy.timeout;
    const trial=enabled&&previous?.failures
      ?{...previous,probing:true,until:Math.ceil((start+timeout)/1000)+1}:undefined;
    if(trial)remember(history,name,trial);
    const current=trial??previous;
    attempted=true;
    // A last-resort cold Container can take longer than a VPS TLS handshake.
    const deadline=new AbortController();
    const attempt=AbortSignal.any([signal,deadline.signal]);
    const timer=setTimeout(()=>deadline.abort(),timeout);
    try{
      const value=await open(target,attempt);
      const elapsed=Math.max(1,Date.now()-start),last=previous?.latency;
      if(enabled&&history.get(name)===current)
        remember(history,name,{failures:0,until:0,latency:last?Math.round(last*.75+elapsed*.25):elapsed});
      if(profile==="game"&&target&&s.policy.gameTarget==="auto"){
        if(affinity.size>=4096)affinity.delete(affinity.keys().next().value!);
        affinity.set(affinityKey(s,caller),{id:target.id,until:time()+600});
      }
      return {target,value}
    }catch{
      if(signal.aborted&&trial&&previous&&history.get(name)===trial)history.set(name,previous);
      signal.throwIfAborted();
      // Compare by identity. Completions from the same burst cannot extend
      // the cooldown or undo a more recent successful recovery.
      if(enabled&&history.get(name)===current){
        const now=time();
        const prior=previous&&now-previous.until<120?previous.failures:0;
        const failures=Math.min(5,prior+1);
        const delay=Math.min(32,2**failures+Math.floor(Math.random()*2**(failures-1)));
        remember(history,name,{failures,until:now+delay,latency:0});
      }
      const suppressed=sampleDiagnostic("upgrade:"+name+":"+colo);
      if(suppressed!==undefined)console.warn("[Fleet] upgrade failed",{backend:name,colo,attempt:i+1,retry:i+1<order.length,suppressed});
    }finally{clearTimeout(timer)}
  }
  const now=time();
  let retry=Infinity;
  function consider(name:string){
    const entry=history.get(name);
    if(entry&&entry.until>now)retry=Math.min(retry,entry.probing?2:entry.until-now);
  }
  if(profile==="payment"||s.policy.mode!=="vps-only")consider(containerKey);
  if(profile!=="payment")for(const node of s.nodes)consider(node.id);
  // Without a temporary cooldown the policy snapshot can change in 10 s.
  throw new RelayUnavailable(attempted?"Relay unavailable":"No eligible relay",
    Math.min(32,(Number.isFinite(retry)?retry:10)+Math.floor(Math.random()*3)))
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

// Hints are local to this Worker isolate. Only routing preferences are cached,
// never credentials, DNS names or permissions. Ignore hints on policy changes.
type Hint={revision:number;until:number;profile:Profile;serverless:boolean};
const hints=new WeakMap<D1Database,Map<number,Hint>>();
function hintKey(caller:string,ip:string){
  return Math.floor(hash(caller+"|"+ip)*0x100000000)*0x100000+Math.floor(hash(ip+"|"+caller)*0x100000)
}
export function learnRoute(db:D1Database,s:Snapshot,caller:string,host:string,ip:string,ttl:number,serverless=false){
  // A V3 snapshot disables VPS selection. Apply the same private Container
  // profiles to a verified DNS answer as to a hostname in the VLESS header.
  const profile=serverless?classifyHost(s.policy,host):profileFor(s,caller,host,443);
  const key=hintKey(caller,ip);
  const saved=hints.get(db)??new Map<number,Hint>();
  // If another name shares this IP, prefer ordinary routing.
  if(!profile||ttl<=0){saved.delete(key);return}
  if(saved.size>=4096)saved.delete(saved.keys().next().value!);
  saved.set(key,{profile,serverless,revision:s.revision,until:time()+Math.min(ttl,30)});
  hints.set(db,saved)
}
export function learnedRoute(db:D1Database,s:Snapshot,caller:string,ip:string,serverless=false){
  const entry=hints.get(db)?.get(hintKey(caller,ip));
  if(entry&&entry.serverless===serverless&&entry.revision===s.revision&&entry.until>time()&&
    (entry.profile==="payment"?s.policy.paymentContainer:serverless?s.policy.games!=="off":s.policy.mode!=="off"))return entry.profile
}

// A customer who retries sequentially can have no open meter IP at each
// snapshot. A recent timeout only requests an exact D1 check. The local
// hash cannot reject a connection or authorize a different destination.
const recentTimeouts=new Map<number,number>();
export function timeoutHint(uuid:string,ip:string,host:string,port:number,now=time(),observed=false){
  if(!observed&&!recentTimeouts.size)return false;
  const key=hash("timeout:"+uuid+":"+ip+":"+port+":"+host.toLowerCase());
  const until=recentTimeouts.get(key)??0;
  if(observed){
    if(!until&&recentTimeouts.size>=512)recentTimeouts.delete(recentTimeouts.keys().next().value!);
    recentTimeouts.set(key,now+30)
  }else if(until&&until<=now)recentTimeouts.delete(key);
  return until>now
}
