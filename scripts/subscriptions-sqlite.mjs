import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {claimTrial,trialEligibility,provisioningPayload,deliverEntitlement,syncManaged,DAY} from "../src/portal/subscriptions.ts";

const time=1800000000,uuid="00000000-0000-4000-8000-000000000001";
function setup(){
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
  // Apply twice to compare migration idempotence.
  sqlite.exec(readFileSync(new URL("../schema.sql",import.meta.url),"utf8"));
  sqlite.exec("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES ('42','Test',1),('43','Other',1)");
  const db={prepare(sql){const statement=sqlite.prepare(sql);return {bind(...params){return {async first(column){const r=statement.get(...params);return (column?r?.[column]:r)??null},async all(){return {results:statement.all(...params)}},async run(){return statement.run(...params)}}}}}};
  const row=()=>sqlite.prepare("SELECT * FROM portal_managed WHERE telegram_sub='42'").get();
  function order(id,mode,plan,amount,subject="42"){
    sqlite.prepare("INSERT INTO portal_checkouts(id,callback_hash,telegram_sub,candidate_uuid,plan_id,amount_cents,environment,created_at) VALUES(?,?,?,?,?,?,?,?)").run(id,"hash",subject,crypto.randomUUID(),plan,amount,mode,time);
  }
  function settle(id,mode,at=time){
    return sqlite.prepare("UPDATE portal_checkouts SET state=?,paid_at=? WHERE id=? AND state='pending'").run(mode==="live"?"paid":"paid_sandbox",at,id);
  }
  return {sqlite,db,row,order,settle};
}
test("3-day trial, one stable UUID, exact 30 GB and 1 IP, seven-day cooldown after expiry",async()=>{
  const {db,row}=setup();
  const first=await claimTrial(db,"42",time,uuid);
  assert.equal(first.expires_at,time+3*DAY);
  assert.equal(first.trial_retry_at,time+10*DAY);
  assert.equal(first.uuid,uuid);
  assert.equal(provisioningPayload(first).bandwidthLimitBytes,30_000_000_000);
  assert.equal(provisioningPayload(first).clientIpLimit,1);
  assert.equal(await claimTrial(db,"42",time+1),null);
  assert.equal(await claimTrial(db,"42",time+3*DAY),null);
  assert.equal(await claimTrial(db,"42",time+10*DAY-1),null);
  assert.equal(trialEligibility(row(),time+10*DAY).eligible,true);
  const next=await claimTrial(db,"42",time+10*DAY);
  assert.equal(next.uuid,uuid);assert.equal(next.quota_epoch,2);
  assert.equal(next.expires_at,time+13*DAY);
  assert.equal(next.revision,2);
});
test("paid activation, repeat callback idempotence, paid renewal and trial-conversion rules",async()=>{
  const {db,row,order,settle}=setup();
  await claimTrial(db,"42",time,uuid);
  order("first","live","14d",89);
  settle("first","live",time+DAY);
  assert.equal(row().uuid,uuid);assert.equal(row().plan_id,"14d");
  assert.equal(row().expires_at,time+15*DAY);assert.equal(provisioningPayload(row()).bandwidthLimitBytes,0);
  assert.equal(provisioningPayload(row()).clientIpLimit,3);
  assert.equal(settle("first","live",time+2*DAY).changes,0);
  assert.equal(row().expires_at,time+15*DAY);
  assert.equal(await claimTrial(db,"42",time+10*DAY),null);
  order("second","live","1m",149);
  settle("second","live",time+2*DAY);
  assert.equal(row().expires_at,time+44*DAY); // Jan 30 to Feb 28 adds 29 days.
  assert.equal(row().plan_id,"1m");assert.equal(row().revision,3);
  order("third","live","3m",399);
  settle("third","live",time+46*DAY);
  assert.equal(row().expires_at,time+136*DAY);
});
test("sandbox cannot grant service, verify price pair, stable paid-only user identity",()=>{
  const {row,order,settle,sqlite}=setup();
  order("sandbox","sandbox","14d",89);
  settle("sandbox","sandbox");
  assert.equal(row(),undefined);
  assert.throws(()=>order("under","live","1m",89));
  assert.throws(()=>sqlite.prepare("UPDATE portal_checkouts SET state='paid' WHERE id='sandbox'").run());
  order("real","live","14d",89);
  settle("real","live");
  assert.equal(row().plan_id,"14d");
  assert.equal(row().expires_at,time+14*DAY);
  assert.equal(row().uuid,sqlite.prepare("SELECT candidate_uuid FROM portal_checkouts WHERE id='real'").get().candidate_uuid);
});
test("manual accounts and suspension cannot bypass trial checks",async()=>{
  const {db,sqlite,row,order,settle}=setup();
  sqlite.prepare("UPDATE portal_members SET vpn_uuid=? WHERE telegram_sub='43'").run(uuid);
  assert.equal(await claimTrial(db,"43",time),null);
  const r=await claimTrial(db,"42",time);
  sqlite.exec("UPDATE portal_managed SET blocked=1 WHERE telegram_sub='42'");
  assert.equal(await claimTrial(db,"42",time+11*DAY),null);
  order("renew","live","14d",89);settle("renew","live",time+DAY);
  assert.equal(row().blocked,1);
  assert.equal(provisioningPayload(row()).enabled,false);
  assert.equal(row().uuid,r.uuid);
});
test("provisioning uses exact stable revision and scoped secret, rejects wrong acknowledgements",async()=>{
  const {db}=setup();
  const row=await claimTrial(db,"42",time,uuid);
  const env={PROVISION_ORIGIN:"https://authority.example",PROVISION_TOKEN:"z".repeat(32)};
  await deliverEntitlement(env,row,async(url,init)=>{
    assert.equal(String(url),"https://authority.example/internal/v1/entitlements/"+uuid);
    assert.equal(init.method,"PUT");assert.equal(init.redirect,"manual");
    assert.equal(init.headers.Authorization,"Bearer "+"z".repeat(32));
    assert.deepEqual(JSON.parse(init.body),provisioningPayload(row));
    return Response.json({uuid,revision:row.revision,applied:true});
  });
  await assert.rejects(deliverEntitlement(env,row,async()=>Response.json({uuid,revision:99,applied:true})));
  assert.equal(await syncManaged(db,{},row,time),false);
});
test("failed delivery remains pending; retry does not reset expiry or quota; stale acknowledgement cannot mark a newer snapshot synced",async()=>{
  const {db,sqlite,row}=setup();
  const env={PROVISION_ORIGIN:"https://authority.example",PROVISION_TOKEN:"z".repeat(32)};
  const first=await claimTrial(db,"42",time,uuid);
  const ack=async()=>Response.json({uuid,revision:1,applied:true});
  assert.equal(await syncManaged(db,env,first,time,async()=>new Response(null,{status:503})),false);
  assert.equal(row().synced_revision,0);
  assert.equal(await syncManaged(db,env,first,time+1,ack),false);
  assert.equal(await syncManaged(db,env,first,time+31,ack),true);
  assert.equal(row().synced_revision,1);assert.equal(row().expires_at,first.expires_at);assert.equal(row().quota_epoch,1);
  sqlite.prepare("UPDATE portal_managed SET blocked=1,revision=2,sync_attempt_at=0 WHERE telegram_sub='42'").run();
  const suspended=row();
  assert.equal(await syncManaged(db,env,suspended,time+32,async()=>{
    sqlite.prepare("UPDATE portal_managed SET blocked=0,revision=3,sync_attempt_at=0 WHERE telegram_sub='42'").run();
    return Response.json({uuid,revision:2,applied:true});
  }),false);
  assert.equal(row().synced_revision,1);assert.equal(row().revision,3);
});

test("external provisioning retries use the granted quota after the promotion changes",async()=>{
  const {sqlite,db,row}=setup();
  sqlite.exec("INSERT INTO portal_trial_settings VALUES(1,1,5,12500000000,0,1,'','')");
  const grant=await claimTrial(db,"42",time,uuid);
  assert.equal(grant.trial_retry_at,grant.expires_at);
  sqlite.exec("UPDATE portal_trial_settings SET quota_bytes=60000000000,revision=2");
  const env={PROVISION_ORIGIN:"https://authority.example",PROVISION_TOKEN:"z".repeat(32)};
  assert.equal(await syncManaged(db,env,row(),time,async()=>new Response(null,{status:302})),false);
  assert.equal(await syncManaged(db,env,row(),time+31,async(url,init)=>{
    const data=JSON.parse(init.body);
    assert.equal(data.bandwidthLimitBytes,12500000000);
    assert.equal(data.clientIpLimit,1);
    return Response.json({uuid,revision:grant.revision,applied:true});
  }),true);
});

const timestamp=local=>Date.parse(local+"+07:00")/1000;
test("14 days and a calendar month give 45 days across January, even after reapplying the migration",()=>{
  const {sqlite,order,settle,row}=setup();
  const migration=readFileSync(new URL("../upgrade-customer-month.sql",import.meta.url),"utf8");
  sqlite.exec(migration);
  const paid=timestamp("2026-12-25T19:12");
  order("first","live","14d",89);settle("first","live",paid);
  const original=row();
  assert.equal(original.expires_at,timestamp("2027-01-08T19:12"));
  order("second","live","1m",149);
  sqlite.exec(migration);
  settle("second","live",paid);
  assert.equal(row().expires_at,timestamp("2027-02-08T19:12"));
  assert.equal(row().expires_at-paid,45*DAY);
  assert.equal(row().uuid,original.uuid);
  assert.equal(settle("second","live",paid+DAY).changes,0);
  assert.equal(row().expires_at-paid,45*DAY);
});
test("calendar months clamp in Cambodia time, including leap years and expired restarts",()=>{
  for(const [start,end] of [
    ["2027-01-31T00:01","2027-02-28T00:01"],
    ["2028-01-31T23:59","2028-02-29T23:59"],
    ["2027-02-01T00:15","2027-03-01T00:15"],
    ["2027-12-31T19:12","2028-01-31T19:12"]
  ]){
    const {order,settle,row}=setup();
    order("a","live","1m",149);settle("a","live",timestamp(start));
    assert.equal(row().expires_at,timestamp(end));
    order("b","live","1m",149);settle("b","live",timestamp("2029-03-31T19:12"));
    assert.equal(row().expires_at,timestamp("2029-04-30T19:12"));
  }
});
test("a previously quoted monthly QR retains 30 days",()=>{
  const {sqlite,order,settle,row}=setup();
  sqlite.exec("DROP TRIGGER portal_stamp_month; DROP TABLE portal_calendar_orders;");
  order("pending","live","1m",149);
  sqlite.exec(readFileSync(new URL("../upgrade-customer-month.sql",import.meta.url),"utf8"));
  settle("pending","live",time);
  assert.equal(row().expires_at,time+30*DAY);
});
