import {metadata} from "./metadata.ts";
import type { Lease, LeaseUsage } from "../security/admission";
import type { Transport } from "./traffic";

// A rolling deploy can encounter the old schema. Only retry a known missing
// view (a failed D1 batch is atomic), never an ambiguous write or timeout.
const missingUntil=new WeakMap<D1Database,number>();
const fastMissing=new WeakMap<D1Database,number>();
const legacyCloseUntil=new WeakMap<D1Database,number>();
export type Settlement={id:string;up:number;down:number;route?:string};
export interface Shard {
  reserve(uuid:string,ip:string,id:string):Promise<{deadline:number;budget:number}|null>;
  settle(uuid:string,item:Settlement):Promise<void>
}
export class Ledger {
  transport?:Transport|`vps:${string}:${Transport}`;
  private async settled<T>(action:(monitored:boolean)=>Promise<T>){
    const monitor=!!this.transport && (missingUntil.get(this.db)??0)<=Date.now();
    try{return await action(monitor);}
    catch(e){
      if(!monitor||!(e instanceof Error)||!/no such table: (?:main\.)?vpn_settlement\b/i.test(e.message+" "+String(e.cause)))throw e;
      missingUntil.set(this.db,Date.now()+60000);
      return action(false);
    }
  }
  constructor(private db:D1Database,private uuid:string,private ip:string,private session:string,private shard?:Shard){}
  private total(l:Lease,u:LeaseUsage){
    const total=u.uploadedBytes+u.downloadedBytes;
    if(!Number.isSafeInteger(u.uploadedBytes)||u.uploadedBytes<0||
      !Number.isSafeInteger(u.downloadedBytes)||u.downloadedBytes<0||
      !Number.isSafeInteger(total)||total>l.byteBudget)throw Error("Invalid usage");
    return total;
  }
  private settle(l:Lease,u:LeaseUsage,monitor:boolean){
    const total=this.total(l,u);
    if(monitor&&total>0)return this.db.prepare(
      "INSERT INTO vpn_settlement(id,uuid,route,uploaded,downloaded) VALUES(?,?,?,?,?)"
    ).bind(l.id,this.uuid,this.transport!,u.uploadedBytes,u.downloadedBytes);
    return this.db.prepare("UPDATE vpn_leases SET spent=?,ip='' WHERE id=? AND uuid=? AND spent IS NULL").bind(total,l.id,this.uuid);
  }
  // Count once per confirmed settlement, never per WebSocket frame. Totals
  // exclude outstanding reservations and untrusted/missing VPS receipts.
  uploaded=0;
  downloaded=0;
  finished=false;
  private record(u:LeaseUsage){
    this.uploaded+=u.uploadedBytes;
    this.downloaded+=u.downloadedBytes;
  }
  async release(l:Lease,u:LeaseUsage){
    await this.closeLease(l,u);
    this.record(u);
    this.finished=true;
  }
  private async closeLease(l:Lease,u:LeaseUsage){
    if(this.shard){
      this.total(l,u);
      await this.shard.settle(this.uuid,{id:l.id,up:u.uploadedBytes,down:u.downloadedBytes,route:this.transport});
      return
    }
    if((legacyCloseUntil.get(this.db)??0)<=Date.now()){
      const total=this.total(l,u);
      // Skip the nested settlement trigger and its second lease lookup.
      // Only a missing view allows retry. A timeout may already have committed.
      const close=(view:"vpn_close_fast"|"vpn_close")=>this.db.prepare(
        "INSERT INTO "+view+"(id,uuid,route,uploaded,downloaded) VALUES(?,?,?,?,?)")
        .bind(l.id,this.uuid,total&&this.transport?this.transport:null,u.uploadedBytes,u.downloadedBytes).run();
      if((fastMissing.get(this.db)??0)<=Date.now()){
        try{await close("vpn_close_fast");return}
        catch(e){
          if(!/no such table: (?:main\.)?vpn_close_fast\b/i.test(String(e)+" "+String((e as Error)?.cause)))throw e;
          fastMissing.set(this.db,Date.now()+60000)
        }
      }
      try{await close("vpn_close");return}
      catch(e){
        if(!(e instanceof Error)||!/no such table: (?:main\.)?vpn_(?:close|settlement)\b/i.test(e.message+" "+String(e.cause)))throw e;
        legacyCloseUntil.set(this.db,Date.now()+60000);
      }
    }
    await this.settled(monitor=>this.db.batch([
      this.settle(l,u,monitor),
      this.db.prepare("UPDATE vpn_meter SET ip='' WHERE uuid=? AND ip<>'' AND NOT EXISTS (SELECT 1 FROM vpn_leases WHERE uuid=? AND spent IS NULL AND deadline>unixepoch())").bind(this.uuid,this.uuid),
    ]));
  }
  async renew(l:Lease,u:LeaseUsage){
    const next=await this.issue({l,u});
    this.record(u);
    return next;
  }
  reserveMs=0;
  sqlMs?:number;
  dbColo?:string;
  attempts=0;
  private async denial(){
    const hints=metadata(this.db);
    if(hints.skipDiagnostic(this.uuid))return "unknown_account";
    // Snapshot for server diagnostics only. The atomic INSERT remains authoritative.
    const reason=await this.db.prepare(`SELECT CASE
      WHEN m.blocked!=0 THEN 'blocked'
      WHEN m.expires_at<=unixepoch() THEN 'expired'
      WHEN m.ip_limit>0 AND (SELECT count(DISTINCT a.ip) FROM vpn_leases a
        WHERE a.uuid=m.uuid AND a.spent IS NULL AND a.deadline>unixepoch() AND a.ip<>?)>=m.ip_limit THEN 'ip_mismatch'
      WHEN m.quota_bytes>0 AND q.used>=m.quota_bytes THEN 'quota_exhausted'
      ELSE 'state_changed' END AS reason
      FROM vpn_access m LEFT JOIN vpn_meter q ON m.uuid=q.uuid AND m.quota_epoch=q.epoch
      WHERE m.uuid=CAST(? AS TEXT)`).bind(this.ip,this.uuid).first<string>("reason");
    if(!reason)hints.unknown(this.uuid);
    return reason??"unknown_account";
  }
  // Let a recently disconnected IP settle. Stagger concurrent app
  // reconnects, and never retry renewals, ambiguous DB errors or other denials.
  async admit(signal:AbortSignal):Promise<Lease>{
    for(const delay of [160,400]){
      signal.throwIfAborted();
      try{return await this.issue();}
      catch(error){
        if(!(error instanceof Error)||error.message!=="ip_mismatch")throw error;
        signal.throwIfAborted();
        await new Promise<void>(resolve=>{
          const finish=()=>{
            clearTimeout(timer);
            signal.removeEventListener("abort",finish);
            resolve();
          };
          const timer=setTimeout(finish,delay+Math.floor(80*Math.random()));
          signal.addEventListener("abort",finish,{once:true});
        });
      }
    }
    signal.throwIfAborted();
    return this.issue();
  }
  async issue(previous?:{l:Lease;u:LeaseUsage}):Promise<Lease>{
    const id=crypto.randomUUID();
    if(!previous)this.attempts++;
    if(!previous&&this.shard){
      const start=Date.now();
      const row=await this.shard.reserve(this.uuid,this.ip,id);
      this.reserveMs+=Date.now()-start;
      if(!row)throw Error(await this.denial());
      return {id,sessionId:this.session,generation:1,expiresAt:row.deadline,byteBudget:row.budget}
    }
    // UUIDs are bound as text. Cast the parameter, keeping the indexed column
    // bare so SQLite can reuse the compound vpn_access plan across accounts.
    const insert=this.db.prepare(`INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget)
      SELECT ?1,m.uuid,m.quota_epoch,m.revision,?2,min(unixepoch()+30,m.expires_at),
        CASE WHEN m.quota_bytes>0 THEN min(4194304,m.quota_bytes-coalesce(q.used,0)) ELSE 16777216 END
      FROM vpn_access m LEFT JOIN vpn_meter q ON m.uuid=q.uuid AND m.quota_epoch=q.epoch
      WHERE m.uuid=CAST(?3 AS TEXT) AND m.blocked=0 AND m.expires_at>unixepoch()
      AND CASE m.ip_limit WHEN 0 THEN 1 WHEN 1 THEN NOT EXISTS(
        SELECT 1 FROM vpn_leases a WHERE a.uuid=m.uuid AND a.spent IS NULL AND a.deadline>unixepoch() AND a.ip<>?2)
        ELSE (SELECT count(DISTINCT a.ip) FROM vpn_leases a
        WHERE a.uuid=m.uuid AND a.spent IS NULL AND a.deadline>unixepoch() AND a.ip<>?2)<m.ip_limit END
      AND (m.quota_bytes=0 OR coalesce(q.used,0)<m.quota_bytes)
      AND (?4 IS NULL OR EXISTS(SELECT 1 FROM vpn_leases WHERE id=?4 AND revision=m.revision AND uuid=m.uuid AND deadline>unixepoch() AND spent IS NOT NULL AND successor IS NULL))
      RETURNING deadline,budget,revision`).bind(id,this.ip,this.uuid,previous?.l.id??null);
    // vpn_reserve refreshes the display IP in the same write as the reservation.
    const start=previous?0:Date.now();
    const result=previous?(await this.settled(monitor=>this.db.batch<{deadline:number;budget:number;revision:number}>([
      this.settle(previous.l,previous.u,monitor),insert,
      this.db.prepare("UPDATE vpn_leases SET successor=? WHERE id=? AND successor IS NULL AND EXISTS(SELECT 1 FROM vpn_leases WHERE id=?)").bind(id,previous.l.id,id)
     ])))[1]:await insert.run<{deadline:number;budget:number;revision:number}>();
    const row=result.results[0];
    if(!previous){
      this.reserveMs+=Date.now()-start;
      this.sqlMs=result.meta?.timings?.sql_duration_ms;
      this.dbColo=result.meta?.served_by_colo;
      if(row)metadata(this.db).accepted(this.uuid,row.revision);
    }
    if(!row)throw Error(await this.denial());
    return {id,sessionId:this.session,generation:(previous?.l.generation??0)+1,expiresAt:row.deadline,byteBudget:row.budget};
  }
}
