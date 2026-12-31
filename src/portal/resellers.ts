import {resellerUsage} from "./business";
import {cardSettings,saveCardSettings,customerConfig,issueCard,replaceCard} from "./customer-card";
import {HttpError} from "./accounts";
import {UUID} from "./plans";
import type {Merchant} from "./khpay";
import {buy,checkPurchase,resumePurchase} from "./reseller-pay";
import {billingAction,billingDashboard,billingReady,price,sellerPrice,upcomingShortfall,upcomingShortfalls} from "./reseller-billing";

type Body=Record<string,unknown>;
type Balance={owner:string;enabled:number;purchased:number;allocated:number};
type Customer={uuid:string;name:string;ip_limit:number;quota_bytes:number;revision:number;blocked:number;expires_at:number|null};
function integer(n:unknown,min:number,max:number){
  if(typeof n!=="number"||!Number.isSafeInteger(n)||n<min||n>max)
    throw new HttpError(400,"Enter a whole number from "+min+" to "+max);
  return n;
}
function fields(b:Body,old?:Customer){
  const name=b.name===undefined?old?.name:b.name;
  if(typeof name!=="string"||!name.trim()||name.trim().length>64)throw new HttpError(400,"Enter a customer name");
  const limit=integer(b.ipLimit===undefined?old?.ip_limit:b.ipLimit,1,65535);
  const gb=b.gb===undefined?(old?.quota_bytes??0)/1e9:b.gb;
  if(typeof gb!=="number"||!Number.isInteger(gb*10)||gb<0||gb>1e6)throw new HttpError(400,"Use 0 to 1,000,000 GB in steps of 0.1");
  const expiry=b.expiresAt===undefined?old?.expires_at??null:b.expiresAt;
  if(expiry!==null)integer(expiry,1,253402300799);
  if(b.blocked!==undefined&&typeof b.blocked!=="boolean")throw new HttpError(400,"Invalid suspension");
  return {name:name.trim(),limit,quota:Math.round(gb*1e9),expiry:expiry as number|null,blocked:b.blocked===undefined?old?.blocked??0:Number(b.blocked)};
}
function missingApplications(error:unknown){
  return /no such table: (main\.)?reseller_applications/i.test(String(error));
}

export async function sellerProfile(db:D1Database,owner:string){
  try{
    const row=await db.prepare(`SELECT s.enabled,a.requested_at,a.declined_at,
      coalesce(s.cents,(SELECT cents FROM reseller_pricing WHERE id=1),15) AS cents
      FROM portal_members m LEFT JOIN reseller_rates s ON s.owner=m.telegram_sub
      LEFT JOIN reseller_applications a ON a.owner=m.telegram_sub WHERE m.telegram_sub=?`)
      .bind(owner).first<{enabled:number|null;requested_at:number|null;declined_at:number|null;cents:number}>();
    if(!row)return {reseller:false};
    const state=row.enabled===1?"active":row.enabled===0?"suspended":row.declined_at?"declined":row.requested_at?"pending":"eligible";
    const walletGap=state==="active"?await upcomingShortfall(db,owner):null;
    return {reseller:state==="active",resellerProgram:{state,cents:row.cents,...(walletGap?{walletGap}:{})}};
  }catch(e){
    // Preserve existing dashboards during a staged schema rollout.
    if(missingApplications(e)||/no such table: (main\.)?reseller_rates/i.test(String(e))){
      try{return {reseller:!!await db.prepare("SELECT 1 FROM portal_resellers WHERE owner=? AND enabled=1").bind(owner).first()};}
      catch(old){e=old;}
    }
    if(/no such table: (main\.)?(portal_resellers|reseller_pricing)/i.test(String(e)))return {reseller:false};
    throw e;
  }
}

export async function pendingApplications(db:D1Database){
  try{return await db.prepare("SELECT count(*) AS n FROM reseller_applications WHERE declined_at IS NULL").first<number>("n");}
  catch(e){if(missingApplications(e))return null;throw e;}
}

export async function applyForReseller(db:D1Database,owner:string){
  // One open request per signed-in member. A reapplication gets a fresh ID
  // so a decision from an older admin tab cannot affect the new request.
  if(!/^\d{1,32}$/.test(owner))throw new HttpError(403,"Telegram membership required");
  const saved=await db.prepare(`INSERT INTO reseller_applications(owner,request_id,requested_at)
    SELECT telegram_sub,?,unixepoch() FROM portal_members WHERE telegram_sub=?
    AND NOT EXISTS(SELECT 1 FROM portal_resellers WHERE owner=?)
    ON CONFLICT(owner) DO UPDATE SET request_id=excluded.request_id,requested_at=excluded.requested_at,declined_at=NULL
      WHERE reseller_applications.declined_at IS NOT NULL RETURNING owner`)
    .bind(crypto.randomUUID(),owner,owner).first();
  if(!saved)throw new HttpError(409,"Reseller status changed. Refresh your account.");
}

async function reviewApplication(db:D1Database,b:Body){
  if(typeof b.owner!=="string"||!/^\d{1,32}$/.test(b.owner)||typeof b.requestId!=="string"||!UUID.test(b.requestId)
    ||(b.decision!=="approve"&&b.decision!=="decline"))throw new HttpError(400,"Invalid reseller decision");
  const sql=b.decision==="approve"
    ? `INSERT INTO portal_resellers(owner,enabled,created_at)
       SELECT owner,1,unixepoch() FROM reseller_applications WHERE owner=? AND request_id=? AND declined_at IS NULL
       ON CONFLICT(owner) DO NOTHING RETURNING owner`
    : `UPDATE reseller_applications SET declined_at=unixepoch()
       WHERE owner=? AND request_id=? AND declined_at IS NULL RETURNING owner`;
  const row=await db.prepare(sql).bind(b.owner,b.requestId).first();
  if(!row)throw new HttpError(409,"This request has changed. Refresh the list.");
  return row;
}

export async function directory(db:D1Database,method:string,b:Body){
  if(method==="GET"){
    const list=(withRequests:boolean)=>db.prepare(`SELECT m.telegram_sub AS owner,m.display_name AS name,
      g.amount_cents-g.credit_cents AS shortfall_cents,
      r.enabled,r.purchased,r.allocated,p.cents,p.revision AS price_revision,p.custom ${withRequests?",a.request_id,a.requested_at,a.declined_at":""}
      FROM portal_members m LEFT JOIN reseller_balance r ON m.telegram_sub=r.owner
      LEFT JOIN reseller_rates p ON p.owner=r.owner
      LEFT JOIN (${upcomingShortfalls}) g ON g.owner=r.owner
      ${withRequests?"LEFT JOIN reseller_applications a ON a.owner=m.telegram_sub":""}
      WHERE m.telegram_sub NOT GLOB '*[^0-9]*' AND length(m.telegram_sub) BETWEEN 1 AND 32
      ORDER BY r.enabled DESC,m.display_name,m.telegram_sub`).all();
    let applications=true;
    const rows=await list(true).catch(e=>{
      if(!missingApplications(e))throw e;
      applications=false;
      return list(false);
    });
    return {members:rows.results,price:await price(db),applications};
  }
  if(method==="PATCH")return reviewApplication(db,b);
  if(method==="PUT"){
    if("owner" in b)throw new HttpError(400,"Use the individual reseller price editor.");
    const saved=await db.prepare(`INSERT INTO reseller_pricing(id,cents,revision)
      SELECT 1,?,1 WHERE coalesce((SELECT revision FROM reseller_pricing WHERE id=1),0)=?
      ON CONFLICT(id) DO UPDATE SET cents=excluded.cents,revision=reseller_pricing.revision+1 RETURNING cents,revision`)
      .bind(integer(b.cents,1,100000),integer(b.revision,0,Number.MAX_SAFE_INTEGER)).first();
    if(!saved)throw new HttpError(409,"Pricing changed. Refresh to try again.");
    return saved;
  }
  if(method==="POST"){
    if(typeof b.owner!=="string"||!/^\d{1,32}$/.test(b.owner)||typeof b.enabled!=="boolean")
      throw new HttpError(400,"Select a Telegram member");
    const row=await db.prepare(`INSERT INTO portal_resellers(owner,enabled,created_at)
      SELECT telegram_sub,?,unixepoch() FROM portal_members WHERE telegram_sub=?
      ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled RETURNING owner,enabled`)
      .bind(Number(b.enabled),b.owner).first();
    if(!row)throw new HttpError(404,"Telegram member not found");
    return row;
  }
  throw new HttpError(405,"Method unavailable");
}
async function activity(db:D1Database,owner:string){
  try{
    const rows=await db.prepare(`SELECT a.action,a.occurred_at,a.ip_limit,a.quota_bytes,a.expires_at,
      CASE WHEN c.deleted_at IS NULL THEN c.name ELSE NULL END AS name
      FROM reseller_activity a LEFT JOIN reseller_customers c ON c.handle=a.handle AND c.owner=a.owner
      WHERE a.owner=? ORDER BY a.id DESC LIMIT 50`).bind(owner).all();
    return rows.results;
  }catch(e){
    if(/no such table: (main\.)?reseller_activity/i.test(String(e)))return null;
    throw e;
  }
}

async function renewCustomers(db:D1Database,owner:string,b:Body){
  const days=integer(b.days,1,365);
  if(!Array.isArray(b.customers)||!b.customers.length||b.customers.length>50)
    throw new HttpError(400,"Select 1 to 50 customers.");
  const selected=b.customers.map((c:Body)=>{
    if(!c||typeof c.handle!=="string"||!UUID.test(c.handle))throw new HttpError(400,"Invalid customer.");
    return {handle:c.handle,revision:integer(c.revision,1,Number.MAX_SAFE_INTEGER)};
  });
  if(new Set(selected.map(c=>c.handle)).size!==selected.length)throw new HttpError(400,"Duplicate customer.");
  // Freeze the entire selection and available capacity before the first row changes.
  // Expired accounts must reacquire their slots after live leases drain.
  const changed=await db.prepare(`WITH targets AS MATERIALIZED (
    SELECT c.handle,c.ip_limit,c.expires_at FROM json_each(?1) j JOIN reseller_customers c
      ON c.handle=json_extract(j.value,'$.handle') AND c.revision=json_extract(j.value,'$.revision')
    WHERE c.owner=?2 AND c.deleted_at IS NULL AND c.blocked=0 AND c.expires_at IS NOT NULL
      AND max(unixepoch(),c.expires_at)+?3<=253402300799
      AND (c.expires_at>unixepoch() OR NOT EXISTS(
        SELECT 1 FROM vpn_leases WHERE uuid=c.uuid AND spent IS NULL AND deadline>unixepoch()))
  ), approved AS MATERIALIZED (
    SELECT handle FROM targets WHERE (SELECT count(*) FROM targets)=?4 AND EXISTS(
      SELECT 1 FROM reseller_balance WHERE owner=?2 AND enabled=1 AND max(0,purchased-allocated)>=
        (SELECT coalesce(sum(ip_limit),0) FROM targets WHERE expires_at<=unixepoch()))
  ) UPDATE reseller_customers SET expires_at=max(expires_at,unixepoch())+?3,revision=revision+1
    WHERE owner=?2 AND handle IN (SELECT handle FROM approved) RETURNING handle`)
    .bind(JSON.stringify(selected),owner,days*86400,selected.length).all();
  if(!changed.results.length)throw new HttpError(409,"No renewals made. Refresh and check expiry dates, available IPs and pending connections.");
  return {renewed:changed.results.length};
}

type Scope={db:D1Database;owner:string;admin:boolean;hosts:string[];base:string;key?:Merchant;rate:()=>Promise<void>};
// Check both the selected account and the default the administrator saw.
async function setSellerPrice(db:D1Database,owner:string,b:Body){
  const cents=b.cents===null?null:integer(b.cents,1,100000);
  if(typeof b.revision!=="string"&&!Number.isSafeInteger(b.revision))
    throw new HttpError(400,"Refresh the price before editing.");
  const saved=await db.prepare(`INSERT INTO reseller_price_overrides(owner,cents,version,changed_at)
    SELECT owner,?,?,unixepoch() FROM reseller_rates
    WHERE owner=? AND revision=? AND default_revision=?
    ON CONFLICT(owner) DO UPDATE SET cents=excluded.cents,version=excluded.version,changed_at=excluded.changed_at
    RETURNING owner`).bind(cents,crypto.randomUUID(),owner,b.revision,integer(b.defaultRevision,0,Number.MAX_SAFE_INTEGER)).first();
  if(!saved)throw new HttpError(409,"Pricing changed. Refresh the reseller and try again.");
  return sellerPrice(db,owner);
}
// An unsettled, unexpired admission represents one live connection. Count
// unique client IPs to match admission limits, including VPS-supervised leases.
const liveIps = `(SELECT count(DISTINCT ip) FROM vpn_leases
  WHERE uuid=c.uuid AND spent IS NULL AND deadline>unixepoch()) AS live`;

export async function resellerRoute(scope:Scope,path:string,method:string,b:Body){
  const {db,owner,admin,hosts,base,key}=scope;
  if(path==="/presence"&&method==="GET"){
    // One indexed snapshot, with authorization in the same statement. The
    // empty left join distinguishes a new reseller from a revoked session.
    const {results}=await db.prepare(`SELECT c.handle,${liveIps} FROM portal_resellers s
      LEFT JOIN reseller_customers c ON c.owner=s.owner AND c.deleted_at IS NULL
      WHERE s.owner=? AND (s.enabled=1 OR ?=1)`).bind(owner,Number(admin)).all<{handle:string|null;live:number}>();
    if(!results.length)throw new HttpError(403,"Reseller access is disabled");
    return {customers:results.filter(row=>row.handle!==null)};
  }
  const balance=await db.prepare("SELECT * FROM reseller_balance WHERE owner=?").bind(owner).first<Balance>();
  if(!balance||(!admin&&!balance.enabled))throw new HttpError(403,"Reseller access is disabled");
  if(path==="/card-settings"){
    if(admin)throw new HttpError(403,"Only the reseller can manage their card name.");
    if(method==="GET")return cardSettings(db,owner);
    if(method==="PUT"){await scope.rate();return saveCardSettings(db,owner,b)}
    throw new HttpError(405,"Method unavailable");
  }
  if(admin&&path==="/price"&&method==="PUT")return setSellerPrice(db,owner,b);
  if(!path&&method==="GET"){
    const monthly=await billingReady(db);
    const [customers,orders,pricing,usage,history,billing]=await Promise.all([
      db.prepare(`SELECT c.handle,c.name,c.ip_limit,c.quota_bytes,c.expires_at,c.revision,c.blocked,
        coalesce(q.used,0) AS used,${monthly?"c.funded,":""}
        ${liveIps}
        FROM ${monthly?"reseller_funding":"reseller_customers"} c LEFT JOIN vpn_meter q ON q.uuid=c.uuid AND q.epoch=1
        WHERE c.owner=? AND c.deleted_at IS NULL ORDER BY c.created_at DESC,c.uuid`).bind(owner).all(),
      db.prepare(`SELECT id,quantity,unit_cents,created_at,paid_at,expires_at,closed,transaction_id
        ${monthly?`,(SELECT CASE WHEN i.kind='renew' AND o.paid_at IS NOT NULL AND NOT EXISTS
          (SELECT 1 FROM reseller_periods p WHERE p.id=o.id) AND NOT EXISTS
          (SELECT 1 FROM reseller_debits d WHERE d.id=o.id) THEN 'credit' ELSE i.kind END
          FROM reseller_intents i WHERE i.order_id=o.id) AS kind`:""}
        FROM reseller_orders o WHERE owner=? AND NOT (substr(o.id,1,4)='pay_' AND o.paid_at IS NULL)
        ORDER BY created_at DESC,id LIMIT 25`).bind(owner).all(),
      sellerPrice(db,owner),resellerUsage(db,owner),activity(db,owner),monthly?billingDashboard(db,owner):null
    ]);
    return {...balance,billing,usage,history,price:pricing,checkout:monthly&&!admin&&!!key,customers:customers.results,orders:orders.results};
  }
  if(!admin&&method==="POST"&&path==="/billing"){
    await scope.rate();
    if(!await billingReady(db))throw new HttpError(503,"Calendar billing upgrade required.");
    return billingAction(db,owner,b);
  }
  if(!admin&&method==="POST"&&path.startsWith("/orders")){
    if(!key)throw new HttpError(503,"Purchases are currently disabled");
    await scope.rate();
    if(path==="/orders")return buy(db,key,base,owner,b);
    const match=path.match(/^\/orders\/(rs_[a-f0-9]{20})\/(check|resume)$/);
    if(match?.[2]==="resume")return resumePurchase(db,key,match[1],owner);
    if(match)return checkPurchase(db,key,match[1],owner,b.transaction_id);
  }
  if(path==="/customers/renew"&&method==="POST"){
    await scope.rate();
    return renewCustomers(db,owner,b);
  }
  if(path==="/customers"&&method==="POST"){
    const a=fields(b),uuid=crypto.randomUUID();
    if(a.expiry!==null&&a.expiry<=Date.now()/1000)throw new HttpError(400,"Choose a future expiration");
    // A single conditional write arbitrates concurrent tabs competing for the last slot.
    const row=await db.prepare(`INSERT INTO reseller_customers(uuid,handle,owner,name,created_at,ip_limit,quota_bytes,expires_at,blocked)
      SELECT ?,?,owner,?,unixepoch(),?,?,?,? FROM reseller_balance WHERE owner=? AND enabled=1
      AND purchased-allocated>=? AND NOT EXISTS(SELECT 1 FROM vpn_access WHERE uuid=?)
      AND NOT EXISTS(SELECT 1 FROM vpn_manual WHERE uuid=?) RETURNING handle`)
      .bind(uuid,crypto.randomUUID(),a.name,a.limit,a.quota,a.expiry,a.blocked,owner,a.limit,uuid,uuid).first<{handle:string}>();
    if(!row)throw new HttpError(409,"Not enough available IPs. Refresh your balance.");
    return {...row,cardUrl:await issueCard(db,base,owner,row.handle)};
  }
  const m=path.match(/^\/customers\/([0-9a-f-]+)(\/config|\/card)?$/);
  if(!m||!UUID.test(m[1]))throw new HttpError(404,"Unknown resource");
  const old=await db.prepare("SELECT * FROM reseller_customers WHERE owner=? AND handle=? AND deleted_at IS NULL")
    .bind(owner,m[1]).first<Customer>();
  if(!old)throw new HttpError(404,"Customer not found");
  const id=old.uuid;
  if(m[2]==="/card"&&method==="GET"){
    return {name:old.name,cardUrl:await issueCard(db,base,owner,m[1])};
  }
  if(m[2]==="/config"&&method==="GET"){
    return customerConfig(db,hosts,{...old,cardName:(await cardSettings(db,owner)).cardName});
  }
  if(m[2]==="/card"&&method==="POST"){
    await scope.rate();
    return {cardUrl:await replaceCard(db,base,owner,m[1],b.token)};
  }
  if(m[2]||!["DELETE","PATCH"].includes(method))throw new HttpError(405,"Method unavailable");
  if(b.revision!==old.revision)throw new HttpError(409,"Customer changed. Refresh first.");
  if(method==="DELETE"){
    const removed=await db.prepare(`UPDATE reseller_customers SET deleted_at=unixepoch(),blocked=1,name='',revision=revision+1
      WHERE owner=? AND uuid=? AND revision=? AND deleted_at IS NULL AND
      (?=1 OR EXISTS(SELECT 1 FROM portal_resellers WHERE owner=? AND enabled=1)) RETURNING handle`)
      .bind(owner,id,old.revision,Number(admin),owner).first();
    if(!removed)throw new HttpError(409,"Refresh and try again.");
    return removed;
  }
  const a=fields(b,old);
  // Expired accounts must reacquire capacity, including when the IP count stays the same.
  const saved=await db.prepare(`UPDATE reseller_customers SET name=?,ip_limit=?,quota_bytes=?,expires_at=?,blocked=?,revision=revision+1
    WHERE owner=? AND uuid=? AND revision=? AND deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM reseller_balance r WHERE r.owner=reseller_customers.owner AND (r.enabled=1 OR ?=1)
      AND max(0,r.purchased-r.allocated)+CASE WHEN expires_at IS NULL OR expires_at>unixepoch() THEN ip_limit ELSE 0 END
      >= CASE WHEN ? IS NULL OR ?>unixepoch() THEN ? ELSE 0 END)
      AND (SELECT count(DISTINCT ip) FROM vpn_leases WHERE uuid=? AND spent IS NULL AND deadline>unixepoch())
      <= CASE WHEN ? IS NULL OR ?>unixepoch() THEN ? ELSE 0 END RETURNING handle`)
      .bind(a.name,a.limit,a.quota,a.expiry,a.blocked,owner,id,old.revision,Number(admin),
        a.expiry,a.expiry,a.limit,id,a.expiry,a.expiry,a.limit).first();
  if(!saved)throw new HttpError(409,"Check available slots and active connections, then refresh.");
  return saved;
}
