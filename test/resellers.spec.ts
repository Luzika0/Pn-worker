import {env} from "cloudflare:workers";
import {beforeAll,beforeEach,afterEach,it,expect,vi} from "vite-plus/test";
import {handlePortal,reconcilePortal} from "../src/portal/http";
import {hex,sha256} from "../src/portal/crypto";
import {Ledger} from "../src/network/ledger";
import schema from "../schema.sql?raw";
import upgrade from "../upgrade-resellers.sql?raw";

const db=env.PORTAL_DB,base="https://worker.kh-host.site";
const config={PORTAL_DB:db,PORTAL_ORIGIN:base,GATEWAY_MODE:"managed",KHPAY_MODE:"live",KHPAY_API_KEY:"fixture",KHPAY_WEBHOOK_SECRET:"fixture-secret"};
const user="a".repeat(64),other="b".repeat(64),admin="c".repeat(64);
const route="/reseller",list="/admin/resellers";
const tx="txn_reseller";
let generated:{amount:number;success_url:string;metadata:{order_id:string}},approved:boolean,amount:number|undefined;
async function migrate(sql:string){
  const parts=sql.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|DROP VIEW|$)/).filter(Boolean);
  await db.batch(parts.map(x=>db.prepare(x)));
}
beforeAll(async()=>{await migrate(schema);await migrate(upgrade);await migrate(upgrade)});
beforeEach(async()=>{
  for(const t of ["vpn_leases","vpn_meter","reseller_customers","reseller_orders","portal_resellers","reseller_pricing","portal_members","portal_sessions","portal_login_limits"])
    await db.prepare("DELETE FROM "+t).run();
  for(const [token,subject] of [[user,"42"],[other,"77"],[admin,"admin"]]){
    if(token!==admin)await db.prepare("INSERT INTO portal_members VALUES(?, 'Sample', NULL,NULL,unixepoch())").bind(subject).run();
    await db.prepare("INSERT INTO portal_sessions VALUES(?,?,?,unixepoch()+600)").bind(await sha256(token),token===admin?"admin":"user",subject).run();
  }
  approved=true;amount=undefined;
  vi.stubGlobal("fetch",async(input:RequestInfo|URL,init:RequestInit)=>{
    const r=new Request(input,init);
    if(r.url.endsWith("/me"))return Response.json({aba_available:true,payway_link_set:true});
    if(r.url.endsWith("/qr/generate")){
      generated=await r.json();
      return Response.json({transaction_id:tx,payment_url:"https://khpay.site/pay/"+tx,amount:generated.amount,expires_in:180},{status:201});
    }
    if(r.url.endsWith("/qr/check/"+tx))return Response.json({transaction_id:tx,paid:approved,action:approved?"approved":"scanned",
        amount:amount??generated.amount,currency:"USD",metadata:generated.metadata});
    throw Error("unexpected external request");
  });
});
afterEach(()=>vi.unstubAllGlobals());
function call(path:string,token=user,body?:object,method=body?"POST":"GET"){
  return handlePortal(new Request(base+"/api/portal"+path,{method,headers:{Origin:base,"Content-Type":"application/json",
    Cookie:(token===admin?"__Host-pn_admin=":"__Host-pn_session=")+token},body:body?JSON.stringify(body):undefined}),config);
}
async function ok(path:string,token=user,body?:object,method?:string){
  const r=await call(path,token,body,method);
  const data=await r.json<Record<string,any>>();
  expect(r.ok,JSON.stringify(data.error)).toBe(true);
  return data;
}
const grant=(owner="42",enabled=true)=>ok(list,admin,{owner,enabled});
async function buy(quantity=10){
  await grant();
  return ok(route+"/orders",user,{quantity,revision:0,amount:0.01,bonus:100,owner:"77"});
}
async function notify(valid=true){
  const raw=JSON.stringify({event:"payment.paid",status:"paid",transaction_id:tx,currency:"USD",amount:generated.amount,metadata:generated.metadata});
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey("raw",enc.encode(config.KHPAY_WEBHOOK_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(raw))));
  return handlePortal(new Request(base+"/api/portal/khpay/webhook",{method:"POST",body:raw,headers:{
    "Content-Type":"application/json","X-KHPAY-Signature":valid?signature:"bad"}}),config);
}
it("requires admin enrollment, protects prices and scopes seller operations to the Telegram owner",async()=>{
  expect((await call(route)).status).toBe(403);
  expect((await call(list,user,{owner:"42",enabled:true})).status).toBe(401);
  await grant();await grant("77");
  expect((await ok("/me")).reseller).toBe(true);
  expect((await ok(list,admin)).members.length).toBe(2);
  expect((await call(route+"/customers",user,{name:"x",ipLimit:1})).status).toBe(409);
  expect((await call(route+"/customers",user,{name:"x",ipLimit:0})).status).toBe(400);
  expect((await call(route+"/orders",user,{quantity:-1,revision:0})).status).toBe(400);
});
it("credits once after signed and verified payment, even after a price change or concurrent return",async()=>{
  const order=await buy();
  expect(generated.amount).toBe(1.5);
  expect(generated.success_url).toContain("/reseller?khpay=return");
  expect((await notify(false)).status).toBe(401);
  await ok(list,admin,{cents:21,revision:0},"PUT");
  expect((await call(route+"/orders",user,{quantity:10,revision:0})).status).toBe(409);
  amount=0.01;expect((await notify()).status).toBe(502);
  amount=undefined;approved=false;
  expect((await notify()).status).toBe(503);
  expect((await ok(route)).purchased).toBe(0);
  approved=true;
  const check=route+"/orders/"+order.id+"/check";
  const results=await Promise.all([notify(),notify(),call(check,user,{transaction_id:tx})]);
  expect(results.map(x=>x.status)).toEqual([200,200,200]);
  expect(await ok(route)).toMatchObject({purchased:11,allocated:0,price:{cents:21}});
  await grant("77");
  expect((await call(check,other,{})).status).toBe(404);
  expect((await ok(route,other)).purchased).toBe(0);
  expect(await db.prepare("SELECT count(*) n FROM portal_managed").first("n")).toBe(0);
});
it("reconciles an unreturned payment and awards two bonus slots for 20",async()=>{
  await buy(20);expect(generated.amount).toBe(3);
  await reconcilePortal(config);
  expect((await ok(route)).purchased).toBe(22);
});
it("prevents over-allocation, unauthorized UUID changes, unlimited IPs and expired customer revival",async()=>{
  await buy(3);await notify();await grant("77");
  const path=route+"/customers";
  const add=()=>call(path,user,{name:"New",ipLimit:3,gb:1.5,owner:"77"});
  const results=await Promise.all([add(),add()]);
  expect(results.map(x=>x.status).sort()).toEqual([201,409]);
  const {handle}=await results.find(r=>r.ok)!.json<{handle:string}>();
  const item=path+"/"+handle;
  expect((await ok(route)).allocated).toBe(3);
  expect((await call(item+"/config",other)).status).toBe(404);
  expect((await call(item,other,{revision:1},"DELETE")).status).toBe(404);
  expect((await call(item,other,{name:"Changed",revision:1},"PATCH")).status).toBe(404);
  expect((await ok(item+"/config")).link).toContain("@104.18.36.89");
  expect((await call(item,user,{revision:1,ipLimit:4},"PATCH")).status).toBe(409);
  await ok(item,user,{revision:1,ipLimit:2,name:"Updated",gb:0.1,expiresAt:Math.floor(Date.now()/1000)+60},"PATCH");
  expect((await ok(list+"/42",admin)).customers[0]).toMatchObject({name:"Updated",ip_limit:2,quota_bytes:100000000});
  await db.prepare("UPDATE reseller_customers SET expires_at=unixepoch()-1").run();
  expect((await ok(route)).allocated).toBe(0);
  expect((await add()).status).toBe(201);
  expect((await call(item,user,{revision:2,expiresAt:null},"PATCH")).status).toBe(409);
});
it("enforces reseller limits at admission and drains open leases before reusing deleted slots",async()=>{
  await buy(1);await notify();
  const path=route+"/customers";
  const {handle}=await ok(path,user,{name:"Person",ipLimit:1,gb:0.1});
  const uuid=await db.prepare("SELECT uuid FROM reseller_customers WHERE handle=?").bind(handle).first<string>("uuid");
  if(!uuid||uuid===handle)throw Error("Expected private credential");
  const ledger=new Ledger(db,uuid,"192.0.2.1","s");
  const lease=await ledger.issue();
  await expect(new Ledger(db,uuid,"192.0.2.2","t").issue()).rejects.toThrow("ip_mismatch");
  await grant("42",false);
  expect((await call(route)).status).toBe(403);
  await expect(ledger.issue()).rejects.toThrow("blocked");
  await grant();
  await ok(path+"/"+handle,user,{revision:1},"DELETE");
  expect((await ok(route)).allocated).toBe(1);
  await ledger.release(lease,{uploadedBytes:3,downloadedBytes:7});
  expect((await ok(route)).allocated).toBe(0);
  await expect(ledger.issue()).rejects.toThrow("unknown_account");
});
