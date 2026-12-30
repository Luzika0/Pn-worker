// Local 250-member cohort with concurrent synthetic accounting. No network or customer data.
// Node 24 with --experimental-transform-types. This is not a D1 throughput claim.
import {DatabaseSync} from "node:sqlite";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {Ledger} from "../src/network/ledger.ts";

const sql=new DatabaseSync(":memory:");
sql.exec(readFileSync("schema.sql","utf8"));
const cache=new Map();
const db={
  prepare(text){
    if(!cache.has(text))cache.set(text,sql.prepare(text));
    const stmt=cache.get(text);
    return {bind(...args){return {first:key=>stmt.get(...args)?.[key]??null,run:()=>({results:stmt.all(...args)})}}}
  },
  batch(stmts){
    sql.exec("BEGIN");
    try{const result=stmts.map(s=>s.run());sql.exec("COMMIT");return result}
    catch(e){sql.exec("ROLLBACK");throw e}
  }
};
const create=sql.prepare("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES(?,'Fixture',unixepoch())");
const subscribe=sql.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES(?,?,?,unixepoch()+3600)");
const memberCount=250,ids=[];
for(let i=0;i<memberCount;i++){
  const uuid=randomUUID(),owner="fixture-"+i;
  create.run(owner);subscribe.run(owner,uuid,i%2?"trial":"1m");ids.push(uuid);
}
const sessions=[];
const usage={uploadedBytes:194,downloadedBytes:226};
for(const size of [1000,3000,5000]){
  const from=sessions.length,times=[];
  for(let i=from;i<size;i++){
    const ledger=new Ledger(db,ids[i%memberCount],"8.8.8.8",randomUUID());
    ledger.transport=["tcp","udp","doh","tcp-fallback"][i%4];
    const t=performance.now();
    const lease=await ledger.issue();
    times.push(performance.now()-t);sessions.push({ledger,lease});
  }
  times.sort((a,b)=>a-b);
  const live=sql.prepare("SELECT count(*) n,count(DISTINCT uuid) accounts FROM vpn_leases WHERE spent IS NULL AND deadline>unixepoch()").get();
  assert.equal(live.n,size);assert.equal(live.accounts,memberCount);
  console.log({members:memberCount,sessions:size,localAdmitP99ms:+times[Math.floor(.99*times.length)].toFixed(3)});
}
// A trial user already has a live slot; a second distinct IP must not get in.
await assert.rejects(new Ledger(db,ids[1],"1.1.1.1",randomUUID()).issue(),/ip_mismatch/);
for(const s of sessions)s.lease=await s.ledger.renew(s.lease,usage);
for(const s of sessions)await s.ledger.release(s.lease,usage);
assert.equal(sql.prepare("SELECT count(*) n FROM vpn_leases WHERE spent IS NULL OR ip!=''").get().n,0);
assert.equal(sql.prepare("SELECT count(*) n FROM vpn_meter WHERE used=16800 AND ip=''").get().n,memberCount);
assert.equal(sql.prepare("SELECT sum(uploaded+downloaded) n FROM vpn_traffic_hourly").get().n,sessions.length*840);
console.log("All renewals settled, all public IP slots released and all route totals reconciled.");
sql.close()
