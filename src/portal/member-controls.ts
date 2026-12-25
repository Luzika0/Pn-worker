import { HttpError } from "./accounts";
import { claimTrial } from "./subscriptions";

export interface Controls {
  paid_ip_limit:number|null;
  request_kind:"trial"|"ips"|null;
  requested_at:number|null;
  declined:number;
}

export function memberControls(db:D1Database,subject:string) {
  return db.prepare("SELECT * FROM portal_member_controls WHERE telegram_sub=?").bind(subject).first<Controls>();
}

// A customer may only notify the administrator. Eligibility is checked again
// at grant time, so a later payment or suspension cannot be overwritten.
export async function requestAccess(db:D1Database,subject:string,kind:"trial"|"ips",revision:number|null=null) {
  const check=kind==="trial"?`AND EXISTS(SELECT 1 FROM portal_trial_current WHERE published=1 AND (? IS NULL OR revision=?))`:"";
  const row=await db.prepare(`INSERT INTO portal_member_controls(telegram_sub,request_kind,requested_at,declined)
    SELECT m.telegram_sub,?,unixepoch(),0 FROM portal_members m
    LEFT JOIN portal_managed p ON m.telegram_sub=p.telegram_sub
    WHERE m.telegram_sub=? ${check} AND m.vpn_uuid IS NULL AND coalesce(p.blocked,0)=0 AND (
      (?='trial' AND coalesce(p.expires_at,0)<=unixepoch() AND coalesce(p.trial_retry_at,0)<=unixepoch()) OR
      (?='ips' AND p.plan_id<>'trial' AND p.expires_at>unixepoch()))
    ON CONFLICT(telegram_sub) DO UPDATE SET request_kind=excluded.request_kind,declined=0,
      requested_at=CASE WHEN request_kind=excluded.request_kind AND declined=0
        THEN requested_at ELSE excluded.requested_at END
    RETURNING telegram_sub`).bind(kind,subject,...(kind==="trial"?[revision,revision]:[]),kind,kind).first();
  if(!row)throw new HttpError(409,"The offer or your eligibility changed. Refresh your account.");
}

export async function reviewRequest(db:D1Database,subject:string,action:string,body:Record<string,unknown>,ready:boolean) {
  if(action==="trial"){
    if(!ready)throw new HttpError(503,"Enable the managed gateway first.");
    if(body.revision!==undefined&&typeof body.revision!=="number")throw new HttpError(400,"Invalid offer version.");
    const row=await claimTrial(db,subject,Math.floor(Date.now()/1000),undefined,body.revision??null);
    if(!row)throw new HttpError(409,"Refresh the member list and check the offer, subscription or trial cooldown.");
    return {ok:true,expiresAt:row.expires_at};
  }
  if((body.kind!=="trial"&&body.kind!=="ips")||
    typeof body.requestedAt!=="number"||!Number.isSafeInteger(body.requestedAt))
    throw new HttpError(400,"Select a pending request.");
  const row=await db.prepare(`UPDATE portal_member_controls SET declined=1
    WHERE telegram_sub=? AND request_kind=? AND requested_at=? AND declined=0 RETURNING telegram_sub`)
    .bind(subject,body.kind,body.requestedAt).first();
  if(!row)throw new HttpError(409,"Request already handled. Refresh the list.");
  return {ok:true};
}
