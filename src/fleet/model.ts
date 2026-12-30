import {loadHints,routeBatch,type SharedLoss} from "./quality";
import {baseProfiles,readProfiles} from "./profiles";
import {billingPeriod} from "../network/traffic";
import {randomHex,hex} from "../portal/crypto";
import {HttpError} from "../portal/accounts";
import {isAllowedDestination} from "../security/destination";

export const release="57a96ffd5f5004b621b2e3a6cc74d124115becb7";
export function directCapable(version:string|null){
  return version===release||version==="dae7381b5de74421187945af41920a74475c33d7"
}
export const GB=1e9;
export interface FleetEnv {
  SERVERLESS_V3?:string;
  FLEET_KEY?:string;
  VPN_CUSTOM_DOMAINS?:string;
  FLEET_DNS_ZONE?:string;
  FLEET_DNS_TOKEN?:string;
  FLEET_DNS_SUFFIX?:string;
  FLEET_PROVISION_URL?:string;
  FLEET_PROVISION_KEY?:string;
  PORTAL_ORIGIN?:string;
}
export interface RelayNode {
  id:string;name:string;host:string;region:string;state:"pending"|"standby"|"active"|"drain"|"revoked";
  generation:number;joined:number|null;max_sessions:number;installed_limit?:number|null;cost:number;allowance:number;billing_day:number;
  mbps:number;weight:number;revision:number;ready:number;beat_ms:number;checked:number;rtt:number|null;
  cpu:number|null;ram:number|null;sessions:number;cycle:number;used:number;speed:number;version:string|null;
  created:number;changed:number;auto_dns:number;external:number;target:string|null;activated:number;
}
export type HybridRules=Record<string,"include"|"exclude">;
export const maxHybridRules=100;
export const defaults={
  vpsTcpPercent:0,autoNodes:[] as string[],
  hybridManual:false,hybridRules:{} as HybridRules,
  ...baseProfiles,
  mode:"off",canary:100,tcpRollout:5,directRollout:0,cpu:75,ram:80,sessions:85,bandwidth:85,drain:90,
  containerGB:500,day:1,marginGB:0,timeout:2200,monthlyCents:0,nodeCents:0,maxNodes:0,automatic:false
};
export type Policy=typeof defaults;
export function trustedTcp(p:Policy,n:Pick<RelayNode,"id"|"generation"|"version">){
  return p.mode!=="off"&&p.vpsTcpPercent>0&&n.version===release&&p.autoNodes.includes(n.id+":"+n.generation)
}
export function hybridEnabled(p:Policy){
  return p.mode!=="off"&&(p.hybridManual?Object.values(p.hybridRules).includes("include"):p.directRollout>0)
}
export type Snapshot={policy:Policy;revision:number;updated?:number;observed:number;start:number;bytes:number;nodes:RelayNode[]};
export type Body=Record<string,unknown>;
export function check(condition:unknown,message="Invalid settings",status=400):asserts condition {
  if(!condition)throw new HttpError(status,message)
}
export function integer(n:unknown,min:number,max:number){
  check(typeof n==="number"&&Number.isSafeInteger(n)&&n>=min&&n<=max);
  return n
}
export function settings(b:Body):Policy{
  const s={...defaults,...readProfiles(b)};
  check(typeof b.mode==="string"&&["off","container","vps","balanced","vps-only"].includes(b.mode));
  s.mode=b.mode;
  s.vpsTcpPercent=integer(b.vpsTcpPercent??0,0,100);
  const allowed=b.autoNodes??[];
  check(Array.isArray(allowed)&&allowed.length<=100&&allowed.every(v=>typeof v==="string"&&/^[a-f0-9]{24}:[1-9][0-9]{0,9}$/.test(v)),"Invalid TCP server selection.");
  s.autoNodes=[...new Set(allowed)];
  s.tcpRollout=integer(b.tcpRollout??defaults.tcpRollout,0,100);
  s.directRollout=integer(b.directRollout??defaults.directRollout,0,100);
  check(b.hybridManual===undefined||typeof b.hybridManual==="boolean","Choose a valid hybrid mode.");
  s.hybridManual=b.hybridManual===true;
  if(s.hybridManual)s.directRollout=0;
  const rules=b.hybridRules??{};
  check(typeof rules==="object"&&!Array.isArray(rules)&&Object.keys(rules).length<=maxHybridRules);
  s.hybridRules={};
  for(const [key,value] of Object.entries(rules)){
    check(/^[a-f0-9]{64}$/.test(key)&&(value==="include"||value==="exclude"));
    s.hybridRules[key]=value
  }
  for(const k of ["cpu","ram","sessions","bandwidth","drain"] as const)s[k]=integer(b[k],10,100);
  s.canary=integer(b.canary,1,100);s.day=integer(b.day,1,31);
  s.containerGB=integer(b.containerGB,1,1000000);s.marginGB=integer(b.marginGB,0,1000000);
  s.timeout=integer(b.timeout,500,6000);
  s.monthlyCents=integer(b.monthlyCents,0,10000000);s.nodeCents=integer(b.nodeCents,0,1000000);
  s.maxNodes=integer(b.maxNodes,0,100);
  s.automatic=b.automatic===true;
  if(s.automatic)check(s.mode!=="off"&&s.nodeCents&&s.maxNodes&&s.monthlyCents>=s.nodeCents,"Set a routing policy, node count and budget first.");
  return s
}
export function hostname(name:unknown,env:FleetEnv){
  check(typeof name==="string"&&name.length<254&&/^[a-z0-9.-]+\.[a-z]{2,}$/.test(name)&&isAllowedDestination(name,443)
    &&"https://"+name!==env.PORTAL_ORIGIN&&new URL("https://"+name).hostname===name,"Use a dedicated public DNS hostname.");
  return name
}
export function configured(env:FleetEnv){return !!env.FLEET_KEY&&/^[a-f0-9]{64}$/i.test(env.FLEET_KEY)}
export function dnsReady(env:FleetEnv){
  return !!(env.FLEET_DNS_TOKEN&&env.FLEET_DNS_SUFFIX&&/^[0-9a-f]{32}$/.test(env.FLEET_DNS_ZONE??""))
}
export const time=()=>Math.floor(Date.now()/1000);
// Only completed signing keys are shared. Never cache nonces, signatures or pending I/O.
const signers=new Map<string,CryptoKey>(),enc=new TextEncoder();
export async function mac(key:string,value:string){
  let k=signers.get(key);
  if(!k){
    k=await crypto.subtle.importKey("raw",enc.encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    if(signers.size>=32)signers.clear();
    signers.set(key,k);
  }
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC",k,enc.encode(value))))
}
export function nodeKey(env:FleetEnv,n:Pick<RelayNode,"id"|"generation">){
  check(configured(env),"Fleet key unavailable",503);
  return mac(env.FLEET_KEY!,"node:"+n.id+":"+n.generation)
}
export async function sign(key:string,id:string,kind:"health"|"relay"){
  const at=time(),nonce=randomHex(16);
  return at+"."+nonce+"."+await mac(key,[kind,id,at,nonce].join(":"))
}
export function cycleUsage(n:RelayNode,now:number){
  return n.cycle===billingPeriod(now,n.billing_day).start?n.used:0
}
export function exhausted(s:Snapshot,now:number){
  const p=s.policy;
  // An old or missing reading is never permission to bypass the budget.
  return !s.observed||now-s.observed>660||s.start!==billingPeriod(now,p.day).start||
    s.bytes+p.marginGB*GB>=p.containerGB*GB*p.drain/100
}
export function sessionCap(n:RelayNode){
  return Math.min(n.max_sessions,n.installed_limit??n.max_sessions)
}
export function unavailable(n:RelayNode,p:Policy,now:number):string{
  if(n.state!=="active")return n.state;
  if(!n.ready||now-n.beat_ms/1000>60)return "offline";
  if(n.beat_ms<n.activated*1000)return "starting";
  if(n.rtt==null||now-n.checked>660)return "probe failed";
  if(cycleUsage(n,now)>=n.allowance*p.drain/100)return "transfer limit";
  if((n.cpu??100)>=p.cpu||(n.ram??100)>=p.ram||n.sessions*100>=sessionCap(n)*p.sessions||
    n.speed*100>=n.mbps*p.bandwidth)return "busy";
  return ""
}
export function snapshotPolicy(row:{settings:string;revision:number;updated?:number;observed:number;start:number;bytes:number}|undefined,nodes:RelayNode[]):Snapshot{
  const {settings:json,revision,observed,start,bytes}=row??{settings:"{}",revision:0,observed:0,start:0,bytes:0};
  return {policy:settings({...defaults,...JSON.parse(json)}),revision,updated:row?.updated,observed,start,bytes,nodes}
}
// Only the short-lived routing cache needs these hints. Never put a client
// address or an account identifier in a dashboard snapshot or diagnostic.
export type RetryObserver=(s:Snapshot,rows:{ip:string;uuid:string;severe:number}[])=>void;
export async function snapshot(db:D1Database,observe?:RetryObserver):Promise<Snapshot>{
  const reads=[
    db.prepare("SELECT settings,revision,updated,observed,start,bytes FROM pn_policy WHERE id=1"),
    db.prepare(`SELECT id,name,host,region,state,generation,joined,max_sessions,cost,allowance,billing_day,
      mbps,weight,revision,ready,beat_ms,checked,rtt,cpu,ram,sessions,cycle,used,speed,version,
      created,changed,auto_dns,external,target,activated,
      (SELECT installed FROM pn_node_limits WHERE node=pn_nodes.id AND generation=pn_nodes.generation) AS installed_limit
      FROM pn_nodes WHERE state!='revoked' ORDER BY created DESC`),
    // Leases are issued for at most 30s. The covering vpn_active index
    // bounds each lookup to at most 96 recent, fully refunded leases.
    ...(observe?[db.prepare(`SELECT ip,uuid,EXISTS(
      SELECT 1 FROM vpn_leases l WHERE l.uuid=m.uuid AND l.spent=0 AND l.deadline>unixepoch()+5
      LIMIT 1 OFFSET 95) AS severe FROM vpn_meter m WHERE ip<>'' AND EXISTS(
      SELECT 1 FROM vpn_leases l WHERE l.uuid=m.uuid AND l.spent=0 AND l.deadline>unixepoch()+5
      LIMIT 1 OFFSET 15) LIMIT 256`)]:[])
  ];
  const [p,n,r,h]=await (observe?routeBatch(db,reads):db.batch(reads));
  const s=snapshotPolicy(p.results[0] as Parameters<typeof snapshotPolicy>[0],n.results as unknown as RelayNode[]);
  if(h)loadHints(s,h.results as SharedLoss[]);
  if(observe&&r)observe(s,r.results as {ip:string;uuid:string;severe:number}[]);
  return s
}
