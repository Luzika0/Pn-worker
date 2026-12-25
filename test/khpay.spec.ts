import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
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
let available=true;

async function sql(source:string){
  const statements=source.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|$)/).filter(Boolean);
  await db.batch(statements.map(s=>db.prepare(s)));
}
beforeAll(async()=>{
  await sql(schema);
  await sql(migration);
  await sql(migration);
});
beforeEach(async()=>{
  for(const table of ["portal_khpay","portal_checkouts","portal_managed","portal_sessions","portal_members","portal_login_limits"])
    await db.prepare("DELETE FROM "+table).run();
  for(const [token,subject] of [[user,"42"],[another,"99"],[admin,"admin"]]){
    await db.prepare("INSERT INTO portal_sessions VALUES (?,?,?,unixepoch()+600)")
      .bind(await sha256(token),token===admin?"admin":"user",subject).run();
    if(token!==admin)await db.prepare("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES(?, 'Member',1)").bind(subject).run();
  }
  available=true;calls=[];
  status={...statuses};
  generated={transaction_id:tx,payment_url:url,amount:"0.89",expires_in:180};
  vi.stubGlobal("fetch",async(input:RequestInfo|URL,init:RequestInit)=>{
    const r=new Request(input,init);
    expect(r.redirect).toBe("manual");
    expect(r.headers.get("Authorization")).toBe("Bearer test-api-key");
    const path=r.url.slice(api.length);
    expect(r.url.startsWith(api+"/")).toBe(true);
    calls.push(path);
    if(path==="/me")return Response.json({success:true,data:{payway_link_set:true,aba_available:available,
      plan:"basic",usage:{today:1,month:2},api_key:"provider-private"}});
    if(path==="/qr/generate"){
      expect(r.method).toBe("POST");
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
  expect(calls).toEqual(["/me","/qr/generate"]);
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
  expect(calls).toEqual(["/me","/qr/generate"]);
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
  expect(calls).toHaveLength(2);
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
it("does not open checkout if ABA is offline",async()=>{
  available=false;
  expect((await request("/orders",{planId:"14d"})).status).toBe(503);
  expect(calls).toEqual(["/me"]);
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
it.each([["1m",1.49,30],["3m",3.99,90]] as const)("renews %s at the catalog price with the same UUID",async(planId,amount,days)=>{
  const uuid=crypto.randomUUID(),expires=Math.floor(Date.now()/1000)+7200;
  await db.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES('42',?,'14d',?)").bind(uuid,expires).run();
  generated.amount=amount;
  status={...statuses,amount};
  const r=await request("/orders",{planId,amount:0.01});
  expect(r.status).toBe(201);
  const {id}=await r.json() as {id:string};
  expect(payload).toMatchObject({amount,currency:"USD",success_url:origin+"/portal?khpay=return&order="+id,
    cancel_url:origin+"/portal?khpay=cancel&order="+id});
  expect((await notify(id,"nested",{amount})).status).toBe(200);
  expect(await managed()).toMatchObject({uuid,revision:2,expires_at:expires+days*86400});
});
