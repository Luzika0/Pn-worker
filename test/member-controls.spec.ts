import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, expect, it } from "vite-plus/test";
import trials from "../upgrade-trials.sql?raw";
import { landingPage } from "../src/portal/landing";
import type { TrialOffer } from "../src/portal/trial-offer";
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
beforeAll(async()=>{await sql(schema);await sql(migration);await sql(migration);await sql(trials);await sql(trials)});
beforeEach(async()=>{
  for(const t of ["portal_trial_terms","portal_trial_settings","vpn_leases","vpn_meter","portal_checkouts","portal_member_controls","portal_managed","vpn_manual","portal_members","portal_sessions","portal_login_limits"])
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
  await sql(migration);await sql(trials);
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

const offer={revision:0,days:5,dataGb:12.5,cooldownDays:2,published:true,headline:'Holiday <gift> "sale"',headlineKm:"សាកល្បងឥតគិតថ្លៃ"};
const save=(changes:object={})=>manage("trial-offer","PUT",{...offer,...changes});
it("validates trial edits, rejects stale versions and safely advertises the published offer",async()=>{
  expect((await call("/admin/trial-offer","PUT",offer)).status).toBe(401);
  expect(await (await manage("trial-offer","GET")).json()).toMatchObject({days:3,bytes:30e9,cooldownDays:7,published:true,revision:0});
  for(const bad of [{days:0},{days:1.5},{dataGb:0},{dataGb:0.01},{cooldownDays:-1},{published:1},{headline:"a".repeat(81)}])
    expect((await save(bad)).status).toBe(400);
  const saved=await (await save()).json<TrialOffer>();
  expect(saved).toMatchObject({revision:1,days:5,bytes:12.5e9,cooldownDays:2,published:true});
  expect((await save()).status).toBe(409);
  expect(await (await call("/plans")).json()).toMatchObject({trial:saved});
  expect(await (await call("/me")).json()).toMatchObject({trial:{...saved,available:true}});
  const page=await landingPage(origin,false,saved).text();
  expect(page).toContain("12.5 GB free for 5 days");
  expect(page).toContain("2 days after expiry");
  expect(page).toContain("Holiday &lt;gift&gt;");
  expect(page).not.toContain("<gift>");
  const login=await (await handlePortal(new Request(origin+"/portal?plan=trial"),config)).text();
  expect(login).toContain("5 days · 12.5 GB");
  expect(login).not.toContain("<gift>");
  expect((await call("/trial","POST",{revision:0})).status).toBe(409);
  expect((await manage("members/42/trial","POST",{revision:0})).status).toBe(409);
});
it("preserves requested terms through edits, approval, quota enforcement and subsequent grants",async()=>{
  expect((await save()).status).toBe(200);
  expect((await call("/trial","POST",{revision:1,days:88,dataGb:100})).status).toBe(202);
  expect((await save({revision:1,days:1,dataGb:3,cooldownDays:0,published:false})).status).toBe(200);
  expect(await (await call("/me")).json()).toMatchObject({request:{terms:{days:5,bytes:12.5e9,cooldownDays:2}}});
  const data=await (await manage("members","GET")).json<{members:{telegram_sub:string}[]}>();
  expect(data.members.find(m=>m.telegram_sub==="42")).toMatchObject({trial_days:5,trial_bytes:12.5e9,trial_cooldown:2,offer_revision:1});
  expect((await manage("members/42/trial","POST",{revision:1})).status).toBe(200);
  expect((await manage("members/43/trial","POST",{revision:2})).status).toBe(200);
  await sql(trials);
  const row=await db.prepare(`SELECT uuid,expires_at-unixepoch() seconds,trial_retry_at-expires_at wait
    FROM portal_managed WHERE telegram_sub='42'`).first<{uuid:string;seconds:number;wait:number}>();
  expect(row!.seconds).toBeGreaterThan(431990);
  expect(row!.seconds).toBeLessThanOrEqual(432000);
  expect(row!.wait).toBe(172800);
  expect(await db.prepare("SELECT trial_retry_at-expires_at FROM portal_managed WHERE telegram_sub='43'").first("trial_retry_at-expires_at")).toBe(0);
  expect(await (await call("/me")).json()).toMatchObject({request:null,usage:{limitBytes:12.5e9,clientIpLimit:1}});
  await db.prepare("INSERT INTO vpn_meter(uuid,epoch,ip,used) VALUES (?,1,'',12499999985)").bind(row!.uuid).run();
  const l=new Ledger(db,row!.uuid,"192.0.2.8",crypto.randomUUID());
  const last=await l.issue();
  expect(last.byteBudget).toBe(15);
  await l.release(last,usage);
  await expect(l.issue()).rejects.toThrow("quota_exhausted");
  await db.prepare("UPDATE portal_managed SET expires_at=unixepoch()-1 WHERE telegram_sub='42'").run();
  expect((await manage("members/42/trial")).status).toBe(409);
  await db.prepare("UPDATE portal_managed SET trial_retry_at=unixepoch() WHERE telegram_sub='42'").run();
  expect((await manage("members/42/trial")).status).toBe(200);
  expect(await db.prepare("SELECT quota_epoch,quota_bytes,ip_limit FROM vpn_access WHERE uuid=?").bind(row!.uuid).first())
    .toMatchObject({quota_epoch:2,quota_bytes:3e9,ip_limit:1});
  expect(await (await call("/me")).json()).toMatchObject({usage:{usedBytes:0,limitBytes:3e9}});
});
it("hides promotions from customers, closes requests and permits direct admin grants",async()=>{
  expect((await save({published:false})).status).toBe(200);
  expect(await (await call("/plans")).json()).toMatchObject({trial:null});
  const page=await landingPage(origin,false,null).text();
  expect(page).not.toContain("?plan=trial");
  expect(page).toContain("?plan=1m");
  expect(await (await call("/me")).json()).toMatchObject({trial:{available:false}});
  expect((await call("/trial","POST")).status).toBe(409);
  expect((await manage("members/42/trial")).status).toBe(200);
  expect(await (await call("/me")).json()).toMatchObject({usage:{limitBytes:12.5e9}});
});

it("takes fresh terms after a decline without overwriting a pending request on retry",async()=>{
  expect((await call("/trial","POST",{revision:0})).status).toBe(202);
  expect((await save()).status).toBe(200);
  const repeated=await call("/trial","POST",{revision:1});
  expect(await repeated.json()).toMatchObject({request:{terms:{days:3,bytes:30e9,cooldownDays:7}}});
  const requestedAt=await db.prepare("SELECT requested_at FROM portal_member_controls").first("requested_at");
  expect((await manage("members/42/decline","POST",{kind:"trial",requestedAt})).status).toBe(200);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM portal_trial_terms WHERE epoch=0").first("n")).toBe(0);
  expect((await save({revision:1,published:false})).status).toBe(200);
  expect((await call("/trial","POST",{revision:2})).status).toBe(409);
  expect((await save({revision:2,days:9})).status).toBe(200);
  const fresh=await call("/trial","POST",{revision:3});
  expect(await fresh.json()).toMatchObject({request:{terms:{days:9,bytes:12.5e9,cooldownDays:2}}});
});
