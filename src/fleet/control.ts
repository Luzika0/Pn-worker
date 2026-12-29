import {UUID} from "../portal/plans";
import {billingPeriod} from "../network/traffic";
import {canonicalIp,isAllowedDestination} from "../security/destination";
import {HttpError} from "../portal/accounts";
import {sha256,sameSecret,randomHex} from "../portal/crypto";
import {GB,check,trustedTcp,hybridEnabled,maxHybridRules,type HybridRules,configured,defaults,directCapable,dnsReady,hostname,integer,mac,nodeKey,release,snapshot,settings,
  time,unavailable,cycleUsage,exhausted,type Body,type FleetEnv,type RelayNode,type Snapshot} from "./model";
import {invalidate,signedOpen} from "./routing";

const row=(db:D1Database,id:string)=>db.prepare(`SELECT *,
  (SELECT installed FROM pn_node_limits WHERE node=pn_nodes.id AND generation=pn_nodes.generation) AS installed_limit
  FROM pn_nodes WHERE id=? AND state!='revoked'`).bind(id).first<RelayNode>();
const json=(raw:string)=>{
  let obj;
  try{obj=JSON.parse(raw)}catch{throw new HttpError(400,"Invalid message")}
  check(obj&&typeof obj==="object"&&!Array.isArray(obj));
  return obj as Body
};
export function parameters(b:Body){
  check(typeof b.name==="string"&&/^[\p{L}\p{M}\p{N} _.-]{1,48}$/u.test(b.name)&&b.name.trim(),"Use a short server name.");
  check(typeof b.region==="string"&&/^[A-Z]{3}$/.test(b.region),"Use a three-letter location such as SIN.");
  return [b.name.trim(),b.region,integer(b.max_sessions,32,10000),integer(b.cost,0,1000000),
    integer(b.allowance,1,1000000)*GB,integer(b.billing_day,1,31),integer(b.mbps,1,100000),integer(b.weight,1,100)] as const
}
export async function newNode(db:D1Database,b:Body,env:FleetEnv,external=false){
  const id=randomHex(12),token=randomHex(),auto=b.auto_dns===true;
  if(auto)check(dnsReady(env),"Configure the DNS API bindings first.");
  const host=hostname(auto?id+"."+env.FLEET_DNS_SUFFIX:b.host,env);
  const fields=parameters(b);
  const added=await db.prepare(`INSERT OR IGNORE INTO pn_nodes(id,host,state,token_hash,expires,created,changed,
    name,region,max_sessions,cost,allowance,billing_day,mbps,weight,auto_dns,external)
    SELECT ?,?,'pending',?,unixepoch()+900,unixepoch(),unixepoch(),?,?,?,?,?,?,?,?,?,?
    WHERE (SELECT count(*) FROM pn_nodes WHERE state!='revoked')<100 RETURNING id`)
    .bind(id,host,await sha256(token),...fields,Number(auto),Number(external)).first();
  check(added,"Use a unique host. A pool can have up to 100 servers.",409);
  invalidate(db);
  return enrollment(env,id,host,token)
}
function enrollment(env:FleetEnv,id:string,host:string,token:string){
  const origin=new URL(env.PORTAL_ORIGIN!).origin;
  check(/^https:\/\/[a-z0-9.-]+$/.test(origin));
  const path="https://raw.githubusercontent.com/Luzika0/Pn-worker/"+release+"/node/install.sh";
  // One-use secret is entered at a hidden prompt, never in argv or a URL.
  return {id,host,token,release,command:"f=$(mktemp) && curl -fsSL "+path+" -o \"$f\" && sudo bash \"$f\" "+origin+" "+id+" "+release+"; rm -f -- \"$f\""}
}
export async function event(db:D1Database,id:string,kind:string,message:string,at=time(),slot=at){
  await db.prepare("INSERT OR IGNORE INTO pn_events(event,node,kind,at,message) VALUES(?,?,?,?,?)")
    .bind(id+":"+kind+":"+slot,id,kind,at,message).run()
}
async function registerDns(n:RelayNode,env:FleetEnv,raw:string){
  const ip=canonicalIp(raw);
  check(dnsReady(env)&&ip&&isAllowedDestination(ip,443)&&n.host===n.id+"."+env.FLEET_DNS_SUFFIX);
  // Only create a new DNS-only record for the peer seen by Cloudflare.
  // A rotation must never overwrite an unrelated customer's zone record.
  const res=await fetch("https://api.cloudflare.com/client/v4/zones/"+env.FLEET_DNS_ZONE+"/dns_records",{
    method:"POST",redirect:"manual",signal:AbortSignal.timeout(7000),
    headers:{Authorization:"Bearer "+env.FLEET_DNS_TOKEN,"Content-Type":"application/json"},
    body:JSON.stringify({type:ip.includes(":")?"AAAA":"A",name:n.host,content:ip,proxied:false,ttl:120})
  });
  check(res.ok&&(await res.json<{success:boolean}>()).success,"DNS creation failed",502)
}
export async function nodeEndpoint(db:D1Database,env:FleetEnv,id:string,action:string,req:Request,raw:string){
  check(configured(env)&&/^[a-f0-9]{24}$/.test(id),"Unavailable",404);
  if(action==="join"){
    const {token}=json(raw);
    check(typeof token==="string"&&/^[0-9a-f]{64}$/.test(token),"Invalid or expired code",403);
    const n=await db.prepare(`UPDATE pn_nodes SET state='standby',token_hash=NULL,expires=NULL,joined=unixepoch(),
      changed=unixepoch(),revision=revision+1 WHERE id=? AND token_hash=? AND state='pending' AND expires>unixepoch()
      RETURNING *`).bind(id,await sha256(token)).first<RelayNode>();
    check(n,"Invalid or expired code",403);
    if(n.auto_dns&&n.generation===1){
      try{await registerDns(n,env,req.headers.get("CF-Connecting-IP")??"")}
      catch{await event(db,id,"dns",n.name+" needs a DNS record for "+n.host)}
    }
    const key=await nodeKey(env,n);
    invalidate(db);
    return {id,host:n.host,origin:env.PORTAL_ORIGIN,key,service:(await mac(key,"service")).slice(0,32),limit:n.max_sessions}
  }
  const stamp=req.headers.get("X-PN-Time")??"",auth=req.headers.get("X-PN-Auth")??"";
  check(/^\d{13}$/.test(stamp)&&Math.abs(Date.now()-Number(stamp))<=30000&&/^[a-f0-9]{64}$/.test(auth),"Invalid proof",403);
  const n=await row(db,id);
  check(n&&n.joined&&n.state!=="pending","Invalid proof",403);
  const key=await nodeKey(env,n);
  if(action==="release"){
    check(await sameSecret(auth,await mac(key,"update:"+id+":"+stamp)),"Invalid proof",403);
    if(n.state==="drain"&&n.target===release&&!n.sessions&&n.beat_ms/1000>time()-60&&n.changed<time()-75)
      return {release,proof:await mac(key,"release:"+stamp+":"+release),limit:n.max_sessions,
        capacityProof:await mac(key,"capacity:"+stamp+":"+release+":"+n.max_sessions)};
    return {release:null}
  }
  check(await sameSecret(auth,await mac(key,"beat:"+id+":"+stamp+":"+raw)),"Invalid proof",403);
  const b=json(raw);
  const installed=b.installedLimit===undefined?null:integer(b.installedLimit,32,10000);
  const tx=integer(b.tx,0,Number.MAX_SAFE_INTEGER),rx=integer(b.rx,0,Number.MAX_SAFE_INTEGER);
  check(typeof b.ready==="boolean"&&typeof b.version==="string"&&/^[a-f0-9]{40}$/.test(b.version));
  const now=time(),cycle=billingPeriod(now,n.billing_day).start;
  // Absolute host counters. Count only positive deltas, surviving reboots.
  // Both the generation and timestamp are compared in the write itself.
  const updated=await db.prepare(`UPDATE pn_nodes SET cpu=?1,ram=?2,sessions=?3,ready=?4,version=?5,
    used=CASE WHEN cycle=?6 THEN used ELSE 0 END+
       CASE WHEN tx IS NULL THEN 0 WHEN tx>?7 THEN ?7 ELSE ?7-tx END,
    speed=CASE WHEN beat_ms=0 OR beat_ms>=?9 THEN 0 ELSE
       0.008*max(max(0,?7-tx),max(0,?8-rx))/(?9-beat_ms) END,
    cycle=?6,tx=?7,rx=?8,beat_ms=?9
    WHERE id=?10 AND generation=?11 AND state NOT IN ('pending','revoked') AND beat_ms<?9 RETURNING *`)
    .bind(integer(b.cpu,0,100),integer(b.ram,0,100),integer(b.sessions,0,10000),Number(b.ready),b.version,cycle,tx,rx,Number(stamp),id,n.generation)
    .first<RelayNode>();
  check(updated,"Stale report",409);
  // A dashboard edit never raises the local process limit. Bind reports
  // to the current enrollment and ignore superseded heartbeat writes.
  if(installed!==null&&installed!==n.installed_limit){
    await db.prepare(`INSERT INTO pn_node_limits(node,generation,installed)
      SELECT id,generation,?1 FROM pn_nodes WHERE id=?2 AND generation=?3 AND beat_ms=?4
      ON CONFLICT(node) DO UPDATE SET generation=excluded.generation,installed=excluded.installed`)
      .bind(installed,id,n.generation,Number(stamp)).run();
    invalidate(db)
  }
  updated.installed_limit=installed??n.installed_limit;
  const rawPolicy=await db.prepare("SELECT settings FROM pn_policy WHERE id=1").first<string>("settings");
  const policy=rawPolicy?settings(JSON.parse(rawPolicy)):defaults;
  // Explicitly activated servers must be prepared before the first canary.
  // The Worker only signs customer upgrades when routing is enabled.
  return {accept:!unavailable(updated,policy,now),max:updated.max_sessions,
    ...(trustedTcp(policy,updated)||hybridEnabled(policy)&&directCapable(updated.version)?{direct:true}:{})}
}
export async function probe(db:D1Database,n:RelayNode,env:FleetEnv){
  const start=Date.now();
  let rtt:number|null=null,httpMs:number|undefined;
  try{
    ({httpMs}=await signedOpen(env,n,"health",AbortSignal.timeout(3500)));
    rtt=Math.max(1,Date.now()-start)
  }catch{ /* No network exception details or headers in operator logs. */ }
  const ok=await db.prepare("UPDATE pn_nodes SET rtt=?,checked=unixepoch() WHERE id=? AND generation=? AND state NOT IN ('pending','revoked') RETURNING id")
    .bind(rtt,n.id,n.generation).first();
  invalidate(db);
  console.info("[Fleet] HTTPS probe",{node:n.id.slice(0,8),region:n.region,rtt,httpMs,elapsedMs:Date.now()-start});
  return {ok:!!ok&&rtt!=null,rtt,httpMs}
}
export function providerReady(env:FleetEnv){
  return !!(env.FLEET_PROVISION_KEY&&env.FLEET_PROVISION_KEY.length>=32&&env.FLEET_PROVISION_URL?.startsWith("https://")&&dnsReady(env))
}
export function capacity(s:Snapshot,now:number){
  let spend=0,usable=0,load=0,sessions=0,projected=0;
  for(const n of s.nodes){
    spend+=n.cost;
    if(n.state==="active"&&n.ready&&now-n.beat_ms/1000<60){
      load+=n.speed;sessions+=n.sessions;
      if(!unavailable(n,s.policy,now)||unavailable(n,s.policy,now)==="busy")usable+=n.mbps
    }
    const {start,end}=billingPeriod(now,n.billing_day);
    projected+=cycleUsage(n,now)*(end-start)/Math.max(3600,now-Math.max(start,n.created))
  }
  return {spend,usable,load,sessions,projected,headroom:Math.max(0,usable*.7-load)}
}
export async function overview(db:D1Database,env:FleetEnv){
  const now=time();
  const s=await snapshot(db);
  const [events,hours,totals,orders,tcp]=await db.batch([
    db.prepare("SELECT at,kind,message FROM pn_events WHERE kind!='sample' ORDER BY at DESC LIMIT 25"),
    db.prepare("SELECT * FROM pn_capacity WHERE hour>=? ORDER BY hour").bind(now-7*86400),
    db.prepare(`SELECT substr(route,5,24) id,sum(uploaded+downloaded) AS bytes,
      sum(CASE WHEN hour=? AND route LIKE 'vps:%:tcp' THEN uploaded+downloaded ELSE 0 END) AS tcp
      FROM vpn_traffic_hourly WHERE route LIKE 'vps:%' AND hour>=? GROUP BY 1`)
      .bind(Math.floor(now/3600)*3600,billingPeriod(now,s.policy.day).start),
    db.prepare("SELECT id,created,cost,status,node FROM pn_requests WHERE status!='retired' ORDER BY created DESC"),
    // Only a pinned TCP grant moves payload handling off the Worker. Include
    // TCP relays in the denominator but keep UDP, XUDP and DNS out of both.
    db.prepare(`SELECT coalesce(sum(CASE WHEN route LIKE 'vps:%:tcp' THEN uploaded+downloaded ELSE 0 END),0) AS offloaded,
      coalesce(sum(uploaded+downloaded),0) AS total FROM vpn_traffic_hourly
      WHERE hour=? AND (route IN ('tcp','tcp-fallback') OR route LIKE 'vps:%:tcp' OR route LIKE 'vps:%:tcp-fallback')`)
      .bind(Math.floor(now/3600)*3600)
  ]);
  const usage=new Map((totals.results as {id:string;bytes:number;tcp:number}[]).map(r=>[r.id,r]));
  const nodes=s.nodes.map(n=>({...n,used:cycleUsage(n,now),reason:unavailable(n,s.policy,now),
    settled:usage.get(n.id)?.bytes??0,tcpOffloaded:usage.get(n.id)?.tcp??0,reset:billingPeriod(now,n.billing_day).end}));
  // Keep exceptions out of the policy echoed on every dashboard save.
  const {hybridRules,...policy}=s.policy;
  return {...s,tcpHour:tcp.results[0],policy,hybridRules,maxHybridRules,nodes,now,release,alerts:events.results,hours:hours.results,orders:orders.results,
    capacity:capacity(s,now),containerDrain:exhausted(s,now),dns:dnsReady(env),provider:providerReady(env),configured:configured(env)}
}
async function updateHybridRule(db:D1Database,rules:HybridRules,input:unknown){
  if(input===undefined)return;
  check(input&&typeof input==="object"&&!Array.isArray(input),"Invalid assignment.");
  const {uuid,choice,key}=input as Body;
  if(choice==="auto"&&typeof key==="string"){
    check(Object.hasOwn(rules,key),"Refresh the assignment list.",409);
    delete rules[key];return
  }
  check(typeof uuid==="string"&&UUID.test(uuid),"Enter the customer's regular VPN UUID.");
  check(choice==="include"||choice==="exclude"||choice==="auto","Choose a valid assignment.");
  const id=uuid.toLowerCase(),hash=await sha256(id);
  if(choice==="auto"){delete rules[hash];return}
  check(Object.hasOwn(rules,hash)||Object.keys(rules).length<maxHybridRules,"Remove an exception before adding another.",409);
  const exists=await db.prepare("SELECT 1 FROM vpn_access WHERE uuid=? LIMIT 1").bind(id).first();
  check(exists,"No customer found. Use the regular VPN UUID.",404);
  rules[hash]=choice
}
export async function manage(db:D1Database,env:FleetEnv,b:Body){
  check(configured(env),"Set FLEET_KEY to a 64-character random hex secret before setup.",503);
  const revision=()=>integer(b.revision,0,Number.MAX_SAFE_INTEGER);
  if(b.action==="create")return newNode(db,b,env);
  if(b.action==="retire"){
    check(typeof b.id==="string"&&/^[a-f0-9]{24}$/.test(b.id)&&b.cancelled===true);
    const r=await db.prepare(`UPDATE pn_requests SET status='retired'
      WHERE id=? AND status!='retired' AND created<unixepoch()-900 AND NOT EXISTS(
      SELECT 1 FROM pn_nodes WHERE id=pn_requests.node AND state!='revoked')`).bind(b.id).run();
    check(r.meta.changes===1,"First cancel with the provider, revoke the server and allow 15 minutes for registration to expire.",409);
    return {ok:true}
  }
  if(b.action==="policy"){
    const old=await snapshot(db);
    check(old.revision===revision(),"Refresh before saving settings.",409);
    // Never accept a bulk replacement from a stale dashboard or another editor.
    const p=settings({...b,vpsTcpPercent:b.vpsTcpPercent??old.policy.vpsTcpPercent,
      autoNodes:b.autoNodes??old.policy.autoNodes,hybridManual:b.hybridManual??old.policy.hybridManual,hybridRules:old.policy.hybridRules});
    await updateHybridRule(db,p.hybridRules,b.hybridAssignment);
    for(const key of p.autoNodes){
      check(old.policy.autoNodes.includes(key)||old.nodes.some(n=>n.id+":"+n.generation===key&&
        n.state==="active"&&n.version===release&&!unavailable(n,p,time())),"Select a healthy, current TCP server.",409)
    }
    if(p.vpsTcpPercent&&p.mode!=="off"){
      check(p.autoNodes.length,"Choose the trusted VPSs for existing profiles.");
      if(!old.policy.vpsTcpPercent||p.vpsTcpPercent>old.policy.vpsTcpPercent||p.autoNodes.join()!==old.policy.autoNodes.join())
        check(old.nodes.some(n=>trustedTcp(p,n)&&!unavailable(n,p,time())),"Select a healthy, current TCP server.",409);
      check(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pn_tcp_handoffs'").first(),
        "Apply upgrade-tcp-handoffs.sql before enabling VPS TCP.",409)
    }
    if(hybridEnabled(p)){
      const migrated=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pn_direct_profiles'").first();
      check(migrated,"Apply upgrade-direct.sql before offering direct profiles.",409);
    }
    if(p.automatic)check(providerReady(env),"Connect a provisioning provider first.");
    if(p.mode!=="off"){
      if(p.games!=="off"){
        check(p.gameTarget!=="container"||p.mode!=="vps-only","VPS only cannot use a Container preference for games.");
        if(p.gameTarget!=="auto"&&p.gameTarget!=="container")
          check(old.nodes.some(n=>n.id===p.gameTarget),"Choose an existing game relay.");
        check(p.games!=="manual"||p.gameRules.length>0,"Add at least one game domain or IP for manual mode.");
      }
      // A host outage must not prevent an operator from pausing hybrid.
      const pause=hybridEnabled(old.policy)&&!hybridEnabled(p)&&
        JSON.stringify({...p,hybridRules:{},hybridManual:false,directRollout:0})===
        JSON.stringify({...old.policy,hybridRules:{},hybridManual:false,directRollout:0});
      const reduceTcp=p.vpsTcpPercent<old.policy.vpsTcpPercent&&
        JSON.stringify({...p,vpsTcpPercent:0,autoNodes:[]})===JSON.stringify({...old.policy,vpsTcpPercent:0,autoNodes:[]});
      check(pause||reduceTcp||old.nodes.some(n=>!unavailable(n,p,time())),"Activate and verify a healthy relay first. Wait for its next heartbeat and refresh.",409);
    }
    const start=billingPeriod(time(),p.day).start;
    // A change to the billing day must take effect together with the new
    // accounting window. Never expose a half-applied policy to another colo.
    const saved=await db.prepare(`INSERT INTO pn_policy(id,settings,revision,updated,start,observed,bytes)
      SELECT 1,?1,1,unixepoch(),?3,unixepoch(),(SELECT coalesce(sum(uploaded+downloaded),0)
        FROM vpn_traffic_hourly WHERE hour>=?3 AND route NOT IN ('tcp','doh') AND route NOT LIKE 'vps:%')
      WHERE ?2=0 OR EXISTS(SELECT 1 FROM pn_policy WHERE revision=?2)
      ON CONFLICT(id) DO UPDATE SET settings=?1,revision=revision+1,observed=excluded.observed,
        updated=excluded.updated,start=excluded.start,bytes=excluded.bytes
      WHERE revision=?2 RETURNING revision`).bind(JSON.stringify(p),revision(),start).first();
    check(saved,"Refresh before saving settings.",409);
    invalidate(db);
    return saved
  }
  check(typeof b.id==="string"&&/^[0-9a-f]{24}$/.test(b.id));
  const id=b.id,n=await row(db,id);
  check(n,"Server not found.",404);
  if(b.action==="probe"){
    check(n.joined,"Finish installing the server.");
    return probe(db,n,env)
  }
  check(n.revision===revision(),"Refresh this server before making changes.",409);
  let save:D1PreparedStatement,token="";
  if(b.action==="edit"){
    const fields=parameters(b);
    check(fields[5]===n.billing_day||n.state==="pending","The reset day is fixed after installation.");
    save=db.prepare(`UPDATE pn_nodes SET name=?,region=?,max_sessions=?,cost=?,allowance=?,billing_day=?,mbps=?,weight=?,
      changed=unixepoch(),revision=revision+1 WHERE id=? AND revision=?`).bind(...fields,id,n.revision)
  }else if(b.action==="rotate"){
    check(n.state==="pending"||n.state==="standby"||n.state==="drain"&&n.sessions===0,"Drain active traffic before rotating credentials.");
    token=randomHex();
    save=db.prepare(`UPDATE pn_nodes SET state='pending',token_hash=?,expires=unixepoch()+900,
      joined=NULL,checked=0,ready=0,rtt=NULL,beat_ms=0,generation=generation+1,revision=revision+1,
      changed=unixepoch() WHERE id=? AND revision=?`).bind(await sha256(token),id,n.revision)
  }else{
    const state=b.action==="activate"?"active":b.action==="drain"||b.action==="update"?"drain":b.action==="revoke"?"revoked":null;
    check(state,"Unknown operation");
    if(state!=="revoked")check(n.joined,"Finish installing the server.");
    if(state==="active")check(n.ready&&n.beat_ms/1000>time()-60&&n.rtt&&n.checked>time()-660,"A recent healthy heartbeat and successful HTTPS probe are required.",409);
    save=db.prepare(`UPDATE pn_nodes SET state=?,target=?,activated=?,token_hash=NULL,expires=NULL,
      changed=unixepoch(),revision=revision+1 WHERE id=? AND revision=?`).bind(state,b.action==="update"?release:null,
        state==="active"?time():n.activated,id,n.revision)
  }
  const result=await save.run();
  check(result.meta.changes===1,"Server changed. Refresh and retry.",409);
  invalidate(db);
  if(token)return enrollment(env,id,n.host,token);
  return {ok:true}
}
