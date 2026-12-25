import qr from "qrcode-generator";
import { randomHex, sha256, sameSecret, cookieValue, secureCookie, pkce } from "./crypto";
import { exchangeTelegram, telegramAuthUrl } from "./telegram";
import { PLANS, getPlan, UUID, vlessLink } from "./plans";
import { ContainerApi } from "./container";
import { accountRoute, HttpError, settings, vpnHosts } from "./accounts";
import { checkPayment, purchaseForm, type PaymentEnvironment } from "./payway";
import { adminPage } from "./admin";
import { customerPage } from "./ui";
import { hybridGatewayReady } from "../vless/hybrid";
import { claimTrial, managedFor, provisioningConfigured, reconcileManaged, syncManaged, trialEligibility, TRIAL, type Managed, type ProvisionEnv } from "./subscriptions";

export interface PortalEnv extends ProvisionEnv {
  GATEWAY_MODE?:string;
  VPN_CUSTOM_DOMAINS?:string;
  PORTAL_DB?:D1Database;
  PORTAL_ORIGIN?:string;
  PORTAL_ADMIN_USERNAME?:string;
  PORTAL_ADMIN_PASSWORD?:string;
  TELEGRAM_CLIENT_ID?:string;
  TELEGRAM_CLIENT_SECRET?:string;
  CONTAINER_ORIGIN?:string;
  CONTAINER_ADMIN_PASSWORD?:string;
  PAYWAY_MODE?:string;
  PAYWAY_MERCHANT_ID?:string;
  PAYWAY_API_KEY?:string;
}
type Session={role:"admin"|"user";subject:string};
type Member={telegram_sub:string;display_name:string;vpn_uuid:string|null;plan_id:string|null;created_at:number};
type Order={id:string;callback_hash:string;telegram_sub:string;plan_id:string;amount_cents:number;state:"pending"|"paid_sandbox"|"paid";environment:PaymentEnvironment;created_at:number;checked_at:number;paid_at:number|null};
const ADMIN_SESSION="__Host-pn_admin", SESSION="__Host-pn_session", OIDC="__Host-pn_oidc";
const now=()=>Math.floor(Date.now()/1000);
const json=(data:unknown,status=200,extra?:HeadersInit)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extra}});
const redirect=(to:string,cookie?:string)=>new Response(null,{status:303,headers:{Location:to,"Cache-Control":"no-store",...(cookie?{"Set-Cookie":cookie}:{})}});
export function hasRole(session:Session|null,role:"admin"|"user"):boolean {return session?.role===role;}
function requireRole(session:Session|null,role:"admin"|"user"):Session{if(!session)throw new HttpError(401,"Sign in first");if(!hasRole(session,role))throw new HttpError(403,"Forbidden");return session;}
function origin(env:PortalEnv):string{
  if(!env.PORTAL_ORIGIN)throw new HttpError(503,"Portal origin not configured");
  const u=new URL(env.PORTAL_ORIGIN);
  if(u.protocol!=="https:"||u.username||u.password||u.pathname!=="/"||u.search||u.hash)throw new HttpError(503,"Invalid portal origin");
  return u.origin;
}
function backend(env:PortalEnv):ContainerApi{
  if(!env.CONTAINER_ORIGIN||!env.CONTAINER_ADMIN_PASSWORD)throw new HttpError(503,"Container backend not configured");
  if(new URL(env.CONTAINER_ORIGIN).origin===origin(env))throw new HttpError(503,"Container backend must be separate");
  return new ContainerApi({origin:env.CONTAINER_ORIGIN,password:env.CONTAINER_ADMIN_PASSWORD});
}
async function readBody(request:Request):Promise<Record<string,unknown>>{
  if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))throw new HttpError(415,"JSON required");
  const reader=request.body?.getReader();if(!reader)throw new HttpError(400,"Missing body");
  const chunks:Uint8Array[]=[];let length=0;
  try{
    for(;;){const {value,done}=await reader.read();if(done)break;if(!value)continue;length+=value.byteLength;if(length>16384){await reader.cancel();throw new HttpError(413,"Body too large");}chunks.push(value);}
    const data=new Uint8Array(length);let offset=0;for(const x of chunks){data.set(x,offset);offset+=x.length;}
    const value:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data));
    if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid");
    return value as Record<string,unknown>;
  }catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,"Invalid JSON");}finally{reader.releaseLock();}
}
async function sessionOf(db:D1Database,r:Request,cookie:string):Promise<Session|null>{
  const token=cookieValue(r,cookie);if(!/^[0-9a-f]{64}$/.test(token))return null;
  return db.prepare("SELECT role,subject FROM portal_sessions WHERE token_hash=? AND expires_at>?").bind(await sha256(token),now()).first<Session>();
}
async function makeSession(db:D1Database,role:"admin"|"user",subject:string,r:Request):Promise<string>{
  const cookie=role==="admin"?ADMIN_SESSION:SESSION;
  const old=cookieValue(r,cookie);
  const token=randomHex(),hash=await sha256(token),expiry=now()+28800;
  const statements=[db.prepare("DELETE FROM portal_sessions WHERE expires_at<=?").bind(now()),db.prepare("INSERT INTO portal_sessions(token_hash,role,subject,expires_at) VALUES(?,?,?,?)").bind(hash,role,subject,expiry)];
  if(/^[0-9a-f]{64}$/.test(old))statements.unshift(db.prepare("DELETE FROM portal_sessions WHERE token_hash=?").bind(await sha256(old)));
  await db.batch(statements);
  return secureCookie(cookie,token,28800);
}
async function rate(db:D1Database,key:string,limit:number,window:number):Promise<void>{
  const bucket=Math.floor(now()/window);
  const row=await db.prepare("INSERT INTO portal_login_limits(key,bucket,attempts) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN bucket=excluded.bucket THEN attempts+1 ELSE 1 END,bucket=excluded.bucket RETURNING attempts").bind(key,bucket).first<{attempts:number}>();
  if(!row||row.attempts>limit)throw new HttpError(429,"Too many requests. Try again later.");
}
function liveReady(env:PortalEnv):boolean{
  return hybridGatewayReady(env.GATEWAY_MODE)&&!!env.PORTAL_DB&&!!env.PORTAL_ORIGIN;
}
function paymentMode(env:PortalEnv):PaymentEnvironment|null{
  return (env.PAYWAY_MODE==="sandbox"||env.PAYWAY_MODE==="live")&&!!env.PAYWAY_MERCHANT_ID&&!!env.PAYWAY_API_KEY?env.PAYWAY_MODE:null;
}
function paymentEnabled(env:PortalEnv):boolean{
  const mode=paymentMode(env);return mode==="sandbox"||mode==="live"&&liveReady(env);
}
async function checkOrder(db:D1Database,env:PortalEnv,id:string,subject?:string):Promise<{id:string;state:string}>{
  if(!/^[a-f0-9]{20}$/.test(id))throw new HttpError(404,"Order not found");
  const order=await db.prepare("SELECT * FROM portal_checkouts WHERE id=?").bind(id).first<Order>();
  if(!order||(subject!==undefined&&order.telegram_sub!==subject))throw new HttpError(404,"Order not found");
  if(order.state!=="pending")return {id,state:order.state};
  if(paymentMode(env)!==order.environment)throw new HttpError(503,"Order payment environment not configured");
  const t=now();
  const claimed=await db.prepare("UPDATE portal_checkouts SET checked_at=? WHERE id=? AND state='pending' AND checked_at<=? RETURNING id").bind(t,id,t-15).first<{id:string}>();
  if(!claimed)return {id,state:"pending"};
  // The callback is never proof of payment. The verified state transition and
  // entitlement trigger commit atomically, before the authority network request.
  if(await checkPayment(env.PAYWAY_MERCHANT_ID!,env.PAYWAY_API_KEY!,id,order.amount_cents,fetch,order.environment)){
    const state=order.environment==="live"?"paid":"paid_sandbox";
    await db.prepare("UPDATE portal_checkouts SET state=?,paid_at=? WHERE id=? AND state='pending'").bind(state,t,id).run();
    if(state==="paid"){
      const row=await managedFor(db,order.telegram_sub);
      if(row&&!liveReady(env))await syncManaged(db,env,row,t);
    }
    return {id,state};
  }
  return {id,state:"pending"};
}
export async function reconcilePortal(env:PortalEnv):Promise<void>{
  const db=env.PORTAL_DB;if(!db)return;
  const t=now(),mode=paymentMode(env);
  if(mode){
    // Callback-independent recovery for recent orders. ABA's check endpoint
    // only covers seven days; older unresolved orders need reconciliation via
    // the transaction-detail endpoint or merchant support.
    const orders=await db.prepare("SELECT id FROM portal_checkouts WHERE environment=? AND state='pending' AND created_at>=? AND checked_at<=? ORDER BY checked_at LIMIT 10").bind(mode,t-7*86400,t-60).all<{id:string}>();
    await Promise.allSettled(orders.results.map(order=>checkOrder(db,env,order.id)));
  }
  if(liveReady(env))await db.batch([
    db.prepare("DELETE FROM vpn_leases WHERE deadline<unixepoch()-300"),
    db.prepare("UPDATE vpn_meter SET ip='' WHERE NOT EXISTS (SELECT 1 FROM vpn_leases WHERE vpn_leases.uuid=vpn_meter.uuid AND spent IS NULL AND deadline>unixepoch())"),
  ]);
  else await reconcileManaged(db,env,t);
}
async function profile(db:D1Database,env:PortalEnv,s:Session){
  const member=await db.prepare("SELECT * FROM portal_members WHERE telegram_sub=?").bind(s.subject).first<Member>();
  if(!member)throw new HttpError(401,"Member not found");
  let expiry:string|null=null,status="No subscription",link:string|null=null,usedBytes:number|null=null;
  let managed=await managedFor(db,s.subject);
  if(!liveReady(env)&&managed&&managed.synced_revision<managed.revision){
    if(await syncManaged(db,env,managed,now()))managed=await managedFor(db,s.subject);
  }
  const uuid=managed?.uuid??member.vpn_uuid;
  const eligible=trialEligibility(managed,now());
  if(managed){
    expiry=new Date(managed.expires_at*1000).toISOString();
    status=managed.blocked?"Disabled":managed.expires_at<=now()?"Expired":!liveReady(env)&&managed.synced_revision<managed.revision?"Provisioning":"Active";
  }
  if(managed&&liveReady(env)){
    const meter=await db.prepare("SELECT used FROM vpn_meter WHERE uuid=? AND epoch=?").bind(managed.uuid,managed.quota_epoch).first<{used:number}>();
    usedBytes=meter?.used??0;
    if(status==="Active"&&managed.plan_id==="trial"&&usedBytes>=TRIAL.bytes)status="Quota reached";
    if(status==="Active"){
      const cfg=await settings(db,vpnHosts(origin(env),env.VPN_CUSTOM_DOMAINS));
      link=vlessLink(managed.uuid,cfg.host,cfg.address,managed.plan_id);
    }
  }else if(uuid&&(!managed||status==="Active")){
    try{
      const manual=await db.prepare(`SELECT a.blocked,a.expires_at,a.quota_bytes,v.validity_days,v.first_used,coalesce(q.used,0) used
        FROM vpn_manual v JOIN vpn_access a ON a.uuid=v.uuid LEFT JOIN vpn_meter q ON q.uuid=a.uuid AND q.epoch=1 WHERE v.uuid=?`)
        .bind(uuid).first<{blocked:number;expires_at:number;quota_bytes:number;validity_days:number;first_used:number|null;used:number}>();
      if(manual){
        usedBytes=manual.used;
        if(manual.validity_days&&manual.first_used)expiry=new Date(manual.expires_at*1000).toISOString();
        status=manual.blocked?"Disabled":manual.expires_at<=now()?"Expired":manual.quota_bytes&&manual.used>=manual.quota_bytes?"Quota reached":manual.validity_days&&!manual.first_used?"Starts on first use":"Active";
        if(liveReady(env)&&(status==="Active"||status==="Starts on first use")){
          const cfg=await settings(db,vpnHosts(origin(env),env.VPN_CUSTOM_DOMAINS));
          link=vlessLink(uuid,cfg.host,cfg.address,member.plan_id);
        }
      }else{
      const account=(await backend(env).accounts()).find(a=>a.uuid.toLowerCase()===uuid.toLowerCase());
      if(account){
        if(!managed)expiry=account.expiresAt??null;
        const valid=!expiry||Number.isFinite(Date.parse(expiry))&&Date.parse(expiry)>Date.now();
        const quota=account.bandwidthLimitBytes??0,used=account.usedBytes??0;
        usedBytes=used;
        const active=account.enabled&&valid&&(!quota||used<quota);
        status=!account.enabled?"Disabled":!valid?"Expired":!active?"Quota reached":!expiry&&account.validityDays?"Starts on first use":"Active";

      }else status="Account unavailable";
      }
    }catch{status="VPN backend unavailable";}
  }
  const orders=await db.prepare("SELECT id,plan_id,amount_cents,state,created_at,environment,0 AS legacy FROM portal_checkouts WHERE telegram_sub=? UNION ALL SELECT id,plan_id,amount_cents,state,created_at,environment,1 AS legacy FROM portal_orders WHERE telegram_sub=? ORDER BY created_at DESC LIMIT 10").bind(s.subject,s.subject).all();
  return {role:"user",name:member.display_name,plan:managed?.plan_id==="trial"?TRIAL.label:getPlan(managed?.plan_id??member.plan_id)?.label??null,
    expiresAt:expiry,status,vless:link,orders:orders.results,plans:PLANS,paymentsEnabled:paymentEnabled(env)&&(!member.vpn_uuid||paymentMode(env)==="sandbox"),
    paymentMode:paymentMode(env),trial:{...TRIAL,eligible:eligible.eligible&&!member.vpn_uuid,available:liveReady(env),retryAt:eligible.retryAt?new Date(eligible.retryAt*1000).toISOString():null},
    usage:{usedBytes,limitBytes:managed?.plan_id==="trial"?TRIAL.bytes:null,clientIpLimit:managed?.plan_id==="trial"?1:null}};

}
export async function handlePortal(request:Request,env:PortalEnv,probe?:()=>Promise<unknown>):Promise<Response>{
  const url=new URL(request.url),path=url.pathname,method=request.method;
  let loginStage="";
  try{
    if((path==="/admin"||path==="/admin/")&&method==="GET")return adminPage();
    if((path==="/portal"||path==="/portal/")&&method==="GET")return customerPage();
    if(path==="/api/portal/plans"&&method==="GET")return json({plans:PLANS,paymentsEnabled:paymentEnabled(env)});
    const db=env.PORTAL_DB;
    if(!db)throw new HttpError(503,"Portal database is not configured");
    const base=origin(env);
    if(url.origin!==base)throw new HttpError(403,"Use the configured portal domain");
    const callback=path.match(/^\/api\/portal\/payway\/notify\/([a-f0-9]{20})\/([a-f0-9]{48})$/);
    if(callback&&method==="POST"){
      if(!paymentMode(env))throw new HttpError(404,"Not found");
      const order=await db.prepare("SELECT callback_hash FROM portal_checkouts WHERE id=?").bind(callback[1]).first<{callback_hash:string}>();
      if(!order||!await sameSecret(order.callback_hash,await sha256(callback[2])))throw new HttpError(404,"Not found");
      const data=await readBody(request);
      if(data.tran_id!==callback[1])throw new HttpError(400,"Invalid transaction");
      await checkOrder(db,env,callback[1]);
      return json({ok:true});
    }
    if(method!=="GET"&&request.headers.get("Origin")!==base)throw new HttpError(403,"Invalid request origin");
    if(path==="/api/portal/login/admin"&&method==="POST"){
      if(!env.PORTAL_ADMIN_USERNAME||!env.PORTAL_ADMIN_PASSWORD||env.PORTAL_ADMIN_PASSWORD.length<12)throw new HttpError(503,"Administrator credentials not configured");
      const ip=request.headers.get("CF-Connecting-IP")??"unknown";
      await rate(db,"admin:"+await sha256(ip),8,600);
      const body=await readBody(request);
      const username=typeof body.username==="string"?body.username:"",password=typeof body.password==="string"?body.password:"";
      if(username.length>128||password.length>1024)throw new HttpError(401,"Invalid credentials");
      const [userOk,passwordOk]=await Promise.all([sameSecret(username,env.PORTAL_ADMIN_USERNAME),sameSecret(password,env.PORTAL_ADMIN_PASSWORD)]);
      if(!userOk||!passwordOk)throw new HttpError(401,"Invalid credentials");
      return json({role:"admin"},200,{"Set-Cookie":await makeSession(db,"admin","administrator",request)});
    }
    if(path==="/api/portal/login/telegram"&&method==="GET"){
      if(!env.TELEGRAM_CLIENT_ID||!env.TELEGRAM_CLIENT_SECRET)throw new HttpError(503,"Telegram login not configured");
      await rate(db,"oidc:"+await sha256(request.headers.get("CF-Connecting-IP")??"unknown"),12,600);
      const state=randomHex(),verifier=randomHex();
      await db.batch([db.prepare("DELETE FROM portal_oidc WHERE expires_at<=?").bind(now()),db.prepare("INSERT INTO portal_oidc(state_hash,verifier,expires_at) VALUES(?,?,?)").bind(await sha256(state),verifier,now()+600)]);
      return redirect(telegramAuthUrl(env.TELEGRAM_CLIENT_ID,base+"/api/portal/login/telegram/callback",state,await pkce(verifier)),secureCookie(OIDC,state,600));
    }
    if(path==="/api/portal/login/telegram/callback"&&method==="GET"){
      const state=url.searchParams.get("state")??"",code=url.searchParams.get("code")??"";
      if(!/^[a-f0-9]{64}$/.test(state)||!code||code.length>2048||!await sameSecret(state,cookieValue(request,OIDC))||!env.TELEGRAM_CLIENT_ID||!env.TELEGRAM_CLIENT_SECRET)throw new HttpError(400,"Invalid Telegram sign-in");
      loginStage="state";
      const stored=await db.prepare("DELETE FROM portal_oidc WHERE state_hash=? AND expires_at>? RETURNING verifier").bind(await sha256(state),now()).first<{verifier:string}>();
      if(!stored)throw new HttpError(400,"Expired Telegram sign-in");
      loginStage=""; // exchangeTelegram records its own sanitized stage.
      const identity=await exchangeTelegram(code,stored.verifier,env.TELEGRAM_CLIENT_ID,env.TELEGRAM_CLIENT_SECRET,base+"/api/portal/login/telegram/callback");
      loginStage="member";
      await db.prepare("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES(?,?,?) ON CONFLICT(telegram_sub) DO UPDATE SET display_name=excluded.display_name").bind(identity.sub,identity.name,now()).run();
      loginStage="session";
      const headers=new Headers({Location:"/portal","Cache-Control":"no-store"});
      headers.append("Set-Cookie",await makeSession(db,"user",identity.sub,request));
      headers.append("Set-Cookie",secureCookie(OIDC,"",0));
      return new Response(null,{status:303,headers});
    }
    const adminPath=path.startsWith("/api/portal/admin/");
    const cookie=adminPath?ADMIN_SESSION:SESSION;
    const s=await sessionOf(db,request,cookie);
    if((path==="/api/portal/logout"||path==="/api/portal/admin/logout")&&method==="POST"){
      const token=cookieValue(request,cookie);
      if(/^[a-f0-9]{64}$/.test(token))await db.prepare("DELETE FROM portal_sessions WHERE token_hash=?").bind(await sha256(token)).run();
      return json({ok:true},200,{"Set-Cookie":secureCookie(cookie,"",0)});
    }
    if(path==="/api/portal/config-qr"&&method==="GET"){
      const user=requireRole(s,"user");
      const {vless}=await profile(db,env,user);
      if(!vless)throw new HttpError(409,"No active VPN link");
      const code=qr(0,"M");
      code.addData(vless);
      code.make();
      return json({image:code.createDataURL(4,16)});
    }
    if(path==="/api/portal/me"&&method==="GET"){
      return json(await profile(db,env,requireRole(s,"user")));
    }
    if(path==="/api/portal/trial"&&method==="POST"){
      const user=requireRole(s,"user");
      if(!liveReady(env))throw new HttpError(503,"Trial activation will open when the VPN gateway is ready");
      await rate(db,"trial:"+user.subject,5,600);
      const row=await claimTrial(db,user.subject,now());
      if(!row)throw new HttpError(409,"Trial unavailable: an active subscription, manual account, suspension, or cooldown prevents a new trial");
      if(!liveReady(env))await syncManaged(db,env,row,now());
      return json(await profile(db,env,user),201);
    }
    if(path==="/api/portal/orders"&&method==="POST"){
      const user=requireRole(s,"user");
      if(!paymentEnabled(env))throw new HttpError(503,"Checkout is not enabled");
      const mode=paymentMode(env)!;
      await rate(db,"order:"+user.subject,5,600);
      const b=await readBody(request),plan=getPlan(b.planId);
      if(!plan)throw new HttpError(400,"Invalid plan");
      const id=randomHex(10),callbackKey=randomHex(24);
      const created=await db.prepare("INSERT INTO portal_checkouts(id,telegram_sub,plan_id,amount_cents,created_at,callback_hash,candidate_uuid,environment) SELECT ?,telegram_sub,?,?,?,?,?,? FROM portal_members WHERE telegram_sub=? AND (?='sandbox' OR vpn_uuid IS NULL) AND NOT EXISTS(SELECT 1 FROM portal_managed WHERE telegram_sub=? AND blocked=1) RETURNING id").bind(id,plan.id,plan.cents,now(),await sha256(callbackKey),crypto.randomUUID(),mode,user.subject,mode,user.subject).first();
      if(!created)throw new HttpError(409,"Account not eligible for self-service checkout");
      return json({id,...await purchaseForm(env.PAYWAY_MERCHANT_ID!,env.PAYWAY_API_KEY!,id,plan,base,callbackKey,new Date(),mode)},201);
    }
    const orderPath=path.match(/^\/api\/portal\/orders\/([a-f0-9]{20})\/check$/);
    if(orderPath&&method==="POST"){const user=requireRole(s,"user");return json(await checkOrder(db,env,orderPath[1],user.subject));}
    if(adminPath){
      requireRole(s,"admin");
      if(path==="/api/portal/admin/me"&&method==="GET")return json({ok:true});
      if(path==="/api/portal/admin/relay/probe"&&method==="POST"){
        if(!probe)throw new HttpError(503,"Relay not configured");
        return json(await probe());
      }
      if(path==="/api/portal/admin/live"&&method==="GET"){
        const live=await db.prepare(`
          SELECT m.telegram_sub, l.uuid, l.ip, COUNT(*) AS connections
          FROM vpn_leases l LEFT JOIN portal_managed m ON m.uuid=l.uuid
          WHERE l.deadline>unixepoch() AND l.spent IS NULL AND l.ip<>''
          GROUP BY l.uuid,l.ip ORDER BY m.telegram_sub,l.ip
        `).all();
        return json({live:live.results});
      }
      if(path==="/api/portal/admin/members"&&method==="GET"){
        const members=await db.prepare("SELECT m.telegram_sub,m.display_name,COALESCE(p.uuid,m.vpn_uuid) AS vpn_uuid,COALESCE(p.plan_id,m.plan_id) AS plan_id,m.created_at,p.expires_at,p.trial_retry_at,p.blocked,p.revision,p.synced_revision FROM portal_members m LEFT JOIN portal_managed p ON p.telegram_sub=m.telegram_sub ORDER BY m.created_at DESC LIMIT 1000").all<Member>();
        return json({members:members.results,plans:PLANS,managed:liveReady(env)});
      }
      const accountResponse=await accountRoute(db,path,method,vpnHosts(base,env.VPN_CUSTOM_DOMAINS),()=>readBody(request));
      if(accountResponse)return accountResponse;
      const managedPath=path.match(/^\/api\/portal\/admin\/members\/([0-9]{1,32})\/suspension$/);
      if(managedPath&&method==="POST"){
        const body=await readBody(request);
        if(typeof body.blocked!=="boolean")throw new HttpError(400,"Invalid suspension");
        const row=await db.prepare("UPDATE portal_managed SET blocked=?,revision=revision+1,sync_attempt_at=0 WHERE telegram_sub=? AND blocked<>? RETURNING *").bind(body.blocked?1:0,managedPath[1],body.blocked?1:0).first<Managed>();
        if(row){if(!liveReady(env))await syncManaged(db,env,row,now());}
        else if(!await managedFor(db,managedPath[1]))throw new HttpError(404,"Managed member not found");
        return json({ok:true});
      }
      const link=path.match(/^\/api\/portal\/admin\/members\/([0-9]{1,32})\/link$/);
      if(link&&method==="POST"){
        const b=await readBody(request),plan=getPlan(b.planId),uuid=typeof b.uuid==="string"?b.uuid.toLowerCase():"";
        if(!plan||!UUID.test(uuid))throw new HttpError(400,"Valid account UUID and plan required");
        if(await db.prepare("SELECT uuid FROM portal_managed WHERE uuid=?").bind(uuid).first())throw new HttpError(409,"Automatically managed accounts cannot be linked manually");
        if(!await db.prepare("SELECT uuid FROM vpn_manual WHERE uuid=? AND deleted_at IS NULL").bind(uuid).first())throw new HttpError(404,"VPN account not found");
        const already=await db.prepare("SELECT telegram_sub FROM portal_members WHERE vpn_uuid=? AND telegram_sub<>?").bind(uuid,link[1]).first();
        if(already)throw new HttpError(409,"VPN account already linked to another member");
        try{
          const result=await db.prepare("UPDATE portal_members SET vpn_uuid=?,plan_id=? WHERE telegram_sub=? AND EXISTS(SELECT 1 FROM vpn_manual WHERE uuid=? AND deleted_at IS NULL) AND NOT EXISTS(SELECT 1 FROM portal_managed WHERE telegram_sub=portal_members.telegram_sub OR uuid=?) AND NOT EXISTS(SELECT 1 FROM portal_checkouts WHERE telegram_sub=portal_members.telegram_sub AND environment='live') RETURNING telegram_sub").bind(uuid,plan.id,link[1],uuid,uuid).first();
          if(!result)throw new HttpError(409,"Member unavailable for manual linking");
        }catch(e){if(e instanceof HttpError)throw e;throw new HttpError(409,"Could not link account");}
        return json({ok:true});
      }
    }
    throw new HttpError(404,"Not found");
  }catch(e){
    if(loginStage&&!(e instanceof HttpError))console.error("[Telegram Login]",loginStage);
    if(e instanceof HttpError)return json({error:e.message},e.status);
    if(path.startsWith("/api/portal/admin/")&&e instanceof Error&&/no such table: (?:main\.)?vpn_(?:settings|manual|access)/i.test(e.message))
      return json({error:"Apply upgrade-accounts.sql to the portal database before using this dashboard."},503);
    return json({error:"Service unavailable"},503);
  }
}
