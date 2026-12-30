import {DurableObject} from "cloudflare:workers";
import type {Settlement} from "./ledger";

// Bounded, short-lived queues. D1 remains authoritative across restarts,
// rolling deployments and different Workers. No positive authorization cache.
export async function reserveMany(db:D1Database,uuid:string,ip:string,ids:string[]){
  if(!ids.length||ids.length>48)throw Error("invalid batch");
  const result=await db.prepare(`WITH access AS MATERIALIZED (
    SELECT m.uuid,m.quota_epoch,m.revision,m.expires_at,m.quota_bytes-coalesce(q.used,0) AS remaining,
      m.quota_bytes AS quota FROM vpn_access m LEFT JOIN vpn_meter q ON m.uuid=q.uuid AND m.quota_epoch=q.epoch
    WHERE m.uuid=CAST(?1 AS TEXT) AND m.blocked=0 AND m.expires_at>unixepoch()
    AND CASE m.ip_limit WHEN 0 THEN 1 WHEN 1 THEN NOT EXISTS(
      SELECT 1 FROM vpn_leases a WHERE a.uuid=m.uuid AND a.spent IS NULL AND a.deadline>unixepoch() AND a.ip<>?2)
      ELSE (SELECT count(DISTINCT a.ip) FROM vpn_leases a
      WHERE a.uuid=m.uuid AND a.spent IS NULL AND a.deadline>unixepoch() AND a.ip<>?2)<m.ip_limit END
  )
  INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget)
    SELECT j.value,m.uuid,m.quota_epoch,m.revision,?2,min(unixepoch()+30,m.expires_at),
      CASE WHEN quota>0 THEN min(4194304,remaining-4194304*j.key) ELSE 16777216 END
    FROM access m CROSS JOIN json_each(?3) j WHERE quota=0 OR remaining>4194304*j.key
    RETURNING id,deadline,budget`).bind(uuid,ip,JSON.stringify(ids)).all<{id:string;deadline:number;budget:number}>();
  return new Map(result.results.map(r=>[r.id,r]))
}
export async function settleMany(db:D1Database,uuid:string,items:Settlement[]){
  if(!items.length||items.length>48)throw Error("invalid batch");
  const tracked=items.filter(i=>i.route&&i.up+i.down>0);
  const other=items.filter(i=>!i.route||!i.up&&!i.down);
  const statements=[];
  if(tracked.length)statements.push(db.prepare(`INSERT INTO vpn_settlement(id,uuid,route,uploaded,downloaded)
    SELECT value->>'id',?,value->>'route',value->>'up',value->>'down' FROM json_each(?)`).bind(uuid,JSON.stringify(tracked)));
  if(other.length)statements.push(db.prepare(`UPDATE vpn_leases SET spent=(j.value->>'up')+(j.value->>'down'),ip=''
    FROM json_each(?) j WHERE vpn_leases.id=(j.value->>'id') AND uuid=? AND spent IS NULL`).bind(JSON.stringify(other),uuid));
  statements.push(db.prepare(`UPDATE vpn_meter SET ip='' WHERE uuid=? AND ip<>'' AND NOT EXISTS
    (SELECT 1 FROM vpn_leases WHERE uuid=? AND spent IS NULL AND deadline>unixepoch())`).bind(uuid,uuid));
  await db.batch(statements)
}

// The queue and in-flight D1 operations share a ceiling per account.
// Never replay a request that might already have committed.
class BufferGroup<T,R>{
  private outstanding=0;
  pending=new Map<string,{input:T;result:PromiseWithResolvers<R>}[]>();
  async add(key:string,input:T,apply:(entries:T[])=>Promise<R[]>){
    if(this.outstanding>=512)throw Error("account queue full");
    this.outstanding++;
    const queue=this.pending.get(key)??[];
    const result=Promise.withResolvers<R>();
    queue.push({input,result});
    if(queue.length===1){
      this.pending.set(key,queue);
      const run=async()=>{
        if(this.pending.get(key)===queue)this.pending.delete(key);
        try{
          const out=await apply(queue.map(x=>x.input));
          queue.forEach((x,i)=>x.result.resolve(out[i]))
        }catch(e){queue.forEach(x=>x.result.reject(e))}
        finally{this.outstanding-=queue.length}
      };
      setTimeout(()=>{void run()},4)
    }
    if(queue.length>=48)this.pending.delete(key);
    return result.promise
  }
}
export class AccountShard extends DurableObject<{PORTAL_DB:D1Database}>{
  private reservations=new BufferGroup<string,{deadline:number;budget:number;batchSize:number}|null>();
  private settlements=new BufferGroup<Settlement,void>();
  async reserve(uuid:string,ip:string,id:string){
    return this.reservations.add(uuid+"/"+ip,id,async ids=>{
      const rows=await reserveMany(this.env.PORTAL_DB,uuid,ip,ids);
      return ids.map(k=>{
        const row=rows.get(k);
        return row?{deadline:row.deadline,budget:row.budget,batchSize:ids.length}:null;
      })
    })
  }
  async settle(uuid:string,item:Settlement){
    return this.settlements.add(uuid,item,async items=>{
      await settleMany(this.env.PORTAL_DB,uuid,items);
      return items.map(()=>undefined)
    })
  }
}
