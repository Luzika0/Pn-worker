import { UUID } from "./plans.ts";

export const DAY=86400;
export const PAID_IP_LIMIT=3;
export const TRIAL={id:"trial",label:"Free trial",days:3,bytes:30_000_000_000,clientIpLimit:1,cooldownDays:7} as const;
export interface Managed {
  paid_ip_limit?:number|null;
  telegram_sub:string;uuid:string;plan_id:"trial"|"14d"|"1m"|"3m";expires_at:number;
  trial_retry_at:number;quota_epoch:number;blocked:0|1;revision:number;synced_revision:number;sync_attempt_at:number;
}
export interface ProvisionEnv {
  PROVISION_ORIGIN?:string;
  PROVISION_TOKEN?:string;
}
export function provisioningConfigured(env:ProvisionEnv):boolean{
  try{
    const u=new URL(env.PROVISION_ORIGIN??"");
    return u.protocol==="https:"&&!u.username&&!u.password&&u.pathname==="/"&&!u.search&&!u.hash&&typeof env.PROVISION_TOKEN==="string"&&env.PROVISION_TOKEN.length>=32;
  }catch{return false;}
}
export async function managedFor(db:D1Database,subject:string):Promise<Managed|null>{
  return db.prepare("SELECT * FROM portal_managed WHERE telegram_sub=?").bind(subject).first<Managed>();
}
export function trialEligibility(row:Managed|null,now:number){
  const retryAt=row?.trial_retry_at??0;
  return {eligible:!row?.blocked&&(!row||row.expires_at<=now)&&retryAt<=now,retryAt:Math.max(retryAt,row?.expires_at??0)};
}
// One conditional SQL write, not a read-then-write. Concurrent claims cannot
// extend validity or reset the trial quota. The Telegram subject is the identity.
export async function claimTrial(db:D1Database,subject:string,now:number,uuid=crypto.randomUUID()):Promise<Managed|null>{
  return db.prepare(`INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at,trial_retry_at)
    SELECT telegram_sub,?,'trial',?,? FROM portal_members
    WHERE telegram_sub=? AND vpn_uuid IS NULL
    ON CONFLICT(telegram_sub) DO UPDATE SET
      plan_id='trial',expires_at=excluded.expires_at,trial_retry_at=excluded.trial_retry_at,
      quota_epoch=portal_managed.quota_epoch+1,revision=portal_managed.revision+1,sync_attempt_at=0
    WHERE portal_managed.blocked=0 AND portal_managed.expires_at<=? AND portal_managed.trial_retry_at<=?
    RETURNING *`).bind(uuid,now+3*DAY,now+10*DAY,subject,now,now).first<Managed>();
}
export function provisioningPayload(row:Managed){
  if(!UUID.test(row.uuid)||!Number.isSafeInteger(row.expires_at)||!Number.isSafeInteger(row.revision)||!Number.isSafeInteger(row.quota_epoch))throw new Error("Invalid entitlement");
  const trial=row.plan_id==="trial";
  return {uuid:row.uuid,planId:row.plan_id,expiresAt:new Date(row.expires_at*1000).toISOString(),enabled:row.blocked===0,
    revision:row.revision,quotaEpoch:row.quota_epoch,bandwidthLimitBytes:trial?TRIAL.bytes:0,
    clientIpLimit:trial?TRIAL.clientIpLimit:row.paid_ip_limit??PAID_IP_LIMIT,deviceLimit:64};
}
export async function deliverEntitlement(env:ProvisionEnv,row:Managed,request:typeof fetch=fetch):Promise<void>{
  if(!provisioningConfigured(env))throw new Error("Provisioning authority not configured");
  const payload=provisioningPayload(row);
  const url=new URL("/internal/v1/entitlements/"+row.uuid,env.PROVISION_ORIGIN!);
  const response=await request(url,{method:"PUT",redirect:"error",headers:{"Content-Type":"application/json",Authorization:"Bearer "+env.PROVISION_TOKEN},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw new Error("Entitlement delivery failed");
  const data=await response.json() as {uuid?:string;revision?:number;applied?:boolean};
  if(data.uuid!==row.uuid||data.revision!==row.revision||data.applied!==true)throw new Error("Invalid entitlement acknowledgement");
}
export async function syncManaged(db:D1Database,env:ProvisionEnv,row:Managed,now:number,request:typeof fetch=fetch):Promise<boolean>{
  if(row.synced_revision===row.revision)return true;
  if(!provisioningConfigured(env))return false;
  const claimed=await db.prepare("UPDATE portal_managed SET sync_attempt_at=? WHERE telegram_sub=? AND revision=? AND synced_revision<revision AND sync_attempt_at<=? RETURNING *").bind(now,row.telegram_sub,row.revision,now-30).first<Managed>();
  if(!claimed)return false;
  try{
    if(claimed.plan_id!=="trial"){
      claimed.paid_ip_limit=await db.prepare("SELECT paid_ip_limit FROM portal_member_controls WHERE telegram_sub=?")
        .bind(claimed.telegram_sub).first<number>("paid_ip_limit");
    }
    await deliverEntitlement(env,claimed,request);
    const done=await db.prepare("UPDATE portal_managed SET synced_revision=? WHERE telegram_sub=? AND revision=? RETURNING revision").bind(claimed.revision,claimed.telegram_sub,claimed.revision).first();
    return !!done;
  }catch{return false;}
}
export async function reconcileManaged(db:D1Database,env:ProvisionEnv,now:number):Promise<void>{
  if(!provisioningConfigured(env))return;
  const pending=await db.prepare("SELECT * FROM portal_managed WHERE synced_revision<revision AND sync_attempt_at<=? ORDER BY sync_attempt_at LIMIT 10").bind(now-30).all<Managed>();
  await Promise.all(pending.results.map(row=>syncManaged(db,env,row,now)));
}
