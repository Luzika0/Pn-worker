import {billingReady,renewalBalances} from "./reseller-billing";
import {offersReady} from "./offers";
import { HttpError } from "./accounts";
import { randomHex, sha256, sameSecret } from "./crypto";

export interface NotificationEnv {
  FLEET_KEY?:string;
  TELEGRAM_BOT_TOKEN?:string;
  TELEGRAM_BOT_USERNAME?:string;
  TELEGRAM_WEBHOOK_SECRET?:string;
  PORTAL_ORIGIN?:string;
}
function bot(env:NotificationEnv){
  const name=env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/,"");
  const token=env.TELEGRAM_BOT_TOKEN?.trim(), secret=env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if(!name||!/^[a-z0-9_]{2,29}bot$/i.test(name)||!token||!/^\d+:[\w-]{20,}$/.test(token)
    ||!secret||!/^[\w-]{32,256}$/.test(secret))return null;
  return {token,secret,name};
}

// Telegram can reply to /start directly from the webhook response. A code
// proves control of this private chat independently of the OIDC subject.
export async function receiveTelegram(db:D1Database,env:NotificationEnv,header:string|null,read:()=>Promise<Record<string,unknown>>){
  const cfg=bot(env);
  if(!cfg||!header||header.length>256||!await sameSecret(header,cfg.secret))throw new HttpError(403,"Invalid webhook");
  const m=(await read()).message as {date?:number;chat?:{type:string;id:number};from?:{id:number;is_bot:boolean};text?:string}|undefined;
  const chat=m?.chat;
  if(!m||chat?.type!=="private"||m.from?.is_bot||m.from?.id!==chat.id||!Number.isSafeInteger(chat.id)||chat.id<=0)return {ok:true};
  const id=String(chat.id);
  const reply=(text:string)=>({method:"sendMessage",chat_id:id,text,protect_content:true});
  if(m.text==="/stop"){
    await db.batch([db.prepare("DELETE FROM telegram_links WHERE chat=?").bind(id),
      db.prepare("DELETE FROM telegram_pairing WHERE chat=?").bind(id)]);
    return reply("PN-CAM alerts stopped for this chat.");
  }
  if(m.text!=="/start alerts"&&m.text!=="/start")return {ok:true};
  if(typeof m.date!=="number"||Math.abs(Date.now()/1000-m.date)>300)return {ok:true};
  const code=randomHex(8);
  await db.prepare(`INSERT INTO telegram_pairing(chat,code_hash,expires) VALUES(?,?,unixepoch()+600)
    ON CONFLICT(chat) DO UPDATE SET code_hash=excluded.code_hash,expires=excluded.expires`)
    .bind(id,await sha256(code)).run();
  return reply("PN-CAM · Enter this code only in your signed-in PN-CAM dashboard within 10 minutes. Never share it.\n\n"+code+"\n\nSend /stop to unsubscribe.");
}

export async function preferences(db:D1Database,env:NotificationEnv,owner:string,body?:Record<string,unknown>){
  const cfg=bot(env);
  if(body?.action==="disable"){
    await db.prepare("DELETE FROM telegram_links WHERE owner=?").bind(owner).run();
    return {available:!!cfg,enabled:false,bot:cfg?.name};
  }
  if(body){
    if(!cfg)throw new HttpError(503,"Telegram alerts are not configured.");
    const code=typeof body.code==="string"?body.code.trim().toLowerCase():"";
    if(body.action!=="enable"||!/^[a-f0-9]{16}$/.test(code))throw new HttpError(400,"Enter the 16-character code from Telegram.");
    const hash=await sha256(code);
    const [saved]=await db.batch([
      db.prepare(`INSERT INTO telegram_links(owner,chat,linked_at)
        SELECT ?,chat,unixepoch() FROM telegram_pairing WHERE code_hash=? AND expires>unixepoch()
        ON CONFLICT DO NOTHING RETURNING owner`).bind(owner,hash),
      db.prepare("DELETE FROM telegram_pairing WHERE code_hash=?").bind(hash)
    ]);
    if(!saved.results.length)throw new HttpError(409,"Code expired, already used or chat already linked.");
    return {available:true,enabled:true,bot:cfg.name};
  }
  const enabled=!!await db.prepare("SELECT 1 FROM telegram_links WHERE owner=?").bind(owner).first();
  return {available:!!cfg,enabled,bot:cfg?.name};
}

// Recompute eligibility on each tick, including retries. A renewal, suspension
// or resolved request removes the old candidate without a cancellation job.
// Send extra reminders only during the 7th and final days before the bill,
// and only while short. Each stage has a separate per-seller delivery key.
const resellerAlerts=`
   UNION ALL SELECT owner,'bill:'||due_at||CASE WHEN ?1>=due_at+172800 THEN ':lock'
       WHEN ?1>=due_at THEN ':due' WHEN due_at<=?1+86400 THEN ':wallet1d'
       WHEN due_at<=?1+259200 THEN ':3d' ELSE ':wallet7d' END,?1,
     CASE WHEN credit_cents<amount_cents AND due_at>?1 THEN 'Wallet low · ' ELSE 'Reseller renewal · ' END||
       strftime('%d/%m/%Y',due_at,'unixepoch','+7 hours')||
       printf(' · %d IP%s · $%.2f remaining. Wallet $%.2f. ',outstanding,CASE WHEN outstanding=1 THEN '' ELSE 's' END,
         amount_cents/100.0,credit_cents/100.0)||
       CASE WHEN credit_cents<amount_cents THEN printf('Short by $%.2f. ',(amount_cents-credit_cents)/100.0) ELSE '' END||
       CASE WHEN ?1>=due_at+172800 THEN 'Unpaid slots are locked. Renew to restore access.'
         ELSE 'Unpaid slots lock '||strftime('%d/%m/%Y',due_at+172800,'unixepoch','+7 hours')||' at 00:00 Cambodia time. '||
           CASE WHEN max_cents IS NULL OR paid>0 THEN 'Renew manually.'
             WHEN max_cents<cents THEN 'New price requires approval.'
             WHEN credit_cents<amount_cents THEN 'Top up for full auto-renewal.'
             ELSE 'Full wallet auto-renewal is enabled.' END END,
     CASE WHEN credit_cents<amount_cents AND due_at>?1 THEN '/reseller#wallet' ELSE '/reseller#renew' END
     FROM (${renewalBalances} AND v.due_at BETWEEN ?1-259199 AND ?1+604800)
     WHERE due_at<=?1 OR (due_at>?1+86400 AND due_at<=?1+259200)
       OR ((due_at>?1+518400 OR due_at<=?1+86400) AND credit_cents<amount_cents)
   UNION ALL SELECT d.owner,'wallet:'||d.id,d.charged_at,
       CASE WHEN d.method='buy' THEN 'Bought ' WHEN d.method='auto' THEN 'Auto-renewed ' ELSE 'Renewed ' END||
       printf('%d IPs from wallet for $%.2f.',d.quantity,d.quantity*d.unit_cents/100.0),'/reseller'
     FROM reseller_debits d WHERE d.method<>'qr' AND d.charged_at BETWEEN ?1-86400 AND ?1`;
const candidates=(sales:"portal_net_sales"|"business_sales",monthly:boolean,fleet:boolean)=>`
 WITH activity(owner,event,at,message,path) AS MATERIALIZED (
   SELECT owner,'receipt:'||kind||':'||id,paid_at,
     CASE kind WHEN 'plan' THEN 'VPN payment verified · '||item ELSE
       CASE WHEN item='credit' THEN 'Wallet deposit received. Use Buy with wallet to add IPs'
            WHEN item='renewal' THEN slots||' paid IPs renewed' ELSE slots||' IP slots credited' END END
       ||printf(' · $%.2f',cents/100.0),
     CASE kind WHEN 'plan' THEN '/portal' ELSE '/reseller' END
     FROM ${sales} WHERE paid_at BETWEEN ?1-86400 AND ?1
   UNION ALL SELECT 'admin','sale:'||kind||':'||id,paid_at,
     CASE kind WHEN 'plan' THEN 'VPN subscription' ELSE CASE WHEN item='credit' THEN 'Reseller credit' ELSE 'Reseller IP purchase' END END
       ||printf(' · $%.2f verified',cents/100.0),'/admin'
     FROM ${sales} WHERE paid_at BETWEEN ?1-86400 AND ?1
   UNION ALL SELECT 'admin','signup:'||telegram_sub,created_at,'A new Telegram member joined.','/admin'
     FROM portal_members WHERE created_at BETWEEN ?1-86400 AND ?1
   UNION ALL SELECT 'admin','request:'||request_id,requested_at,'New reseller application.','/admin/resellers?view=requests'
     FROM reseller_applications WHERE declined_at IS NULL AND requested_at BETWEEN ?1-86400 AND ?1
 ), decisions(owner,event,at,message,path) AS MATERIALIZED (
   SELECT 'admin','ips:'||telegram_sub||':'||requested_at,requested_at,'A member requested more public IPs.','/admin'
     FROM portal_member_controls WHERE request_kind='ips' AND declined=0 AND requested_at BETWEEN ?1-86400 AND ?1
   UNION ALL SELECT owner,'decline:'||request_id,declined_at,'Your reseller request was declined.','/portal'
     FROM reseller_applications WHERE declined_at BETWEEN ?1-86400 AND ?1
   UNION ALL SELECT owner,'approved:'||created_at,created_at,'Your reseller dashboard is ready.','/reseller'
     FROM portal_resellers WHERE enabled=1 AND created_at BETWEEN ?1-86400 AND ?1
   UNION ALL SELECT t.telegram_sub,'trial:'||t.epoch,t.started_at,'Your free trial is active.','/portal'
     FROM portal_trial_terms t JOIN portal_managed p USING(telegram_sub)
     WHERE t.epoch>0 AND t.started_at BETWEEN ?1-86400 AND ?1 AND p.blocked=0 AND p.plan_id='trial'
       AND t.epoch=p.quota_epoch AND p.expires_at>?1
 ), reminders(owner,event,at,message,path) AS MATERIALIZED (
   SELECT telegram_sub,'expiry:'||expires_at||CASE WHEN expires_at<=?1 THEN ':end'
       WHEN expires_at<=?1+86400 THEN ':1d' ELSE ':3d' END,?1,
     CASE WHEN plan_id='trial' THEN 'Your free trial' ELSE 'Your VPN plan' END ||
       CASE WHEN expires_at<=?1 THEN ' expired on ' ELSE ' expires on ' END ||
       strftime('%d/%m/%Y at %H:%M',expires_at,'unixepoch','+7 hours')||' (Cambodia). '||
       CASE WHEN plan_id<>'trial' AND expires_at>?1 THEN
         CASE WHEN expires_at<=?1+86400 THEN '24 hours or less left. ' ELSE '3 days or less left. ' END||
         'Extend in My VPN to keep your remaining time.'
       ELSE 'Review your plan.' END,'/portal'
     FROM portal_managed WHERE blocked=0 AND expires_at BETWEEN ?1-86400 AND ?1+259200
       AND (plan_id<>'trial' OR expires_at<=?1+86400)
   UNION ALL SELECT c.owner,'seller-expiry:'||date(?1,'unixepoch','+7 hours'),?1,
       count(*)||' customer account(s) expire within 24 hours. Review their expiry dates.','/reseller'
     FROM reseller_customers c JOIN portal_resellers s ON c.owner=s.owner
     WHERE s.enabled=1 AND c.deleted_at IS NULL AND c.blocked=0 AND c.expires_at>?1 AND c.expires_at<=?1+86400
     GROUP BY c.owner
   ${monthly?resellerAlerts:""}
   ${fleet?`UNION ALL SELECT 'admin','fleet:'||event,at,'Infrastructure · '||message,'/admin/infrastructure'
     FROM pn_events WHERE kind!='sample' AND at BETWEEN ?1-86400 AND ?1`:""}
   UNION ALL SELECT 'admin','traffic:'||period||':'||kind,raised,
       'Estimated container usage · '||CASE kind WHEN 'spike' THEN 'hourly spike' WHEN 'budget' THEN 'budget reached' ELSE 'budget warning' END||
       '. Check Network usage in Settings.','/admin'
     FROM vpn_traffic_alerts WHERE raised BETWEEN ?1-86400 AND ?1
 ), events AS (
   SELECT * FROM activity UNION ALL SELECT * FROM decisions UNION ALL SELECT * FROM reminders
 )
 SELECT e.owner,e.event,message,path,l.chat FROM events e
 JOIN telegram_links l ON l.owner=e.owner AND e.at>=l.linked_at
 LEFT JOIN telegram_delivery d ON d.owner=e.owner AND d.event=e.event
 WHERE d.sent_at IS NULL AND coalesce(d.attempts,0)<5 AND coalesce(d.retry_at,0)<=?1
 ORDER BY row_number() OVER (PARTITION BY l.chat ORDER BY e.at,e.event),e.at,e.event,e.owner LIMIT 20`;

type Candidate={owner:string;event:string;message:string;path:string;chat:string};
export async function notify(db:D1Database,env:NotificationEnv,now:number,request:typeof fetch=(input,init)=>fetch(input,init)){
  const cfg=bot(env);
  if(!cfg||!env.PORTAL_ORIGIN)return;
  const origin=new URL(env.PORTAL_ORIGIN);
  if(origin.protocol!=="https:"||origin.username||origin.password)return;
  await db.prepare("DELETE FROM telegram_pairing WHERE expires<=?").bind(now).run();
  if(now%86400<3600)await db.prepare("DELETE FROM telegram_delivery WHERE created_at<?").bind(now-14*86400).run();
  if(!await db.prepare("SELECT 1 FROM telegram_links LIMIT 1").first())return;
  const query=candidates(await offersReady(db)?"portal_net_sales":"business_sales",await billingReady(db),
    !!env.FLEET_KEY&&!!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pn_events'").first());
  const {results}=await db.prepare(query).bind(now).all<Candidate>();
  for(const [chat,events] of Map.groupBy(results,row=>row.chat)){
    // Claim one digest atomically so overlapping scheduled runs cannot send
    // the same event twice. Recheck consent at claim time.
    const claims=await db.batch<{attempts:number}>(events.map(row=>db.prepare(`INSERT INTO telegram_delivery(owner,event,attempts,retry_at,created_at)
      SELECT ?1,?2,1,?3+600,?3 FROM telegram_links WHERE owner=?1 AND chat=?4
      ON CONFLICT(owner,event) DO UPDATE SET attempts=attempts+1,retry_at=excluded.retry_at
        WHERE sent_at IS NULL AND retry_at<=?3 AND attempts<5 RETURNING attempts`)
      .bind(row.owner,row.event,now,chat)));
    const digest=events.map((row,i)=>({...row,attempt:claims[i].results[0]?.attempts})).filter(row=>row.attempt);
    if(!digest.length)continue;
    const lines=Array.from(Map.groupBy(digest,row=>row.message),([message,rows])=>
      rows.length>1?rows.length+" × "+message:message);
    const links=[...new Set(digest.map(row=>origin.origin+row.path))];
    const text="PN-CAM · "+lines.join("\n")+"\n"+links.join("\n");
    let success=false,delay=0,blocked=false;
    try{
      const res=await request("https://api.telegram.org/bot"+cfg.token+"/sendMessage",{
        method:"POST",redirect:"manual",signal:AbortSignal.timeout(5000),
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({chat_id:chat,text,
          link_preview_options:{is_disabled:true},protect_content:true})
      });
      const data=await res.json() as {ok?:boolean;error_code?:number;parameters?:{retry_after?:number}};
      success=res.ok&&data.ok===true;
      blocked=res.status===403||data.error_code===403;
      const retry=data.parameters?.retry_after;
      if(typeof retry==="number"&&Number.isSafeInteger(retry))delay=Math.max(delay,retry);
    }catch{ /* Never log the token-bearing URL or Telegram response. */ }
    if(blocked)await db.prepare("DELETE FROM telegram_links WHERE chat=?").bind(chat).run();
    await db.batch(digest.map(row=>db.prepare("UPDATE telegram_delivery SET sent_at=?,retry_at=? WHERE owner=? AND event=? AND attempts=?")
      .bind(success?now:null,now+Math.max(delay,300*2**(row.attempt-1)),row.owner,row.event,row.attempt)));
    if(!success)console.warn("[Telegram alerts]",blocked?"chat_unavailable":"delivery_failed");
  }
}
