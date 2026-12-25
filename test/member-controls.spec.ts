import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vite-plus/test";
import schema from "../schema.sql?raw";
import migration from "../upgrade-members.sql?raw";
import { handlePortal } from "../src/portal/http";
import { sha256 } from "../src/portal/crypto";
import { Ledger } from "../src/network/ledger";

const db=env.PORTAL_DB,origin="https://worker.kh-host.site";
const config={PORTAL_ORIGIN:origin,PORTAL_DB:db,GATEWAY_MODE:"managed"};
const user="a".repeat(64),admin="b".repeat(64),uuid="c89f1412-0a11-410e-a22a-ffbb2265ddcc";
async function sql(source:string){
  const statements=source.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|DROP VIEW|$)/).filter(Boolean);
  await db.batch(statements.map(s=>db.prepare(s)));
}
beforeAll(async()=>{await sql(schema);await sql(migration);await sql(migration)});
beforeEach(async()=>{
  for(const t of ["vpn_leases","vpn_meter","portal_checkouts","portal_member_controls","portal_managed","vpn_manual","portal_members","portal_sessions","portal_login_limits"])
    await db.prepare("DELETE FROM "+t).run();
  await db.prepare("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES ('42','Alex',1),('43','Ann',2)").run();
  await db.prepare("INSERT INTO portal_sessions VALUES (?,'user','42',unixepoch()+600),(?,'admin','admin',unixepoch()+600)")
    .bind(await sha256(user),await sha256(admin)).run();
});
function call(path:string,method="GET",body:object={},adminSession=false){
  return handlePortal(new Request(origin+"/api/portal"+path,{
    method,headers:{Origin:origin,"Content-Type":"application/json",Cookie:adminSession?"__Host-pn_admin="+admin:"__Host-pn_session="+user},
    body:method==="GET"?undefined:JSON.stringify(body)
  }),config);
}
function manage(path:string,method="POST",body:object={}){return call("/admin/"+path,method,body,true)}
async function paid(){
  await db.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES ('42',?,'1m',unixepoch()+86400)").bind(uuid).run();
}
const access=()=>db.prepare("SELECT * FROM vpn_access WHERE uuid=?").bind(uuid).first();
const ledger=(n:number)=>new Ledger(db,uuid,"192.0.2."+n,crypto.randomUUID());
const usage={uploadedBytes:5,downloadedBytes:10};

it("queues one request without granting a trial until the admin approves",async()=>{
  for(let i=0;i<2;i++){
    const response=await call("/trial","POST",{approved:true,telegram_sub:"43"});
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({request:{kind:"trial",declined:false},vless:null});
  }
  expect(await db.prepare("SELECT count(*) n FROM portal_managed").first("n")).toBe(0);
  expect((await call("/admin/members/42/trial","POST")).status).toBe(401);
  const data=await (await manage("members","GET")).json<{members:{telegram_sub:string;request_kind:string}[]}>();
  expect(data.members.filter(m=>m.request_kind)).toMatchObject([{telegram_sub:"42",request_kind:"trial"}]);
  const responses=await Promise.all([manage("members/42/trial"),manage("members/42/trial")]);
  expect(responses.map(x=>x.status).sort()).toEqual([200,409]);
  expect(await (await call("/me")).json()).toMatchObject({request:null,plan:"Free trial",usage:{clientIpLimit:1,limitBytes:30000000000},vless:expect.stringMatching(/^vless:/)});
  const row=await db.prepare("SELECT uuid,expires_at-unixepoch() seconds FROM portal_managed").first<{uuid:string;seconds:number}>();
  expect(row!.seconds).toBeGreaterThan(259190);
  expect((await manage("accounts/"+row!.uuid,"PATCH",{clientIpLimit:2})).status).toBe(409);
  await db.prepare("UPDATE portal_managed SET expires_at=unixepoch()-1").run();
  expect((await manage("members/42/trial")).status).toBe(409);
  expect((await call("/trial","POST")).status).toBe(409);
});
it("supports direct grants and decline, and protects manual links and paid plans",async()=>{
  await call("/trial","POST");
  const requestedAt=await db.prepare("SELECT requested_at FROM portal_member_controls").first("requested_at");
  expect((await manage("members/42/decline","POST",{kind:"trial",requestedAt})).status).toBe(200);
  expect(await (await call("/me")).json()).toMatchObject({request:{kind:"trial",declined:true},vless:null});
  expect((await manage("members/43/trial")).status).toBe(200);
  await db.prepare("UPDATE portal_members SET vpn_uuid=? WHERE telegram_sub='42'").bind(uuid).run();
  expect((await manage("members/42/trial")).status).toBe(409);
  await db.prepare("UPDATE portal_members SET vpn_uuid=NULL WHERE telegram_sub='42'").run();
  await call("/trial","POST");await paid();
  expect((await manage("members/42/trial")).status).toBe(409);
  expect(await (await call("/me")).json()).toMatchObject({request:null,usage:{clientIpLimit:3}});
});
it("counts distinct live IPs and only releases a slot after its last session closes",async()=>{
  await paid();
  const [a,b,c,d]=[1,2,3,4].map(ledger);
  const first=await a.issue(),second=await a.issue();
  await b.issue();await c.issue();
  await expect(d.issue()).rejects.toThrow("ip_mismatch");
  const {live}=await (await manage("live","GET")).json<{live:unknown[]}>();
  expect(live).toHaveLength(3);expect(live[0]).not.toHaveProperty("connections");
  expect(await (await call("/me")).json()).toMatchObject({usage:{activeIps:3,clientIpLimit:3}});
  await a.release(first,usage);
  await expect(d.issue()).rejects.toThrow("ip_mismatch");
  await a.release(second,usage);
  await d.issue();
  await db.prepare("UPDATE vpn_leases SET deadline=unixepoch()-1 WHERE ip='192.0.2.4'").run();
  await a.issue();
});
it("applies the paid default to old plans and preserves a manual override through renewal and migration",async()=>{
  await paid();
  const target="accounts/"+uuid;
  expect((await call("/admin/"+target,"PATCH",{clientIpLimit:10})).status).toBe(401);
  expect((await call("/ip-request","POST",{clientIpLimit:10})).status).toBe(202);
  for(const v of [0,1.5,-1,"5",65536])expect((await manage(target,"PATCH",{clientIpLimit:v})).status).toBe(400);
  expect(await access()).toMatchObject({ip_limit:3});
  for(const n of [1,2,3])await ledger(n).issue();
  expect((await manage(target,"PATCH",{clientIpLimit:4})).status).toBe(200);
  await ledger(4).issue();
  await expect(ledger(5).issue()).rejects.toThrow("ip_mismatch");
  await db.prepare(`INSERT INTO portal_checkouts(id,callback_hash,telegram_sub,candidate_uuid,plan_id,amount_cents,environment,created_at)
    VALUES ('renewal','test','42','unused','3m',399,'live',unixepoch())`).run();
  await db.prepare("UPDATE portal_checkouts SET state='paid',paid_at=unixepoch() WHERE id='renewal'").run();
  await sql(migration);
  expect(await access()).toMatchObject({ip_limit:4});
  expect(await (await call("/me")).json()).toMatchObject({plan:"3 months",request:null,usage:{clientIpLimit:4}});
  expect((await manage(target,"PATCH",{clientIpLimit:2})).status).toBe(200);
  await expect(ledger(5).issue()).rejects.toThrow("ip_mismatch");
});
it("accepts new manual accounts without a connection field",async()=>{
  expect((await manage("accounts","POST",{name:"Manual",uuid,clientIpLimit:2})).status).toBe(201);
  expect(await access()).toMatchObject({ip_limit:2,connection_limit:64});
  expect((await manage("accounts/"+uuid,"PATCH",{clientIpLimit:0})).status).toBe(200);
  expect(await access()).toMatchObject({ip_limit:0});
  const data=await (await manage("accounts","GET")).json<{accounts:unknown[]}>();
  expect(data.accounts[0]).not.toHaveProperty("connection_limit");
});
