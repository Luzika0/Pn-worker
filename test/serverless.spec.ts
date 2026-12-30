import {env} from "cloudflare:workers";
import {it,expect,beforeAll,vi} from "vite-plus/test";
import {budget,config,guarded,initial,save,validate,RelayBusy,readerModeFor} from "../src/network/serverless";
import {lookupWire,storeWire,wireKey,cachedAnswer,dnsStats} from "../src/network/dns-cache";
import {handlePortal} from "../src/portal/http";
import {serve} from "../src/network/gateway";
import {defaults} from "../src/fleet/model";
import {inRollout} from "../src/fleet/routing";
import schema from "../schema.sql?raw";
import migration from "../upgrade-serverless.sql?raw";
import {Ledger} from "../src/network/ledger";
import {serverReport} from "../src/portal/serverless";
import {reserveMany} from "../src/network/shard";
import {warmConfig} from "../src/network/serverless";

const db=env.PORTAL_DB,origin="https://portal.example.org",uuid="11111111-1111-4111-8111-111111111111";
const run=async(text:string)=>db.batch(text.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|$)/).filter(Boolean).map(x=>db.prepare(x)));
beforeAll(async()=>{await run(schema);await run(migration);await run(migration)});
it("keeps cohorts stable and rejects unsafe settings",()=>{
  for(let i=0;i<1000;i++)if(inRollout("serverless",String(i),5))expect(inRollout("serverless",String(i),10)).toBe(true);
  for(const patch of [{poolMiB:112},{maxKiB:1024},{budgetGB:0},{dns:"true"},{rollout:80},{adaptive:-1}])
    expect(()=>validate({...initial,...patch})).toThrow();
  expect([0,60,80,90,101].map(n=>budget(n,100,3600,0,7200).mode)).toEqual(["Normal","Optimization","Conservation","Critical","Critical"]);
  expect(budget(120,100,3600,0,7200)).toMatchObject({remaining:0,forecast:240});
});
it("requires admin role, same origin and current revision, permits rollback",async()=>{
  const c={PORTAL_ORIGIN:origin,PORTAL_DB:db,SERVERLESS_V3:"true",PORTAL_ADMIN_USERNAME:"admin",PORTAL_ADMIN_PASSWORD:"fixtureOnly1234"};
  const api="/api/portal/admin/serverless";
  function call(path:string,input?:unknown,cookie="",from=origin){
    return handlePortal(new Request(origin+path,{method:input?"POST":"GET",headers:{Origin:from,Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify(input)}),c)
  }
  expect((await call(api)).status).toBe(401);
  expect((await call("/admin/infrastructure")).status).toBe(303);
  const login=await call("/api/portal/login/admin",{username:"admin",password:c.PORTAL_ADMIN_PASSWORD});
  const cookie=login.headers.get("Set-Cookie")!.split(";")[0];
  expect((await call("/admin/infrastructure",undefined,cookie)).status).toBe(200);
  const data={version:0,options:{...initial,rollout:1}};
  expect((await call(api,data,cookie,"https://bad.example.org")).status).toBe(403);
  expect((await call(api,{version:0,options:{...initial,rollout:50}},cookie)).status).toBe(400);
  expect((await call(api,data,cookie)).status).toBe(200);
  expect((await call(api,data,cookie)).status).toBe(409);
  await save(db,{version:1,options:initial});
  expect((await config(db)).options.rollout).toBe(0);
});
it("opens the circuit only on upstream failures and recovers",async()=>{
  vi.useFakeTimers();
  try{
    const c=new AbortController(),bad=vi.fn(async()=>{throw new RelayBusy()});
    for(let i=0;i<4;i++)await expect(guarded("test",c.signal,bad)).rejects.toThrow();
    expect(bad).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1501);
    expect(await guarded("test",c.signal,async()=>42)).toBe(42);
  }finally{vi.useRealTimers()}
});
it("deduplicates ordinary DNS without sharing IDs, ages TTL and skips private data",async()=>{
  const q=Uint8Array.of(7,8,1,0,0,1,0,0,0,0,0,0,1,97,0,0,1,0,1);
  const key=wireKey("dns",q,q.length)!;
  const a=Uint8Array.of(...q,192,12,0,1,0,1,0,0,0,10,0,4,8,8,8,8);
  a[2]=129;a[3]=128;a[7]=1;
  const signal=new AbortController().signal;
  const load=vi.fn(async()=>{await Promise.resolve();storeWire(key,a,q.length,new Headers());return a});
  const other=q.slice();other[1]=9;
  const [x,y]=await Promise.all([cachedAnswer(key,q,signal,load),cachedAnswer(key,other,signal,load)]);
  expect(load).toHaveBeenCalledTimes(1);expect(x![1]).toBe(8);expect(y![1]).toBe(9);
  storeWire("ttl",a,q.length,new Headers({age:"1"}),1000);
  expect(lookupWire("ttl",q,3000)![q.length+9]).toBe(7);
  expect(lookupWire("ttl",q,10000)).toBeUndefined();
  storeWire("private",a,q.length,new Headers({"cache-control":"private"}));
  expect(lookupWire("private",q)).toBeUndefined();
  expect(wireKey("dns",Uint8Array.of(...q,0),q.length)).toBeUndefined();
  const neg=Uint8Array.of(...a.slice(0,q.length),192,12,0,6,0,1,0,0,0,8,0,22,...new Uint8Array(21),3);
  neg[3]=131;neg[7]=0;neg[9]=1;
  storeWire("negative",neg,q.length,new Headers(),0);
  expect(lookupWire("negative",q,2999)).toBeTruthy();expect(lookupWire("negative",q,3000)).toBeUndefined();
});
it.each([false,true])("pins VLESS UDP to a private shard with legacy VPS-only policy, first shard busy=%s",async(busy)=>{
  await db.prepare("DELETE FROM vpn_traffic_hourly").run();
  await db.prepare("INSERT OR REPLACE INTO pn_policy(id,settings,revision,updated) VALUES(1,?,1,unixepoch())").bind(JSON.stringify({...defaults,mode:"vps-only"})).run();
  await db.prepare("INSERT OR REPLACE INTO pn_serverless VALUES(1,10,?,unixepoch())").bind(JSON.stringify({...initial,rollout:100})).run();
  await config(db,true);
  await db.prepare("INSERT OR REPLACE INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?,'Fixture',1,1,1,0,0)").bind(uuid).run();
  const [device,worker]=Object.values(new WebSocketPair()),[remote,backend]=Object.values(new WebSocketPair());
  device.binaryType=backend.binaryType="arraybuffer";device.accept();backend.accept();
  const answer=Promise.withResolvers<Uint8Array>(),frames:Uint8Array[]=[];
  backend.addEventListener("message",e=>{
    frames.push(new Uint8Array(e.data as ArrayBuffer));
    if(frames.length===2)backend.send(Uint8Array.of(0,0,0,1,42))
  });
  device.addEventListener("message",e=>answer.resolve(new Uint8Array(e.data as ArrayBuffer)));
  const open=vi.fn(async()=>new Response(null,{status:101,webSocket:remote,headers:{"X-Relay-Key":"a".repeat(32)}}));
  const unavailable=vi.fn(async()=>new Response(null,{status:503}));
  const s=serve(worker,db,"8.8.8.8",(_uuid,_primary,alternate)=>({fetch:busy&&!alternate?unavailable:open}) as unknown as ReturnType<Parameters<typeof serve>[3]>,null,{SERVERLESS_V3:"true",RELAY_INSTANCE_COUNT:"2"},"PNH");
  device.send(Uint8Array.of(0,...uuid.replaceAll("-","").match(/../g)!.map(x=>parseInt(x,16)),0,2,1,187,1,8,8,8,8,0,1,42));
  expect(await answer.promise).toEqual(Uint8Array.of(0,0,0,1,42));
  device.close();await s;
  expect(unavailable).toHaveBeenCalledTimes(busy?1:0);
  expect(open).toHaveBeenCalledTimes(1);
  expect(await db.prepare("SELECT * FROM vpn_traffic_hourly").first()).toMatchObject({route:"udp-443",uploaded:3,downloaded:5});
});


it("warm policy cannot authorize a blocked account or a second public IP",async()=>{
  const id=crypto.randomUUID();
  await db.prepare("INSERT INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?,'NAT',1,1,1,0,0)").bind(id).run();
  const ledger=(ip:string)=>new Ledger(db,id,ip,crypto.randomUUID());
  const owner=ledger("8.8.8.8"),other=ledger("8.8.8.8");
  const first=await owner.issue(),second=await other.issue();
  await warmConfig(db);
  await expect(ledger("8.8.4.4").issue()).rejects.toThrow("ip_mismatch");
  expect((await reserveMany(db,id,"8.8.4.4",["denied"])).size).toBe(0);
  const report=await serverReport(db,{PORTAL_DB:db});
  expect(report).toMatchObject({accounts:1,slots:1,live:2});
  expect(JSON.stringify(report)).not.toContain(id);
  expect(JSON.stringify(report)).not.toContain("8.8.8.8");
  await db.prepare("UPDATE vpn_manual SET blocked=1,revision=revision+1 WHERE uuid=?").bind(id).run();
  await expect(owner.issue()).rejects.toThrow("blocked");
  expect((await reserveMany(db,id,"8.8.8.8",["blocked"])).size).toBe(0);
  await expect(owner.renew(first,{uploadedBytes:1,downloadedBytes:2})).rejects.toThrow("blocked");
  await other.release(second,{uploadedBytes:2,downloadedBytes:4});
  expect(await db.prepare("SELECT used FROM vpn_meter WHERE uuid=?").bind(id).first("used")).toBe(9);
});

it("forecasts UDP without including VPS TCP, DNS over HTTPS or an incomplete hour",async()=>{
  await db.prepare("DELETE FROM vpn_traffic_hourly").run();
  const end=Math.floor(Date.now()/3600000)*3600;
  const add=(hour:number,route:string,n:number)=>db.prepare("INSERT INTO vpn_traffic_hourly VALUES(?,?,?,0)").bind(hour,route,n);
  const prefix="vps:"+"a".repeat(24)+":";
  await db.batch([...Array.from({length:23},(_,i)=>add(end-(i+1)*3600,"udp",100)),add(end,"udp",5000)]);
  expect((await serverReport(db,{})).mix).toBeNull();
  await db.batch([add(end-86400,prefix+"udp-443",150),add(end-3600,prefix+"tcp",9000),add(end-3600,"xudp-443",50),add(end-3600,"doh",123)]);
  expect((await serverReport(db,{})).mix).toEqual({hours:24,udp:2500,port443:200});
});

it("enrolls delayed reads independently while preserving the previous reader at zero",()=>{
  expect(readerModeFor(initial,false,true,false,false,443)).toEqual({adaptive:true,bulk:false,v3:false});
  expect(readerModeFor(initial,true,true,false,true,443)).toEqual({adaptive:false,bulk:false,v3:true});
  expect(readerModeFor({...initial,adaptive:1},false,true,true,false,443)).toEqual({adaptive:false,bulk:true,v3:true});
  expect(readerModeFor({...initial,adaptive:1},true,false,true,false,53).bulk).toBe(false);
});


it("counts independent requests after a joined DNS miss without caching an invalid answer",async()=>{
  const key="count-joined-miss",q=Uint8Array.of(0,1),signal=new AbortController().signal;
  const stats=dnsStats();
  const delayed=Promise.withResolvers<Uint8Array|undefined>();
  const first=cachedAnswer(key,q,signal,()=>delayed.promise);
  const second=cachedAnswer(key,q,signal,async()=>undefined);
  delayed.resolve(undefined);
  expect(await first).toBeUndefined();expect(await second).toBeUndefined();
  expect(dnsStats().misses-stats.misses).toBe(2);
  expect(dnsStats().hits-stats.hits).toBe(0);
});

import {recoveryHints} from "../src/network/recovery";
import {addresses} from "../src/network/dns";
import {timeoutHint} from "../src/fleet/routing";
import {recordTimeout,retryToken} from "../src/network/tcp-retry";

it("recovers a single admitted TCP session during cooldown with a fresh private socket and settles once",async()=>{
  const id=crypto.randomUUID(),key="a".repeat(64),ip="8.8.8.8",name="recovery.example.org";
  await db.prepare("INSERT OR REPLACE INTO pn_serverless VALUES(1,30,?,unixepoch())")
    .bind(JSON.stringify({...initial,rollout:100})).run();
  await config(db,true);
  await db.prepare("DELETE FROM vpn_traffic_hourly").run();
  await db.prepare("INSERT INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?,'Fixture',1,1,1,0,0)").bind(id).run();
  const ips=await addresses(name,443,async()=>Response.json({Status:0,Answer:[{type:1,TTL:30,data:"1.1.1.1"}]}));
  const token=await retryToken(key,id,ip,name,443,ips);
  for(let i=0;i<3;i++)await recordTimeout(db,token);
  timeoutHint(id,ip,name,443,undefined,true);
  recoveryHints.remember(token,30,10);
  const [device,worker]=Object.values(new WebSocketPair()),[up,peer]=Object.values(new WebSocketPair());
  device.binaryType=peer.binaryType="arraybuffer";device.accept();peer.accept();
  const frames:Uint8Array[]=[];
  peer.addEventListener("message",e=>{
    frames.push(new Uint8Array(e.data as ArrayBuffer));
    if(frames.length===2)peer.send(Uint8Array.of(0,0,7));
  });
  const answer=Promise.withResolvers<Uint8Array>();
  device.addEventListener("close",()=>answer.reject(Error("closed before response")));
  device.addEventListener("message",e=>answer.resolve(new Uint8Array(e.data as ArrayBuffer)));
  const open=vi.fn(async()=>new Response(null,{status:101,webSocket:up,headers:{"X-Relay-Key":"a".repeat(32)}}));
  const task=serve(worker,db,ip,()=>({fetch:open}) as unknown as ReturnType<Parameters<typeof serve>[3]>,null,
    {SERVERLESS_V3:"true",FLEET_KEY:key,VPN_PRECONNECT_FALLBACK:"true"},"SIN");
  device.send(Uint8Array.of(0,...id.replaceAll("-","").match(/../g)!.map(x=>parseInt(x,16)),0,1,1,187,2,name.length,...new TextEncoder().encode(name),42));
  try{expect(await answer.promise).toEqual(Uint8Array.of(0,0,7))}
  finally{device.close();await task}
  expect(open).toHaveBeenCalledTimes(1);
  expect(frames).toHaveLength(2);
  expect(frames[1]).toEqual(Uint8Array.of(42));
  expect(recoveryHints.take(token,30)).toBe(false);
  expect(await db.prepare("SELECT * FROM vpn_traffic_hourly").first()).toMatchObject({route:"tcp-fallback",uploaded:1,downloaded:3});
});
