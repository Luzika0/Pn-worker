import {env} from "cloudflare:workers";
import {beforeAll,beforeEach,afterEach,it,expect,vi} from "vite-plus/test";
import {handlePortal,reconcilePortal} from "../src/portal/http";
import {hex,sha256} from "../src/portal/crypto";
import {Ledger} from "../src/network/ledger";
import schema from "../schema.sql?raw";
import requests from "../upgrade-reseller-requests.sql?raw";
import rates from "../upgrade-reseller-prices.sql?raw";
import cards from "../upgrade-reseller-cards.sql?raw";
import calendar from "../upgrade-reseller-calendar.sql?raw";
import monthly from "../upgrade-reseller-monthly.sql?raw";
import {monthlyPeriod,autoRenew} from "../src/portal/reseller-billing";
import {notify as telegram} from "../src/portal/notifications";
import upgrade from "../upgrade-resellers.sql?raw";

const db=env.PORTAL_DB,base="https://worker.kh-host.site";
const config={PORTAL_DB:db,PORTAL_ORIGIN:base,GATEWAY_MODE:"managed",KHPAY_MODE:"live",KHPAY_API_KEY:"fixture",KHPAY_WEBHOOK_SECRET:"fixture-secret"};
const user="a".repeat(64),other="b".repeat(64),admin="c".repeat(64);
const route="/reseller",list="/admin/resellers";
let tx="txn_reseller";
let generated:{amount:number;success_url:string;metadata:{order_id:string}},approved:boolean,amount:number|undefined;
async function migrate(sql:string){
  const parts=sql.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|DROP VIEW|$)/).filter(Boolean);
  await db.batch(parts.map(x=>db.prepare(x)));
}
beforeAll(async()=>{await migrate(schema);await migrate(upgrade);await migrate(upgrade);await migrate(requests);await migrate(requests);await migrate(monthly);await migrate(monthly);
  await migrate(calendar);await migrate(calendar);await migrate(rates);await migrate(rates);
  await migrate(cards);await migrate(cards);
  await db.prepare("CREATE TABLE test_time(t INTEGER)").run();
  await db.prepare("INSERT INTO test_time VALUES(NULL)").run();
  await db.prepare("DROP VIEW reseller_clock").run();
  await db.prepare(`CREATE VIEW reseller_clock AS SELECT t AS observed,
    unixepoch(t,'unixepoch','+7 hours','start of month','-7 hours') AS first_day,
    unixepoch(t,'unixepoch','+7 hours','start of month','+1 month','-7 hours') AS following
    FROM (SELECT coalesce(t,unixepoch()) AS t FROM test_time)`).run();
});
beforeEach(async()=>{
  tx="txn_reseller";
  await db.prepare("UPDATE test_time SET t=NULL").run();
  for(const t of ["telegram_links","telegram_delivery","vpn_leases","vpn_meter","reseller_customers","reseller_orders","reseller_applications","portal_resellers","portal_managed","portal_member_controls","reseller_pricing","portal_members","portal_sessions","portal_login_limits"])
    await db.prepare("DELETE FROM "+t).run();
  for(const [token,subject] of [[user,"42"],[other,"77"],[admin,"admin"]]){
    if(token!==admin)await db.prepare("INSERT INTO portal_members VALUES(?, 'Sample', NULL,NULL,unixepoch())").bind(subject).run();
    await db.prepare("INSERT INTO portal_sessions VALUES(?,?,?,unixepoch()+600)").bind(await sha256(token),token===admin?"admin":"user",subject).run();
  }
  approved=true;amount=undefined;
  vi.stubGlobal("fetch",async(input:RequestInfo|URL,init:RequestInit)=>{
    const r=new Request(input,init);
    if(r.url.endsWith("/me"))return new Response(null,{status:403,headers:{"cf-mitigated":"challenge"}});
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
function cardRequest(url:string,connect=false,origin=base){
  const u=new URL(url);
  return handlePortal(new Request(base+"/api/portal/customer-card",{method:"POST",
    headers:{"Content-Type":"application/json",Origin:origin},
    body:JSON.stringify({handle:u.pathname.slice(6),token:u.hash.slice(1),connect})}),config);
}
async function cardData(url:string,connect=false){
  const r=await cardRequest(url,connect);
  expect(r.status).toBe(200);expect(r.headers.get("cache-control")).toContain("no-store");
  return r.json<Record<string,any>>();
}
it("keeps each seller's card name private to their customers and changes labels without changing access",async()=>{
  const settings=route+"/card-settings";
  expect((await call(settings)).status).toBe(403);
  await buy(2);await notify();await grant("77");
  const created=await ok(route+"/customers",user,{name:"Dara",ipLimit:1});
  const url=created.cardUrl,item=route+"/customers/"+created.handle;
  const before=await cardData(url,true);
  expect(before.cardName).toBe("");
  expect(decodeURIComponent(before.profile.link.split("#")[1])).toBe("VPN · Dara");
  expect(await ok(settings)).toEqual({cardName:"",revision:0});
  const update=(cardName:string,revision=0)=>({cardName,revision});
  for(const bad of ["<script>","A\nB","a".repeat(49),"A\u202eB","\ud800A"])
    expect((await call(settings,user,update(bad),"PUT")).status).toBe(400);
  expect((await call(settings,other,{owner:"42",...update("Wrong")},"PUT")).status).toBe(400);
  expect((await call(list+"/42/card-settings",admin,update("Wrong"),"PUT")).status).toBe(403);
  expect(await ok(settings,user,update("  មេឃ  VPN  "),"PUT")).toEqual({cardName:"មេឃ VPN",revision:1});
  expect((await call(settings,user,update("Conflict"),"PUT")).status).toBe(409);
  expect(await ok(settings,other)).toEqual({cardName:"",revision:0});
  await ok(settings,other,update("Blue sky"),"PUT");
  const after=await cardData(url,true);
  expect(after.cardName).toBe("មេឃ VPN");
  expect(after.profile.link.split("#")[0]).toBe(before.profile.link.split("#")[0]);
  expect(decodeURIComponent(after.profile.link.split("#")[1])).toBe("មេឃ VPN · Dara");
  expect(after.profile.image).not.toBe(before.profile.image);
  expect(await ok(item+"/config")).toEqual(after.profile);
  expect((await ok(item+"/card")).cardUrl).toBe(url);
  expect((await ok(settings,user,update("",1),"PUT")).revision).toBe(2);
  expect((await cardData(url,true)).profile).toEqual(before.profile);
  await grant("42",false);
  expect((await call(settings,user,update("Disabled",2),"PUT")).status).toBe(403);
});
it("keeps older customer cards online until the reseller reruns the migration",async()=>{
  await buy(2);await notify();
  const a=await ok(route+"/customers",user,{name:"Dara",ipLimit:1});
  await db.prepare("DROP TABLE reseller_card_settings").run();
  try{
    const result=await cardData(a.cardUrl,true);
    expect(result.cardName).toBe("");
    expect(result.profile.link).not.toMatch(/PN-CAM/i);
    expect((await ok(route+"/card-settings")).unavailable).toBe(true);
  }finally{await migrate(cards)}
});
it("issues a private customer page, scopes it to one seller and replaces only its share key",async()=>{
  await buy(3);await notify();await grant("77");
  const path=route+"/customers",a=await ok(path,user,{name:"Customer A",ipLimit:1});
  const b=await ok(path,user,{name:"Customer B",ipLimit:1});
  const item=path+"/"+a.handle,url=new URL(a.cardUrl),token=url.hash.slice(1);
  const vpn=await ok(item+"/config"),uuid=vpn.link.split("@")[0].slice(8);
  expect(url.origin+url.pathname).toBe(base+"/card/"+a.handle);
  expect(token).toMatch(/^[a-f0-9]{64}$/);expect(a.cardUrl).not.toContain(uuid);
  expect(a.cardUrl).not.toBe(b.cardUrl);expect(JSON.stringify(await ok(route))).not.toContain(token);
  const shell=await handlePortal(new Request(base+url.pathname),config);
  expect(shell.status).toBe(200);expect(shell.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(shell.headers.get("Cache-Control")).toContain("no-store");
  expect(shell.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  const html=await shell.text();for(const value of [token,uuid,"Customer A","PN-CAM"])expect(html).not.toContain(value);
  for(const wrong of [base+url.pathname,a.cardUrl.replace(a.handle,b.handle),a.cardUrl.replace(token,"0".repeat(64))]){
    const r=await cardRequest(wrong,true);expect(r.status).toBe(404);
    expect(await r.text()).not.toMatch(/Customer A|Customer B|vless:|data:image/);
  }
  expect((await cardRequest(a.cardUrl,true,"https://other.example")).status).toBe(403);
  expect((await call(item+"/card",other)).status).toBe(404);
  expect((await call(item+"/card",other,{token})).status).toBe(404);
  expect((await ok(list+"/42/customers/"+a.handle+"/card",admin)).cardUrl).toBe(a.cardUrl);
  const info=await cardData(a.cardUrl);
  expect(info).toMatchObject({name:"Customer A",remainingBytes:null,limitBytes:null,expiresAt:null,status:"active"});
  for(const secret of [token,uuid,"profile","owner","vless:"])expect(JSON.stringify(info)).not.toContain(secret);
  expect((await cardData(a.cardUrl,true)).profile).toEqual(vpn);
  const rotated=await ok(item+"/card",user,{token});
  expect(rotated.cardUrl).not.toBe(a.cardUrl);
  expect((await cardRequest(a.cardUrl,true)).status).toBe(404);
  expect((await call(item+"/card",user,{token})).status).toBe(409);
  expect((await cardData(rotated.cardUrl,true)).profile).toEqual(vpn);
  expect((await cardData(b.cardUrl)).name).toBe("Customer B");
  await grant("42",false);
  expect((await cardRequest(rotated.cardUrl,true)).status).toBe(404);
  await grant();
  await ok(item,user,{revision:1},"DELETE");
  expect((await cardRequest(rotated.cardUrl,true)).status).toBe(404);
  expect(await db.prepare("SELECT token FROM reseller_cards WHERE handle=?").bind(a.handle).first()).toBeNull();
});
it("issues stable links for existing customers and counts live IPs, reservations, expiry and suspension",async()=>{
  await buy(3);await notify();
  const path=route+"/customers",expiry=Math.floor(Date.now()/1000)+86400;
  const a=await ok(path,user,{name:"Sok",ipLimit:3,gb:2,expiresAt:expiry});
  const item=path+"/"+a.handle;
  await db.prepare("DELETE FROM reseller_cards").run();
  const [one,two]=await Promise.all([ok(item+"/card"),ok(item+"/card")]);
  const url=one.cardUrl;expect(url).toBeTruthy();expect(two.cardUrl).toBe(url);
  const uuid=await db.prepare("SELECT uuid FROM reseller_customers WHERE handle=?").bind(a.handle).first<string>("uuid");
  for(const [i,ip] of ["192.0.2.5","192.0.2.5","192.0.2.6","192.0.2.7"].entries()){
    await db.prepare("INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget) VALUES(?,?,1,1,?,unixepoch()+?,1000)")
      .bind(String(i),uuid,ip,i===3?-60:600).run();
  }
  const info=await cardData(url);
  expect(info).toMatchObject({expiresAt:expiry,usedBytes:4000,remainingBytes:1999996000,activeIps:2,availableIps:1,usableIps:3,assignedIps:3});
  expect(JSON.stringify(info)).not.toContain("192.0.2.");
  await db.prepare("UPDATE vpn_leases SET spent=250 WHERE id='2'").run();
  expect(await cardData(url)).toMatchObject({usedBytes:3250,activeIps:1,availableIps:2});
  await ok(item,user,{revision:1,name:"New",blocked:true},"PATCH");
  expect((await ok(item+"/card")).cardUrl).toBe(url);
  const paused=await cardData(url,true);
  expect(paused).toMatchObject({name:"New",status:"paused",availableIps:0,usableIps:0});
  expect(paused.profile).toBeUndefined();
  await db.prepare("UPDATE reseller_customers SET blocked=0,quota_bytes=2000").run();
  const full=await cardData(url,true);expect(full).toMatchObject({status:"exhausted",remainingBytes:0,usableIps:0});
  expect(full.profile).toBeUndefined();
  await db.prepare("UPDATE reseller_customers SET expires_at=unixepoch()-1").run();
  const expired=await cardData(url,true);expect(expired.status).toBe("expired");expect(expired.profile).toBeUndefined();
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

const apply="/reseller-request";
const application=async()=> (await ok(list,admin)).members.find((m:{owner:string})=>m.owner==="42");
it("allows a Telegram member without a plan to apply once, preserving admin-only approval",async()=>{
  await ok(list,admin,{cents:19,revision:0},"PUT");
  expect((await ok("/me")).resellerProgram).toEqual({state:"eligible",cents:19});
  expect((await call(apply,"z".repeat(64),{})).status).toBe(401);
  const responses=await Promise.all([call(apply,user,{owner:"77",enabled:true}),call(apply,user,{})]);
  expect(responses.map(r=>r.status).sort()).toEqual([202,409]);
  expect((await ok("/me")).resellerProgram.state).toBe("pending");
  expect((await ok("/me",other)).resellerProgram.state).toBe("eligible");
  expect((await call(route)).status).toBe(403);
  expect((await ok("/admin/members",admin)).resellerRequests).toBe(1);
  const requestId=(await application()).request_id;
  const body={owner:"42",requestId,decision:"approve"};
  expect((await call(list,user,body,"PATCH")).status).toBe(401);
  expect((await call(list,admin,{...body,owner:"77"},"PATCH")).status).toBe(409);
  await ok(list,admin,body,"PATCH");
  expect((await ok("/me")).reseller).toBe(true);
  expect((await ok(route)).purchased).toBe(0);
  expect((await ok("/admin/members",admin)).resellerRequests).toBe(0);
  expect((await call(apply,user,{})).status).toBe(409);
  await grant("42",false);
  expect((await ok("/me")).resellerProgram.state).toBe("suspended");
  expect((await call(apply,user,{})).status).toBe(409);
  expect((await call(list,admin,body,"PATCH")).status).toBe(409);
  expect((await call(route)).status).toBe(403);
});

it("keeps concurrent IP requests and rejects stale or duplicate decisions after reapplying",async()=>{
  await db.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES('42',?,'1m',unixepoch()+3600)").bind(crypto.randomUUID()).run();
  await ok("/ip-request",user,{});
  await ok(apply,user,{});
  const first={owner:"42",requestId:(await application()).request_id,decision:"decline"};
  await ok(list,admin,first,"PATCH");
  expect((await ok("/me")).resellerProgram.state).toBe("declined");
  await ok(apply,user,{});
  const second={...first,requestId:(await application()).request_id,decision:"approve"};
  expect(second.requestId).not.toBe(first.requestId);
  expect((await call(list,admin,{...first,decision:"approve"},"PATCH")).status).toBe(409);
  const results=await Promise.all([call(list,admin,second,"PATCH"),call(list,admin,{...second,decision:"decline"},"PATCH")]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  expect((await ok("/me")).request).toEqual({kind:"ips",declined:false});
  expect((await ok("/admin/members",admin)).resellerRequests).toBe(0);
});

it("clears an outstanding application when admin directly enrolls the member",async()=>{
  await ok(apply,user,{});
  await grant();
  expect((await application()).request_id).toBeNull();
  expect((await ok("/me")).resellerProgram.state).toBe("active");
});

it("restricts the aggregate network report to the admin",async()=>{
  expect((await call("/admin/traffic",user)).status).toBe(401);
  const report=await ok("/admin/traffic",admin);
  expect(report.available).toBe(true);
  expect(report.budget).toBe(500e9);
  expect(report.routes[0]).toEqual({route:"tcp",label:"Worker TCP",uploaded:0,downloaded:0});
});

it("renews a selection atomically, leaves quota intact and prevents stale cross-seller changes",async()=>{
  await buy(3);await notify();await grant("77");
  const t=Math.floor(Date.now()/1000);
  const create=(name:string,ipLimit:number)=>ok(route+"/customers",user,{name,ipLimit,gb:5,expiresAt:t+1000});
  const a=await create("Active",1),b=await create("Expiring",2);
  await ok(route+"/customers/"+b.handle,user,{revision:1,expiresAt:t-10},"PATCH");
  const c=await create("Other",1);
  const body={days:14,customers:[{handle:a.handle,revision:1},{handle:b.handle,revision:2}]};
  const path=route+"/customers/renew";
  expect((await call(path,other,body)).status).toBe(409);
  expect((await call(path,user,body)).status).toBe(409);
  expect((await call(path,user,{...body,customers:[body.customers[0],body.customers[0]]})).status).toBe(400);
  expect((await ok(route)).customers.find((x:any)=>x.handle===a.handle).revision).toBe(1);
  await ok(route+"/customers/"+c.handle,user,{revision:1},"DELETE");
  expect((await ok(path,user,body)).renewed).toBe(2);
  expect((await call(path,user,body)).status).toBe(409);
  const profile=await ok(route);
  expect(profile.allocated).toBe(3);
  expect(profile.customers.find((x:any)=>x.handle===a.handle)).toMatchObject({expires_at:t+1000+14*86400,quota_bytes:5000000000,revision:2});
  expect(profile.customers.find((x:any)=>x.handle===b.handle).expires_at).toBeGreaterThanOrEqual(t+14*86400);
  expect(profile.history.slice(0,2).map((h:any)=>h.action)).toEqual(["Renewed","Renewed"]);
  expect(profile.history[2]).toMatchObject({action:"Deleted",name:null});
  expect(profile.history[0]).not.toHaveProperty("uuid");
  expect((await ok(route,other)).history).toEqual([]);
});

const seconds=(date:string)=>Date.parse(date+"T09:30:00+07:00")/1000;
it("keeps customer plan anniversaries independent and clamps a short month without drift",()=>{
  for(const day of ["01","05"]){
    const period=monthlyPeriod(seconds("2027-01-"+day));
    expect(period.end).toBe(seconds("2027-02-"+day));
  }
  const jan=monthlyPeriod(seconds("2027-01-31"));
  expect(jan.end).toBe(seconds("2027-02-28"));
  const previous={ends_at:jan.end,anchor_day:jan.day};
  expect(monthlyPeriod(seconds("2027-02-26"),previous)).toEqual({start:jan.end,end:seconds("2027-03-31"),day:31});
  expect(monthlyPeriod(seconds("2027-03-05"),previous).end).toBe(seconds("2027-04-05"));
  expect(monthlyPeriod(seconds("2028-01-31")).end).toBe(seconds("2028-02-29"));
  const midnight=Date.parse("2026-12-31T17:00:00Z")/1000;
  expect(monthlyPeriod(midnight).day).toBe(1);
});
const billing=route+"/billing";
const feb=Date.parse("2027-02-01T00:00:00+07:00")/1000;
const clock=(t:number)=>db.prepare("UPDATE test_time SET t=?").bind(t).run();
const startJanuary=async()=>{await grant();await clock(seconds("2027-01-01"));};
const renew=(quantity:number,paid=0)=>({quantity,paid,due:feb,kind:"renew"});
const wallet=(quantity:number,action="buy",paid=0)=>({action,quantity,revision:0,due:feb,paid,until:feb,requestId:crypto.randomUUID()});
const consent={action:"enable",revision:0};
async function create(body:object){
  tx="txn_"+crypto.randomUUID().replaceAll("-","");
  return ok(route+"/orders",user,{revision:0,...body});
}
async function paid(body:object){
  const order=await create(body);
  expect((await notify()).status).toBe(200);
  return order.id as string;
}
const deposit=(amountCents:number)=>paid({kind:"credit",amountCents});
it("turns the $0.13 deposit into a twelfth IP only on explicit purchase and counts the money once",async()=>{
  await startJanuary();
  await ok(list,admin,{cents:13,revision:0},"PUT");
  await paid({quantity:10,revision:1});
  expect(generated.amount).toBe(1.30);
  await paid({kind:"credit",amountCents:13,revision:1});
  expect(generated.amount).toBe(0.13);
  expect((await notify()).status).toBe(200);
  expect(await ok(route)).toMatchObject({purchased:11,billing:{credit_cents:13}});
  const b={...wallet(1),revision:1};
  const results=await Promise.all([call(billing,user,b),call(billing,user,b)]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  expect(await ok(route)).toMatchObject({purchased:12,billing:{credit_cents:0,invoices:[{quantity:11,due_at:feb,paid:0}]}});
  expect(await db.prepare("SELECT sum(cents) AS n FROM business_sales").first("n")).toBe(143);
  expect(await db.prepare("SELECT count(*) AS n FROM business_sales WHERE item='credit' AND slots=0").first("n")).toBe(1);
});
it("bills additions once together on the first, never auto-debits a partial balance and retries in grace",async()=>{
  await startJanuary();
  await paid({quantity:10});
  await clock(seconds("2027-01-20"));
  await paid({quantity:15});expect(generated.amount).toBe(2.25);
  await deposit(374);
  await ok(billing,user,consent);
  await clock(feb-1);await autoRenew(db);
  expect(await ok(route)).toMatchObject({purchased:27,billing:{credit_cents:374,invoices:[{due_at:feb,quantity:25,paid:0}]}});
  await clock(feb);await autoRenew(db);
  expect(await ok(route)).toMatchObject({purchased:27,billing:{credit_cents:374,confirmed:0}});
  await clock(feb+86400);await deposit(1);
  await Promise.all([autoRenew(db),autoRenew(db)]);
  expect(await ok(route)).toMatchObject({purchased:27,billing:{credit_cents:0,confirmed:27,
    charges:[{quantity:25,method:"auto"}],invoices:[{quantity:25,paid:25},{quantity:25,paid:0,due_at:feb+28*86400}]}});
  await clock(feb+172800);
  expect((await ok(route)).purchased).toBe(27);
  expect(await db.prepare("SELECT sum(cents) AS n FROM business_sales").first("n")).toBe(750);
});
it("holds the exact two-day grace and restores only paid capacity without changing UUIDs or suspensions",async()=>{
  await startJanuary();await paid({quantity:10});
  await ok(route+"/customers",user,{name:"First",ipLimit:3,gb:5});
  const secondCard=await ok(route+"/customers",user,{name:"Second",ipLimit:8});
  const users=await db.prepare("SELECT uuid FROM reseller_customers ORDER BY rowid").all<{uuid:string}>();
  const ledger=new Ledger(db,users.results[0].uuid,"192.0.2.1","a");
  const second=new Ledger(db,users.results[1].uuid,"192.0.2.2","b");
  const lease=await ledger.issue();await ledger.release(lease,{uploadedBytes:2,downloadedBytes:3});
  await clock(feb+86400);
  await paid(renew(3));
  expect(generated.amount).toBe(.45);
  expect((await notify()).status).toBe(200);
  await clock(feb+172799);
  expect(await ok(route)).toMatchObject({purchased:11,billing:{confirmed:3}});
  const access=await db.prepare("SELECT c.name,v.expires_at FROM vpn_access v JOIN reseller_customers c USING(uuid) ORDER BY c.rowid")
    .all<{expires_at:number}>();
  expect(access.results[0].expires_at).toBeGreaterThan(feb+172800);
  expect(access.results[1].expires_at).toBe(feb+172800);
  await clock(feb+172800);
  const locked=await ok(route);
  expect(locked).toMatchObject({purchased:3,allocated:11});
  const unfunded=await cardData(secondCard.cardUrl,true);
  expect(unfunded).toMatchObject({status:"unfunded",usableIps:0,assignedIps:8});
  expect(unfunded.profile).toBeUndefined();
  await expect(second.issue()).rejects.toThrow("blocked");
  expect((await call(route+"/customers",user,{name:"No",ipLimit:1})).status).toBe(409);
  const first=locked.customers.find((c:any)=>c.name==="First");
  expect(first).toMatchObject({used:5,ip_limit:3});
  await ok(route+"/customers/"+first.handle,user,{revision:1,blocked:true},"PATCH");
  await paid(renew(1,3));
  expect((await ok(route)).purchased).toBe(4);
  expect(await cardData(secondCard.cardUrl)).toMatchObject({status:"active",fundedIps:1,usableIps:1,assignedIps:8});
  await expect(ledger.issue()).rejects.toThrow("blocked");
  expect((await second.issue()).byteBudget).toBeGreaterThan(0);
  await expect(new Ledger(db,users.results[1].uuid,"192.0.2.3","c").issue()).rejects.toThrow("ip_mismatch");
  await paid(renew(6,4));expect((await ok(route)).purchased).toBe(11);
  expect(await db.prepare("SELECT sum(slots) AS n FROM business_sales WHERE item='renewal'").first("n")).toBe(10);
  await clock(feb+28*86400);
  expect(await ok(route)).toMatchObject({purchased:11,billing:{confirmed:0,invoices:[{quantity:10,paid:0}]}});
  await clock(feb+30*86400);expect((await ok(route)).purchased).toBe(0);
  await expect(ledger.issue()).rejects.toThrow("blocked");
});
it("keeps wallet purchases distinct from renewals in grace and protects a deliberate partial payment",async()=>{
  await startJanuary();await paid({quantity:10});await deposit(300);
  await ok(billing,user,consent);
  expect((await call(billing,user,wallet(2,"renew"))).status).toBe(409);
  await clock(feb-259200);
  await ok(billing,user,wallet(2,"renew"));
  expect((await ok(route)).purchased).toBe(11);
  await clock(feb);await autoRenew(db);
  expect(await ok(route)).toMatchObject({purchased:11,billing:{credit_cents:270,confirmed:2}});
  await paid({quantity:1});
  expect((await ok(route)).purchased).toBe(12);
  await clock(feb+172800);
  expect(await ok(route)).toMatchObject({purchased:3,billing:{credit_cents:270}});
});
it("checks consent, price ceilings, suspension, access isolation and duplicate wallet requests",async()=>{
  await startJanuary();await grant("77");await paid({quantity:10});await deposit(300);
  expect((await call(list+"/42/billing",admin,consent)).status).toBe(404);
  await clock(feb);await autoRenew(db);
  expect((await ok(route)).billing.credit_cents).toBe(300);
  await ok(billing,user,consent);
  await grant("42",false);await autoRenew(db);await grant();
  await ok(list,admin,{cents:20,revision:0},"PUT");await autoRenew(db);
  expect((await ok(route)).billing.credit_cents).toBe(300);
  await ok(billing,user,{action:"disable"});
  expect((await call(billing,user,consent)).status).toBe(409);
  const spend={...wallet(5,"renew"),revision:1};
  expect((await call(billing,other,spend)).status).toBe(409);
  const res=await Promise.all([call(billing,user,spend),call(billing,user,{...spend,requestId:crypto.randomUUID()})]);
  expect(res.map(r=>r.status).sort()).toEqual([200,409]);
  expect(await ok(route)).toMatchObject({purchased:11,billing:{credit_cents:200,confirmed:5}});
});
it("keeps legacy capacity and credits a delayed QR if auto-renew already paid its invoice",async()=>{
  await startJanuary();
  await db.prepare(`INSERT INTO reseller_orders(id,owner,quantity,unit_cents,created_at,expires_at,transaction_id,paid_at)
    VALUES('legacy','42',10,15,1,2,'txn_old',3)`).run();
  await paid({quantity:10});await deposit(150);await ok(billing,user,consent);
  await clock(feb);const order=await create(renew(7));await autoRenew(db);
  expect(await ok(route)).toMatchObject({purchased:22,billing:{lifetime:11,credit_cents:150}});
  await db.prepare("UPDATE reseller_orders SET expires_at=unixepoch()-1 WHERE id=?").bind(order.id).run();
  await autoRenew(db);expect((await notify()).status).toBe(200);
  expect((await ok(route+"/orders/"+order.id+"/check",user,{})).kind).toBe("credit");
  expect(await ok(route)).toMatchObject({purchased:22,billing:{credit_cents:105}});
});
it("moves a pre-upgrade paid term forward without taking away paid days",async()=>{
  await grant();await clock(seconds("2026-12-27"));
  const id=await paid({quantity:10});
  await db.prepare("UPDATE reseller_periods SET ends_at=? WHERE id=?").bind(seconds("2027-01-27"),id).run();
  expect(await ok(route)).toMatchObject({purchased:11,billing:{invoices:[{due_at:feb,quantity:10}]}});
  await clock(seconds("2027-01-01"));await autoRenew(db);
  expect((await ok(route)).purchased).toBe(11);
  await clock(seconds("2027-01-30"));
  expect(await ok(route)).toMatchObject({purchased:11,billing:{invoices:[{due_at:feb,quantity:10}]}});
});
it("sends one three-day alert for a combined bill, followed by grace and lock notices only to that seller",async()=>{
  await startJanuary();await paid({quantity:10});await paid({quantity:1});
  await ok(ratePath,admin,{cents:13,revision:0,defaultRevision:0},"PUT");
  const t=feb-259200;
  await db.prepare("INSERT INTO telegram_links VALUES('42','123',?),('77','456',?)").bind(t-5,t-5).run();
  const messages:string[]=[];
  const tick=async(at:number)=>{await clock(at);await telegram(db,{PORTAL_ORIGIN:base,TELEGRAM_BOT_USERNAME:"fixture_bot",
    TELEGRAM_BOT_TOKEN:"100:"+"x".repeat(32),TELEGRAM_WEBHOOK_SECRET:"z".repeat(32)},at,
    async(_,init)=>{messages.push(String(init?.body));return Response.json({ok:true});});};
  await tick(t-1);expect(messages).toHaveLength(0);
  await tick(t);await tick(t+300);expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("11 IPs");expect(messages[0]).toContain("$1.43");expect(messages[0]).toContain('"chat_id":"123"');
  await tick(feb);expect(messages).toHaveLength(2);
  await tick(feb+172800);expect(messages[2]).toContain("locked");
});

const ratePath=list+"/42/price";
it("restricts individual rates to admin, rejects stale edits and restores the current default",async()=>{
  await grant();await grant("77");
  const b={cents:13,revision:0,defaultRevision:0};
  expect((await call(ratePath,user,b,"PUT")).status).toBe(401);
  expect((await call(route+"/price",user,b,"PUT")).status).toBe(404);
  expect((await call(list,admin,{...b,owner:"42"},"PUT")).status).toBe(400);
  for(const cents of [0,-1,0.13,100001,"13",undefined]){
    expect((await call(ratePath,admin,{...b,cents},"PUT")).status).toBe(400);
  }
  const p=await ok(ratePath,admin,b,"PUT");
  expect(p).toMatchObject({cents:13,custom:1});
  expect((await call(ratePath,admin,b,"PUT")).status).toBe(409);
  expect((await ok("/me")).resellerProgram.cents).toBe(13);
  expect(await application()).toMatchObject({cents:13,custom:1,price_revision:p.revision});
  expect((await ok(list+"/42",admin)).price).toEqual(p);
  await ok(list,admin,{cents:18,revision:0},"PUT");
  expect((await ok(route,other)).price).toMatchObject({cents:18,revision:1,custom:0});
  expect((await ok(route)).price).toEqual(p);
  const reset={cents:null,revision:p.revision,defaultRevision:0};
  expect((await call(ratePath,admin,reset,"PUT")).status).toBe(409);
  const restored=await ok(ratePath,admin,{...reset,defaultRevision:1},"PUT");
  expect(restored).toMatchObject({cents:18,custom:0});
  await ok(list,admin,{cents:16,revision:1},"PUT");
  expect((await ok(route)).price.cents).toBe(16);
  expect((await call(route+"/orders",user,{quantity:1,revision:restored.revision},"POST")).status).toBe(409);
});
it("prices new QR orders, wallet purchases and split renewals for one seller, retaining pending quotes",async()=>{
  await startJanuary();
  const a=await ok(ratePath,admin,{cents:13,revision:0,defaultRevision:0},"PUT");
  expect((await call(route+"/orders",user,{quantity:10,revision:0})).status).toBe(409);
  await create({quantity:10,revision:a.revision,unit_cents:1});
  expect(generated.amount).toBe(1.30);
  const b=await ok(ratePath,admin,{cents:12,revision:a.revision,defaultRevision:0},"PUT");
  expect((await notify()).status).toBe(200);
  await paid({kind:"credit",amountCents:125,revision:b.revision});
  expect(generated.amount).toBe(1.25);
  expect((await call(billing,user,{...wallet(1),revision:a.revision})).status).toBe(409);
  await ok(billing,user,{...wallet(1),revision:b.revision});
  expect(await ok(route)).toMatchObject({purchased:12,billing:{credit_cents:113}});
  await clock(feb);await paid({...renew(6),revision:b.revision});
  expect(generated.amount).toBe(.72);
  await ok(billing,user,{...wallet(5,"renew",6),revision:b.revision});
  expect(await ok(route)).toMatchObject({purchased:12,billing:{credit_cents:53,confirmed:12}});
  expect(await db.prepare("SELECT sum(cents) AS n FROM business_sales").first("n")).toBe(327);
});
it("charges each seller's approved rate, pausing only the seller whose rate increased",async()=>{
  await startJanuary();await grant("77");
  await paid({quantity:10});await deposit(150);await ok(billing,user,consent);
  const p=await ok(ratePath,admin,{cents:13,revision:0,defaultRevision:0},"PUT");
  await ok(billing,user,{...consent,revision:p.revision});
  const changed=await ok(ratePath,admin,{cents:14,revision:p.revision,defaultRevision:0},"PUT");
  for(const [id,kind,q] of [["x","new",10],["y","credit",10]] as const){
    tx="txn_"+id;
    await ok(route+"/orders",other,{quantity:q,kind,revision:0});
    expect((await notify()).status).toBe(200);
  }
  await ok(billing,other,consent);
  await clock(feb);await autoRenew(db);
  expect(await ok(route)).toMatchObject({billing:{credit_cents:150,confirmed:0}});
  expect(await ok(route,other)).toMatchObject({billing:{credit_cents:0,confirmed:11}});
  await ok(billing,user,{...consent,revision:changed.revision});await autoRenew(db);
  expect(await ok(route)).toMatchObject({billing:{credit_cents:10,confirmed:11,charges:[{unit_cents:14}]}});
});

const day=86400;
async function reminders(at:number,ok=true){
  await clock(at);
  const messages:{text:string;chat_id:string}[]=[];
  await telegram(db,{PORTAL_ORIGIN:base,TELEGRAM_BOT_USERNAME:"fixture_bot",
    TELEGRAM_BOT_TOKEN:"100:"+"x".repeat(32),TELEGRAM_WEBHOOK_SECRET:"z".repeat(32)},at,
    async(_,init)=>{messages.push(JSON.parse(String(init?.body)));return Response.json({ok});});
  return messages.filter(m=>m.text.includes("Wallet low"));
}
const linkSeller=()=>db.prepare("INSERT INTO telegram_links VALUES('42','123',?),('77','456',?)").bind(feb-9*day,feb-9*day).run();
it("warns only the linked seller at seven days and one day using their rate, excluding bonus IPs",async()=>{
  await startJanuary();await grant("77");
  const {revision}=await ok(ratePath,admin,{cents:13,revision:0,defaultRevision:0},"PUT");
  await paid({quantity:10,revision});
  await paid({kind:"credit",amountCents:129,revision});
  await linkSeller();
  expect((await ok("/me")).resellerProgram.walletGap).toEqual({amount_cents:130,credit_cents:129,due_at:feb});
  const directory=await ok(list,admin);
  expect(directory.members.find((m:{owner:string})=>m.owner==="42")).toMatchObject({shortfall_cents:1});
  expect(directory.members.find((m:{owner:string})=>m.owner==="77").shortfall_cents).toBeNull();
  expect((await call(list,user)).status).toBe(401);
  expect((await ok("/me",other)).resellerProgram.walletGap).toBeUndefined();
  expect(await reminders(feb-7*day-1)).toEqual([]);
  const messages=await reminders(feb-7*day);
  expect(messages).toHaveLength(1);
  expect(messages[0].chat_id).toBe("123");
  expect(messages[0].text).toContain("10 IPs · $1.30 remaining. Wallet $1.29. Short by $0.01.");
  expect(messages[0].text).toContain("Renew manually.");
  expect(messages[0].text).toContain(base+"/reseller#wallet");
  expect(await reminders(feb-7*day+300)).toEqual([]);
  expect(await reminders(feb-5*day)).toEqual([]);
  expect(await reminders(feb-day)).toHaveLength(1);
  expect(await reminders(feb-day+300)).toEqual([]);
  expect((await ok(route)).billing.credit_cents).toBe(129);
});
it("skips unlinked, suspended, pending and funded wallets, and clears the portal warning after a top-up",async()=>{
  await startJanuary();await paid({quantity:10});await deposit(149);await ok(billing,user,consent);
  const at=feb-7*day;
  expect(await reminders(at)).toEqual([]);
  await linkSeller();await grant("42",false);
  expect(await reminders(at+300)).toEqual([]);
  await grant();
  const message=await reminders(at+600);
  expect(message[0].text).toContain("Top up for full auto-renewal.");
  await clock(feb-day);await create({kind:"credit",amountCents:1});
  expect((await application()).shortfall_cents).toBeNull();
  expect(await reminders(feb-day)).toEqual([]);
  expect((await ok("/me")).resellerProgram.walletGap).toBeUndefined();
  expect((await notify()).status).toBe(200);
  expect((await ok(route)).billing.credit_cents).toBe(150);
  expect(await reminders(feb-day+300)).toEqual([]);
  expect((await application()).shortfall_cents).toBeNull();
  expect((await ok("/me")).resellerProgram.walletGap).toBeUndefined();
  await clock(feb);await autoRenew(db);
  expect(await ok(route)).toMatchObject({purchased:11,billing:{credit_cents:0}});
});
it("counts only the unpaid part, then stops the reminder if the bill is settled",async()=>{
  await startJanuary();await paid({quantity:10});await deposit(25);await ok(billing,user,consent);
  await linkSeller();await clock(feb-2*day);
  await paid(renew(4));
  expect((await ok("/me")).resellerProgram.walletGap).toEqual({amount_cents:90,credit_cents:25,due_at:feb});
  expect((await application()).shortfall_cents).toBe(65);
  const first=await reminders(feb-day,false);
  expect(first[0].text).toContain("6 IPs · $0.90 remaining. Wallet $0.25. Short by $0.65.");
  expect(first[0].text).toContain("Renew manually.");
  await paid(renew(6,4));
  expect(await reminders(feb-day+900)).toEqual([]);
  expect((await ok("/me")).resellerProgram.walletGap).toBeUndefined();
});

it("shows January and February separately for 10 migrated IPs plus a new wallet IP",async()=>{
  await grant();await clock(seconds("2026-12-28"));
  await ok(list,admin,{cents:13,revision:0},"PUT");
  const id=await paid({quantity:10,revision:1});
  await db.prepare("UPDATE reseller_periods SET ends_at=?,anchor_day=27 WHERE id=?").bind(seconds("2027-01-27"),id).run();
  await paid({kind:"credit",amountCents:13,revision:1});
  const jan=Date.parse("2027-01-01T00:00:00+07:00")/1000;
  await ok(billing,user,{...wallet(1),revision:1,until:jan});
  for(const account of [await ok(route),await ok(list+"/42",admin)]){
    expect(account).toMatchObject({purchased:12,billing:{credit_cents:0,
      coverage:[{ends_at:jan,quantity:1,slots:1},{ends_at:feb,quantity:10,slots:11}],
      invoices:[{due_at:jan,quantity:1,paid:0},{due_at:feb,quantity:10,paid:0}]}});
  }
  await clock(jan+172800);
  expect(await ok(route)).toMatchObject({purchased:11,billing:{coverage:[{ends_at:feb,quantity:10,slots:11}]}});
});

const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
it.each([
  {name:"text",fields:{qr_string:"000201010212293700001234567890"},image:expect.stringMatching(/^data:image\/gif;base64,/)},
  {name:"raw PNG",fields:{qr:png},image:"data:image/png;base64,"+png},
  {name:"PNG data URI",fields:{qr_image:"data:image/png;base64,"+png},image:"data:image/png;base64,"+png},
  {name:"untrusted URL",fields:{qr:"https://invalid.example/payment"},image:undefined},
  {name:"markup",fields:{qr_image:"data:image/svg+xml;base64,PHN2Zy8+"},image:undefined},
])("only returns safe QR data and grants no access before verification ($name)",async({fields,image})=>{
  await grant();
  const original=fetch;
  vi.stubGlobal("fetch",async(input:RequestInfo|URL,init?:RequestInit)=>{
    const res=await original(input,init);
    if(!String(input).endsWith("/qr/generate"))return res;
    return Response.json({success:true,data:{...await res.json<object>(),...fields,secret:"ignored"}});
  });
  const r=await create({quantity:10});
  expect(r.amountCents).toBe(150);
  expect(r.qrImage).toEqual(image);
  expect(r.payment_url).toMatch(/^https:\/\/khpay\.site\/pay\/txn_/);
  expect(JSON.stringify(r)).not.toMatch(/ignored|qr_string/);
  expect((await ok(route)).purchased).toBe(0);
  expect((await notify()).status).toBe(200);
  expect((await ok(route)).purchased).toBe(11);
});
it("identifies an upstream challenge without exposing KHPAY bodies or credentials",async()=>{
  await grant();
  const log=vi.spyOn(console,"warn").mockImplementation(()=>{});
  try{
    vi.stubGlobal("fetch",async()=>new Response("sensitive",{status:403,headers:{"cf-mitigated":"challenge"}}));
    const r=await call(route+"/orders",user,{quantity:1,revision:0});
    expect(r.status).toBe(503);expect(await r.text()).toMatch(/challenged/);
    expect(log).toHaveBeenCalledWith("[KHPAY] API failure",expect.objectContaining({stage:"qr/generate",status:403,dryRun:false}));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/sensitive|fixture|txn_/);
    expect((await ok(route)).purchased).toBe(0);
  }finally{log.mockRestore()}
});

it("warms only for the owner before resuming and never creates another QR",async()=>{
  const {id}=await buy();
  await grant("77");
  const prepare=vi.fn(async()=>{});
  const send=vi.fn(async()=>{throw Error("unexpected provider request")});
  const resume=(token=user)=>handlePortal(new Request(base+"/api/portal/reseller/orders/"+id+"/resume",{
    method:"POST",body:"{}",headers:{Origin:base,"Content-Type":"application/json",Cookie:"__Host-pn_session="+token}
  }),{...config,paymentRoute:{prepare,send}});
  expect((await resume(other)).status).toBe(404);expect(prepare).not.toHaveBeenCalled();
  expect(await (await resume()).json()).toEqual({payment_url:"https://khpay.site/pay/"+tx,transaction_id:tx});
  prepare.mockImplementationOnce(async()=>{await notify()});
  expect((await resume()).status).toBe(409);
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
});
it("pauses reseller top-ups and IP sales before reserving any order on a failed startup",async()=>{
  await grant();
  const prepare=vi.fn(async()=>{throw Error("not ready")});
  const send=vi.fn(async()=>{throw Error("unexpected dispatch")});
  for(const order of [{kind:"credit",amountCents:100},{quantity:10}]){
    const r=await handlePortal(new Request(base+"/api/portal/reseller/orders",{
      method:"POST",body:JSON.stringify({...order,revision:0}),headers:{Origin:base,"Content-Type":"application/json",Cookie:"__Host-pn_session="+user}
    }),{...config,paymentRoute:{prepare,send}});
    expect(r.status).toBe(503);
  }
  expect(prepare).toHaveBeenCalledTimes(2);expect(send).not.toHaveBeenCalled();
  expect(await db.prepare("SELECT id FROM reseller_orders").first()).toBeNull();
});

it("backs off failing reseller sweeps while a signed webhook can settle immediately and just once",async()=>{
  const {id}=await buy(10);
  await db.prepare("UPDATE reseller_orders SET created_at=unixepoch()-20000,expires_at=unixepoch()-19820 WHERE id=?").bind(id).run();
  const original=fetch;
  const failed=vi.fn(async()=>new Response(null,{status:503}));
  vi.stubGlobal("fetch",failed);
  await reconcilePortal(config);
  await reconcilePortal(config);
  expect(failed).toHaveBeenCalledTimes(1);
  expect(await db.prepare("SELECT checked_at FROM reseller_orders WHERE id=?").bind(id).first("checked_at")).toBeGreaterThan(0);
  await db.prepare("UPDATE reseller_orders SET checked_at=unixepoch()-1820 WHERE id=?").bind(id).run();
  await reconcilePortal(config);
  expect(failed).toHaveBeenCalledTimes(1);
  await db.prepare("UPDATE reseller_orders SET checked_at=unixepoch()-3601 WHERE id=?").bind(id).run();
  await reconcilePortal(config);
  expect(failed).toHaveBeenCalledTimes(2);
  expect((await ok(route)).purchased).toBe(0);
  vi.stubGlobal("fetch",original);
  expect((await notify()).ok).toBe(true);
  expect((await notify()).ok).toBe(true);
  expect((await ok(route)).purchased).toBe(11);
});

it("scopes VPN presence to non-deleted customers and counts only current, unspent IPs",async()=>{
  const path=route+"/presence";
  expect((await call(path)).status).toBe(403);
  await buy(3);await notify();await grant("77");
  const {handle}=await ok(route+"/customers",user,{name:"Private",ipLimit:2});
  const uuid=(await db.prepare("SELECT uuid FROM reseller_customers WHERE handle=?").bind(handle).first<string>("uuid"))!;
  const ledger=new Ledger(db,uuid,"192.0.2.1","1");
  const one=await ledger.issue(),two=await ledger.issue();
  const second=new Ledger(db,uuid,"192.0.2.2","2");
  const three=await second.issue();
  const response=await call(path);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({customers:[{handle,live:2}]});
  expect(await ok(path+"?owner=42",other)).toEqual({customers:[]});
  expect((await call(list+"/42/presence",other)).status).toBe(401);
  expect(await ok(list+"/42/presence",admin)).toEqual({customers:[{handle,live:2}]});
  await second.release(three,{uploadedBytes:1,downloadedBytes:0});
  await ledger.release(one,{uploadedBytes:0,downloadedBytes:0});
  expect(await ok(path)).toEqual({customers:[{handle,live:1}]});
  await db.prepare("UPDATE vpn_leases SET deadline=unixepoch() WHERE id=?").bind(two.id).run();
  expect(await ok(path)).toEqual({customers:[{handle,live:0}]});
  await ok(route+"/customers/"+handle,user,{revision:1},"DELETE");
  expect(await ok(path)).toEqual({customers:[]});
  await grant("42",false);
  expect((await call(path)).status).toBe(403);
});

it("keeps performance admin-only, separates renewals and never returns UUIDs or IPs",async()=>{
  expect((await call("/admin/performance",user)).status).toBe(401);
  const id=crypto.randomUUID();
  await db.prepare("INSERT INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?, 'Test account',1,10,2,0,0)").bind(id).run();
  const before=await ok("/admin/performance",admin);
  expect(before.history).toBeNull();
  const end=Math.floor(Date.now()/3600000)*3600;
  await db.prepare("INSERT INTO pn_performance_report VALUES(1,?,?)").bind(end,JSON.stringify({end,vpnCpuMs:24000})).run();
  await db.prepare("DELETE FROM vpn_traffic_hourly").run();
  await db.batch(Array.from({length:24},(_,i)=>db.prepare("INSERT INTO vpn_traffic_hourly VALUES(?,'tcp',500000000,500000000)").bind(end-3600*(i+1))));
  for(const [i,remaining] of [-500,-51,-41,10].entries()){
    await db.prepare("INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget,spent,successor) VALUES(?,?,1,1,'8.8.4.4',unixepoch()+?,1024,?,?)")
      .bind("perf"+i,id,remaining,i===3?null:100,i===1?"perf2":null).run();
  }
  const r=await call("/admin/performance",admin);
  expect(r.headers.get("cache-control")).toBe("no-store");
  const body=await r.json<Record<string,any>>();
  expect(body).toMatchObject({active:1,closes:1,renewals:1,statements:5,bytes:24000000000,cpuPerGB:1000});
  expect(body.top.bytes[0]).toMatchObject({bytes:200,closes:1,active:1,name:"Test account"});
  expect(JSON.stringify(body)).not.toContain(id);
  expect(JSON.stringify(body)).not.toContain("8.8.4.4");
});
