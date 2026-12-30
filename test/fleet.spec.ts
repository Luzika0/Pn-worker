import {env,exports} from "cloudflare:workers";
import {notify} from "../src/portal/notifications";
import {it,expect,beforeAll,beforeEach,afterEach,vi} from "vite-plus/test";
import {defaults,GB,mac,nodeKey,release,snapshot,unavailable,time,type RelayNode,type Snapshot} from "../src/fleet/model";
import {manage,newNode,nodeEndpoint,overview} from "../src/fleet/control";
import {forecast,monitor,provision} from "../src/fleet/monitor";
import {parseCounters,pressure} from "../src/fleet/pressure";
import {choose,invalidate,measureContainer,rank,signedOpen,profileFor,learnRoute,learnedRoute,tcpPreference} from "../src/fleet/routing";
import {reserveMany,settleMany} from "../src/network/shard";
import {serve} from "../src/network/gateway";
import {billingPeriod,trafficReport} from "../src/network/traffic";
import {handlePortal} from "../src/portal/http";
import schema from "../schema.sql?raw";
import upgrade from "../upgrade-fleet.sql?raw";
import directUpgrade from "../upgrade-direct.sql?raw";
import {authorizeDirect,directAccount,directOffer,issueDirect,selectDirect} from "../src/fleet/direct";
import {inRollout} from "../src/fleet/routing";
import {sha256} from "../src/portal/crypto";

const db=env.PORTAL_DB,uuid="11111111-1111-4111-8111-111111111111";
const origin="https://portal.example.org";
const config={PORTAL_ORIGIN:origin,PORTAL_DB:db,FLEET_KEY:"a".repeat(64),PORTAL_ADMIN_USERNAME:"admin",PORTAL_ADMIN_PASSWORD:"fixtureOnly1234"};
const fields={name:"East",host:"relay.example.org",region:"SIN",cost:500,mbps:500,allowance:1000,max_sessions:500,billing_day:1,weight:10};
const now=time(),start=billingPeriod(now,1).start;
const active=(id="a".repeat(24))=>({...fields,id,generation:1,allowance:1000*GB,ready:1,beat_ms:now*1000,rtt:25,checked:now,
  state:"active",used:0,cycle:start,cpu:10,ram:20,sessions:0,speed:2,activated:now-300} as RelayNode);
const table=():Snapshot=>({policy:{...defaults,mode:"vps"},observed:now,start,bytes:0,revision:1,nodes:[active(),active("b".repeat(24))]});
const run=async(text:string)=>{await db.batch(text.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|$)/).filter(Boolean).map(x=>db.prepare(x)))};
beforeAll(async()=>{await run(schema);await run(upgrade);await run(upgrade);await run(directUpgrade);await run(directUpgrade)});
beforeEach(async()=>{
  invalidate(db);
  for(const name of ["pn_udp_retries","pn_relay_quality","pn_tcp_pending","pn_tcp_retries","pn_tcp_handoffs","pn_requests","pn_events","pn_nodes","pn_capacity","pn_policy","vpn_traffic_hourly","vpn_leases","vpn_meter","vpn_manual"])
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

it("steers only new TCP sessions after repeated early losses on the same relay",async()=>{
  const s=table();s.policy.mode="container";
  const pref=tcpPreference(s,"member","SIN","shard-a")!;
  const ranked=rank(s,"member","SIN",now,new Map(),"shard-a");
  expect(ranked[0]).toBeNull();
  pref.observe(null,1006,0,400,now);
  pref.observe(null,1006,3,400,now);
  pref.observe(null,1000,0,400,now);
  pref.observe(null,1006,0,6000,now);
  expect(pref.order(ranked,now)).toEqual(ranked);
  pref.observe(null,1006,2,500,now);
  const open=vi.fn(async()=>"ok");
  const result=await choose(s,"member","SIN",new AbortController().signal,open,new Map(),"shard-a",undefined,pref);
  expect(result.target).toBe(ranked[1]);
  expect(open).toHaveBeenCalledTimes(1);
  expect(pref.order(ranked,now+15)).toEqual(ranked);
  expect(pref.order([null],now)).toEqual([null]);
  expect(pref.order([],now)).toEqual([]);
  expect(tcpPreference(s,"member","PNH","shard-a")!.order(ranked,now)).toEqual(ranked);
  expect(tcpPreference(s,"other","SIN","shard-a")!.order(ranked,now)).toEqual(ranked);
  expect(tcpPreference(s,"member","SIN","shard-b")!.order(ranked,now)).toEqual(ranked);
  expect(tcpPreference(s,"member","SIN","shard-a","payment")).toBeUndefined();
  s.policy.gameTarget="container";
  expect(tcpPreference(s,"member","SIN","shard-a","game")).toBeUndefined();
  s.revision++;
  expect(tcpPreference(s,"member","SIN","shard-a")!.order(ranked,now)).toEqual(ranked);
  s.policy.mode="vps-only";
  expect(pref.order(rank(s,"member","SIN",now),now)).not.toContain(null);
  s.policy.mode="off";
  expect(tcpPreference(s,"member","SIN","shard-a")).toBeUndefined();
});

it("honors budget, staged rollout, selected nodes and payment preference without reviving unhealthy relays",async()=>{
  const s=table(),p=s.policy;
  p.games="auto";
  const order=(profile:"payment"|"game")=>rank(s,"case","PNH",now,new Map(),"private",profile);
  expect(profileFor(s,"case","khpay.site",443)).toBe("payment");
  expect(order("payment")[0]).toBeNull();
  p.mode="container";
  s.nodes[0].rtt=450;
  expect(order("game")[0]).toBe(s.nodes[1]);
  p.gameTarget=s.nodes[0].id;
  expect(order("game")[0]).toBe(s.nodes[0]);
  s.nodes[0].state="drain";
  expect(order("game")[0]).toBe(s.nodes[1]);
  p.gameTarget="container";
  expect(order("game")[0]).toBeNull();
  s.bytes=450*GB;
  expect(order("payment")).toEqual([]);
  expect(order("game")).toEqual([s.nodes[1]]);
  s.bytes=0;p.mode="vps-only";
  expect(order("payment")).toEqual([null]);
  expect(profileFor(s,"case","khpay.site",443)).toBe("payment");
  expect(rank(s,"case","PNH",now)).not.toContain(null);
  expect(profileFor(s,"case","notkhpay.site",443)).toBeUndefined();
  expect(profileFor(s,"case","khpay.site.other.net",443)).toBeUndefined();
  expect(profileFor(s,"case","checkout.payway.com.kh",53)).toBeUndefined();
  p.paymentContainer=false;
  expect(profileFor(s,"case","khpay.site",443)).toBeUndefined();
  p.paymentContainer=true;
  p.mode="vps";p.canary=5;
  expect(Array.from({length:100},(_,i)=>profileFor(s,String(i),"roblox.com",443))).toContain(undefined);
  p.canary=100;
  expect(profileFor(s,"case","roblox.com",53)).toBeUndefined();
  learnRoute(db,s,"case","roblox.com","8.8.8.8",10);
  expect(learnedRoute(db,s,"case","8.8.8.8")).toBe("game");
  expect(learnedRoute(db,s,"other","8.8.8.8")).toBeUndefined();
  learnRoute(db,s,"case","other.net","8.8.8.8",10);
  expect(learnedRoute(db,s,"case","8.8.8.8")).toBeUndefined();
  learnRoute(db,s,"case","khpay.site","8.8.8.8",10);s.revision++;
  expect(learnedRoute(db,s,"case","8.8.8.8")).toBeUndefined();
  p.mode="off";expect(profileFor(s,"case","roblox.com",443)).toBeUndefined();
});
it("persists admin game settings and validates manual addresses and selected server",async()=>{
  const {id}=await activate();
  const b={...defaults,action:"policy",revision:0,mode:"vps",games:"manual",gameTarget:id};
  await expect(manage(db,config,b)).rejects.toThrow(/Add at least/);
  const input={...b,gameRules:["MY.GAME.NET"]};
  await expect(manage(db,config,{...input,gameTarget:"0".repeat(24)})).rejects.toThrow(/existing/);
  await manage(db,config,input);
  expect((await snapshot(db)).policy).toMatchObject({gameRules:["my.game.net"],games:"manual",gameTarget:id});
});
it.each([["khpay.site",1],["link.payway.com.kh",2],["game.roblox.com",1],["game.roblox.com",2]] as const)(
 "routes %s command %i on its preferred authenticated backend and settles bytes",async(host,cmd)=>{
  const {id,key}=await activate();
  const game=host.includes("roblox");
  await manage(db,config,{...defaults,action:"policy",revision:0,mode:game?"container":"vps-only",games:"auto"});
  const [device,worker]=Object.values(new WebSocketPair()),[remote,backend]=Object.values(new WebSocketPair());
  device.accept();backend.accept();backend.binaryType="arraybuffer";
  const frames:Uint8Array[]=[];
  const done=Promise.withResolvers<void>();
  backend.addEventListener("message",e=>{
    frames.push(new Uint8Array(e.data as ArrayBuffer));
    if(frames.length===2)done.resolve();
  });
  const stub={fetch:vi.fn(async()=>new Response(null,{status:101,webSocket:remote,headers:{"X-Relay-Key":"ab".repeat(16)}}))};
  const upgrade=vi.fn(async(init:RequestInit)=>{
    const token=new Headers(init.headers).get("X-PN-Auth");
    return new Response(null,{status:101,webSocket:remote,headers:{"X-PN-Proof":await mac(key,"proof:"+token)}})
  });
  vi.stubGlobal("fetch",async(url:string,init:RequestInit)=>url.endsWith("/relay")?upgrade(init):
    Response.json({Answer:[{type:1,data:"8.8.4.4"}]}));
  const useRelay=vi.fn((_id:string,_primary?:boolean)=>stub as unknown as ReturnType<Parameters<typeof serve>[3]>);
  const session=serve(worker,db,"8.8.8.8",useRelay,null,{...config,RELAY_INSTANCE_COUNT:"8"},"PNH");
  device.send(Uint8Array.of(0,...uuid.replaceAll("-","").match(/../g)!.map(x=>parseInt(x,16)),0,cmd,1,187,2,host.length,...new TextEncoder().encode(host),0,1,42));
  try{await Promise.race([done.promise,session])}finally{device.close();await session}
  expect(stub.fetch).toHaveBeenCalledTimes(game?0:1);
  if(!game)expect(useRelay).toHaveBeenCalledWith(uuid,true);
  expect(upgrade).toHaveBeenCalledTimes(game?1:0);
  expect(frames[0].slice(18)).toEqual(Uint8Array.of(cmd,1,187,1,8,8,4,4));
  expect(frames[1]).toEqual(Uint8Array.of(0,1,42));
  expect(await db.prepare("SELECT route,uploaded FROM vpn_traffic_hourly").first()).toMatchObject({
    route:(game?"vps:"+id+":":"")+(cmd===1?"tcp-fallback":"udp-443"),uploaded:3
  })
});

it("cannot downgrade payment traffic on a failed Container, cooldown or stale budget",async()=>{
  const s=table();
  const open=vi.fn(async()=>{throw Error("unavailable")});
  const history=new Map();
  const connect=()=>choose(s,"case","SIN",new AbortController().signal,open,history,"primary","payment");
  for(const mode of ["vps","vps-only","balanced","container"]){
    s.policy.mode=mode;
    history.clear();open.mockClear();
    await expect(connect()).rejects.toThrow("Relay unavailable");
    expect(open).toHaveBeenCalledExactlyOnceWith(null,expect.anything());
    await expect(connect()).rejects.toThrow("No eligible relay");
    expect(open).toHaveBeenCalledTimes(1);
    history.clear();
    expect(rank({...s,observed:now-900},"case","SIN",now,history,"primary","payment")).toEqual([]);
  }
});

it("counts a failed burst once and admits a single retry until the backend recovers",async()=>{
  const s=table(),history=new Map(),signal=new AbortController().signal;
  s.policy.mode="vps-only";s.nodes.length=1;
  const id=s.nodes[0].id;
  const gate=Promise.withResolvers<string>();
  const dial=vi.fn(()=>gate.promise);
  const session=()=>choose(s,"member","PNH",signal,dial,history);
  const burst=Promise.allSettled(Array.from({length:32},session));
  expect(dial).toHaveBeenCalledTimes(32);
  gate.reject(Error("offline"));
  expect((await burst).filter(r=>r.status==="rejected")).toHaveLength(32);
  expect(history.get(id)).toMatchObject({failures:1});
  await expect(session()).rejects.toMatchObject({message:"No eligible relay",retryAfter:expect.any(Number)});
  expect(dial).toHaveBeenCalledTimes(32);
  history.get(id).until=time()-1;
  const trial=Promise.withResolvers<string>();
  dial.mockImplementation(()=>trial.promise);
  const first=session();
  const peers=await Promise.allSettled(Array.from({length:20},session));
  expect(peers.every(r=>r.status==="rejected")).toBe(true);
  expect(dial).toHaveBeenCalledTimes(33);
  trial.reject(Error("offline"));
  await expect(first).rejects.toThrow("Relay unavailable");
  expect(history.get(id)).toMatchObject({failures:2});
  expect(history.get(id).until).toBeGreaterThanOrEqual(time()+3);
  history.get(id).until=time()-1;
  dial.mockResolvedValue("ready");
  expect((await session()).value).toBe("ready");
  expect(history.get(id)).toMatchObject({failures:0,until:0});
});

it("rechecks a fallback chosen before a failure and releases cancelled trial reservations",async()=>{
  const s=table(),history=new Map(),ac=new AbortController();
  s.policy.mode="vps-only";
  const [first,second]=rank(s,"a","SIN",now,history);
  const dial=vi.fn(async()=>{
    history.set(second!.id,{failures:1,until:time()+5,latency:0});
    throw Error("offline");
  });
  await expect(choose(s,"a","SIN",ac.signal,dial,history)).rejects.toThrow("Relay unavailable");
  expect(dial).toHaveBeenCalledTimes(1);
  const prior={failures:1,until:time()-1,latency:0};
  history.set(first!.id,prior);
  await expect(choose(s,"a","SIN",ac.signal,async()=>{ac.abort();throw Error()},history)).rejects.toThrow();
  expect(history.get(first!.id)).toBe(prior);
  expect(rank(s,"a","SIN",time(),history)).toEqual([first]);
});

it("ignores an old failed dial after recovery and keeps a different backend available during a trial",async()=>{
  const s=table(),history=new Map(),signal=new AbortController().signal;
  s.policy.mode="vps-only";
  const [first,second]=rank(s,"a","SIN",now,history);
  const delayed=Promise.withResolvers<string>();
  const late=choose(s,"a","SIN",signal,()=>delayed.promise,history);
  history.set(first!.id,{failures:1,until:time()-1,latency:0});
  const recovering=Promise.withResolvers<string>();
  const probe=choose(s,"a","SIN",signal,()=>recovering.promise,history);
  const other=await choose(s,"a","SIN",signal,async()=>"fine",history);
  expect(other.target).toBe(second);
  recovering.resolve("ready");await probe;
  delayed.reject(Error("old failure"));
  await expect(late).rejects.toThrow();
  expect(history.get(first!.id).failures).toBe(0);
});

it("selects upgraded healthy nodes only and keeps the two rollouts independent",async()=>{
  const s=table();
  const [a,b]=s.nodes;a.version=b.version=release;
  expect(await selectDirect(s,uuid,"SIN")).toBeUndefined();
  s.policy.directRollout=100;
  b.version="0".repeat(40);
  expect(await selectDirect(s,uuid,"SIN")).toBe(a);
  a.cpu=99;expect(await selectDirect(s,uuid,"SIN")).toBeUndefined();
  b.version=release;expect(await selectDirect(s,uuid,"SIN")).toBe(b);
  b.state="drain";expect(await selectDirect(s,uuid,"SIN")).toBeUndefined();
  expect(inRollout("reader",uuid,0)).toBe(false);
  expect(inRollout("reader",uuid,100)).toBe(true);
  const group=Array.from({length:1000},(_,i)=>uuid+i);
  const canary=group.filter(u=>inRollout("reader",u,5));
  expect(canary.length).toBeGreaterThan(25);expect(canary.length).toBeLessThan(80);
  expect(canary.every(u=>inRollout("reader",u,25))).toBe(true);
  expect(canary.some(u=>!inRollout("direct",u,5))).toBe(true);
});
it("binds aliases to the node and generation, checks proof, meters direct traffic and releases the live IP",async()=>{
  const {id,key,beat}=await activate();
  expect(await directOffer(db,config,uuid)).toBe(false);
  await manage(db,config,{...defaults,mode:"vps",action:"policy",revision:0,directRollout:100});
  expect(await (await beat(10,Date.now()+3000)).json()).toMatchObject({accept:true});
  invalidate(db);
  expect(await directOffer(db,config,uuid)).toBe(true);
  const result=await issueDirect(db,config,uuid,"SIN");
  expect(result.link).not.toContain(uuid);expect(result.image).toMatch(/^data:image/);
  const url=new URL(result.link),alias=url.username;
  expect(url.searchParams.get("host")).toBe(new URL(origin).hostname);expect(url.searchParams.get("path")).toBe("/hybrid/"+id);
  expect((await issueDirect(db,config,uuid,"SIN")).link).toBe(result.link);
  const card=await issueDirect(db,config,uuid,"SIN","Blue Sky · Dara");
  expect(decodeURIComponent(card.link.split("#")[1])).toBe("Blue Sky · Dara · Hybrid");
  expect(card.server).toBe(fields.region);
  const ip="8.8.4.4",stamp=String(Date.now());
  const auth=await mac(key,["direct",id,stamp,ip].join(":"));
  const req=new Request(origin+"/api/portal/nodes/"+id+"/direct",{headers:{
    Upgrade:"websocket","X-PN-Auth":auth,"X-PN-Peer":ip,"X-PN-Time":stamp}});
  const access=await authorizeDirect(req,db,config,id);
  expect(access?.node).toBe(id);
  req.headers.set("X-PN-Peer","8.8.8.8");
  expect(await authorizeDirect(req,db,config,id)).toBeNull();
  await expect(directAccount(db,uuid,access!)).rejects.toThrow("blocked");
  await expect(directAccount(db,alias,{...access!,generation:2})).rejects.toThrow("blocked");
  await expect(directAccount(db,alias,{...access!,node:"0".repeat(24)})).rejects.toThrow("blocked");
  const [device,worker]=Object.values(new WebSocketPair());
  device.accept();
  const messages:string[]=[];
  const host=new TextEncoder().encode("downloads.example.org");
  const payload=Uint8Array.of(0,...alias.replaceAll("-","").match(/../g)!.map(x=>parseInt(x,16)),0,1,1,187,2,host.length,...host);
  vi.stubGlobal("fetch",async()=>Response.json({Status:0,Answer:[{TTL:30,type:1,data:"8.8.8.8"}]}));
  device.addEventListener("message",e=>{
    const text=e.data as string;messages.push(text);
    if(messages.length===1){
      void mac(key,"prove:"+auth+":"+text).then(proof=>{
        device.send(new TextEncoder().encode(proof));device.send(payload)
      })
    }else if(messages.length===2){
      const grant=JSON.parse(text);
      device.send(new TextEncoder().encode(JSON.stringify({kind:"end",id:grant.lease.id,up:132,down:456})))
    }
  });
  const fallback=vi.fn(()=>{throw Error("unexpected container")});
  await serve(worker,db,ip,fallback,null,config,"SIN",undefined,access!);
  expect(JSON.parse(messages[1])).toMatchObject({kind:"tcp",ip:"8.8.8.8",port:443});
  expect(fallback).not.toHaveBeenCalled();
  expect(await db.prepare("SELECT ip,used FROM vpn_meter WHERE uuid=?").bind(uuid).first()).toMatchObject({ip:"",used:588});
  expect(await db.prepare("SELECT * FROM vpn_traffic_hourly").first()).toMatchObject({route:"vps:"+id+":tcp",uploaded:132,downloaded:456});
  await db.prepare("UPDATE pn_nodes SET state='drain' WHERE id=?").bind(id).run();
  await expect(directAccount(db,alias,access!)).rejects.toThrow("blocked");
  invalidate(db);expect(await directOffer(db,config,uuid)).toBe(false);
});
it("refuses new hybrid profiles even with a legacy rollout",async()=>{
  const {beat}=await activate();
  await manage(db,config,{...defaults,mode:"vps",action:"policy",revision:0,directRollout:100});
  await beat(10,Date.now()+3000);invalidate(db);
  const own=crypto.randomUUID(),token="e".repeat(64);
  await db.prepare("INSERT INTO portal_members(telegram_sub,display_name,created_at) VALUES('2345','Test',unixepoch())").run();
  await db.prepare("INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at) VALUES('2345',?,'1m',unixepoch()+8000)").bind(own).run();
  await db.prepare("INSERT INTO portal_sessions VALUES(?,'user','2345',unixepoch()+600)").bind(await sha256(token)).run();
  const path="/api/portal/direct-profile",cookie="__Host-pn_session="+token;
  const post=(c:string)=>handlePortal(request(path,{uuid},c),{...config,GATEWAY_MODE:"managed"});
  expect((await post("")).status).toBe(401);
  const res=await post(cookie);
  expect(res.status).toBe(409);
  expect(await db.prepare("SELECT 1 FROM pn_direct_profiles WHERE uuid=?").bind(own).first()).toBeNull();
  await db.prepare("UPDATE portal_managed SET blocked=1 WHERE uuid=?").bind(own).run();
  expect((await post(cookie)).status).toBe(409);
});

import {hybridAccount,hybridUpgrade} from "../src/fleet/hybrid";

it("hands an authenticated hybrid socket through without copying application frames",async()=>{
  const {id,key,beat}=await activate();
  await manage(db,config,{...defaults,mode:"vps",action:"policy",revision:0,directRollout:100});
  await beat(10,Date.now()+3000);invalidate(db);
  const peer="8.8.4.4";
  const [client,remote]=Object.values(new WebSocketPair());
  const result=await hybridUpgrade(db,config,id,peer,true,async (input,init)=>{
    expect(input).toBe("https://"+fields.host+"/hybrid");
    const headers=new Headers(init!.headers),token=headers.get("X-PN-Auth")!;
    const [at,nonce,signature]=token.split(".");
    expect(signature).toBe(await mac(key,["hybrid",peer,id,at,nonce].join(":")));
    expect(headers.get("X-PN-Peer")).toBe(peer);
    expect(headers.has("cookie")).toBe(false);
    expect(init!.redirect).toBe("manual");
    return new Response(null,{status:101,headers:{"X-PN-Proof":await mac(key,"proof:"+token)},webSocket:client});
  });
  if(!(result instanceof Response))throw Error("missing native upgrade");
  expect(result.status).toBe(101);
  expect(result.headers.has("X-PN-Proof")).toBe(false);
  const socket=result.webSocket!;
  socket.accept();remote.accept();
  const data=new Promise<unknown>(resolve=>remote.addEventListener("message",e=>resolve(e.data),{once:true}));
  socket.send("native");
  expect(await data).toBe("native");
  remote.close(1000);socket.close(1000)
});

it("uses Worker admission on an unavailable hybrid route and rejects foreign or rotated aliases",async()=>{
  const {id,beat}=await activate();
  const fail=vi.fn(async()=>new Response("unable",{status:503}));
  expect(await hybridUpgrade(db,config,id,"8.8.4.4",true,fail)).toBeNull();
  expect(fail).not.toHaveBeenCalled();
  await manage(db,config,{...defaults,mode:"vps",action:"policy",revision:0,directRollout:100});
  await beat(10,Date.now()+3000);invalidate(db);
  const alias=new URL((await issueDirect(db,config,uuid,"SIN")).link).username;
  const route=await hybridUpgrade(db,config,id,"8.8.4.4",true,fail);
  if(!route||route instanceof Response)throw Error("expected backup");
  expect(await hybridAccount(db,alias,route)).toBe(uuid);
  await expect(hybridAccount(db,uuid,route)).rejects.toThrow("blocked");
  const [ws,other]=Object.values(new WebSocketPair());other.accept();
  expect(await hybridUpgrade(db,config,id,"8.8.4.4",true,async()=>new Response(null,{
    status:101,webSocket:ws,headers:{"X-PN-Proof":"bad"}
  }))).toEqual(route);
  other.close(1000);
  await db.prepare("UPDATE pn_nodes SET state='drain' WHERE id=?").bind(id).run();
  invalidate(db);
  expect(await hybridUpgrade(db,config,id,"8.8.4.4",true,fail)).toEqual(route);
  expect(fail).toHaveBeenCalledTimes(1);
  expect(await hybridAccount(db,alias,route)).toBe(uuid);
  await db.prepare("UPDATE pn_nodes SET generation=generation+1 WHERE id=?").bind(id).run();
  await expect(hybridAccount(db,alias,route)).rejects.toThrow("blocked")
});

it("applies the signed installed limit even when the dashboard advertises more",async()=>{
  const {id,key}=await activate();
  const path="/api/portal/nodes/"+id;
  const at=Date.now()+6000;
  const raw=JSON.stringify({version:release,ready:true,sessions:90,installedLimit:100,cpu:1,ram:20,tx:33,rx:30});
  const req=new Request(origin+path+"/heartbeat",{headers:{"X-PN-Time":String(at),
    "X-PN-Auth":await mac(key,"beat:"+id+":"+at+":"+raw)}});
  expect(await nodeEndpoint(db,config,id,"heartbeat",req,raw)).toMatchObject({accept:false});
  const state=await snapshot(db);
  expect(state.nodes[0]).toMatchObject({installed_limit:100,max_sessions:500});
  expect(unavailable(state.nodes[0],state.policy,time())).toBe("busy");
  const stamp=Date.now().toString();
  const query=new Request(origin+path+"/release",{headers:{"X-PN-Time":stamp,
    "X-PN-Auth":await mac(key,"update:"+id+":"+stamp)}});
  expect(await nodeEndpoint(db,config,id,"release",query,"")).toEqual({release:null});
  await db.prepare("UPDATE pn_nodes SET target=?,state='drain',changed=unixepoch()-90,sessions=0 WHERE id=?").bind(release,id).run();
  expect(await nodeEndpoint(db,config,id,"release",query,"")).toMatchObject({release,limit:500,
    capacityProof:await mac(key,"capacity:"+stamp+":"+release+":500")})
});

it("targets a customer with zero general rollout and rechecks exceptions on both alias paths",async()=>{
  const {id,beat,key}=await activate();
  const base={...defaults,mode:"vps",action:"policy",tcpRollout:79};
  const other="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const include={uuid,choice:"include"};
  const hash=await sha256(uuid);
  const manual={...base,hybridManual:true,hybridAssignment:include,revision:0};
  await manage(db,config,manual);
  await expect(manage(db,config,manual)).rejects.toThrow(/Refresh/);
  const t=Date.now();
  expect(await (await beat(10,t+3000)).json()).not.toHaveProperty("direct");
  invalidate(db);
  const view=await overview(db,config);
  expect(view.policy).toMatchObject({hybridManual:true,directRollout:0,tcpRollout:79});
  expect(view.hybridRules).toEqual({[hash]:"include"});
  expect(JSON.stringify(view)).not.toContain(uuid);
  expect(await directOffer(db,config,uuid)).toBe(true);
  expect(await directOffer(db,config,other)).toBe(false);
  await expect(issueDirect(db,config,other,"SIN")).rejects.toThrow(/regular profile/);
  const alias=new URL((await issueDirect(db,config,uuid,"SIN")).link).username;
  const ip="8.8.4.4",stamp=String(t),auth=await mac(key,["direct",id,stamp,ip].join(":"));
  const req=new Request(origin+"/api/portal/nodes/"+id+"/direct",{headers:{
    Upgrade:"websocket","X-PN-Auth":auth,"X-PN-Peer":ip,"X-PN-Time":stamp}});
  async function verify(ok:boolean){
    const backup=await hybridUpgrade(db,config,id,ip,false);
    const node=await authorizeDirect(req,db,config,id);
    if(!backup||backup instanceof Response||!node)throw Error("missing hybrid route");
    for(const account of [()=>directAccount(db,alias,node),()=>hybridAccount(db,alias,backup)]){
      if(ok)expect(await account()).toBe(uuid);
      else await expect(account()).rejects.toThrow("blocked")
    }
  }
  await verify(true);
  await manage(db,config,{...base,revision:1,directRollout:100,hybridAssignment:{uuid,choice:"exclude"}});
  await beat(20,t+5000);invalidate(db);
  expect(await directOffer(db,config,uuid)).toBe(false);
  expect(await directOffer(db,config,other)).toBe(true);
  await verify(false);
  // Other admin editors cannot silently clear the saved list.
  await manage(db,config,{...base,revision:2,directRollout:87,hybridRules:{[hash]:"include"}});
  expect((await snapshot(db)).policy.hybridRules).toEqual({[hash]:"exclude"});
  await manage(db,config,{...base,revision:3,directRollout:100,hybridAssignment:{key:hash,choice:"auto"}});
  await beat(30,t+7000);invalidate(db);
  await verify(true);
  expect((await snapshot(db)).policy.hybridRules).toEqual({});
  await manage(db,config,{...base,revision:4,directRollout:0,hybridAssignment:include});
  expect(await hybridUpgrade(db,config,id,ip,false)).toBeNull();
  expect(await authorizeDirect(req,db,config,id)).toBeNull();
  expect(await directOffer(db,config,uuid)).toBe(false);
});
it("rejects unsupported percentages, malformed assignments and unknown accounts without changing policy",async()=>{
  const b={...defaults,action:"policy",revision:0};
  for(const n of [-1,100.1,25.5,101,"99"]){
    await expect(manage(db,config,{...b,directRollout:n})).rejects.toThrow();
    await expect(manage(db,config,{...b,tcpRollout:n})).rejects.toThrow()
  }
  for(const hybridAssignment of [{uuid,choice:"force"},{uuid:"invalid",choice:"include"},
      {uuid:crypto.randomUUID(),choice:"include"},{key:"__proto__",choice:"auto"}])
    await expect(manage(db,config,{...b,hybridAssignment})).rejects.toThrow();
  expect((await snapshot(db)).revision).toBe(0)
});
it("expands hybrid coverage monotonically above 25 percent and preserves routing and health gates",async()=>{
  const s=table(),p=s.policy;
  const n=s.nodes[0];n.version=release;
  const sample=Array.from({length:1000},(_,i)=>uuid+i);
  const selected=(percent:number)=>sample.filter(u=>inRollout("direct",u,percent));
  for(const x of [26,50,73,90,100]){
    expect(selected(x).length).toBeGreaterThan(selected(25).length);
    expect(selected(25).every(u=>inRollout("direct",u,x))).toBe(true)
  }
  p.directRollout=1;
  const picked=sample.find(u=>!inRollout("direct",u,1))!;
  p.hybridRules={[await sha256(picked)]:"include"};
  expect(await selectDirect(s,picked,"SIN")).toBe(n);
  n.cpu=98;expect(await selectDirect(s,picked,"SIN")).toBeUndefined();
  n.cpu=1;p.mode="off";expect(await selectDirect(s,picked,"SIN")).toBeUndefined()
});

it("shows measured TCP offload separately from profile eligibility, UDP and older traffic",async()=>{
  expect((await overview(db,config)).tcpHour).toEqual({offloaded:0,total:0});
  const {id}=await activate();
  const vps="vps:"+id+":";
  for(const [route,n] of [["tcp",60],[vps+"tcp",18],[vps+"tcp-fallback",10],["tcp-fallback",4],
    [vps+"udp",500],["doh",300],["xudp",400]] as const){
    await db.prepare("INSERT INTO vpn_traffic_hourly VALUES(unixepoch()/3600*3600,?,?,2)").bind(route,n).run()
  }
  await db.prepare("INSERT INTO vpn_traffic_hourly VALUES(unixepoch()/3600*3600-3600,?,10000,10)").bind(vps+"tcp").run();
  const view=await overview(db,config);
  expect(view.tcpHour).toEqual({offloaded:20,total:100});
  expect(view.nodes[0].tcpOffloaded).toBe(20)
});
it("allows an emergency hybrid pause without relaxing the relay activation check during an outage",async()=>{
  await activate();
  const policy={...defaults,mode:"vps",action:"policy"};
  await manage(db,config,{...policy,revision:0,directRollout:65});
  await db.prepare("UPDATE pn_nodes SET ready=0").run();
  await expect(manage(db,config,{...policy,revision:1,mode:"vps-only"})).rejects.toThrow(/healthy relay/);
  await manage(db,config,{...policy,revision:1});
  expect((await snapshot(db)).policy.directRollout).toBe(0)
});

import {automaticUpgrade,autoAllowed,consumeTicket} from "../src/fleet/hybrid";

it("splits existing links independently of aliases and only redeems a handoff once for its original IP",async()=>{
  const {id,key,beat}=await activate();
  const p={...defaults,mode:"vps",action:"policy",revision:0,vpsTcpPercent:70,autoNodes:[id+":1"]};
  for(const change of [{vpsTcpPercent:101},{vpsTcpPercent:-1},{vpsTcpPercent:0.5},{autoNodes:[]},{autoNodes:[id+":2"]}])
    await expect(manage(db,config,{...p,...change})).rejects.toThrow();
  await manage(db,config,p);
  expect(await (await beat(10,Date.now()+3500)).json()).not.toHaveProperty("direct");
  invalidate(db);
  const ip="2606:4700:4700::1111";
  let ticket="";
  const [client,remote]=Object.values(new WebSocketPair());
  const send=vi.fn(async (_url:RequestInfo|URL,init?:RequestInit)=>{
    const headers=new Headers(init!.headers);
    ticket=headers.get("X-PN-Peer")!;
    const token=headers.get("X-PN-Auth")!;
    return new Response(null,{status:101,headers:{"X-PN-Proof":await mac(key,"proof:"+token)},webSocket:client})
  });
  expect(await automaticUpgrade(db,config,ip,"SIN",send,.7)).toBeNull();
  expect(send).not.toHaveBeenCalled();
  const result=await automaticUpgrade(db,config,ip,"SIN",send,.69999);
  expect(result?.status).toBe(101);
  expect(ticket).toMatch(/^fd71:/);
  expect(ticket).not.toBe(ip);
  result!.webSocket!.accept();remote.accept();remote.close(1000);result!.webSocket!.close(1000);
  const stamp=Date.now().toString();
  const requestFor=async(peer:string)=>new Request(origin+"/api/portal/nodes/"+id+"/direct",{headers:{
    Upgrade:"websocket","X-PN-Time":stamp,"X-PN-Peer":peer,
    "X-PN-Auth":await mac(key,["direct",id,stamp,peer].join(":"))}});
  expect(await authorizeDirect(await requestFor(ip),db,config,id)).toBeNull();
  expect(await authorizeDirect(await requestFor(ticket),db,config,id)).toMatchObject({node:id,ip:ticket});
  await db.prepare("UPDATE pn_nodes SET cpu=98").run();invalidate(db);
  expect(await authorizeDirect(await requestFor(ticket),db,config,id)).toMatchObject({gatewayOnly:true});
  expect(await authorizeDirect(await requestFor(ip),db,config,id)).toBeNull();
  await db.prepare("UPDATE pn_nodes SET cpu=10").run();invalidate(db);
  await expect(consumeTicket(db,ticket,id,2)).rejects.toThrow("blocked");
  await expect(consumeTicket(db,ticket,"e".repeat(24),1)).rejects.toThrow("blocked");
  expect(await consumeTicket(db,ticket,id,1)).toBe(ip);
  await expect(consumeTicket(db,ticket,id,1)).rejects.toThrow("blocked");
  await db.prepare("INSERT INTO pn_tcp_handoffs VALUES(?,?,1,?,unixepoch()-1)").bind(ticket,id,ip).run();
  await expect(consumeTicket(db,ticket,id,1)).rejects.toThrow("blocked");
  await db.prepare("UPDATE pn_tcp_handoffs SET expires=unixepoch()+20").run();
  await db.prepare("UPDATE pn_nodes SET state='drain'").run();
  await expect(consumeTicket(db,ticket,id,1)).rejects.toThrow("blocked");
  await manage(db,config,{...p,revision:1,vpsTcpPercent:0});
  expect(await automaticUpgrade(db,config,ip,"SIN",send,0)).toBeNull();
  expect(send).toHaveBeenCalledTimes(1)
});

it("hides extra profiles during automatic routing, keeps old aliases and honors per-account exclusions",async()=>{
  const {id,beat}=await activate();
  const p={...defaults,mode:"vps",action:"policy",revision:0,vpsTcpPercent:100,autoNodes:[id+":1"],directRollout:100};
  await manage(db,config,p);
  await beat(10,Date.now()+3000);invalidate(db);
  const s=await snapshot(db);
  expect(await directOffer(db,config,uuid)).toBe(false);
  expect((await selectDirect(s,uuid,"SIN"))?.id).toBe(id);
  expect(await autoAllowed(s.policy,uuid)).toBe(true);
  await manage(db,config,{...p,revision:1,hybridAssignment:{uuid,choice:"exclude"}});
  expect(await autoAllowed((await snapshot(db)).policy,uuid)).toBe(false);
  await db.prepare("UPDATE pn_nodes SET generation=generation+1,beat_ms=(unixepoch()+5)*1000").run();
  invalidate(db);
  const send=vi.fn();
  expect(await automaticUpgrade(db,config,"8.8.8.8","SIN",send,0)).toBeNull();
  expect(send).not.toHaveBeenCalled()
});

import {timeoutHint,severeBurst,retryBurst,routingTable} from "../src/fleet/routing";
import {acquirePending,releasePending,pendingScope,retryToken,checkRetry,recordTimeout,recovered,waitForRetry} from "../src/network/tcp-retry";

it("routes a reconnect burst locally without exposing client hints or changing the target",async()=>{
  const {id,beat}=await activate();
  const ip="8.8.4.4";
  await manage(db,config,{...defaults,mode:"vps",action:"policy",revision:0,vpsTcpPercent:90,autoNodes:[id+":1"]});
  await beat(10,Date.now()+3500);
  const lease=(i:number)=>db.prepare(`INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget)
    VALUES(?,?,1,1,?,unixepoch()+30,100)`).bind("lease"+i,uuid,ip);
  await db.batch(Array.from({length:17},(_,i)=>lease(i)));
  await db.prepare("UPDATE vpn_leases SET spent=0,ip='' WHERE id NOT IN ('lease0','lease1')").run();
  invalidate(db);
  expect(retryBurst(await routingTable(db),ip)).toBe(false);
  await db.prepare("UPDATE vpn_leases SET spent=0,ip='' WHERE id='lease1'").run();
  invalidate(db);
  const s=await routingTable(db);
  expect(retryBurst(s,ip)).toBe(true);
  expect(severeBurst(s,ip,uuid)).toBe(false);
  await db.batch(Array.from({length:80},(_,i)=>lease(i+17)));
  await db.prepare("UPDATE vpn_leases SET spent=0,ip='' WHERE spent IS NULL AND id!='lease0'").run();
  invalidate(db);
  const high=await routingTable(db);
  expect(severeBurst(high,ip,uuid)).toBe(true);
  expect(severeBurst(high,ip,crypto.randomUUID())).toBe(false);
  expect(retryBurst(s,ip,uuid)).toBe(true);
  expect(retryBurst(s,ip,crypto.randomUUID())).toBe(false);
  expect(retryBurst(s,"8.8.8.8")).toBe(false);
  const send=vi.fn();
  expect(await automaticUpgrade(db,config,ip,"SIN",send,0)).toBeNull();
  expect(send).not.toHaveBeenCalled();
  expect(s.policy.vpsTcpPercent).toBe(90);
  for(const view of [s,await overview(db,config)]){
    expect(JSON.stringify(view)).not.toContain(ip);
    expect(JSON.stringify(view)).not.toContain(uuid)
  }
  await db.prepare("UPDATE vpn_leases SET deadline=unixepoch() WHERE spent=0").run();
  invalidate(db);
  expect(retryBurst(await routingTable(db),ip)).toBe(false)
});

it("backs off only a repeatedly timed-out target and permits one recovery dial",async()=>{
  const make=(u=uuid,ip="8.8.8.8",port=443,ips=["8.8.4.4","1.1.1.1"])=>retryToken(config.FLEET_KEY,u,ip,"example.com",port,ips);
  const key=await make();
  expect(key).toBe(await make(uuid,"8.8.8.8",443,["1.1.1.1","8.8.4.4"]));
  for(let i=0;i<3;i++){
    expect((await checkRetry(db,key)).wait).toBe(0);
    await recordTimeout(db,key)
  }
  expect((await checkRetry(db,key)).wait).toBeGreaterThan(0);
  for(const token of [await make(crypto.randomUUID()),await make(uuid,"1.1.1.1"),await make(uuid,"8.8.8.8",80),
    await make(uuid,"8.8.8.8",443,["1.1.1.1"])]){
    expect(await checkRetry(db,token)).toEqual({wait:0,known:false})
  }
  await db.prepare("UPDATE pn_tcp_retries SET retry=unixepoch()-1").run();
  const attempts=await Promise.all([checkRetry(db,key),checkRetry(db,key),checkRetry(db,key)]);
  expect(attempts.filter(a=>!a.wait)).toHaveLength(1);
  await recovered(db,key);
  expect((await checkRetry(db,key)).known).toBe(false);
  await recordTimeout(db,key);
  await db.prepare("UPDATE pn_tcp_retries SET failures=3,retry=unixepoch()+10,expires=unixepoch()-1").run();
  expect((await checkRetry(db,key)).wait).toBe(0);
  const controller=new AbortController(),wait=waitForRetry(10,controller.signal);
  controller.abort();
  await wait
});

it("bounds only pending handshakes during extreme bursts and frees expired permits",async()=>{
  const ip="8.8.4.4";
  const scope=await pendingScope(config.FLEET_KEY,uuid,ip,1234);
  const web=await pendingScope(config.FLEET_KEY,uuid,ip,443);
  expect(web).not.toBe(scope);
  expect(web).toBe(await pendingScope(config.FLEET_KEY,uuid,ip,80));
  expect(scope).not.toBe(await pendingScope(config.FLEET_KEY,crypto.randomUUID(),ip,1234));
  const attempts=await Promise.all(Array.from({length:24},(_,i)=>acquirePending(db,scope,String(i),1234)));
  expect(attempts.filter(Boolean)).toHaveLength(16);
  expect(await acquirePending(db,web,"web",443)).toBe(true);
  const at=String(attempts.indexOf(true));
  await releasePending(db,scope,at);
  expect(await acquirePending(db,scope,"again",1234)).toBe(true);
  expect(await acquirePending(db,scope,"outside",1234)).toBe(false);
  await db.prepare("UPDATE pn_tcp_pending SET expires=unixepoch()-1 WHERE scope=?").bind(scope).run();
  expect(await acquirePending(db,scope,"outside",1234)).toBe(true)
});

import {rememberEmptyTcp,skipEmptyTcp} from "../src/fleet/routing";
import {localLatency,noteUpgrade} from "../src/fleet/hybrid";
it("avoids callbacks after rapid empty TCP receipts and restores the normal path",async()=>{
  const ip="192.0.2.70",started=time(),send=vi.fn();
  for(let i=0;i<3;i++)rememberEmptyTcp(ip,true,started);
  expect(skipEmptyTcp(ip,started)).toBe(false);
  rememberEmptyTcp(ip,true,started);
  expect(skipEmptyTcp(ip,started+9)).toBe(true);
  expect(skipEmptyTcp("192.0.2.71",started+9)).toBe(false);
  const cold={batch:vi.fn(),prepare:vi.fn()} as unknown as D1Database;
  expect(await automaticUpgrade(cold,config,ip,"SIN",send,0)).toBeNull();
  expect(cold.batch).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  rememberEmptyTcp(ip,true,started+9);
  expect(skipEmptyTcp(ip,started+10)).toBe(false);
  for(let i=0;i<3;i++)rememberEmptyTcp(ip,true,started+11);
  rememberEmptyTcp(ip,false,started+12);
  rememberEmptyTcp(ip,true,started+13);
  expect(skipEmptyTcp(ip,started+13)).toBe(false);
});
it("compares only fresh, authenticated setup timings from the same location and node generation",()=>{
  const {nodes}=table();
  for(let i=0;i<3;i++)noteUpgrade("PNH",nodes[0],35,now);
  expect(localLatency(nodes,"PNH",now)).toBe(nodes);
  for(let i=0;i<3;i++)noteUpgrade("PNH",nodes[1],95,now);
  expect(localLatency(nodes,"PNH",now).map(n=>n.rtt)).toEqual([35,95]);
  expect(localLatency(nodes,"SIN",now)).toBe(nodes);
  expect(localLatency(nodes,"PNH",now+120)).toBe(nodes);
  expect(nodes.map(n=>n.rtt)).toEqual([25,25]);
  nodes[0].generation++;
  expect(localLatency(nodes,"PNH",now)).toBe(nodes);
});

import {udp443Preference} from "../src/fleet/routing";
it("changes only the next ordinary UDP 443 relay after repeated immediate abnormal closes",async()=>{
  const s=table(),account="udp-fixture",colo="SIN",shard="private";
  const pref=udp443Preference(s,account,colo,shard)!;
  const ranked=rank(s,account,colo,now,new Map(),shard);
  const [first,other]=ranked;
  expect(first).toBeTruthy();expect(other).toBeTruthy();
  pref.observe(first,1006,2,70,now);
  pref.observe(first,1006,3,90,now);
  pref.observe(first,1006,0,1001,now);
  pref.observe(first,1000,0,50,now);
  expect(pref.order(ranked,now)).toEqual(ranked);
  pref.observe(first,1006,0,150,now);
  expect(pref.order(ranked,now)).toEqual([other,first,null]);
  expect(pref.order([first,null],now)).toEqual([first,null]);
  expect(pref.order([null,first,other],now)).toEqual([null,first,other]);
  expect(tcpPreference(s,account,colo,shard)!.order(ranked,now)).toEqual(ranked);
  expect(udp443Preference(s,"another",colo,shard)!.order(ranked,now)).toEqual(ranked);
  expect(udp443Preference(s,account,colo,shard,"payment")).toBeUndefined();
  expect(udp443Preference(s,account,colo,shard,"game")).toBeUndefined();
  const open=vi.fn(async()=>"ok");
  expect((await choose(s,account,colo,new AbortController().signal,open,new Map(),shard,undefined,pref)).target).toBe(other);
  expect(open).toHaveBeenCalledOnce();
  expect(pref.order(ranked,now+15)).toEqual(ranked);
  expect(pref.order([first,other],now)).toEqual([other,first]);
  expect(udp443Preference({...s,revision:s.revision+1},account,colo,shard)!.order(ranked,now)).toEqual(ranked);
});

import {reportQuality,readQuality,sharedLoss} from "../src/fleet/quality";
import qualityUpgrade from "../upgrade-relay-quality.sql?raw";
it("shares short UDP loss hints across routing snapshots without exposing identities or affecting TCP",async()=>{
  await run(qualityUpgrade);await run(qualityUpgrade);
  await activate();await activate("second.example.org");await enable("vps-only");
  const initial=await routingTable(db),[a,b]=initial.nodes;
  const event={kind:"early" as const,table:initial,key:config.FLEET_KEY,account:uuid,colo:"SIN"};
  const fresh=async()=>{invalidate(db);return routingTable(db)};
  const lookup=(s:Snapshot)=>sharedLoss(s,config.FLEET_KEY,uuid,"SIN");
  await reportQuality(db,a,event);
  expect(await lookup(await fresh())).toBeUndefined();
  await reportQuality(db,a,event);
  const s=await fresh(),hint=await lookup(s);
  expect(hint).toMatchObject({node:a.id,generation:a.generation});
  expect(await sharedLoss(s,config.FLEET_KEY,uuid,"PNH")).toBeUndefined();
  expect(await sharedLoss(s,config.FLEET_KEY,crypto.randomUUID(),"SIN")).toBeUndefined();
  expect(await sharedLoss(s,"b".repeat(64),uuid,"SIN")).toBeUndefined();
  const pref=udp443Preference(s,uuid,"SIN","private",undefined,hint)!;
  expect(pref.order([a,b,null])).toEqual([b,a,null]);
  expect(pref.switched(b)).toBe(true);expect(pref.switched(a)).toBe(false);
  expect(pref.order([a,null])).toEqual([a,null]);
  const rotated={...a,generation:a.generation+1};
  expect(pref.order([rotated,b])).toEqual([rotated,b]);
  expect(pref.order([a,b],hint!.expires)).toEqual([a,b]);
  expect(tcpPreference(s,uuid,"SIN","private")!.order([a,b])).toEqual([a,b]);
  expect(udp443Preference(s,uuid,"SIN","private","game",hint)).toBeUndefined();
  expect(udp443Preference(s,uuid,"SIN","private","payment",hint)).toBeUndefined();
  const token=await db.prepare("SELECT token FROM pn_udp_retries").first<string>("token");
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  for(const x of [s,await overview(db,config)]){
    expect(JSON.stringify(x)).not.toContain(uuid);expect(JSON.stringify(x)).not.toContain(token)
  }
  await db.prepare("UPDATE pn_policy SET revision=revision+1").run();
  expect(await lookup(await fresh())).toBeUndefined();
  await reportQuality(db,b,event);
  expect(await db.prepare("SELECT hits FROM pn_udp_retries").first("hits")).toBe(1);
  await db.prepare("UPDATE pn_udp_retries SET expires=unixepoch()-1").run();
  await reportQuality(db,b,event);
  expect(await db.prepare("SELECT hits FROM pn_udp_retries").first("hits")).toBe(1)
});
it("keeps DNS loss hints separate from UDP 443 and counts both on the same relay",async()=>{
  await activate();await activate("dns-second.example.org");await enable("vps-only");
  const s=await routingTable(db),[a,b]=s.nodes;
  const loss={kind:"early" as const,table:s,key:config.FLEET_KEY,account:uuid,colo:"SIN",dns:true};
  await reportQuality(db,a,loss);await reportQuality(db,a,loss);invalidate(db);
  const fresh=await routingTable(db);
  expect(await sharedLoss(fresh,config.FLEET_KEY,uuid,"SIN")).toBeUndefined();
  const hint=await sharedLoss(fresh,config.FLEET_KEY,uuid,"SIN",true);
  expect(udp443Preference(fresh,uuid,"SIN","private",undefined,hint,true)!.order([a,b])).toEqual([b,a]);
  expect((await readQuality(db,time()))?.rows.find(r=>r.node===a.id)).toMatchObject({dnsEarly:2,early:0});
});
it("keeps dashboard samples distinct from failures and aggregates only recent minutes",async()=>{
  const {id}=await activate(),n={id,generation:1};
  await reportQuality(db,n,{kind:"setup",upgradeMs:120});
  await reportQuality(db,n,{kind:"setup",upgradeMs:180});
  await reportQuality(db,n,{kind:"switch"});await reportQuality(db,n,{kind:"failed"});
  await db.prepare("INSERT INTO pn_relay_quality(minute,node,generation,failed) VALUES(unixepoch()-900,?,1,10)").bind(id).run();
  await reportQuality(db,{...n,generation:2},{kind:"failed"});
  const result=await overview(db,config);
  expect(result.quality?.rows.find(r=>r.generation===1)).toEqual({
    node:id,generation:1,samples:2,upgradeMs:150,dnsEarly:0,failed:1,switches:1,early:0});
  expect(result.quality?.rows.find(r=>r.generation===2)).toMatchObject({samples:0,upgradeMs:null,dnsEarly:0});
  expect((await readQuality(db,time()+1000))?.rows).toHaveLength(0);
  expect(await db.prepare("SELECT count(*) n FROM vpn_traffic_hourly").first("n")).toBe(0)
});
it("retains the original routing and dashboard on a database awaiting the optional upgrade",async()=>{
  await activate();await enable();
  await db.prepare("DROP TABLE pn_udp_retries").run();
  await db.prepare("DROP TABLE pn_relay_quality").run();
  try{
    invalidate(db);
    expect((await routingTable(db)).nodes).toHaveLength(1);
    expect((await overview(db,config)).quality).toBeNull();
  }finally{await run(qualityUpgrade)}
});

it("checks sequential timeout hints only for the same account, network, hostname and port",()=>{
  const ip="8.8.4.4",host="example.org",u=crypto.randomUUID();
  expect(timeoutHint(u,ip,host,443,100,true)).toBe(false);
  expect(timeoutHint(u,ip,host.toUpperCase(),443,129)).toBe(true);
  expect(timeoutHint(uuid,ip,host,443,110)).toBe(false);
  expect(timeoutHint(u,"1.1.1.1",host,443,110)).toBe(false);
  expect(timeoutHint(u,ip,"other.example.org",443,110)).toBe(false);
  expect(timeoutHint(u,ip,host,80,110)).toBe(false);
  expect(timeoutHint(u,ip,host,443,130)).toBe(false)
});

import {Ledger} from "../src/network/ledger";
it("coordinates only the initial lease and settles directly with concurrent quota enforcement",async()=>{
  const stub=exports.AccountShard.getByName(await sha256(uuid),{locationHint:"apac-se"});
  const reserve=vi.fn((u:string,ip:string,id:string)=>stub.reserve(u,ip,id));
  const create=(ip="8.8.8.8")=>new Ledger(db,uuid,ip,crypto.randomUUID(),{reserve});
  await db.prepare("UPDATE vpn_manual SET quota_bytes=4194314").run();
  const ledgers=Array.from({length:3},()=>create());
  const results=await Promise.allSettled(ledgers.map(l=>l.issue()));
  const grants=results.flatMap((r,i)=>r.status==="fulfilled"?[{ledger:ledgers[i],lease:r.value}]:[]);
  expect(grants.map(g=>g.lease.byteBudget).sort((a,b)=>a-b)).toEqual([10,4194304]);
  expect(grants.every(g=>g.ledger.reservationBatch>=1)).toBe(true);
  await expect(create("8.8.4.4").issue()).rejects.toThrow("ip_mismatch");
  for(const {ledger,lease} of grants){
    ledger.transport="tcp";
    await ledger.release(lease,{uploadedBytes:1,downloadedBytes:2});
  }
  expect(await db.prepare("SELECT used,ip FROM vpn_meter").first()).toMatchObject({used:6,ip:""});
  const next=create("8.8.4.4"),lease=await next.issue();
  await db.prepare("UPDATE vpn_manual SET blocked=1,revision=revision+1").run();
  const count=reserve.mock.calls.length;
  await expect(next.renew(lease,{uploadedBytes:0,downloadedBytes:0})).rejects.toThrow("blocked");
  expect(reserve).toHaveBeenCalledTimes(count);
  await expect(create().issue()).rejects.toThrow("blocked");
  await db.prepare("UPDATE vpn_manual SET blocked=0,validity_days=1,first_used=unixepoch()-90000").run();
  await expect(create().issue()).rejects.toThrow("expired");
});
it("does not issue a second reservation on an ambiguous coordinator error",async()=>{
  const reserve=vi.fn(async()=>{throw Error("RPC lost")});
  const ledger=new Ledger(db,uuid,"8.8.8.8",crypto.randomUUID(),{reserve});
  await expect(ledger.admit(new AbortController().signal)).rejects.toThrow("RPC lost");
  expect(reserve).toHaveBeenCalledTimes(1);
  expect(await db.prepare("SELECT count(*) AS n FROM vpn_leases").first("n")).toBe(0);
});
