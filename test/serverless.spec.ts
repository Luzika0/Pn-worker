import {env} from "cloudflare:workers";
import {it,expect,beforeAll,vi} from "vite-plus/test";
import {budget,config,guarded,initial,save,validate} from "../src/network/serverless";
import {lookupWire,storeWire,wireKey,cachedAnswer} from "../src/network/dns-cache";
import {handlePortal} from "../src/portal/http";
import {serve} from "../src/network/gateway";
import {defaults} from "../src/fleet/model";
import {inRollout} from "../src/fleet/routing";
import schema from "../schema.sql?raw";
import migration from "../upgrade-serverless.sql?raw";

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
    const c=new AbortController(),bad=vi.fn(async()=>{throw Error("failed")});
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
it("pins existing VLESS UDP to the private Container with VPS-only legacy policy and no fleet key",async()=>{
  await db.prepare("INSERT INTO pn_policy(id,settings,revision,updated) VALUES(1,?,1,unixepoch())").bind(JSON.stringify({...defaults,mode:"vps-only"})).run();
  await db.prepare("INSERT OR REPLACE INTO pn_serverless VALUES(1,10,?,unixepoch())").bind(JSON.stringify({...initial,rollout:100})).run();
  await config(db,true);
  await db.prepare("INSERT INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?,'Fixture',1,1,1,0,0)").bind(uuid).run();
  const [device,worker]=Object.values(new WebSocketPair()),[remote,backend]=Object.values(new WebSocketPair());
  device.binaryType=backend.binaryType="arraybuffer";device.accept();backend.accept();
  const answer=Promise.withResolvers<Uint8Array>(),frames:Uint8Array[]=[];
  backend.addEventListener("message",e=>{
    frames.push(new Uint8Array(e.data as ArrayBuffer));
    if(frames.length===2)backend.send(Uint8Array.of(0,0,0,1,42))
  });
  device.addEventListener("message",e=>answer.resolve(new Uint8Array(e.data as ArrayBuffer)));
  const open=vi.fn(async()=>new Response(null,{status:101,webSocket:remote,headers:{"X-Relay-Key":"a".repeat(32)}}));
  const s=serve(worker,db,"8.8.8.8",()=>({fetch:open}) as unknown as ReturnType<Parameters<typeof serve>[3]>,null,{SERVERLESS_V3:"true"},"PNH");
  device.send(Uint8Array.of(0,...uuid.replaceAll("-","").match(/../g)!.map(x=>parseInt(x,16)),0,2,1,187,1,8,8,8,8,0,1,42));
  expect(await answer.promise).toEqual(Uint8Array.of(0,0,0,1,42));
  device.close();await s;
  expect(open).toHaveBeenCalledTimes(1);
  expect(await db.prepare("SELECT * FROM vpn_traffic_hourly").first()).toMatchObject({route:"udp-443",uploaded:3,downloaded:5});
});
