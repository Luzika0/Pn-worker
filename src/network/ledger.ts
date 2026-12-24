import type { Lease, LeaseUsage } from "../security/admission";
export class Ledger {
  constructor(private db:D1Database,private uuid:string,private ip:string,private session:string){}
  private settle(l:Lease,u:LeaseUsage){
    const total=u.uploadedBytes+u.downloadedBytes;
    if(![u.uploadedBytes,u.downloadedBytes,total].every(n=>Number.isSafeInteger(n)&&n>=0)||total>l.byteBudget)throw Error("Invalid usage");
    return this.db.prepare("UPDATE vpn_leases SET spent=?,ip='' WHERE id=? AND uuid=? AND spent IS NULL").bind(total,l.id,this.uuid);
  }
  async release(l:Lease,u:LeaseUsage){
    await this.db.batch([
      this.settle(l,u),
      this.db.prepare("UPDATE vpn_meter SET ip='' WHERE uuid=? AND NOT EXISTS (SELECT 1 FROM vpn_leases WHERE uuid=? AND spent IS NULL AND deadline>unixepoch())").bind(this.uuid,this.uuid),
    ]);
  }
  async renew(l:Lease,u:LeaseUsage){return this.issue({l,u});}
  private async denial(){
    // Snapshot for server diagnostics only. The atomic INSERT remains authoritative.
    const reason=await this.db.prepare(`SELECT CASE
      WHEN m.blocked!=0 THEN 'blocked'
      WHEN m.expires_at<=unixepoch() THEN 'expired'
      WHEN m.plan_id='trial' AND EXISTS(SELECT 1 FROM vpn_leases a WHERE a.uuid=m.uuid AND a.spent IS NULL AND a.deadline>unixepoch() AND a.ip<>?) THEN 'ip_mismatch'
      WHEN m.plan_id='trial' AND q.used>=30000000000 THEN 'quota_exhausted'
      WHEN (SELECT count(*) FROM vpn_leases WHERE uuid=m.uuid AND spent IS NULL AND deadline>unixepoch())>=64 THEN 'connection_limit'
      ELSE 'state_changed' END AS reason
      FROM portal_managed m LEFT JOIN vpn_meter q ON m.uuid=q.uuid AND m.quota_epoch=q.epoch
      WHERE m.uuid=?`).bind(this.ip,this.uuid).first<string>("reason");
    return reason??"unknown_account";
  }
  async issue(previous?:{l:Lease;u:LeaseUsage}):Promise<Lease>{
    const id=crypto.randomUUID();
    const batch=previous?[this.settle(previous.l,previous.u)]:[];
    batch.push(this.db.prepare(`INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget)
      SELECT ?,m.uuid,m.quota_epoch,m.revision,?,min(unixepoch()+30,m.expires_at),
        CASE WHEN m.plan_id='trial' THEN min(4194304,30000000000-coalesce(q.used,0)) ELSE 16777216 END
      FROM portal_managed m LEFT JOIN vpn_meter q ON m.uuid=q.uuid AND m.quota_epoch=q.epoch
      WHERE m.uuid=? AND m.blocked=0 AND m.expires_at>unixepoch()
      AND (m.plan_id!='trial' OR (NOT EXISTS(SELECT 1 FROM vpn_leases a WHERE a.uuid=m.uuid AND a.spent IS NULL AND a.deadline>unixepoch() AND a.ip<>?) AND coalesce(q.used,0)<30000000000))
      AND (? IS NULL OR EXISTS(SELECT 1 FROM vpn_leases WHERE id=? AND revision=m.revision AND uuid=m.uuid AND deadline>unixepoch() AND spent IS NOT NULL AND successor IS NULL))
      AND (SELECT count(*) FROM vpn_leases WHERE uuid=m.uuid AND spent IS NULL AND deadline>unixepoch())<64
      RETURNING deadline,budget`).bind(id,this.ip,this.uuid,this.ip,previous?.l.id??null,previous?.l.id??null));
    batch.push(this.db.prepare("UPDATE vpn_meter SET ip=? WHERE uuid=? AND EXISTS(SELECT 1 FROM vpn_leases WHERE uuid=? AND ip=? AND spent IS NULL AND deadline>unixepoch())").bind(this.ip,this.uuid,this.uuid,this.ip));
    if(previous)batch.push(this.db.prepare("UPDATE vpn_leases SET successor=? WHERE id=? AND successor IS NULL AND EXISTS(SELECT 1 FROM vpn_leases WHERE id=?)").bind(id,previous.l.id,id));
    const result=await this.db.batch<{deadline:number;budget:number}>(batch);
    const row=result[previous?1:0].results[0];
    if(!row)throw Error(await this.denial());
    return {id,sessionId:this.session,generation:(previous?.l.generation??0)+1,expiresAt:row.deadline,byteBudget:row.budget};
  }
}
