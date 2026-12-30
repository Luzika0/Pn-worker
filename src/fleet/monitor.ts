import {randomHex} from "../portal/crypto";
import {capacity,event,newNode,probe,providerReady} from "./control";
import {configured,exhausted,mac,cycleUsage,unavailable,snapshot,time,type FleetEnv,type Snapshot} from "./model";
import {invalidate,measureContainer} from "./routing";

export function forecast(samples:{mbps:number;hour:number}[],now:number){
  const recent=samples.filter(x=>x.hour>=now-86400);
  const previous=samples.filter(x=>x.hour<now-86400);
  const peak=Math.max(0,...recent.map(x=>x.mbps));
  const before=Math.max(0,...previous.map(x=>x.mbps));
  // Require two days of history before extrapolating. Never provision on a forecast alone.
  const trend=previous.length>=24&&recent.length>=23?Math.min(peak*.25,Math.max(0,peak-before)):0;
  return {peak,projected:peak+trend}
}

export async function provision(db:D1Database,env:FleetEnv,s:Snapshot,now:number,send:typeof fetch=(i,o)=>fetch(i,o)){
  const p=s.policy;
  if(!p.automatic||!providerReady(env)||p.mode==="off")return;
  const url=new URL(env.FLEET_PROVISION_URL!);
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash)return;
  const id=randomHex(12);
  // Fence overlapping crons, stale policies and ambiguous provider responses.
  // Count provider orders even if a node is revoked. Only provider cancellation
  // verified by the operator removes the reserved cost.
  const added=await db.prepare(`INSERT INTO pn_requests(id,created,cost,status)
    SELECT ?1,?2,?3,'pending'
    WHERE EXISTS (SELECT 1 FROM pn_policy WHERE revision=?4 AND json_extract(settings,'$.automatic')=1
      AND json_extract(settings,'$.mode')<>'off' AND json_extract(settings,'$.nodeCents')=?3
      AND json_extract(settings,'$.maxNodes')=?5 AND json_extract(settings,'$.monthlyCents')=?6)
      AND NOT EXISTS (SELECT 1 FROM pn_requests WHERE created>?2-86400 OR status IN ('pending','review'))
      AND NOT EXISTS (SELECT 1 FROM pn_nodes WHERE state IN ('pending','standby') AND external=1)
      AND (SELECT count(*) FROM pn_nodes WHERE state!='revoked')<?5
      AND (SELECT count(*) FROM pn_requests WHERE status!='retired')<?5
      AND (SELECT coalesce(sum(cost),0) FROM pn_requests WHERE status!='retired')+
          (SELECT coalesce(sum(cost),0) FROM pn_nodes WHERE external=0 AND state!='revoked')+?3<=?6
    RETURNING id`).bind(id,now,p.nodeCents,s.revision,p.maxNodes,p.monthlyCents).first();
  if(!added)return;
  try{
    const template=s.nodes.filter(n=>n.state==="active").sort((a,b)=>b.speed-a.speed)[0];
    if(!template)throw Error();
    const entry=await newNode(db,{name:"Auto "+id.slice(0,6),region:template.region,cost:p.nodeCents,
      max_sessions:template.max_sessions,weight:template.weight,mbps:template.mbps,
      allowance:template.allowance/1e9,billing_day:template.billing_day,auto_dns:true},env,true);
    await db.prepare("UPDATE pn_requests SET node=? WHERE id=?").bind(entry.id,id).run();
    const body=JSON.stringify({requestId:id,limitCents:p.nodeCents,region:template.region,minimumMbps:template.mbps,
      minimumTransferGB:template.allowance/1e9,expiresAt:time()+900,origin:env.PORTAL_ORIGIN,...entry});
    const signature=await mac(env.FLEET_PROVISION_KEY!,now+"."+body);
    if(!await db.prepare("SELECT 1 FROM pn_policy WHERE revision=?").bind(s.revision).first())throw Error();
    const res=await send(url.toString(),{method:"POST",redirect:"manual",signal:AbortSignal.timeout(12000),
      headers:{"Content-Type":"application/json","Idempotency-Key":id,"X-PN-Time":String(now),"X-PN-Signature":signature},body});
    if(!res.ok)throw Error();
    const result=await res.json<{requestId:string;accepted:boolean;monthlyCents:number}>();
    if(result.accepted!==true||result.requestId!==id||!Number.isInteger(result.monthlyCents)||result.monthlyCents<0||result.monthlyCents>p.nodeCents)throw Error();
    await db.prepare("UPDATE pn_requests SET status='accepted' WHERE id=?").bind(id).run();
  }catch{
    await db.prepare("UPDATE pn_requests SET status='review' WHERE id=?").bind(id).run();
    await event(db,id,"review","Check the provider order before retrying. Automatic purchases paused.",now);
    return
  }
  await event(db,id,"purchase","New server ordered. Verify the server in Infrastructure.",now)
}

export async function monitor(db:D1Database,env:FleetEnv,now=time()){
  if(!configured(env))return;
  let s=await snapshot(db);
  if(!s.revision&&!s.nodes.length)return;
  // Abandoned handoffs are invalid at expiry even between cleanup runs.
  await db.prepare("DELETE FROM pn_tcp_handoffs WHERE expires<=unixepoch()").run().catch(()=>{});
  await db.prepare("DELETE FROM pn_tcp_retries WHERE expires<=unixepoch()").run().catch(()=>{});
  await db.prepare("DELETE FROM pn_tcp_pending WHERE expires<=unixepoch()").run().catch(()=>{});
  await db.batch([
    db.prepare("DELETE FROM pn_udp_retries WHERE expires<=unixepoch()"),
    db.prepare("DELETE FROM pn_relay_quality WHERE minute<unixepoch()-3600")
  ]).catch(()=>{});
  if(s.revision)s=await measureContainer(db,s,now);
  const p=s.policy,hour=Math.floor(now/3600)*3600;
  // Bound scheduled requests. Prioritize the oldest checks. Nodes without
  // fresh heartbeats never enter the pool, regardless of the last probe.
  const eligible=s.nodes.filter(n=>n.joined&&n.state!=="drain"&&n.ready&&now-n.beat_ms/1000<60)
    .sort((a,b)=>a.checked-b.checked);
  // Do not starve existing portal reconciliation when running a large fleet.
  for(let i=0;i<eligible.length;i+=4){
    await Promise.all(eligible.slice(i,i+4).map(async n=>{
      const wasOk=n.rtt!=null;
      const result=await probe(db,n,env);
      n.checked=now;n.rtt=result.rtt;
      if(result.ok&&!wasOk&&n.state==="active")await event(db,n.id,"restored",n.name+" passed its health check.",now,hour);
      if(result.ok&&n.external&&n.state==="standby"&&p.automatic&&wasOk&&n.generation===1){
        await db.prepare(`UPDATE pn_nodes SET state='active',activated=?,changed=?,revision=revision+1
          WHERE id=? AND state='standby' AND revision=? AND EXISTS(
          SELECT 1 FROM pn_requests WHERE node=pn_nodes.id AND status='accepted')
          AND EXISTS (SELECT 1 FROM pn_policy WHERE id=1 AND revision=?)`)
          .bind(now,now,n.id,n.revision,s.revision).run();
      }
    }))
  }
  const stats=capacity(s,now);
  await db.prepare(`INSERT INTO pn_capacity(hour,mbps,sessions,nodes) VALUES(?,?,?,?)
    ON CONFLICT(hour) DO UPDATE SET mbps=max(mbps,excluded.mbps),sessions=max(sessions,excluded.sessions),nodes=excluded.nodes`)
    .bind(hour,stats.load,stats.sessions,eligible.length).run();
  if(hour%86400===0)await db.batch([
    db.prepare("DELETE FROM pn_events WHERE at<?").bind(now-30*86400),
    db.prepare("DELETE FROM pn_capacity WHERE hour<?").bind(now-35*86400)
  ]);
  if(p.mode==="off")return;
  const day=Math.floor(now/86400);
  if(exhausted(s,now))await event(db,"pool","drain","Container cutoff reached. New relay sessions need a VPS.",now,s.start);
  for(const n of s.nodes){
    if(n.state!=="active")continue;
    const reason=unavailable(n,p,now);
    if(reason==="starting")continue;
    if(reason)await event(db,n.id,reason,n.name+" · "+reason+". New sessions are redirected or rejected.",now,day);
    else if(cycleUsage(n,now)>=n.allowance*.8)await event(db,n.id,"warning",n.name+" has used at least 80% of its transfer allowance.",now,n.cycle)
  }
  const none=!s.nodes.some(n=>!unavailable(n,p,now));
  if(none)await event(db,"pool","availability","No VPS is currently eligible for relay traffic.",now,hour);
  // Three consecutive high-load observations at least 4 minutes apart.
  if(stats.usable&&stats.load>=stats.usable*.7){
    const slot=Math.floor(now/300);
    const added=await db.prepare("INSERT OR IGNORE INTO pn_events(event,node,kind,at,message) VALUES(?,'pool','sample',?,'') RETURNING at")
      .bind("pressure:"+slot,now).first();
    if(added){
      const count=await db.prepare("SELECT count(*) AS n FROM pn_events WHERE kind='sample' AND at BETWEEN ? AND ?")
        .bind(now-690,now-240).first<number>("n");
      if(count&&count>=2){
        await event(db,"pool","capacity","Sustained relay demand above 70% of measured capacity.",now,hour);
        await provision(db,env,s,now)
      }
    }
  }
  invalidate(db)
}
