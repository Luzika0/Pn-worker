import {config as serverConfig,save as saveServer} from "../network/serverless";
import {serverPage,serverReport} from "./serverless";
import {performanceReport} from "./performance";
import {snapshot} from "../fleet/model";
import {type FleetEnv} from "../fleet/model";
import {nodeEndpoint,overview,manage} from "../fleet/control";
import {forecast} from "../fleet/monitor";
import {fleetPage} from "../fleet/page";
import {manageOffers,memberOffers,applyOffer,offersReady} from "./offers";
import {businessReport,setCosts} from "./business";
import {autoRenew,monthlyPeriod} from "./reseller-billing";
import {notify,preferences,receiveTelegram,type NotificationEnv} from "./notifications";
import {checkTraffic, trafficReport, type TrafficOptions} from "../network/traffic";
import {sellerProfile, pendingApplications, applyForReseller, directory, resellerRoute} from "./resellers";
import {resellerPage} from "./reseller-page";
import {customerCardPage} from "./customer-card-page";
import {readCustomerCard} from "./customer-card";
import {sweepLeases} from "../network/database";
import { getOffer, publicOffer, saveOffer } from "./trial-offer";
import { activateTrial, memberControls, requestMoreIps, reviewRequest } from "./member-controls";
import qr from "qrcode-generator";
import { randomHex, sha256, sameSecret, cookieValue, secureCookie, pkce } from "./crypto";
import { exchangeTelegram, telegramAuthUrl } from "./telegram";
import { PLANS, getPlan, UUID, vlessLink } from "./plans";
import { ContainerApi } from "./container";
import { accountRoute, HttpError, settings, vpnHosts } from "./accounts";
import { configured, merchant, createOrder, customerOrder, customerReturn, webhook, reconcilePayments, type CheckoutEnv } from "./checkout";
import { accountStatus, testQrApi, webhookPath } from "./khpay";
import { adminPage } from "./admin";
import { customerPage } from "./ui";
import { hybridGatewayReady } from "../vless/hybrid";
import { PAID_IP_LIMIT, managedFor, provisioningConfigured, reconcileManaged, syncManaged, trialEligibility, TRIAL, type Managed, type ProvisionEnv } from "./subscriptions";

export interface PortalEnv extends ProvisionEnv, CheckoutEnv, TrafficOptions, NotificationEnv,FleetEnv {
  relayStatus?:()=>Promise<({running:boolean;idleSeconds:number;metrics?:{sampledAt:number;cpuPercent:number|null;memoryMiB:number;memoryPercent:number;listenerSockets:number}|null}|null)[]>;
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
}
type Session={role:"admin"|"user";subject:string};
type Member={telegram_sub:string;display_name:string;vpn_uuid:string|null;plan_id:string|null;created_at:number};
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
async function rawBody(request:Request){
  if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))throw new HttpError(415,"JSON required");
  const reader=request.body?.getReader();if(!reader)throw new HttpError(400,"Missing body");
  const chunks:Uint8Array[]=[];let length=0;
  try{
    for(;;){const {value,done}=await reader.read();if(done)break;if(!value)continue;length+=value.byteLength;if(length>16384){await reader.cancel();throw new HttpError(413,"Body too large");}chunks.push(value);}
    const data=new Uint8Array(length);let offset=0;for(const x of chunks){data.set(x,offset);offset+=x.length;}
    return data;
  }finally{reader.releaseLock();}
}
async function readBody(request:Request):Promise<Record<string,unknown>>{
  const data=await rawBody(request);
  try{
    const value:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data));
    if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid");
    return value as Record<string,unknown>;
  }catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,"Invalid JSON");}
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
function paymentEnabled(env:PortalEnv):boolean{
  return env.KHPAY_MODE==="live" && configured(env) && liveReady(env);
}
export async function reconcilePortal(env:PortalEnv):Promise<void>{
  const db=env.PORTAL_DB;if(!db)return;
  const t=now();
  if(liveReady(env))await sweepLeases(db);
  else await reconcileManaged(db,env,t);
  await reconcilePayments(db,env).catch(()=>console.warn("[KHPAY] reconciliation_failed"));
  await autoRenew(db).catch(()=>console.warn("[Reseller billing] renewal_failed"));
  if(liveReady(env))await (async()=>{
    const budget=env.SERVERLESS_V3==="true"?(await serverConfig(db)).options.budgetGB:undefined;
    await checkTraffic(db,budget?{...env,EGRESS_MONTHLY_BUDGET_GB:String(budget),EGRESS_WARNING_PERCENT:"90"}:env,t);
  })().catch(()=>console.warn("[VPN Egress] monitor_unavailable"));
  await notify(db,env,t).catch(()=>console.warn("[Telegram alerts] monitor_unavailable"));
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
  const offer=await publicOffer(db);
  let trialBytes:number=TRIAL.bytes;
  const controls=await memberControls(db,s.subject).catch(error=>{
    // Existing subscribers can still read their link during a rolling upgrade.
    if(error instanceof Error&&/no such table: (?:main\.)?portal_member_controls\b/i.test(error.message))return undefined;
    throw error;
  });
  const controlsReady=controls!==undefined;
  const paidLimit=controls?.paid_ip_limit??PAID_IP_LIMIT;
  let ipLimit=managed?(managed.plan_id==="trial"?1:controlsReady?paidLimit:null):null;
  let activeIps:number|null=null;
  if(managed){
    expiry=new Date(managed.expires_at*1000).toISOString();
    status=managed.blocked?"Disabled":managed.expires_at<=now()?"Expired":!liveReady(env)&&managed.synced_revision<managed.revision?"Provisioning":"Active";
  }
  if(managed&&liveReady(env)){
    const meter=await db.prepare(`SELECT (SELECT quota_bytes FROM vpn_access WHERE uuid=?) trial_bytes,
      (SELECT used FROM vpn_meter WHERE uuid=? AND epoch=?) used,
      (SELECT count(DISTINCT ip) FROM vpn_leases
        WHERE uuid=? AND spent IS NULL AND deadline>unixepoch() AND ip<>'') active_ips`)
      .bind(managed.uuid,managed.uuid,managed.quota_epoch,managed.uuid).first<{used:number;active_ips:number;trial_bytes:number}>();
    if(managed.plan_id==="trial")trialBytes=meter?.trial_bytes??TRIAL.bytes;
    usedBytes=meter?.used??0;
    activeIps=meter?.active_ips??0;
    if(status==="Active"&&managed.plan_id==="trial"&&usedBytes>=trialBytes)status="Quota reached";
    if(status==="Active"){
      const cfg=await settings(db,vpnHosts(origin(env),env.VPN_CUSTOM_DOMAINS));
      link=vlessLink(managed.uuid,cfg.host,cfg.address,managed.plan_id,member.display_name);
    }
  }else if(uuid&&(!managed||status==="Active")){
    try{
      const manual=await db.prepare(`SELECT a.blocked,a.expires_at,a.ip_limit,a.quota_bytes,v.validity_days,v.first_used,coalesce(q.used,0) used
        FROM vpn_manual v JOIN vpn_access a ON a.uuid=v.uuid LEFT JOIN vpn_meter q ON q.uuid=a.uuid AND q.epoch=1 WHERE v.uuid=?`)
        .bind(uuid).first<{blocked:number;expires_at:number;ip_limit:number;quota_bytes:number;validity_days:number;first_used:number|null;used:number}>();
      if(manual){
        usedBytes=manual.used;ipLimit=manual.ip_limit;
        if(manual.validity_days&&manual.first_used)expiry=new Date(manual.expires_at*1000).toISOString();
        status=manual.blocked?"Disabled":manual.expires_at<=now()?"Expired":manual.quota_bytes&&manual.used>=manual.quota_bytes?"Quota reached":manual.validity_days&&!manual.first_used?"Starts on first use":"Active";
        if(liveReady(env)&&(status==="Active"||status==="Starts on first use")){
          const cfg=await settings(db,vpnHosts(origin(env),env.VPN_CUSTOM_DOMAINS));
          link=vlessLink(uuid,cfg.host,cfg.address,member.plan_id,member.display_name);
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
  let migrated=true;
  const offers=await offersReady(db);
  const orders=await db.prepare(`SELECT c.id,c.plan_id,c.amount_cents,
    CASE WHEN c.state<>'pending' OR k.order_id IS NULL THEN c.state
         WHEN k.closed IS NOT NULL THEN k.closed
         WHEN k.expires_at<=unixepoch() THEN 'expired' ELSE 'pending' END AS state,
    c.created_at,c.environment,(k.order_id IS NULL) AS legacy,k.expires_at
    FROM ${offers?"portal_priced":"portal_checkouts"} c LEFT JOIN portal_khpay k ON k.order_id=c.id WHERE c.telegram_sub=?
    UNION ALL SELECT id,plan_id,amount_cents,state,created_at,environment,1,NULL
    FROM portal_orders WHERE telegram_sub=? ORDER BY created_at DESC LIMIT 10`).bind(s.subject,s.subject).all().catch(error=>{
      // A Worker rollout can precede the additive migration. Preserve access
      // to existing subscriptions and history while disabling new purchases.
      if(!(error instanceof Error)||!/no such table: (?:main\.)?portal_khpay\b/i.test(error.message))throw error;
      migrated=false;
      return db.prepare(`SELECT id,plan_id,amount_cents,state,created_at,environment,1 AS legacy,NULL AS expires_at
        FROM portal_checkouts WHERE telegram_sub=?
        UNION ALL SELECT id,plan_id,amount_cents,state,created_at,environment,1,NULL
        FROM portal_orders WHERE telegram_sub=? ORDER BY created_at DESC LIMIT 10`).bind(s.subject,s.subject).all();
    });
  // Preview a paid extension only. Trial conversions and expired plans
  // start at verification, so there is no fixed end time to quote yet.
  const extendFrom=managed&&managed.plan_id!=="trial"&&!managed.blocked&&managed.expires_at>now()?managed.expires_at:null;
  const plans=extendFrom?PLANS.map(p=>({...p,extendsTo:new Date(1000*(p.id==="1m"?
    monthlyPeriod(extendFrom).end:extendFrom+p.days*86400)).toISOString()})):PLANS;
  return {role:"user",serverTime:Date.now(),offers:offers?await memberOffers(db,s.subject):null,...await sellerProfile(db,s.subject),name:member.display_name,plan:managed?.plan_id==="trial"?TRIAL.label:getPlan(managed?.plan_id??member.plan_id)?.label??null,
    directAvailable:false,
    expiresAt:expiry,status,vless:link,orders:orders.results,plans,paymentsEnabled:controlsReady&&migrated&&paymentEnabled(env)&&!member.vpn_uuid&&!managed?.blocked,
    request:controls?.request_kind==="ips"?{kind:"ips",declined:!!controls.declined}:null,
    canRequestIps:controlsReady&&liveReady(env)&&!!managed&&managed.plan_id!=="trial"&&status==="Active",
    paidIpLimit:paidLimit,
    paymentProvider:"KHPAY",trial:{...TRIAL,...offer,eligible:eligible.eligible&&!member.vpn_uuid,available:!!offer&&controlsReady&&liveReady(env),retryAt:eligible.retryAt?new Date(eligible.retryAt*1000).toISOString():null},
    usage:{usedBytes,limitBytes:managed?.plan_id==="trial"?trialBytes:null,clientIpLimit:ipLimit,activeIps}};

}
export async function handlePortal(request:Request,env:PortalEnv,probe?:()=>Promise<unknown>):Promise<Response>{
  const url=new URL(request.url),path=url.pathname,method=request.method;
  let loginStage="";
  try{
    if(path==="/admin/infrastructure"&&method==="GET"){
      if(env.SERVERLESS_V3!=="true")return fleetPage();
      if(!env.PORTAL_DB||url.origin!==origin(env))throw new HttpError(403,"Use the configured portal domain");
      const admin=await sessionOf(env.PORTAL_DB,request,ADMIN_SESSION);
      if(!admin)return new Response(null,{status:303,headers:{Location:"/admin","Cache-Control":"no-store"}});
      requireRole(admin,"admin");
      if(url.searchParams.get("legacy")==="1"&&(await serverConfig(env.PORTAL_DB,true)).options.rollout!==100)return fleetPage();
      return serverPage();
    }
    if((path==="/reseller"||path==="/admin/resellers")&&method==="GET")return resellerPage(path==="/admin/resellers");
    if((path==="/admin"||path==="/admin/")&&method==="GET")return adminPage();
    if((path==="/portal"||path==="/portal/")&&method==="GET")return customerPage(await publicOffer(env.PORTAL_DB));
    if(path==="/api/portal/plans"&&method==="GET")return json({plans:PLANS,trial:await publicOffer(env.PORTAL_DB),paymentsEnabled:paymentEnabled(env)});
    const db=env.PORTAL_DB;
    if(!db)throw new HttpError(503,"Portal database is not configured");
    const base=origin(env);
    if(url.origin!==base)throw new HttpError(403,"Use the configured portal domain");
    if(path.startsWith("/card/")&&method==="GET"&&UUID.test(path.slice(6)))return customerCardPage();
    const nodePath=path.match(/^\/api\/portal\/nodes\/([a-f0-9]{24})\/(join|heartbeat|release)$/);
    if(nodePath){
      if(env.SERVERLESS_V3==="true"&&(await serverConfig(db)).options.rollout===100)return json({error:"Retired"},410);
      const [,id,action]=nodePath;
      if(method!==(action==="release"?"GET":"POST"))throw new HttpError(405,"Invalid method");
      return json(await nodeEndpoint(db,env,id,action,request,method==="POST"?new TextDecoder().decode(await rawBody(request)):""))
    }
    if(path==="/api/portal/telegram/webhook"&&method==="POST"){
      return json(await receiveTelegram(db,env,request.headers.get("X-Telegram-Bot-Api-Secret-Token"),()=>readBody(request)));
    }
    if(path===webhookPath && method==="POST"){
      await webhook(db,env,request.headers,await rawBody(request));
      return json({ok:true});
    }
    if(method!=="GET"&&request.headers.get("Origin")!==base)throw new HttpError(403,"Invalid request origin");
    if(path==="/api/portal/customer-card"&&method==="POST"){
      return json(await readCustomerCard(db,vpnHosts(base,env.VPN_CUSTOM_DOMAINS),await readBody(request),
        liveReady(env)?env:undefined,String(request.cf?.colo??"")));
    }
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
    if(path==="/api/portal/alerts"||path==="/api/portal/admin/alerts"){
      const actor=requireRole(s,adminPath?"admin":"user");
      const owner=adminPath?"admin":actor.subject;
      if(method==="GET")return json(await preferences(db,env,owner));
      if(method==="POST"){
        await rate(db,"alerts:"+owner,10,600);
        return json(await preferences(db,env,owner,await readBody(request)));
      }
      throw new HttpError(405,"Method not allowed");
    }
    const sellers=path.match(/^\/api\/portal\/admin\/resellers(?:\/(\d{1,32})(\/.*)?)?$/);
    const seller=path.match(/^\/api\/portal\/reseller(\/.*)?$/);
    if(sellers||seller){
      const actor=requireRole(s,sellers?"admin":"user");
      const body=method==="GET"?{}:await readBody(request);
      if(sellers&&!sellers[1])return json(await directory(db,method,body));
      const owner=sellers?sellers[1]:actor.subject;
      const resource=(sellers?sellers[2]:seller?.[1])??"";
      const key=paymentEnabled(env)?merchant(env):undefined;
      const response=await resellerRoute({db,owner,admin:!!sellers,base,hosts:vpnHosts(base,env.VPN_CUSTOM_DOMAINS),key,
        rate:()=>rate(db,(resource==="/orders"?"reseller-order:":"reseller:")+owner,resource==="/orders"?5:30,resource==="/orders"?600:60)
      },resource,method,body);
      return json(response,method==="POST"&&["/orders","/customers"].includes(resource)?201:200);
    }
    if(path==="/api/portal/direct-profile"&&method==="POST"){
      requireRole(s,"user");
      throw new HttpError(409,"Use your regular profile.");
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
    if(path==="/api/portal/reseller-request"&&method==="POST"){
      const user=requireRole(s,"user");
      if(!liveReady(env))throw new HttpError(503,"VPN gateway unavailable");
      await readBody(request);
      await rate(db,"reseller-request:"+user.subject,5,600);
      await applyForReseller(db,user.subject);
      return json(await profile(db,env,user),202);
    }
    if((path==="/api/portal/trial"||path==="/api/portal/ip-request")&&method==="POST"){
      const user=requireRole(s,"user");
      if(!liveReady(env))throw new HttpError(503,"VPN gateway unavailable");
      const kind=path.endsWith("/trial")?"trial":"ips";
      await rate(db,kind+":"+user.subject,5,600);
      if(kind==="trial"){
        const revision=request.body?(await readBody(request)).revision:undefined;
        await activateTrial(db,user.subject,revision,"customer");
        return json(await profile(db,env,user));
      }
      await requestMoreIps(db,user.subject);
      return json(await profile(db,env,user),202);
    }
    if(path==="/api/portal/offers"&&method==="POST"){
      const user=requireRole(s,"user");
      await rate(db,"offers:"+user.subject,15,600);
      return json(await applyOffer(db,user.subject,await readBody(request)));
    }
    if(path==="/api/portal/orders"&&method==="POST"){
      const user=requireRole(s,"user");
      if(!paymentEnabled(env))throw new HttpError(503,"Checkout is not enabled");
      await rate(db,"order:"+user.subject,5,600);
      const b=await readBody(request),plan=getPlan(b.planId);
      if(!plan)throw new HttpError(400,"Invalid plan");
      return json(await createOrder(db,env,user.subject,plan,base,b.coupon),201);
    }
    const orderPath=path.match(/^\/api\/portal\/orders\/([a-f0-9]{20})\/(check|expire)$/);
    if((orderPath||path==="/api/portal/khpay/return")&&method==="POST"){
      const user=requireRole(s,"user");
      await rate(db,"check:"+user.subject,30,60);
      const tx=request.body?(await readBody(request)).transaction_id:undefined;
      if(!orderPath)return json(await customerReturn(db,env,user.subject,tx));
      return json(await customerOrder(db,env,orderPath[1],user.subject,orderPath[2],tx));
    }
    if(adminPath){
      requireRole(s,"admin");
      if(path==="/api/portal/admin/serverless"&&env.SERVERLESS_V3==="true"){
        if(method==="POST")await saveServer(db,await readBody(request));
        else if(method!=="GET")throw new HttpError(405,"Invalid method");
        return json(await serverReport(db,env));
      }
      if(path==="/api/portal/admin/fleet"){
        if(env.SERVERLESS_V3==="true"&&(await serverConfig(db,true)).options.rollout===100)return json({error:"Retired"},410);
        if(method==="GET"){
          const view=await overview(db,env);
          return json({...view,forecast:forecast(view.hours as unknown as {hour:number;mbps:number}[],view.now)})
        }
        if(method==="POST"){
          const b=await readBody(request);
          // Stale dashboards cannot turn handoffs back on or expand alias access.
          if(b.action==="policy"){
            const {policy}=await snapshot(db);
            Object.assign(b,{vpsTcpPercent:0,autoNodes:[],directRollout:policy.directRollout,
              hybridManual:policy.hybridManual,hybridAssignment:undefined});
          }
          return json(await manage(db,env,b))
        }
      }
      if(path==="/api/portal/admin/offers"){
        if(method==="GET")return json(await manageOffers(db));
        if(method==="POST")return json(await manageOffers(db,await readBody(request)));
        throw new HttpError(405,"Method not allowed");
      }
      if(path==="/api/portal/admin/business"){
        if(method==="GET")return json(await businessReport(db,url.searchParams.get("month")));
        if(method==="PUT")return json(await setCosts(db,await readBody(request)));
        throw new HttpError(405,"Method not allowed");
      }
      if(path==="/api/portal/admin/performance"&&method==="GET")
        return json(await performanceReport(db,(env as {ACCOUNT_BATCHING?:string}).ACCOUNT_BATCHING==="true"));
      if(path==="/api/portal/admin/traffic"&&method==="GET")return json(await trafficReport(db,env));
      if(path==="/api/portal/admin/trial-offer"){
        if(method==="GET")return json(await getOffer(db));
        if(method==="PUT")return json(await saveOffer(db,await readBody(request)));
      }
      if(path==="/api/portal/admin/khpay/qr-test"&&method==="POST"){
        if(!env.KHPAY_API_KEY?.trim())throw new HttpError(503,"Configure KHPAY_API_KEY first");
        return json(await testQrApi({key:env.KHPAY_API_KEY.trim(),route:env.paymentRoute}));
      }
      if(path==="/api/portal/admin/khpay"&&method==="GET"){
        if(!env.KHPAY_API_KEY?.trim())throw new HttpError(503,"Configure KHPAY_API_KEY first");
        const status=await accountStatus({key:env.KHPAY_API_KEY.trim(),route:env.paymentRoute});
        const migrated=await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='portal_khpay'").first();
        return json({...status,migrated:!!migrated,webhookConfigured:!!env.KHPAY_WEBHOOK_SECRET?.trim(),
          live:paymentEnabled(env),callback:base+webhookPath});
      }
      if(path==="/api/portal/admin/me"&&method==="GET")return json({ok:true});
      if(path==="/api/portal/admin/relay/probe"&&method==="POST"){
        if(!probe)throw new HttpError(503,"Relay not configured");
        return json(await probe());
      }
      if(path==="/api/portal/admin/live"&&method==="GET"){
        const live=await db.prepare(`
          SELECT DISTINCT l.uuid, l.ip
          FROM vpn_leases l
          WHERE l.deadline>unixepoch() AND l.spent IS NULL AND l.ip<>''
          ORDER BY l.uuid,l.ip
        `).all();
        return json({live:live.results});
      }
      if(path==="/api/portal/admin/members"&&method==="GET"){
        const members=await db.prepare(`SELECT m.telegram_sub,m.display_name,coalesce(p.uuid,m.vpn_uuid) vpn_uuid,
          coalesce(p.plan_id,m.plan_id) plan_id,m.created_at,p.expires_at,p.trial_retry_at,p.blocked,p.revision,
          c.request_kind,c.requested_at,c.declined,
          t.revision offer_revision,t.days trial_days,t.quota_bytes trial_bytes,t.cooldown_days trial_cooldown,
          (m.vpn_uuid IS NULL AND coalesce(p.blocked,0)=0 AND coalesce(p.expires_at,0)<=unixepoch()
            AND coalesce(p.trial_retry_at,0)<=unixepoch()) trial_eligible
          FROM portal_members m LEFT JOIN portal_managed p ON p.telegram_sub=m.telegram_sub
          LEFT JOIN portal_member_controls c ON c.telegram_sub=m.telegram_sub AND c.request_kind='ips'
          CROSS JOIN portal_trial_current t
          ORDER BY m.created_at DESC,m.telegram_sub`).all();
        return json({members:members.results,plans:PLANS,managed:liveReady(env),resellerRequests:await pendingApplications(db)});
      }
      const accountResponse=await accountRoute(db,path,method,vpnHosts(base,env.VPN_CUSTOM_DOMAINS),()=>readBody(request));
      if(accountResponse)return accountResponse;
      const review=path.match(/^\/api\/portal\/admin\/members\/([0-9]{1,32})\/(trial|decline)$/);
      if(review&&method==="POST"){
        return json(await reviewRequest(db,review[1],review[2],await readBody(request),liveReady(env)));
      }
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
    if(e instanceof Error&&/no such table: (?:main\.)?reseller_applications/i.test(e.message))
      return json({error:"Apply upgrade-reseller-requests.sql to the portal database."},503);
    if(e instanceof Error&&/no such table: (?:main\.)?reseller_(rates|price_overrides)\b/i.test(e.message))
      return json({error:"Apply upgrade-reseller-prices.sql to enable reseller prices."},503);
    if(e instanceof Error&&/no such table: (?:main\.)?(portal_resellers|reseller_)/i.test(e.message))
      return json({error:"The reseller upgrade is not installed."},503);
    if(e instanceof Error&&/no such table: (?:main\.)?(business_|telegram_)/i.test(e.message))
      return json({error:"Apply upgrade-business.sql to the portal database."},503);
    if(e instanceof Error&&/no such table: (?:main\.)?pn_/i.test(e.message))
      return json({error:"Apply upgrade-fleet.sql to the portal database."},503);
    if(loginStage&&!(e instanceof HttpError))console.error("[Telegram Login]",loginStage);
    if(e instanceof HttpError)return json({error:e.message},e.status);
    if(e instanceof Error&&/no such table: (?:main\.)?portal_trial_/i.test(e.message))
      return json({error:"Apply upgrade-trials.sql to the portal database."},503);
    if(e instanceof Error&&/no such table: (?:main\.)?portal_member_controls/i.test(e.message))
      return json({error:"Apply upgrade-members.sql to the portal database."},503);
    if(path.startsWith("/api/portal/admin/")&&e instanceof Error&&/no such table: (?:main\.)?vpn_(?:settings|manual|access)/i.test(e.message))
      return json({error:"Apply upgrade-accounts.sql to the portal database before using this dashboard."},503);
    return json({error:"Service unavailable"},503);
  }
}
