import {HttpError} from "./accounts";
import {randomHex} from "./crypto";
import {PLANS,getPlan} from "./plans";

type Body=Record<string,unknown>;
const now=()=>Math.floor(Date.now()/1000);
function integer(value:unknown,max:number,min=1){
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)
    throw new HttpError(400,"Enter a whole number from "+min+" to "+max+".");
  return value;
}

export async function offersReady(db:D1Database){
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name='portal_priced'").first();
}
export function couponCode(raw:unknown){
  if(typeof raw!=="string"||!/^[-_a-zA-Z0-9]{3,24}$/.test(raw.trim()))
    throw new HttpError(400,"Use 3–24 letters, numbers, hyphens or underscores.");
  return raw.trim().toUpperCase();
}

// Recheck both limits inside the conditional checkout INSERT. A preview never reserves capacity.
export const eligibleCoupon=`SELECT p.* FROM portal_coupons p WHERE p.code=? AND p.enabled=1 AND p.expires_at>unixepoch()
 AND NOT EXISTS(SELECT 1 FROM portal_coupon_usage u WHERE u.code=p.code AND u.telegram_sub=?)
 AND (SELECT count(*) FROM portal_coupon_usage u WHERE u.code=p.code)<p.max_uses`;

async function settings(db:D1Database){
  return await db.prepare("SELECT enabled,inviter_days,friend_days,revision FROM portal_referral_settings WHERE id=1")
    .first<{enabled:number;inviter_days:number;friend_days:number;revision:number}>()
    ?? {enabled:0,inviter_days:3,friend_days:3,revision:0};
}

export async function manageOffers(db:D1Database,b?:Body){
  if(!await offersReady(db))throw new HttpError(503,"Apply upgrade-offers.sql first.");
  if(b){
    if(b.action==="create"){
      const code=couponCode(b.code),plan=b.plan==="all"?"all":getPlan(b.plan)?.id;
      if(!plan)throw new HttpError(400,"Choose a paid plan.");
      const max=Math.min(...PLANS.filter(p=>plan==="all"||p.id===plan).map(p=>p.cents))-1;
      const cents=integer(b.cents,max),limit=integer(b.limit,100000),expiry=integer(b.expiresAt,253402300799,now()+1);
      const row=await db.prepare(`INSERT INTO portal_coupons(code,plan,cents,max_uses,expires_at,created_at)
        VALUES(?,?,?,?,?,unixepoch()) ON CONFLICT DO NOTHING RETURNING code`).bind(code,plan,cents,limit,expiry).first();
      if(!row)throw new HttpError(409,"Code already exists. Choose another.");
    }else if(b.action==="toggle"&&typeof b.enabled==="boolean"){
      const row=await db.prepare("UPDATE portal_coupons SET enabled=? WHERE code=? RETURNING code")
        .bind(Number(b.enabled),couponCode(b.code)).first();
      if(!row)throw new HttpError(404,"Code not found.");
    }else if(b.action==="settings"&&typeof b.enabled==="boolean"){
      const revision=integer(b.revision,Number.MAX_SAFE_INTEGER,0);
      const saved=await db.prepare(`INSERT INTO portal_referral_settings(id,enabled,inviter_days,friend_days,revision)
        SELECT 1,?,?,?,1 WHERE ?4=0 OR EXISTS(SELECT 1 FROM portal_referral_settings WHERE revision=?4)
        ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,inviter_days=excluded.inviter_days,
          friend_days=excluded.friend_days,revision=revision+1 WHERE revision=?4 RETURNING id`)
        .bind(Number(b.enabled),integer(b.inviterDays,90),integer(b.friendDays,90),revision).first();
      if(!saved)throw new HttpError(409,"Settings changed. Reload the page.");
    }else throw new HttpError(400,"Invalid action.");
  }
  const [coupons,program,stats]=await Promise.all([
    db.prepare(`SELECT p.*,count(u.code) AS reserved,count(CASE WHEN u.state='paid' THEN 1 END) AS paid
      FROM portal_coupons p LEFT JOIN portal_coupon_usage u ON p.code=u.code
      GROUP BY p.code ORDER BY p.created_at DESC,p.code`).all(),
    settings(db),db.prepare("SELECT count(*) AS accepted,count(paid_order) AS paid FROM portal_referrals").first()
  ]);
  return {coupons:coupons.results,program,stats};
}

export async function memberOffers(db:D1Database,owner:string){
  const program=await settings(db);
  const state=await db.prepare(`SELECT
    EXISTS(SELECT 1 FROM portal_coupons WHERE enabled=1 AND expires_at>unixepoch()) AS coupons,
    EXISTS(SELECT 1 FROM portal_checkouts WHERE telegram_sub=?1 AND state='paid' AND environment='live') AS paid,
    EXISTS(SELECT 1 FROM portal_managed WHERE telegram_sub=?1 AND blocked=0 AND plan_id<>'trial' AND expires_at>unixepoch()) AS active,
    (SELECT code FROM portal_invitations WHERE owner=?1) AS invite,
    (SELECT friend_days FROM portal_referrals WHERE friend=?1 AND paid_order IS NULL) AS promised,
    (SELECT count(*) FROM portal_referrals WHERE inviter=?1 AND paid_order IS NOT NULL) AS friends,
    (SELECT coalesce(sum(days),0) FROM portal_day_rewards WHERE owner=?1 AND applied_at IS NOT NULL) AS earned,
    (SELECT coalesce(sum(days),0) FROM portal_day_rewards WHERE owner=?1 AND applied_at IS NULL) AS banked`)
    .bind(owner).first<{coupons:number;active:number;paid:number;invite:string|null;promised:number|null;friends:number;earned:number;banked:number}>();
  return {...state,program};
}

export async function applyOffer(db:D1Database,owner:string,b:Body){
  if(!await offersReady(db))throw new HttpError(503,"Offers unavailable.");
  if(b.action==="quote"){
    const code=couponCode(b.code);
    const row=await db.prepare(eligibleCoupon).bind(code,owner).first<{plan:string;cents:number;expires_at:number}>();
    if(!row)throw new HttpError(409,"Code unavailable, reserved or already used.");
    return {code,plan:row.plan,cents:row.cents,expiresAt:row.expires_at};
  }
  if(b.action==="invite"){
    const invitation=await db.prepare(`INSERT INTO portal_invitations(owner,code)
      SELECT telegram_sub,? FROM portal_managed WHERE telegram_sub=? AND blocked=0 AND plan_id<>'trial' AND expires_at>unixepoch()
      AND EXISTS(SELECT 1 FROM portal_referral_settings WHERE enabled=1)
      AND EXISTS(SELECT 1 FROM portal_checkouts WHERE telegram_sub=? AND state='paid' AND environment='live')
      ON CONFLICT(owner) DO UPDATE SET code=portal_invitations.code RETURNING code`)
      .bind(randomHex(12),owner,owner).first();
    if(!invitation)throw new HttpError(409,"An active paid plan and enabled referral program are required.");
  }else if(b.action==="accept"&&typeof b.code==="string"&&/^[a-f0-9]{24}$/.test(b.code)){
    const accepted=await db.prepare(`INSERT INTO portal_referrals(friend,inviter,inviter_days,friend_days,accepted_at)
      SELECT ?1,i.owner,s.inviter_days,s.friend_days,unixepoch() FROM portal_invitations i
      JOIN portal_managed p ON p.telegram_sub=i.owner CROSS JOIN portal_referral_settings s
      WHERE i.code=?2 AND i.owner<>?1 AND s.enabled=1 AND s.revision=?3 AND p.blocked=0 AND p.plan_id<>'trial' AND p.expires_at>unixepoch()
        AND EXISTS(SELECT 1 FROM portal_members WHERE telegram_sub=?1 AND vpn_uuid IS NULL)
        AND NOT EXISTS(SELECT 1 FROM portal_managed WHERE telegram_sub=?1 AND blocked=1)
        AND NOT EXISTS(SELECT 1 FROM portal_checkouts WHERE telegram_sub=?1 AND environment='live' AND state='paid')
      ON CONFLICT DO NOTHING RETURNING friend`)
      .bind(owner,b.code,integer(b.revision,Number.MAX_SAFE_INTEGER)).first();
    if(!accepted)throw new HttpError(409,"Invitation unavailable. Refresh and check your eligibility.");
  }else throw new HttpError(400,"Invalid offer.");
  return memberOffers(db,owner);
}

// Append to the same D1 batch as the verified paid transition, after the
// subscription grant. An expired inviter collects earned days on renewal.
export function rewardStatements(db:D1Database,id:string,t:number){
  return [
    db.prepare(`UPDATE portal_referrals SET paid_order=?1 WHERE paid_order IS NULL
      AND friend=(SELECT telegram_sub FROM portal_checkouts WHERE id=?1 AND state='paid' AND environment='live')
      AND NOT EXISTS(SELECT 1 FROM portal_checkouts c WHERE c.telegram_sub=friend AND c.state='paid'
        AND c.environment='live' AND c.id<>?1)`).bind(id),
    db.prepare(`UPDATE portal_day_rewards SET applied_at=?2 WHERE applied_at IS NULL
      AND (source_order=?1 OR owner=(SELECT telegram_sub FROM portal_checkouts WHERE id=?1 AND state='paid'))
      AND EXISTS(SELECT 1 FROM portal_managed WHERE telegram_sub=owner AND blocked=0
        AND plan_id<>'trial' AND expires_at>?2)`).bind(id,t)
  ];
}
