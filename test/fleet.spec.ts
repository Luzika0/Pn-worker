import {env,exports} from "cloudflare:workers";
import {notify} from "../src/portal/notifications";
import {it,expect,beforeAll,beforeEach,afterEach,vi} from "vite-plus/test";
import {defaults,GB,mac,nodeKey,release,snapshot,unavailable,time,type RelayNode,type Snapshot} from "../src/fleet/model";
import {manage,newNode,nodeEndpoint,overview} from "../src/fleet/control";
import {forecast,monitor,provision} from "../src/fleet/monitor";
import {parseCounters,pressure} from "../src/fleet/pressure";
import {choose,invalidate,measureContainer,rank,signedOpen} from "../src/fleet/routing";
import {reserveMany,settleMany} from "../src/network/shard";
import {serve} from "../src/network/gateway";
import {billingPeriod,trafficReport} from "../src/network/traffic";
import {handlePortal} from "../src/portal/http";
import schema from "../schema.sql?raw";
import upgrade from "../upgrade-fleet.sql?raw";

const db=env.PORTAL_DB,uuid="11111111-1111-4111-8111-111111111111";
const origin="https://portal.example.org";
const config={PORTAL_ORIGIN:origin,PORTAL_DB:db,FLEET_KEY:"a".repeat(64),PORTAL_ADMIN_USERNAME:"admin",PORTAL_ADMIN_PASSWORD:"fixtureOnly1234"};
const fields={name:"East",host:"relay.example.org",region:"SIN",cost:500,mbps:500,allowance:1000,max_sessions:500,billing_day:1,weight:10};
const now=time(),start=billingPeriod(now,1).start;
const active=(id="a".repeat(24))=>({...fields,id,generation:1,allowance:1000*GB,ready:1,beat_ms:now*1000,rtt:25,checked:now,
  state:"active",used:0,cycle:start,cpu:10,ram:20,sessions:0,speed:2,activated:now-300} as RelayNode);
const table=():Snapshot=>({policy:{...defaults,mode:"vps"},observed:now,start,bytes:0,revision:1,nodes:[active(),active("b".repeat(24))]});
const run=async(text:string)=>{await db.batch(text.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|$)/).filter(Boolean).map(x=>db.prepare(x)))};
beforeAll(async()=>{await run(schema);await run(upgrade);await run(upgrade)});
beforeEach(async()=>{
  invalidate(db);
  for(const name of ["pn_requests","pn_events","pn_nodes","pn_capacity","pn_policy","vpn_traffic_hourly","vpn_leases","vpn_meter","vpn_manual"])
    await db.prepare("DELETE FROM "+name).run();
  await db.prepare("INSERT INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?,'Demo',1,1,1,0,0)").bind(uuid).run()
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks()});
const request=(path:string,data?:unknown,cookie="",from=origin)=>new Request(origin+path,{
  method:data?"POST":"GET",headers:{"Content-Type":"application/json",Origin:from,Cookie:cookie},body:data?JSON.stringify(data):undefined});
const handler=(...args:Parameters<typeof request>)=>handlePortal(request(...args),config);

it("requires admin auth and same origin, hides node keys and consumes one join code",async()=>{
  const path="/api/portal/admin/fleet";
  expect((await handler(path)).status).toBe(401);
  const login=await handler("/api/portal/login/admin",{username:"admin",password:config.PORTAL_ADMIN_PASSWORD});
  const cookie=login.headers.get("Set-Cookie")!.split(";")[0];
  const input={action:"create",...fields};
  expect((await handler(path,input,cookie,"https://other.example.org")).status).toBe(403);
  expect((await handler(path,{...input,host:"127.0.0.1"},cookie)).status).toBe(400);
  const created=await handler(path,input,cookie);
  expect(created.status).toBe(200);
  const {token,id,command}=await created.json<{token:string;id:string;command:string}>();
  expect(command).not.toContain(token);expect(command).toContain(release);
  const join="/api/portal/nodes/"+id+"/join";
  const [one,two]=await Promise.all([handler(join,{token}),handler(join,{token})]);
  expect([one.status,two.status].sort()).toEqual([200,403]);
  const list=await handler(path,undefined,cookie);
  expect(list.status).toBe(200);
  const text=await list.text();
  expect(text).toContain("standby");
  for(const value of ["token_hash",token,config.FLEET_KEY,await nodeKey(config,{id,generation:1})])expect(text).not.toContain(value)
});
async function enroll(host=fields.host){
  const {id,token}=await newNode(db,{...fields,host},config);
  const path="/api/portal/nodes/"+id;
  await nodeEndpoint(db,config,id,"join",request(path),JSON.stringify({token}));
  const key=await nodeKey(config,{id,generation:1});
  const stamp=Date.now()-10000;
  const beat=async(tx=10,at=stamp)=>{
    const data={version:release,tx,rx:20,ready:true,cpu:10,ram:25,sessions:0};
    const r=request(path+"/heartbeat",data);
    r.headers.set("X-PN-Time",String(at));
    r.headers.set("X-PN-Auth",await mac(key,"beat:"+id+":"+at+":"+JSON.stringify(data)));
    return handlePortal(r,config)
  };
  expect((await beat()).status).toBe(200);
  return {id,key,beat,stamp}
}
async function activate(host=fields.host){
  const n=await enroll(host);
  await db.prepare("UPDATE pn_nodes SET checked=unixepoch(),rtt=12 WHERE id=?").bind(n.id).run();
  await manage(db,config,{id:n.id,action:"activate",revision:2});
  expect(await (await n.beat(10,n.stamp+11000)).json()).toMatchObject({accept:true});
  return n
}
const enable=(mode="vps")=>manage(db,config,{action:"policy",revision:0,...defaults,mode});
it("checks heartbeats, idle proof, replay, host deltas, policy conflicts, drain, rotation and revoke",async()=>{
  await expect(enable()).rejects.toThrow(/Activate/);
  const {id,beat,stamp}=await enroll();
  expect((await beat()).status).toBe(409);
  expect((await beat(1,stamp-40000)).status).toBe(403);
  const action=(action:string,revision:number)=>manage(db,config,{id,action,revision});
  await expect(action("activate",2)).rejects.toThrow(/probe/);
  await db.prepare("UPDATE pn_nodes SET checked=unixepoch(),rtt=12").run();
  await action("activate",2);
  await expect(enable()).rejects.toThrow(/heartbeat/);
  await beat(10,stamp+11000);await enable();
  await expect(enable()).rejects.toThrow(/Refresh/);
  await expect(action("rotate",3)).rejects.toThrow(/Drain/);
  expect(await (await beat(150,stamp+12000)).json()).toEqual({accept:true,max:500});
  await beat(50,stamp+14000);
  expect((await overview(db,config)).nodes[0].used).toBe(190);
  await action("drain",3);
  expect(await (await beat(60,stamp+16000)).json()).toMatchObject({accept:false});
  await action("rotate",4);expect((await beat(100,stamp+18000)).status).toBe(403);
  await action("revoke",5);expect((await snapshot(db)).nodes).toHaveLength(0);
  expect((await newNode(db,fields,config)).id).not.toBe(id)
});
it("keeps direct traffic separate, respects cutoff at 450 GB, excludes stale or busy servers",async()=>{
  const s=table(),n=s.nodes[0];
  expect(rank(s,"u","SIN",now).at(-1)).toBe(null);
  s.policy.mode="off";expect(rank(s,"u","SIN",now)).toEqual([null]);
  s.policy.mode="container";expect(rank(s,"u","SIN",now)[0]).toBe(null);
  s.bytes=450*GB;expect(rank(s,"u","SIN",now)).not.toContain(null);
  s.bytes=0;s.observed=now-670;expect(rank(s,"u","SIN",now)).not.toContain(null);
  s.policy.mode="vps-only";s.observed=now;
  for(const change of [{ram:81},{cpu:80},{speed:430},{sessions:490},{checked:0},{beat_ms:0},{ready:0},{state:"drain" as const},{used:900*GB}]){
    expect(unavailable({...n,...change},s.policy,now)).toBeTruthy()
  }
  s.nodes=[];expect(rank(s,"u","SIN",now)).toEqual([]);
  for(const [route,gb] of [["tcp",4],["doh",1],["vps:"+n.id+":udp",16],["udp",6],["tcp-fallback",2]] as const)
    await db.prepare("INSERT INTO vpn_traffic_hourly VALUES(unixepoch()/3600*3600,?,?,0)").bind(route,gb*GB).run();
  expect((await measureContainer(db,s,now)).bytes).toBe(8*GB);
  expect(await trafficReport(db,{},now)).toMatchObject({container:8*GB,worker:5*GB,vps:16*GB})
});
it("distributes 20k synthetic accounts by region, load, latency and weight with stable affinity",()=>{
  const s=table();s.nodes[1].region="LAX";
  function first(){
    let hits=0;
    for(let i=0;i<20000;i++)if(rank(s,String(i),"SIN",now,new Map())[0]===s.nodes[0])hits++;
    return hits
  }
  const nearby=first();expect(nearby).toBeGreaterThan(12000);expect(nearby).toBeLessThan(14000);
  s.nodes[0].cpu=72;expect(first()).toBeLessThan(nearby);
  s.nodes[0].weight=75;expect(first()).toBeGreaterThan(nearby);
  expect(rank(s,"a","HKG")).toEqual(rank(s,"a","HKG"))
});
it("tries the next candidate before any payload, applies cooldown, and honours cancellation",async()=>{
  const s=table(),history=new Map(),ac=new AbortController();
  const open=vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue("ok");
  expect((await choose(s,"a","SIN",ac.signal,open,history)).value).toBe("ok");
  expect(open).toHaveBeenCalledTimes(2);
  expect(rank(s,"a","SIN",now,history)).not.toContain(open.mock.calls[0][0]);
  const cancelled=vi.fn(async()=>{ac.abort();throw Error()});
  await expect(choose(s,"a","SIN",ac.signal,cancelled,history)).rejects.toThrow();
  expect(cancelled).toHaveBeenCalledTimes(1);
  await expect(signedOpen(config,s.nodes[0],"health",new AbortController().signal,async()=>new Response(null,{status:204}))).rejects.toThrow("Relay unavailable")
});
it("forwards a validated VLESS UDP session through a signed VPS upgrade and settles exactly once",async()=>{
  const {id,key}=await activate();await enable("vps-only");
  const [device,worker]=Object.values(new WebSocketPair()),[remote,backend]=Object.values(new WebSocketPair());
  const [payload,answer]=[Promise.withResolvers<Uint8Array>(),Promise.withResolvers<Uint8Array>()];
  device.binaryType=backend.binaryType="arraybuffer";device.accept();backend.accept();
  const frames:Uint8Array[]=[];
  backend.addEventListener("message",e=>{
    const data=new Uint8Array(e.data as ArrayBuffer);frames.push(data);
    if(frames.length===2){payload.resolve(data);backend.send(Uint8Array.of(0,0,0,1,42))}
  });
  device.addEventListener("message",e=>answer.resolve(new Uint8Array(e.data as ArrayBuffer)));
  vi.stubGlobal("fetch",async(url:string,init:RequestInit)=>{
    expect(url).toBe("https://"+fields.host+"/relay");
    expect(init.redirect).toBe("manual");
    const token=new Headers(init.headers).get("X-PN-Auth");
    return new Response(null,{status:101,webSocket:remote,headers:{"X-PN-Proof":await mac(key,"proof:"+token)}})
  });
  const fallback=vi.fn(()=>{throw Error("Unexpected container")});
  const session=serve(worker,db,"8.8.8.8",fallback,null,config,"PNH");
  device.send(Uint8Array.of(0,...uuid.replaceAll("-","").match(/../g)!.map(x=>parseInt(x,16)),0,2,1,187,1,8,8,8,8,0,1,42));
  expect(await payload.promise).toEqual(Uint8Array.of(0,1,42));expect(await answer.promise).toEqual(Uint8Array.of(0,0,0,1,42));
  device.close();await session;
  expect(fallback).not.toHaveBeenCalled();
  expect(frames[0].slice(1,17)).toEqual(Uint8Array.from((await mac(key,"service")).slice(0,32).match(/../g)!,x=>parseInt(x,16)));
  expect(await db.prepare("SELECT * FROM vpn_traffic_hourly").first()).toMatchObject({route:"vps:"+id+":udp-443",uploaded:3,downloaded:5})
});
it("enforces quota, live IP slots, no double settlement, blocked accounts and immediate handoff in a batch",async()=>{
  await db.prepare("UPDATE vpn_manual SET quota_bytes=4194314").run();
  const r=await reserveMany(db,uuid,"8.8.8.8",["a","b","c"]);
  expect([...r.values()].map(x=>x.budget)).toEqual([4194304,10]);
  expect((await reserveMany(db,uuid,"8.8.4.4",["d"])).size).toBe(0);
  const batch=[{id:"a",route:"udp",up:1,down:2},{id:"b",up:0,down:0}];
  await settleMany(db,uuid,batch);await settleMany(db,uuid,batch);
  expect(await db.prepare("SELECT * FROM vpn_meter").first()).toMatchObject({ip:"",used:3});
  expect(await db.prepare("SELECT uploaded FROM vpn_traffic_hourly").first("uploaded")).toBe(1);
  expect((await reserveMany(db,uuid,"8.8.4.4",["d"])).size).toBe(1);
  expect((await reserveMany(db,uuid,"8.8.8.8",["e"])).size).toBe(0);
  await db.prepare("UPDATE vpn_manual SET blocked=1").run();
  expect((await reserveMany(db,uuid,"8.8.4.4",["f"])).size).toBe(0)
});
it("guards provisioning with explicit configuration, budget, deduplication and manual review after ambiguous errors",async()=>{
  await activate();await enable();
  const s=await snapshot(db);
  const e={...config,FLEET_DNS_TOKEN:"fixture",FLEET_DNS_ZONE:"0".repeat(32),FLEET_DNS_SUFFIX:"nodes.example.org",
    FLEET_PROVISION_KEY:"q".repeat(32),FLEET_PROVISION_URL:"https://provider.example.org/signup"};
  const send=vi.fn(async()=>new Response(null,{status:503}));
  await provision(db,e,s,now,send);
  const automatic={...s.policy,action:"policy",automatic:true,maxNodes:5,nodeCents:500,monthlyCents:900};
  await expect(manage(db,config,{...automatic,revision:1})).rejects.toThrow(/provider/);
  await manage(db,e,{...automatic,revision:1});
  const low=await snapshot(db);
  await provision(db,e,low,now,send);expect(send).not.toHaveBeenCalled();
  await manage(db,e,{...automatic,monthlyCents:1000,revision:2});
  const within=await snapshot(db);
  await Promise.all([provision(db,e,within,now,send),provision(db,e,within,now,send)]);
  await provision(db,e,within,now+86405,send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await db.prepare("SELECT status FROM pn_requests").first("status")).toBe("review")
});
it("tracks pressure and capacity with no provisioning by default",async()=>{
  expect(parseCounters("bad",1)).toBe(null);
  expect(pressure(parseCounters("250000 1048576 12",1000)!,parseCounters("0 0 0",0)!,0.5,2,24)).toEqual([50,50,50]);
  expect(forecast(Array.from({length:48},(_,i)=>({hour:now-3600*(i+1),mbps:i<24?100:10})),now).projected).toBe(125);
  await activate();await enable();
  vi.stubGlobal("fetch",async()=>new Response(null,{status:500}));
  await monitor(db,config);await monitor(db,config);
  expect(await db.prepare("SELECT count(*) AS n FROM pn_events WHERE kind='availability'").first("n")).toBe(1)
});

it("batches simultaneous requests via a real AccountShard and keeps IP limits on handoff",async()=>{
  const shard=exports.AccountShard.getByName("fixture");
  const ids=Array.from({length:65},()=>crypto.randomUUID());
  const results=await Promise.all(ids.map(id=>shard.reserve(uuid,"8.8.8.8",id)));
  expect(results.filter(Boolean)).toHaveLength(65);
  expect(await shard.reserve(uuid,"8.8.4.4","second")).toBeNull();
  await Promise.all(ids.map(id=>shard.settle(uuid,{id,route:"udp",up:100,down:100})));
  expect(await db.prepare("SELECT * FROM vpn_meter").first()).toMatchObject({used:13000,ip:""});
  expect(await shard.reserve(uuid,"8.8.4.4","second")).toBeTruthy()
});
it("only sends fleet alerts to a paired admin and deduplicates retries",async()=>{
  await db.prepare("INSERT INTO telegram_links VALUES('admin','321',?),('42','123',?)").bind(now-60,now-60).run();
  await db.prepare("INSERT INTO pn_events VALUES ('a','pool','capacity',?,'Check capacity')").bind(now).run();
  const bot={...config,TELEGRAM_BOT_USERNAME:"fixture_bot",TELEGRAM_BOT_TOKEN:"100:"+"x".repeat(32),TELEGRAM_WEBHOOK_SECRET:"z".repeat(32)};
  const send=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({ok:true}));
  await notify(db,bot,now,send);
  await notify(db,bot,now+300,send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(send.mock.calls[0][1]?.body))).toMatchObject({chat_id:"321",text:expect.stringContaining("Check capacity")})
});
it("creates a single DNS-only record for an observed public address when explicitly enabled",async()=>{
  const e={...config,FLEET_DNS_TOKEN:"fixture",FLEET_DNS_ZONE:"0".repeat(32),FLEET_DNS_SUFFIX:"nodes.example.org"};
  const {id,token}=await newNode(db,{...fields,auto_dns:true},e);
  const r=request("/join",{token});r.headers.set("CF-Connecting-IP","8.8.4.4");
  const send=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>Response.json({success:true}));
  vi.stubGlobal("fetch",send);
  await nodeEndpoint(db,e,id,"join",r,JSON.stringify({token}));
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(send.mock.calls[0][1]?.body))).toMatchObject({type:"A",name:id+".nodes.example.org",content:"8.8.4.4",proxied:false})
});

it("honours a single authorized order, applies an idempotency key, and rejects a stale policy",async()=>{
  await activate();await enable("balanced");
  const e={...config,FLEET_DNS_TOKEN:"fixture",FLEET_DNS_ZONE:"0".repeat(32),FLEET_DNS_SUFFIX:"nodes.example.org",
    FLEET_PROVISION_KEY:"q".repeat(32),FLEET_PROVISION_URL:"https://provider.example.org/signup"};
  await manage(db,e,{...defaults,action:"policy",mode:"vps",automatic:true,maxNodes:2,nodeCents:500,monthlyCents:1200,revision:1});
  const within=await snapshot(db);
  const send=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
    const body=String(init?.body),h=new Headers(init?.headers),msg=JSON.parse(body);
    expect(h.get("Idempotency-Key")).toBe(msg.requestId);
    expect(h.get("X-PN-Signature")).toBe(await mac(e.FLEET_PROVISION_KEY,now+"."+body));
    expect(init?.redirect).toBe("manual");
    return Response.json({requestId:msg.requestId,accepted:true,monthlyCents:450})
  });
  await provision(db,e,within,now,send);
  expect(await db.prepare("SELECT status FROM pn_requests").first("status")).toBe("accepted");
  await manage(db,e,{...defaults,action:"policy",revision:2});
  await provision(db,e,within,now+86405,send);
  expect(send).toHaveBeenCalledTimes(1)
});

it("skips the blocked Container, fails closed when no VPS remains and recovers after reset",async()=>{
  const s=table();s.policy.mode="container";s.policy.marginGB=15;s.bytes=435*GB;
  s.nodes[0].ready=0;s.nodes[1].state="drain";
  const open=vi.fn().mockResolvedValue("ok");
  const ac=new AbortController();
  await expect(choose(s,"member","PNH",ac.signal,open,new Map())).rejects.toThrow("No eligible relay");
  expect(open).not.toHaveBeenCalled();
  s.bytes=0;
  expect((await choose(s,"member","PNH",ac.signal,open,new Map())).target).toBeNull()
});

it("keeps Container overload cooldowns local to their shard and rescues a failed canary control connection",async()=>{
  const s=table(),history=new Map(),ac=new AbortController();
  s.policy.mode="container";s.policy.canary=1;
  const open=vi.fn().mockRejectedValueOnce(Error("busy")).mockResolvedValue("ok");
  const chosen=await choose(s,"a","PNH",ac.signal,open,history,"shard-one");
  expect(chosen.target).toBeTruthy();
  expect(rank(s,"a","PNH",now,history,"shard-one")).not.toContain(null);
  expect(rank(s,"a","PNH",now,history,"shard-two")[0]).toBeNull()
});
