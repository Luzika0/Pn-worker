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

// The caller chooses the actor from the authenticated route, never from JSON.
export async function activateTrial(db:D1Database,subject:string,revision:unknown,actor:"customer"|"admin") {
  if(revision!==undefined&&(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<0))
    throw new HttpError(400,"Invalid offer version.");
  const row=await claimTrial(db,subject,Math.floor(Date.now()/1000),undefined,{revision,actor});
  if(!row)throw new HttpError(409,"The offer or your eligibility changed. Refresh to see the current plans.");
  return row;
}

export async function requestMoreIps(db:D1Database,subject:string) {
  const row=await db.prepare(`INSERT INTO portal_member_controls(telegram_sub,request_kind,requested_at,declined)
    SELECT m.telegram_sub,'ips',unixepoch(),0 FROM portal_members m
    JOIN portal_managed p ON m.telegram_sub=p.telegram_sub
    WHERE m.telegram_sub=? AND m.vpn_uuid IS NULL AND p.blocked=0
      AND p.plan_id<>'trial' AND p.expires_at>unixepoch()
    ON CONFLICT(telegram_sub) DO UPDATE SET request_kind=excluded.request_kind,declined=0,
      requested_at=CASE WHEN request_kind=excluded.request_kind AND declined=0
        THEN requested_at ELSE excluded.requested_at END
    RETURNING telegram_sub`).bind(subject).first();
  if(!row)throw new HttpError(409,"An active paid plan is required.");
}

export async function reviewRequest(db:D1Database,subject:string,action:string,body:Record<string,unknown>,ready:boolean) {
  if(action==="trial"){
    if(!ready)throw new HttpError(503,"Enable the managed gateway first.");
    const row=await activateTrial(db,subject,body.revision,"admin");
    return {ok:true,expiresAt:row.expires_at};
  }
  if(body.kind!=="ips"||
    typeof body.requestedAt!=="number"||!Number.isSafeInteger(body.requestedAt))
    throw new HttpError(400,"Select a pending IP request.");
  const row=await db.prepare(`UPDATE portal_member_controls SET declined=1
    WHERE telegram_sub=? AND request_kind='ips' AND requested_at=? AND declined=0 RETURNING telegram_sub`)
    .bind(subject,body.requestedAt).first();
  if(!row)throw new HttpError(409,"Request already handled. Refresh the list.");
  return {ok:true};
}
