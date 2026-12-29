import {env} from "cloudflare:workers";
import {beforeEach,beforeAll,it,expect} from "vite-plus/test";
import {handlePortal} from "../src/portal/http";
import {notify} from "../src/portal/notifications";
import {sha256} from "../src/portal/crypto";
import schema from "../schema.sql?raw";
import upgrade from "../upgrade-business.sql?raw";

const db=env.PORTAL_DB,origin="https://worker.kh-host.site",user="a".repeat(64),admin="b".repeat(64);
const config={PORTAL_ORIGIN:origin,PORTAL_DB:db,TELEGRAM_BOT_USERNAME:"fixture_bot",
  TELEGRAM_BOT_TOKEN:"100:"+"x".repeat(32),TELEGRAM_WEBHOOK_SECRET:"z".repeat(32)};
const now=Math.floor(Date.now()/1000);
const run=(sql:string,...args:unknown[])=>db.prepare(sql).bind(...args).run();
const call=(path:string,token=user,body?:object,method=body?"POST":"GET",base=origin)=>
  handlePortal(new Request(origin+"/api/portal/"+path,{method,headers:{Origin:base,"Content-Type":"application/json",
    Cookie:(token===admin?"__Host-pn_admin=":"__Host-pn_session=")+token},body:body?JSON.stringify(body):undefined}),config);
const hook=(text:string,secret=config.TELEGRAM_WEBHOOK_SECRET,type="private")=>handlePortal(new Request(origin+"/api/portal/telegram/webhook",{
  method:"POST",headers:{"Content-Type":"application/json","X-Telegram-Bot-Api-Secret-Token":secret},
  body:JSON.stringify({message:{date:now,from:{id:123},chat:{id:123,type},text}})}),config);
const get=(path:string,token=admin)=>call(path,token).then(r=>r.json<Record<string,any>>());
const sent:string[]=[];
const send:typeof fetch=async(_,init)=>{sent.push(String(init?.body));return Response.json({ok:true});};
beforeAll(async()=>{
  for(const sql of [schema,upgrade,upgrade]){
    const statements=sql.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|$)/).filter(Boolean);
    await db.batch(statements.map(q=>db.prepare(q)));
  }
});
beforeEach(async()=>{
  sent.length=0;
  for(const table of ["telegram_delivery","telegram_links","telegram_pairing","business_costs","business_reseller_daily",
    "vpn_traffic_alerts","vpn_leases","vpn_meter","reseller_customers","reseller_orders","portal_resellers","portal_checkouts",
    "portal_managed","portal_members","portal_sessions","portal_login_limits"])await db.prepare("DELETE FROM "+table).run();
  await run("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES('42','Sample',?),('43','Other',?)",now-200000,now-200000);
  for(const token of [user,admin])await run("INSERT INTO portal_sessions VALUES(?,?,?,unixepoch()+600)",
    await sha256(token),token===admin?"admin":"user",token===admin?"administrator":"42");
});
it("isolates admin finances, counts only confirmed sales at the Cambodian month boundary, and preserves zero and negative margins",async()=>{
  const path="admin/business",month="2026-12";
  expect((await call(path,user)).status).toBe(401);
  expect((await call(path,user,{month,cents:0},"PUT")).status).toBe(401);
  expect((await call(path,admin,{month,cents:12},"PUT","https://bad.invalid")).status).toBe(403);
  expect((await call(path+"?month=2026-13",admin)).status).toBe(400);
  const start=Date.parse("2026-11-30T17:00:00Z")/1000;
  await run(`INSERT INTO portal_checkouts(id,callback_hash,telegram_sub,candidate_uuid,plan_id,amount_cents,environment,state,created_at,paid_at)
    VALUES ('a','x','42','v1','1m',149,'live','paid',1,?),
           ('b','x','42','v2','1m',149,'live','paid',1,?),
           ('c','x','42','v3','1m',149,'sandbox','paid_sandbox',1,?),
           ('d','x','42','v4','1m',149,'live','pending',1,NULL)`,start,start-1,start);
  await run("INSERT INTO portal_resellers VALUES('42',1,1)");
  await run(`INSERT INTO reseller_orders(id,owner,quantity,unit_cents,created_at,expires_at,transaction_id,paid_at)
    VALUES('r','42',10,15,1,10,'tx',?),('s','42',10,15,1,10,NULL,NULL)`,start+10);
  const url=path+"?month="+month;
  expect(await get(url)).toMatchObject({plans:149,slots:150,sales:2,revenue:299,profit:null,
    daily:[{day:"2026-12-01",sales:2}],sellers:[{purchased:11,cents:150}]});
  for(const cents of [-1,3.1,"0",null])expect((await call(path,admin,{month,cents},"PUT")).status).toBe(400);
  for(const cents of [400,0]){
    expect((await call(path,admin,{month,cents},"PUT")).ok).toBe(true);
    expect((await get(url)).profit).toBe(299-cents);
  }
});
it("settles actual reseller bytes once, excludes open reservations, and isolates each owner",async()=>{
  await run("INSERT INTO portal_resellers VALUES('42',1,1),('43',1,1)");
  await run(`INSERT INTO reseller_customers(uuid,handle,owner,name,created_at,ip_limit,quota_bytes)
    VALUES('s','h','42','One',1,1,0),('t','i','43','Two',1,1,0)`);
  await run(`INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget)
    VALUES('1','s',1,1,'',1,999),('2','s',1,1,'',1,999),('3','t',1,1,'',1,999),('4','unrelated',1,1,'',1,999)`);
  for(let i=0;i<2;i++)await run("INSERT INTO vpn_settlement VALUES('1','s','udp',100,150)");
  await run("UPDATE vpn_leases SET spent=350 WHERE id IN ('3','4')");
  const seller=await get("reseller",user);
  expect(seller.usage).toMatchObject({bytes:250,days:[{bytes:250}]});
  expect(seller.usage.days[0].day).toBe(seller.usage.today);
  expect(seller).not.toHaveProperty("sellers");
  await run("UPDATE reseller_customers SET deleted_at=unixepoch() WHERE uuid='s'");
  const report=await get("admin/business");
  expect(report.sellers).toMatchObject([{owner:"43",bytes:350},{owner:"42",bytes:250}]);
});
it("requires a private authenticated Telegram webhook and consumes pairing codes once",async()=>{
  expect((await hook("/start","wrong")).status).toBe(403);
  expect(await (await hook("/start",undefined,"group")).json()).toEqual({ok:true});
  const reply=await (await hook("/start alerts")).json<{text:string}>();
  const code=reply.text.match(/[0-9a-f]{16}/)?.[0];
  const body={action:"enable",code};
  expect((await call("alerts",user,body)).ok).toBe(true);
  expect((await call("admin/alerts",admin,body)).status).toBe(409);
  expect(await get("alerts",user)).toEqual({available:true,enabled:true,bot:"fixture_bot"});
  expect((await get("admin/alerts")).enabled).toBe(false);
  await hook("/stop");
  expect((await get("alerts",user)).enabled).toBe(false);
  await hook("/start");
  await run("UPDATE telegram_pairing SET expires=0,code_hash=?",await sha256("d".repeat(16)));
  expect((await call("alerts",user,{action:"enable",code:"d".repeat(16)})).status).toBe(409);
});
it("deduplicates renewal windows, suppresses stale reminders and never sends private VPN credentials",async()=>{
  await run("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES('42','private-id','1m',?)",now+259200);
  await notify(db,config,now,send);
  expect(sent).toHaveLength(0);
  await run("INSERT INTO telegram_links VALUES('42','123',?)",now-1);
  await Promise.all([notify(db,config,now,send),notify(db,config,now,send)]);
  await notify(db,config,now+300,send);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("expires on");
  expect(sent[0]).toContain("3 days or less left");
  expect(sent[0]).toContain(origin+"/portal");
  expect(sent[0]).not.toContain("private-id");
  await notify(db,config,now+172800,send);
  expect(sent).toHaveLength(2);
  await run("UPDATE portal_managed SET expires_at=expires_at+2592000");
  await notify(db,config,now+259200,send);
  expect(sent).toHaveLength(2);
  await notify(db,config,now+2592000,send);
  expect(sent[2]).toContain("3 days or less left");
  await notify(db,config,now+259200+2592000,send);
  expect(sent[3]).toContain("expired on");
  await run("UPDATE portal_managed SET blocked=1,expires_at=?",now+100);
  await notify(db,config,now+90,send);
  expect(sent).toHaveLength(4);
});
it("retries transient failures, removes blocked chats and keeps admin alerts private",async()=>{
  await run("INSERT INTO telegram_links VALUES('admin','321',?),('42','123',?)",now-100,now-100);
  await run("INSERT INTO vpn_traffic_alerts VALUES(1,'spike',?)",now);
  let calls=0;
  await notify(db,config,now,async()=>{calls++;return Response.json({ok:false,parameters:{retry_after:650}},{status:429})});
  expect(calls).toBe(1);
  await notify(db,config,now+300,send);
  expect(sent).toHaveLength(0);
  await notify(db,config,now+900,send);
  expect(sent).toHaveLength(1);
  expect(JSON.parse(sent[0])).toMatchObject({chat_id:"321"});
  await run("INSERT INTO vpn_traffic_alerts VALUES(2,'budget',?)",now+1000);
  await notify(db,config,now+1200,async()=>Response.json({ok:false},{status:403}));
  expect((await get("admin/alerts")).enabled).toBe(false);
  expect((await get("alerts",user)).enabled).toBe(true);
});
it("bundles sales per chat and sends reseller expiries only to the owner",async()=>{
  // Test two runs on the same Cambodia calendar day. The reminder key
  // changes at local midnight, even if those runs are only minutes apart.
  const now=Date.parse("2026-12-15T05:00:00Z")/1000;
  await run("INSERT INTO telegram_links VALUES('42','123',?),('43','456',?),('admin','321',?)",now-1,now-1,now-1);
  await run("INSERT INTO portal_resellers VALUES('42',1,1),('43',1,1)");
  await run(`INSERT INTO reseller_orders(id,owner,quantity,unit_cents,created_at,expires_at,transaction_id,paid_at)
    VALUES('a','42',10,15,1,10,'x',?),('b','42',20,15,1,10,'y',?)`,now,now);
  await run(`INSERT INTO reseller_customers(uuid,handle,owner,name,created_at,expires_at,ip_limit,quota_bytes)
    VALUES('private-id','private-handle','42','Customer Name',1,?,1,0)`,now+3600);
  await notify(db,config,now,send);
  await notify(db,config,now+300,send);
  expect(sent).toHaveLength(2);
  const rows=sent.map(row=>JSON.parse(row));
  const seller=rows.find(r=>r.chat_id==="123").text;
  expect(seller).toContain("11 IP slots credited");
  expect(seller).toContain("22 IP slots credited");
  expect(seller).toContain("expire within 24 hours");
  expect(rows.find(r=>r.chat_id==="321").text).not.toContain("expire within");
  expect(seller).not.toMatch(/private|Customer Name/);
  await call("alerts",user,{action:"disable"});
  expect((await get("alerts",user)).enabled).toBe(false);
});
