import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import offersUpgrade from "../upgrade-offers.sql?raw";
import schema from "../schema.sql?raw";
import migration from "../upgrade-khpay.sql?raw";
import { handlePortal, reconcilePortal } from "../src/portal/http";
import { hex, sha256 } from "../src/portal/crypto";
import { webhookPath } from "../src/portal/khpay";

const origin="https://worker.kh-host.site",db=env.PORTAL_DB;
const config={PORTAL_ORIGIN:origin,PORTAL_DB:db,GATEWAY_MODE:"managed",KHPAY_MODE:"live",
  KHPAY_API_KEY:"test-api-key",KHPAY_WEBHOOK_SECRET:"test-signing-secret"};
const tx="txn_abc001",url="https://khpay.site/pay/"+tx;
const api="https://khpay.site/api/v1";
const user="a".repeat(64),admin="b".repeat(64),another="c".repeat(64);
const statuses={paid:true,action:"approved",status:"paid",amount:"0.89",currency:"USD",transaction_id:tx};
let status:Record<string,unknown>,generated:Record<string,unknown>,calls:string[],payload:Record<string,unknown>;
let accountChallenged=false;

async function sql(source:string){
  const statements=source.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|$)/).filter(Boolean);
  await db.batch(statements.map(s=>db.prepare(s)));
}
beforeAll(async()=>{
  await sql(schema);await sql(offersUpgrade);await sql(offersUpgrade);
  await sql(migration);
  await sql(migration);
});
beforeEach(async()=>{
  for(const table of ["portal_day_rewards","portal_referrals","portal_invitations","portal_referral_settings","portal_coupon_orders","portal_coupons","portal_khpay","portal_checkouts","portal_managed","portal_sessions","portal_members","portal_login_limits"])
    await db.prepare("DELETE FROM "+table).run();
  for(const [token,subject] of [[user,"42"],[another,"99"],[admin,"admin"]]){
    await db.prepare("INSERT INTO portal_sessions VALUES (?,?,?,unixepoch()+600)")
      .bind(await sha256(token),token===admin?"admin":"user",subject).run();
    if(token!==admin)await db.prepare("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES(?, 'Member',1)").bind(subject).run();
  }
  accountChallenged=false;calls=[];
  status={...statuses};
  generated={transaction_id:tx,payment_url:url,amount:"0.89",expires_in:180};
  vi.stubGlobal("fetch",async(input:RequestInfo|URL,init:RequestInit)=>{
    const r=new Request(input,init);
    expect(r.redirect).toBe("manual");
    expect(r.headers.get("Authorization")).toBe("Bearer test-api-key");
    const path=r.url.slice(api.length);
    expect(r.url.startsWith(api+"/")).toBe(true);
    calls.push(path);
    expect(r.headers.get("X-Request-ID")).toMatch(/^[a-f0-9-]{36}$/);
    if(path==="/me"&&accountChallenged)return new Response("challenge page",{status:403,
      headers:{"cf-mitigated":"challenge","cf-ray":"abcdef0123456789-SIN"}});
    if(path==="/me")return Response.json({success:true,data:{payway_link_set:true,aba_available:true,
      plan:"basic",usage:{today:1,month:2},api_key:"provider-private"}});
    if(path==="/qr/generate"){
      expect(r.method).toBe("POST");
      if(r.headers.has("X-Dry-Run")){
        expect(r.headers.get("X-Dry-Run")).toBe("true");
        expect(await r.json()).toEqual({amount:1,currency:"USD",note:"PN-CAM API check"});
        return Response.json({success:true,data:generated});
      }
      expect(r.headers.get("Idempotency-Key")).toMatch(/^pncam-[a-f0-9]{20}$/);
      payload=await r.json();
      return Response.json({success:true,data:generated},{status:201});
    }
    if(path==="/qr/check/"+tx)return Response.json(status);
    if(path==="/qr/expire/"+tx&&r.method==="POST")return Response.json({success:true});
    throw Error("Unexpected request");
  });
});
afterEach(()=>vi.unstubAllGlobals());

function request(path:string,body?:object,token=user){
  return handlePortal(new Request(origin+"/api/portal"+path,{
    method:body?"POST":"GET",body:body?JSON.stringify(body):undefined,
    headers:{Origin:origin,"Content-Type":"application/json",Cookie:(token===admin?"__Host-pn_admin=":"__Host-pn_session=")+token}
  }),config);
}
async function start(){
  const r=await request("/orders",{planId:"14d",amount:0.01,callback_url:"https://evil.invalid"});
  expect(r.status).toBe(201);
  return await r.json() as {id:string;payment_url:string;transaction_id:string};
}
async function notify(id:string,variant="flat",patch:object={}){
  const data={transaction_id:tx,amount:0.89,currency:"USD",metadata:{order_id:id},status:"paid",...patch};
  const raw=JSON.stringify(variant==="nested"?{event:"payment.paid",data}:{event:"payment.paid",...data},null,2);
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey("raw",enc.encode(config.KHPAY_WEBHOOK_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(raw))));
  const headers=new Headers({"Content-Type":"application/json"});
  if(variant==="nested")headers.set("X-Webhook-Signature","sha256="+signature);
  else if(variant!=="unsigned")headers.set("X-KHPAY-Signature",signature);
  return handlePortal(new Request(origin+webhookPath,{method:"POST",headers,body:variant==="tamper"?raw+" ":raw}),config);
}
const managed=()=>db.prepare("SELECT * FROM portal_managed WHERE telegram_sub='42'").first<{revision:number;uuid:string;expires_at:number}>();
it("restricts the KHPAY account check to admin and omits credentials",async()=>{
  expect((await request("/admin/khpay")).status).toBe(401);
  const r=await request("/admin/khpay",undefined,admin);
  expect(r.status).toBe(200);
  const text=await r.text();
  expect(text).toContain('"aba_available":true');
  expect(text).not.toMatch(/provider-private|test-api-key|test-signing-secret/);
});
it("creates a server-priced hosted QR, reuses it and checks ownership and status",async()=>{
  const first=await start();
  expect(first.payment_url).toBe(url);
  expect(payload).toMatchObject({currency:"USD",amount:0.89,metadata:{order_id:first.id},callback_url:origin+webhookPath});
  expect((await start()).id).toBe(first.id);
  expect(calls).toEqual(["/qr/generate"]);
  const path="/orders/"+first.id+"/check";
  expect((await request(path,{},another)).status).toBe(404);
  expect((await request(path,{transaction_id:"txn_wrong"})).status).toBe(409);
  status={...statuses,paid:false,status:"pending",action:"scanned"};
  expect(await (await request(path,{status:"paid"})).json()).toMatchObject({state:"pending"});
  expect(await managed()).toBeNull();
  status={success:true,data:statuses};
  expect(await (await request(path,{transaction_id:tx})).json()).toMatchObject({state:"paid"});
  expect(await managed()).toMatchObject({revision:1});
  expect(await (await request("/me")).json()).toMatchObject({status:"Active",plan:"14 days",vless:expect.stringMatching(/^vless:/)});
});
it("accepts transaction-only returns for the signed-in owner and ignores browser status",async()=>{
  const {id}=await start();
  const path="/khpay/return",body={transaction_id:tx,status:"paid"};
  expect((await request(path,body,"")).status).toBe(401);
  expect((await request(path,body,another)).status).toBe(404);
  expect((await request(path,{transaction_id:"txn_unknown"})).status).toBe(404);
  expect((await request(path,{transaction_id:"../../me"})).status).toBe(400);
  expect(calls).toEqual(["/qr/generate"]);
  status={...statuses,paid:false,status:"pending",action:"request_qr"};
  expect(await (await request(path,body)).json()).toMatchObject({id,state:"pending"});
  expect(await managed()).toBeNull();
  status=statuses;
  expect(await (await request(path,body)).json()).toMatchObject({id,state:"paid"});
  expect(await managed()).toMatchObject({revision:1});
});
it("authenticates exact webhook bytes and settles once across deliveries and customer returns",async()=>{
  const {id}=await start();
  expect((await notify(id,"unsigned")).status).toBe(401);
  expect((await notify(id,"tamper")).status).toBe(401);
  expect((await notify(id,"flat",{amount:8.99})).status).toBe(409);
  expect((await notify(id,"flat",{transaction_id:"txn_other"})).status).toBe(409);
  expect(calls).toEqual(["/qr/generate"]);
  status={...statuses,paid:false,action:"request_qr",status:"pending"};
  expect((await notify(id)).status).toBe(503);
  expect(await managed()).toBeNull();
  status={...statuses};
  const responses=await Promise.all([notify(id,"nested"),notify(id),request("/orders/"+id+"/check",{})]);
  expect(responses.map(r=>r.status)).toEqual([200,200,200]);
  expect((await notify(id)).status).toBe(200);
  expect(await managed()).toMatchObject({revision:1});
});
it("rejects mismatched verification data, test charges and unsafe checkout URLs",async()=>{
  generated.payment_url="https://evil.invalid/pay/"+tx;
  expect((await request("/orders",{planId:"14d"})).status).toBe(502);
  generated.payment_url=url;
  const {id}=await start();
  for(const patch of [{currency:"KHR"},{transaction_id:"txn_other"},{amount:"0.90"},{source:"test"},{paid:false},{action:"scanned"}]){
    status={...statuses,...patch};
    expect((await notify(id)).status).toBe(502);
    expect(await managed()).toBeNull();
  }
});
it("keeps customer checkout independent of a challenged merchant account diagnostic",async()=>{
  accountChallenged=true;
  const log=vi.spyOn(console,"warn").mockImplementation(()=>{});
  try{
    const result=await request("/admin/khpay",undefined,admin);
    expect(result.status).toBe(503);
    expect(log).toHaveBeenCalledWith("[KHPAY] API failure",expect.objectContaining({
      stage:"me",status:403,ray:"abcdef0123456789-SIN",requestId:expect.any(String),dryRun:false
    }));
    const order=await start();
    expect(calls).toEqual(["/me","/qr/generate"]);
    expect(await managed()).toBeNull();
    expect((await notify(order.id)).status).toBe(200);
    expect(calls.at(-1)).toBe("/qr/check/"+tx);
  }finally{log.mockRestore()}
});
it("runs a fixed admin-only dry run with no stored order or payment secrets",async()=>{
  const path="/admin/khpay/qr-test";
  expect((await request(path,{})).status).toBe(401);
  expect(calls).toEqual([]);
  generated={dry_run:true,transaction_id:"txn_dryrun_123",qr_string:"private",payment_url:null};
  const response=await request(path,{amount:999,callback_url:"https://invalid.example"},admin);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({dryRun:true});
  expect(calls).toEqual(["/qr/generate"]);
  expect(await db.prepare("SELECT count(*) n FROM portal_checkouts").first("n")).toBe(0);
  expect(await managed()).toBeNull();
  generated={dry_run:false};
  expect((await request(path,{},admin)).status).toBe(502);
});
it("rejects simulated responses during live creation and verification",async()=>{
  generated.dry_run=true;
  expect((await request("/orders",{planId:"14d"})).status).toBe(502);
  delete generated.dry_run;
  const {id}=await start();
  status={...statuses,dry_run:true};
  expect((await notify(id)).status).toBe(502);
  expect(await managed()).toBeNull();
});
it.each(["GATEWAY_UNAVAILABLE","PAYWAY_NOT_CONFIGURED","PAYWAY_CACHE_MISSING"])(
  "fails closed on provider rejection %s",async code=>{
    generated={success:false,code,error:"sensitive"};
    vi.stubGlobal("fetch",async(input:RequestInfo|URL)=>{
      calls.push(String(input).slice(api.length));
      return Response.json(generated,{status:code==="PAYWAY_NOT_CONFIGURED"?402:code==="PAYWAY_CACHE_MISSING"?422:503})
    });
    const response=await request("/orders",{planId:"14d"});
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("sensitive");
    expect(calls).toEqual(["/qr/generate"]);
    expect(await managed()).toBeNull();
    expect(await db.prepare("SELECT closed FROM portal_khpay").first("closed")).toBe("failed");
});
it("keeps an order unpaid when Cloudflare challenges its status check, then verifies the existing order",async()=>{
  const {id}=await start();
  const original=fetch,log=vi.spyOn(console,"warn").mockImplementation(()=>{});
  try{
    vi.stubGlobal("fetch",async()=>new Response("blocked",{status:403,headers:{"cf-mitigated":"challenge","cf-ray":"bad-data"}}));
    const path="/orders/"+id+"/check";
    expect((await request(path,{})).status).toBe(503);
    expect(await managed()).toBeNull();
    expect(log).toHaveBeenCalledWith("[KHPAY] API failure",expect.objectContaining({stage:"qr/check",status:403,ray:undefined}));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/bad-data|txn_abc|test-api-key/);
    vi.stubGlobal("fetch",original);
    expect(await (await request(path,{})).json()).toMatchObject({state:"paid"});
    expect(await managed()).toMatchObject({revision:1});
  }finally{log.mockRestore()}
});
it("expires only an owned unpaid QR",async()=>{
  const {id}=await start();
  const path="/orders/"+id+"/expire";
  status={...statuses,paid:false,action:"request_qr",status:"pending"};
  expect((await request(path,{},another)).status).toBe(404);
  expect(await (await request(path,{})).json()).toMatchObject({state:"cancelled"});
  expect(calls.at(-1)).toBe("/qr/expire/"+tx);
  expect(await managed()).toBeNull();
});
it("recovers missing callbacks without processing historical PayWay orders",async()=>{
  await db.prepare("INSERT INTO portal_checkouts(id,telegram_sub,callback_hash,candidate_uuid,plan_id,amount_cents,environment,created_at) VALUES('old','42','old','old-uuid','14d',89,'live',unixepoch())").run();
  await start();
  await reconcilePortal(config);
  expect(await managed()).toMatchObject({revision:1});
  expect(await db.prepare("SELECT state FROM portal_checkouts WHERE id='old'").first("state")).toBe("pending");
});

it("keeps existing subscriptions accessible before the KHPAY migration",async()=>{
  await db.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES('42',?,'1m',unixepoch()+7200)")
    .bind(crypto.randomUUID()).run();
  await db.prepare("DROP TABLE portal_khpay").run();
  try{
    expect(await (await request("/me")).json()).toMatchObject({paymentsEnabled:false,status:"Active",vless:expect.stringMatching(/^vless:/)});
    expect((await request("/orders",{planId:"14d"})).status).toBe(503);
    expect(calls).toEqual([]);
    expect(await (await request("/admin/khpay",undefined,admin)).json()).toMatchObject({migrated:false});
  }finally{await sql(migration);}
});
it.each([["1m",1.49,31],["3m",3.99,90]] as const)("renews %s at the catalog price with the same UUID",async(planId,amount,days)=>{
  const year=new Date().getUTCFullYear()+1;
  const uuid=crypto.randomUUID(),expires=Date.UTC(year,0,8,12,12)/1000;
  await db.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES('42',?,'14d',?)").bind(uuid,expires).run();
  await db.prepare("UPDATE portal_members SET display_name='Dara' WHERE telegram_sub='42'").run();
  const before=await (await request("/me")).json<{vless:string;plans:{id:string;extendsTo:string}[]}>();
  const expected=new Date((expires+days*86400)*1000).toISOString();
  expect(before.plans.find(p=>p.id===planId)?.extendsTo).toBe(expected);
  expect(decodeURIComponent(new URL(before.vless).hash)).toBe("#PN-CAM · Paid · Dara");
  generated.amount=amount;
  status={...statuses,amount};
  const r=await request("/orders",{planId,amount:0.01});
  expect(r.status).toBe(201);
  const {id}=await r.json() as {id:string};
  expect(payload).toMatchObject({amount,currency:"USD",success_url:origin+"/portal?khpay=return&order="+id,
    cancel_url:origin+"/portal?khpay=cancel&order="+id});
  expect((await notify(id,"nested",{amount})).status).toBe(200);
  expect((await notify(id,"nested",{amount})).status).toBe(200);
  expect(await managed()).toMatchObject({uuid,revision:2,expires_at:expires+days*86400});
  expect(await (await request("/me")).json()).toMatchObject({expiresAt:expected,vless:before.vless});
  expect(await (await request("/admin/accounts/"+uuid+"/config",undefined,admin)).json()).toMatchObject({link:before.vless});
});

const adminOffer=(body:object)=>request("/admin/offers",body,admin);
const coupon={action:"create",code:"SAVE20",cents:20,plan:"14d",limit:1,expiresAt:Math.floor(Date.now()/1000)+3600};
const deal={planId:"14d",coupon:"save20",amount:0.01};
it("charges fixed USD discounts, checks the actual provider amount and reports net revenue",async()=>{
  expect((await request("/admin/offers",coupon)).status).toBe(401);
  for(const b of [{cents:89},{cents:1.5},{limit:0},{expiresAt:1},{plan:"trial"}])
    expect((await adminOffer({...coupon,...b})).status).toBe(400);
  expect((await adminOffer(coupon)).status).toBe(200);
  expect((await adminOffer(coupon)).status).toBe(409);
  expect(await (await request("/offers",{action:"quote",code:"save20"})).json()).toMatchObject({cents:20,plan:"14d"});
  expect((await request("/orders",{...deal,planId:"1m"})).status).toBe(409);
  generated.amount="0.69";
  const first=await request("/orders",deal);
  expect(first.status).toBe(201);
  const {id}=await first.json<{id:string}>();
  expect(payload.amount).toBe(0.69);
  expect((await request("/orders",{planId:"14d"})).status).toBe(409);
  expect((await request("/orders",deal,another)).status).toBe(409);
  await adminOffer({action:"toggle",code:coupon.code,enabled:false});
  expect((await notify(id)).status).toBe(409);
  expect((await notify(id,"flat",{amount:0.69})).status).toBe(502);
  expect(await managed()).toBeNull();
  status={...statuses,amount:"0.69"};
  expect((await notify(id,"flat",{amount:0.69})).status).toBe(200);
  expect(await (await request("/me")).json()).toMatchObject({orders:[{amount_cents:69,state:"paid"}]});
  expect(await (await request("/admin/business",undefined,admin)).json()).toMatchObject({plans:69,revenue:69});
  expect(await (await request("/admin/offers",undefined,admin)).json()).toMatchObject({coupons:[{reserved:1,paid:1}]});
});
it("releases failed coupon reservations and arbitrates concurrent use of the last code",async()=>{
  await adminOffer(coupon);
  generated.amount="0.01";
  expect((await request("/orders",deal)).status).toBe(502);
  generated.amount="0.69";
  const results=await Promise.all([request("/orders",deal),request("/orders",deal,another)]);
  expect(results.map(r=>r.status).sort()).toEqual([201,409]);
});
const program={action:"settings",enabled:true,inviterDays:5,friendDays:2,revision:0};
async function prepareReferral(){
  expect((await request("/offers",{action:"invite"})).status).toBe(409);
  await db.prepare(`INSERT INTO portal_checkouts(id,telegram_sub,plan_id,amount_cents,created_at,callback_hash,candidate_uuid,environment)
    VALUES('previous','99','1m',149,unixepoch(),'khpay',?,'live')`).bind(crypto.randomUUID()).run();
  await db.prepare("UPDATE portal_checkouts SET state='paid',paid_at=unixepoch() WHERE id='previous'").run();
  expect((await adminOffer(program)).status).toBe(200);
  expect((await adminOffer(program)).status).toBe(409);
  const {invite}=await (await request("/offers",{action:"invite"},another)).json<{invite:string}>();
  expect(invite).toMatch(/^[a-f0-9]{24}$/);
  const accept={action:"accept",code:invite,revision:1};
  expect((await request("/offers",accept,another)).status).toBe(409);
  expect((await request("/offers",accept)).status).toBe(200);
  expect((await request("/offers",accept)).status).toBe(409);
  const change=await adminOffer({...program,inviterDays:8,friendDays:9,revision:1});
  expect(change.status).toBe(200);
}
const inviterExpiry=()=>db.prepare("SELECT expires_at FROM portal_managed WHERE telegram_sub='99'").first<number>("expires_at");
it("credits the accepted terms to both people only once on first verified payment",async()=>{
  await prepareReferral();
  const expires=(await inviterExpiry())!;
  const {id}=await start();
  status={...statuses,paid:false,action:"scanned",status:"pending"};
  await notify(id);
  expect(await inviterExpiry()).toBe(expires);
  status={...statuses};
  const results=await Promise.all([notify(id),request("/orders/"+id+"/check",{})]);
  expect(results.map(r=>r.status)).toEqual([200,200]);
  await notify(id);
  const paid=await db.prepare("SELECT paid_at FROM portal_checkouts WHERE id=?").bind(id).first<number>("paid_at");
  expect((await managed())?.expires_at).toBe(paid!+16*86400);
  expect(await inviterExpiry()).toBe(expires+5*86400);
  expect(await (await request("/me",undefined,another)).json()).toMatchObject({offers:{earned:5,friends:1,banked:0}});
  expect(await (await request("/me")).json()).toMatchObject({offers:{earned:2}});
});
it("banks rewards while an inviter is expired and applies them at their own verified renewal",async()=>{
  await prepareReferral();
  await db.prepare("UPDATE portal_managed SET expires_at=1 WHERE telegram_sub='99'").run();
  const {id}=await start();await notify(id);
  expect(await inviterExpiry()).toBe(1);
  expect(await (await request("/me",undefined,another)).json()).toMatchObject({offers:{banked:5}});
  await db.prepare("UPDATE portal_khpay SET transaction_id='txn_previous' WHERE order_id=?").bind(id).run();
  const renewal=await (await request("/orders",{planId:"14d"},another)).json<{id:string}>();
  await notify(renewal.id);
  const paid=await db.prepare("SELECT paid_at FROM portal_checkouts WHERE id=?").bind(renewal.id).first<number>("paid_at");
  expect(await inviterExpiry()).toBe(paid!+19*86400);
});
it("honors an accepted referral after pausing, even on a discounted QR, without rewarding renewals",async()=>{
  await prepareReferral();
  expect((await adminOffer({...program,enabled:false,revision:2})).status).toBe(200);
  const before=(await inviterExpiry())!;
  await adminOffer(coupon);
  generated.amount="0.69";
  const order=await request("/orders",deal);
  expect(order.status).toBe(201);
  const {id}=await order.json<{id:string}>();
  status={...statuses,amount:"0.69"};
  expect((await notify(id,"flat",{amount:0.69})).status).toBe(200);
  const first=(await managed())!;
  const paid=await db.prepare("SELECT paid_at FROM portal_checkouts WHERE id=?").bind(id).first<number>("paid_at");
  expect(first.expires_at).toBe(paid!+16*86400);
  expect(await inviterExpiry()).toBe(before+5*86400);
  await db.prepare("UPDATE portal_khpay SET transaction_id='txn_discounted' WHERE order_id=?").bind(id).run();
  generated.amount="0.89";status={...statuses};
  const renewal=await start();
  expect((await notify(renewal.id)).status).toBe(200);
  expect((await managed())?.expires_at).toBe(first.expires_at+14*86400);
  expect(await inviterExpiry()).toBe(before+5*86400);
});

import worker from "../src/index";
import {invalidate} from "../src/fleet/routing";
import {billingPeriod} from "../src/network/traffic";
import type {AgentRequest} from "../src/portal/payment-agent";

async function paymentFixture(options:{disabled?:boolean;over?:boolean}={}){
  const now=Math.floor(Date.now()/1000);
  await db.prepare("INSERT OR REPLACE INTO pn_policy(id,settings,revision,start,observed,bytes,updated) VALUES(1,?,1,?,?,?,?)")
    .bind(JSON.stringify({mode:"vps-only",paymentContainer:!options.disabled}),billingPeriod(now,1).start,now,options.over?500e9:0,now).run();
  invalidate(db);
  const preparePayment=vi.fn(async(_pressure:string)=>true);
  const sendPayment=vi.fn(async(r:AgentRequest)=>{
    const result=r.path==="/qr/generate"?r.dryRun?{dry_run:true}:generated:status;
    return {status:200,body:JSON.stringify(result),ray:"",mitigated:""};
  });
  const getByName=vi.fn((_name:string)=>({preparePayment,sendPayment}));
  const ctx={exports:{PnRelay:{getByName}}} as unknown as ExecutionContext;
  const deployment={...config,FLEET_KEY:"b".repeat(64),RELAY_INSTANCE_COUNT:"8"};
  function post(path="/orders",body:object={planId:"14d"},token=user){
    return worker.fetch(new Request(origin+"/api/portal"+path,{method:"POST",body:JSON.stringify(body),
      headers:{Origin:origin,"Content-Type":"application/json",Cookie:(token===admin?"__Host-pn_admin=":"__Host-pn_session=")+token}
    }),deployment,ctx);
  }
  return {post,preparePayment,sendPayment,getByName,ctx,deployment};
}
it("waits for the primary payment Container before reserving a QR and verifies through it in VPS only mode",async()=>{
  const f=await paymentFixture();
  const ready=Promise.withResolvers<boolean>(),entered=Promise.withResolvers<void>();
  f.preparePayment.mockImplementationOnce(async()=>{entered.resolve();return ready.promise});
  const opening=f.post();
  await entered.promise;
  expect(await db.prepare("SELECT id FROM portal_checkouts").first()).toBeNull();
  expect(f.sendPayment).not.toHaveBeenCalled();
  ready.resolve(true);
  const response=await opening;
  expect(response.status).toBe(201);
  const {id}=await response.json<{id:string}>();
  expect(f.sendPayment.mock.calls[0][0]).toMatchObject({path:"/qr/generate",idempotency:id,dryRun:false});
  expect((await f.post()).status).toBe(201);
  expect(f.sendPayment).toHaveBeenCalledTimes(1);
  expect((await f.post("/orders/"+id+"/check",{})).status).toBe(200);
  expect(await managed()).toMatchObject({revision:1});
  expect(f.sendPayment.mock.calls[1][0].path).toBe("/qr/check/"+tx);
  expect((await f.post("/admin/khpay/qr-test",{},admin)).status).toBe(200);
  expect(f.sendPayment.mock.calls[2][0].dryRun).toBe(true);
  expect(f.getByName.mock.calls.every(([name])=>name==="pn-worker-udp-v1")).toBe(true);
  expect(JSON.stringify(f.sendPayment.mock.calls)).not.toContain(config.KHPAY_API_KEY);
  expect(calls).toEqual([]);
});
it("does not warm up on a failed login, invalid plan, dashboard load or empty reconciliation",async()=>{
  const f=await paymentFixture();
  expect((await f.post("/orders",{planId:"14d"},"d".repeat(64))).status).toBe(401);
  expect((await f.post("/orders",{planId:"$0"})).status).toBe(400);
  await worker.fetch(new Request(origin+"/portal"),f.deployment,f.ctx);
  await worker.scheduled({} as ScheduledController,f.deployment,f.ctx);
  expect(f.getByName).not.toHaveBeenCalled();
  expect(calls).toEqual([]);
});
it("fails closed before creating an order for a busy or drained Container",async()=>{
  for(const over of [false,true]){
    const f=await paymentFixture({over});
    f.preparePayment.mockResolvedValue(false);
    const response=await f.post();
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("No new QR");
    expect(f.preparePayment).toHaveBeenCalledTimes(over?0:1);
    expect(f.sendPayment).not.toHaveBeenCalled();
    expect(await db.prepare("SELECT id FROM portal_checkouts").first()).toBeNull();
  }
  expect(calls).toEqual([]);
});
it("reports a challenge once and never replays generation directly or on a VPS",async()=>{
  const f=await paymentFixture();
  f.sendPayment.mockResolvedValueOnce({status:403,body:"private",mitigated:"challenge",ray:"abcdef0123456789-SIN"});
  const r=await f.post();
  expect(r.status).toBe(503);expect(await r.text()).toContain("challenged");
  expect(f.sendPayment).toHaveBeenCalledTimes(1);
  expect(calls).toEqual([]);
  expect(await managed()).toBeNull();
});
it("uses the original Worker path only when the operator turns the preference off",async()=>{
  const f=await paymentFixture({disabled:true});
  expect((await f.post()).status).toBe(201);
  expect(f.getByName).not.toHaveBeenCalled();
  expect(calls).toEqual(["/qr/generate"]);
});

it("backs off an old failed scheduled check but lets the owner verify immediately",async()=>{
  const {id}=await start();
  await db.prepare("UPDATE portal_checkouts SET created_at=unixepoch()-2400 WHERE id=?").bind(id).run();
  await db.prepare("UPDATE portal_khpay SET expires_at=unixepoch()-2220 WHERE order_id=?").bind(id).run();
  const original=fetch;
  const failed=vi.fn(async()=>new Response(null,{status:503}));
  vi.stubGlobal("fetch",failed);
  await reconcilePortal(config);
  expect(failed).toHaveBeenCalledTimes(1);
  const row=await db.prepare("SELECT checked_at,state FROM portal_checkouts WHERE id=?").bind(id).first<{checked_at:number;state:string}>();
  expect(row?.state).toBe("pending");
  expect(row!.checked_at).toBeGreaterThan(0);
  await db.prepare("UPDATE portal_checkouts SET checked_at=unixepoch()-330 WHERE id=?").bind(id).run();
  await reconcilePortal(config);
  expect(failed).toHaveBeenCalledTimes(1);
  vi.stubGlobal("fetch",original);
  expect(await (await request("/orders/"+id+"/check",{})).json()).toMatchObject({state:"paid"});
  await reconcilePortal(config);
  expect(await managed()).toMatchObject({revision:1});
  expect(calls.filter(x=>x.startsWith("/qr/check/"))).toHaveLength(1);
});

it("limits background verification concurrency and keeps processing after individual failures",async()=>{
  const {sweep}=await import("../src/portal/reconciliation");
  let active=0,peak=0;
  const visits:number[]=[];
  const failed=await sweep(Array.from({length:10},(_,i)=>i),async i=>{
    visits.push(i);peak=Math.max(++active,peak);
    await Promise.resolve();
    active--;
    if(i%2===0)throw Error("fixture");
  });
  expect(peak).toBe(2);
  expect(failed).toBe(5);
  expect(visits).toEqual([0,1,2,3,4,5,6,7,8,9]);
});

// Dashboard timestamped webhooks must authenticate before ignoring synthetic
// events. Use only a synthetic secret and keep real merchant data out of tests.
async function timestamped(raw:string, timestamp:number, signRaw=false){
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey("raw",enc.encode(config.KHPAY_WEBHOOK_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const digest=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(signRaw?raw:timestamp+"."+raw))));
  return "t="+timestamp+",v1="+digest;
}
function timestampedRequest(raw:string,signature:string){
  return handlePortal(new Request(origin+webhookPath,{method:"POST",headers:{"Content-Type":"application/json","X-KHPAY-Signature":signature},body:raw}),config);
}
it("authenticates dashboard test.ping without requesting KHPAY or granting an entitlement",async()=>{
  const t=Math.floor(Date.now()/1000);
  const raw=JSON.stringify({event:"test.ping",data:{test:true,transaction_id:"TEST_FIXTURE",amount:"1.00",currency:"USD"},timestamp:t});
  for(const signRaw of [false,true]){
    const signature=await timestamped(raw,t,signRaw);
    expect((await timestampedRequest(raw,signature)).status).toBe(200);
    expect((await timestampedRequest(raw+" ",signature)).status).toBe(401);
  }
  expect(calls).toEqual([]);
  expect(await managed()).toBeNull();
  expect(await db.prepare("SELECT count(*) n FROM portal_checkouts").first("n")).toBe(0);
});
it("rejects stale, future, malformed and unsigned timestamp envelopes",async()=>{
  const t=Math.floor(Date.now()/1000);
  const raw=JSON.stringify({event:"test.ping",timestamp:t});
  const valid=await timestamped(raw,t);
  for(const sig of ["t="+t+",v1="+"0".repeat(64),valid+",v1="+"0".repeat(64),valid.replace("t="+t,"t="+(t+1)),await timestamped(raw,t-301),await timestamped(raw,t+301), "t="+t]){
    expect((await timestampedRequest(raw,sig)).status).toBe(401);
  }
  const noTime=JSON.stringify({event:"test.ping"});
  expect((await timestampedRequest(noTime,await timestamped(noTime,t,true))).status).toBe(401);
  expect((await timestampedRequest(raw,await timestamped(raw,t+1,true))).status).toBe(401);
  expect(calls).toEqual([]);
  expect(await managed()).toBeNull();
});
it("verifies timestamped paid events server-side, checks amount, and settles only once",async()=>{
  const {id}=await start();
  const t=Math.floor(Date.now()/1000);
  const payload=(amount:number)=>JSON.stringify({event:"payment.paid",data:{transaction_id:tx,amount,currency:"USD",metadata:{order_id:id},status:"paid"},timestamp:t});
  const wrong=payload(1.50);
  expect((await timestampedRequest(wrong,await timestamped(wrong,t))).status).toBe(409);
  const raw=payload(0.89),sig=await timestamped(raw,t);
  status={...statuses,paid:false,action:"scanned",status:"pending"};
  expect((await timestampedRequest(raw,sig)).status).toBe(503);
  expect(await managed()).toBeNull();
  status=statuses;
  expect((await timestampedRequest(raw,sig)).status).toBe(200);
  expect((await timestampedRequest(raw,await timestamped(raw,t,true))).status).toBe(200);
  expect(await managed()).toMatchObject({revision:1});
});
