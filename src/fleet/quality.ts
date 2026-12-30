import {mac,time,type RelayNode,type Snapshot} from "./model";
import {sampleDiagnostic} from "../network/diagnostics";

type NodeRef=Pick<RelayNode,"id"|"generation">;
export type UdpHint={node:string;generation:number;expires:number};
export type SharedLoss=UdpHint&{token:string};
const hints=new WeakMap<Snapshot,Map<string,UdpHint>>();
const missing=new WeakMap<D1Database,number>();

// Add a bounded read to the existing cold routing batch. An older database
// keeps the original local protection. Only read-only statements may be retried.
export async function routeBatch(db:D1Database,reads:D1PreparedStatement[]){
  if((missing.get(db)??0)<=Date.now()){
    try{
      return await db.batch([...reads,db.prepare(`SELECT token,node,generation,expires
        FROM pn_udp_retries WHERE hits>=2 AND expires>unixepoch()
        ORDER BY expires DESC LIMIT 256`)])
    }catch(error){
      if(!/no such table: (?:main\.)?pn_udp_retries\b/i.test(String(error)+" "+String((error as Error)?.cause)))throw error;
      missing.set(db,Date.now()+60000);
    }
  }
  return db.batch(reads)
}
export function loadHints(s:Snapshot,rows:SharedLoss[]){
  if(rows.length)hints.set(s,new Map(rows.map(({token,...hint})=>[token,hint])))
}
const tokenFor=(key:string,s:Snapshot,account:string,colo:string,dns=false)=>
  mac(key,JSON.stringify([dns?"dns-v1":"udp443-v1",s.revision,account,colo]));
export async function sharedLoss(s:Snapshot,key:string,account:string,colo:string,dns=false){
  const entries=hints.get(s);
  if(!entries)return;
  const hint=entries.get(await tokenFor(key,s,account,colo,dns));
  if(hint&&hint.expires>time())return hint
}

type Report={kind:"setup";upgradeMs:number}|{kind:"failed"|"switch"}|
  {kind:"early";key:string;table:Snapshot;account:string;colo:string;dns?:boolean};

// Never put reporting on the critical path or allow it to change billing.
// No extra public endpoints, connection timers, per-packet writes or logs
// containing the hint token, customer, IP or destination.
export async function reportQuality(db:D1Database,n:NodeRef,report:Report){
  if((missing.get(db)??0)>Date.now())return;
  try{
    const timing=report.kind==="setup";
    const record=db.prepare(`INSERT INTO pn_relay_quality
      (minute,node,generation,samples,upgrade_ms,dns_early,failed,early,switches)
      VALUES(unixepoch()/60*60,?,?,?,?,?,?,?,?)
      ON CONFLICT(minute,node,generation) DO UPDATE SET
        samples=samples+excluded.samples,upgrade_ms=upgrade_ms+excluded.upgrade_ms,
        dns_early=dns_early+excluded.dns_early,failed=failed+excluded.failed,
        early=early+excluded.early,switches=switches+excluded.switches`)
      .bind(n.id,n.generation,Number(timing),timing?report.upgradeMs:0,Number(report.kind==="early"&&!!report.dns),
        Number(report.kind==="failed"),Number(report.kind==="early"&&!report.dns),Number(report.kind==="switch"));
    if(report.kind!=="early"){await record.run();return}
    const token=await tokenFor(report.key,report.table,report.account,report.colo,report.dns);
    // Keep the window bounded even under a sustained retry loop. A loss on
    // another node starts a fresh sequence, it never counts against both.
    const hint=db.prepare(`INSERT INTO pn_udp_retries(token,node,generation,hits,expires)
      VALUES(?,?,?,1,unixepoch()+30) ON CONFLICT(token) DO UPDATE SET
        node=excluded.node,generation=excluded.generation,
        hits=CASE WHEN expires>unixepoch() AND node=excluded.node AND generation=excluded.generation THEN 2 ELSE 1 END,
        expires=CASE WHEN expires>unixepoch() AND node=excluded.node AND generation=excluded.generation
          AND hits>=2 THEN expires ELSE excluded.expires END`).bind(token,n.id,n.generation);
    await db.batch([record,hint])
  }catch{
    const suppressed=sampleDiagnostic("quality-write");
    if(suppressed!==undefined)console.warn("[Fleet] Quality report unavailable",{suppressed})
  }
}

export type Quality={node:string;generation:number;samples:number;upgradeMs:number|null;dnsEarly:number;
  failed:number;early:number;switches:number};
export async function readQuality(db:D1Database,now:number){
  const since=Math.floor(now/60)*60-14*60;
  try{
    const rows=await db.prepare(`SELECT node,generation,sum(samples) samples,
      round(sum(upgrade_ms)*1.0/nullif(sum(samples),0)) upgradeMs,
      sum(dns_early) dnsEarly,
      sum(failed) failed,sum(early) early,sum(switches) switches FROM pn_relay_quality
      WHERE minute BETWEEN ? AND ? GROUP BY node,generation`).bind(since,now).all<Quality>();
    return {since,rows:rows.results}
  }catch{return null}
}
