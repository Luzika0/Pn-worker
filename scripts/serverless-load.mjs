// Local CPU/storage sanity check. No network, customer data or Cloudflare credentials.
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
const sessions=[];
const usage={uploadedBytes:194,downloadedBytes:226};
for(const size of [100,500,1000,5000,10000,30000,60000]){
  const from=sessions.length;
  sql.exec("BEGIN");
  for(let i=from;i<size;i++){
    const uuid=randomUUID(),owner="fixture-"+i;
    create.run(owner);subscribe.run(owner,uuid,i%2?"trial":"1m");
    const ledger=new Ledger(db,uuid,"8.8.8.8",randomUUID());
    ledger.transport=["tcp","udp","doh","vps:"+"a".repeat(24)+":udp"][i%4];
    sessions.push({ledger})
  }
  sql.exec("COMMIT");
  const times=[];
  for(let i=from;i<size;i++){
    const t=performance.now();
    sessions[i].lease=await sessions[i].ledger.issue();
    times.push(performance.now()-t)
  }
  times.sort((x,y)=>x-y);
  const live=sql.prepare("SELECT count(*) n FROM vpn_leases WHERE spent IS NULL AND deadline>unixepoch()").get().n;
  assert.equal(live,size);
  console.log({live,localAdmitP99ms:+times[Math.floor(.99*times.length)].toFixed(3)})
}
for(const s of sessions)s.lease=await s.ledger.renew(s.lease,usage);
for(const s of sessions)await s.ledger.release(s.lease,usage);
assert.equal(sql.prepare("SELECT count(*) n FROM vpn_leases WHERE spent IS NULL OR ip!=''").get().n,0);
assert.equal(sql.prepare("SELECT count(*) n FROM vpn_meter WHERE used=840 AND ip=''").get().n,sessions.length);
assert.equal(sql.prepare("SELECT sum(uploaded+downloaded) n FROM vpn_traffic_hourly").get().n,sessions.length*840);
console.log("All renewals settled, all public IP slots released and all route totals reconciled.");
sql.close()
