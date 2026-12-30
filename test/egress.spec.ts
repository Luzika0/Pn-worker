import {env} from "cloudflare:workers";
import {it,expect,beforeAll,beforeEach,afterEach,vi} from "vite-plus/test";
import {billingPeriod,checkTraffic,trafficReport,routeFor} from "../src/network/traffic";
import {Ledger} from "../src/network/ledger";
import {preferTcp} from "../src/network/tuning";
import {addresses,connectTcp,serve} from "../src/network/gateway";
import {dnsChannel,dohEndpoint} from "../src/network/worker-dns";
import schema from "../schema.sql?raw";
import upgrade from "../upgrade-egress.sql?raw";

const db=env.PORTAL_DB,uuid="11111111-1111-4111-8111-111111111111";
async function migrate(text:string){
  const parts=text.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|$)/).filter(Boolean);
  await db.batch(parts.map(x=>db.prepare(x)));
}
beforeAll(async()=>{await migrate(schema);await migrate(upgrade);await migrate(upgrade)});
beforeEach(async()=>{
  for(const t of ["vpn_traffic_alerts","vpn_traffic_hourly","vpn_leases","vpn_meter","vpn_manual"])
    await db.prepare("DELETE FROM "+t).run();
  await db.prepare("INSERT INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?,'Demo',1,1,1,0,0)").bind(uuid).run();
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();vi.restoreAllMocks()});
const signal=()=>new AbortController().signal;
const bytes=(hex:string)=>Uint8Array.from(hex.match(/../g)!,n=>parseInt(n,16));
const query=bytes("123401000001000000000000076578616d706c6503636f6d0000010001");
const answer=query.slice();answer[2]=129;
const request=Uint8Array.of(0,query.length,...query);
const response=Uint8Array.of(0,answer.length,...answer);
const ok=()=>new Response(answer.slice(),{headers:{"content-type":"application/dns-message"}});

it("handles native Google DNS in the Worker, preserving framing, resolver, quota and settlement",async()=>{
  const send=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    expect(input).toBe("https://dns.google/dns-query");
    expect(init?.redirect).toBe("manual");
    expect(init?.method).toBe("POST");
    expect(init?.body).toEqual(query);
    return ok();
  });
  vi.stubGlobal("fetch",send);
  const [device,server]=Object.values(new WebSocketPair());
  device.binaryType="arraybuffer";device.accept();
  const relay=vi.fn(()=>{throw Error("Unexpected relay")});
  const session=serve(server,db,"8.8.8.8",relay);
  const got:number[]=[];
  const done=Promise.withResolvers<void>();
  device.addEventListener("message",e=>{
    got.push(...new Uint8Array(e.data as ArrayBuffer));
    if(got.length>=2+2*response.length)done.resolve();
  });
  device.send(Uint8Array.of(0,...bytes(uuid.replaceAll("-","")),0,2,0,53,1,8,8,8,8,0));
  device.send(Uint8Array.of(...request.slice(1),...request));
  await done.promise;device.close();await session;
  expect(got).toEqual([0,0,...response,...response]);
  expect(send).toHaveBeenCalledTimes(2);expect(relay).not.toHaveBeenCalled();
  expect((await db.prepare("SELECT * FROM vpn_traffic_hourly").first())).toMatchObject({route:"doh",uploaded:request.length*2,downloaded:2+response.length*2});
  expect(await db.prepare("SELECT used FROM vpn_meter").first("used")).toBe(request.length*2+got.length);
});
it("keeps unsupported resolvers on UDP and falls back once after a mismatched DoH answer",async()=>{
  expect(dohEndpoint("1.0.0.1")).toBe("https://cloudflare-dns.com/dns-query");
  expect(dohEndpoint("9.9.9.9")).toBeUndefined();
  const chunks=[Uint8Array.of(0),Uint8Array.of(0,...response)];
  const peer={read:async()=>chunks.shift()??null,write:vi.fn(async()=>{}),close:vi.fn()};
  const open=vi.fn(async()=>peer);
  const wrong=answer.slice();wrong[0]^=1;
  const lookup=vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(new Response(wrong,{headers:{"content-type":"application/dns-message"}}));
  const source=dnsChannel(dohEndpoint("1.1.1.1")!,open,signal(),lookup);
  expect(await source.read()).toEqual(Uint8Array.of(0,0));
  const write=source.write(Uint8Array.of(...request,...request));
  expect(await source.read()).toEqual(response);await write;
  expect(await source.read()).toEqual(response);
  expect(peer.write).toHaveBeenCalledExactlyOnceWith(request);
  await source.write(request);
  expect(open).toHaveBeenCalledTimes(1);expect(lookup).toHaveBeenCalledTimes(2);
  await source.close();expect(peer.close).toHaveBeenCalledOnce();
});
it("cancels a pending DoH query without opening UDP or leaking a reader",async()=>{
  const open=vi.fn(),start=Promise.withResolvers<void>();
  const source=dnsChannel(dohEndpoint("8.8.8.8")!,open,signal(),async(_url,init)=>{
    start.resolve();
    return new Promise<Response>((_,reject)=>init!.signal!.addEventListener("abort",()=>reject(Error("aborted"))));
  });
  await source.read();
  const read=source.read(),write=source.write(request);
  await start.promise;await source.close();
  await expect(write).rejects.toThrow();expect(await read).toBeNull();expect(open).not.toHaveBeenCalled();
});
it("only invites TCP retry for explicit domains with a complete native QUIC Initial",()=>{
  const target="web.example.org",opts={QUIC_POLICY:"prefer-tcp",QUIC_TCP_HOSTS:"web.example.org,1.1.1.1"};
  const packet=new Uint8Array(1202);packet.set([4,176,0xc2,0,0,0,1,8]);
  expect(preferTcp(target,443,packet,opts)).toBe(true);
  for(const other of ["other.example.org","1.1.1.1","foo.web.example.org"])expect(preferTcp(other,443,packet,opts)).toBe(false);
  expect(preferTcp(target,443,packet,{})).toBe(false);
  expect(preferTcp(target,3478,packet,opts)).toBe(false);
  expect(preferTcp(target,443,packet.slice(0,72),opts)).toBe(false);
  packet[2]=0x40;expect(preferTcp(target,443,packet,opts)).toBe(false);
  packet.set([0xd1,0x6b,0x33,0x43,0xcf],2);
  expect(preferTcp(target,443,packet,opts)).toBe(true);
  expect(routeFor(443,true)).toBe("xudp-443");
});
it("tries a third validated address only after a restricted pair, before sending data",async()=>{
  const ips=await addresses("third.example.org",443,async()=>Response.json({Answer:["1.1.1.1","8.8.8.8","127.0.0.1","9.9.9.9","4.4.4.4"].map(data=>({type:1,data}))}));
  expect(ips).toEqual(["1.1.1.1","8.8.8.8","9.9.9.9"]);
  const ch={write:vi.fn(),close:vi.fn(),read:async()=>null};
  const dial=vi.fn(async(ip:string)=>{if(ip!==ips[2])throw Error("proxy request failed");return ch});
  expect(await connectTcp(ips,443,signal(),dial)).toBe(ch);
  expect(ch.write).not.toHaveBeenCalled();
  const refuse=vi.fn(async()=>{throw Error("refused")});
  await expect(connectTcp(ips,443,signal(),refuse)).rejects.toThrow("refused");
  expect(refuse).toHaveBeenCalledTimes(2);
});
it("caps the extra TCP attempt at 750 ms and closes a late success",async()=>{
  vi.useFakeTimers();
  const ch={write:vi.fn(),close:vi.fn(),read:async()=>null},late=Promise.withResolvers<typeof ch>();
  const promise=connectTcp(["1.1.1.1","8.8.8.8","9.9.9.9"],443,signal(),async ip=>{
    if(ip!=="9.9.9.9")throw Error("proxy request failed");
    return late.promise;
  });
  const denied=expect(promise).rejects.toThrow("Worker egress restricted");
  await vi.advanceTimersByTimeAsync(750);await denied;
  late.resolve(ch);await vi.advanceTimersByTimeAsync(1);expect(ch.close).toHaveBeenCalledOnce();
});
it("ignores legacy stream limits but preserves the IP policy and meters renewals exactly once on D1",async()=>{
  const a=new Ledger(db,uuid,"8.8.8.8","a"),b=new Ledger(db,uuid,"1.1.1.1","b");
  const first=await a.issue(),other=await a.issue();
  await expect(b.issue()).rejects.toThrow("ip_mismatch");
  a.transport="tcp";
  const next=await a.renew(first,{uploadedBytes:2,downloadedBytes:8});
  a.transport="tcp-fallback";
  const use={uploadedBytes:3,downloadedBytes:7};
  await a.release(next,use);await a.release(next,use);
  await expect(b.issue()).rejects.toThrow("ip_mismatch");
  await a.release(other,{uploadedBytes:0,downloadedBytes:0});
  expect(await b.issue()).toHaveProperty("id");
  expect(await trafficReport(db,{})).toMatchObject({worker:10,container:10});
});
it("deduplicates alerts and counts only the current billing cycle, including short months",async()=>{
  const now=Date.UTC(2026,1,28,0,30)/1000;
  const start=Date.UTC(2026,1,28)/1000;
  expect(billingPeriod(now,31)).toEqual({start,end:Date.UTC(2026,2,31)/1000});
  const config={EGRESS_BILLING_DAY:"31",EGRESS_MONTHLY_BUDGET_GB:"10"};
  const insert=(t:number,kind:string,n:number)=>db.prepare("INSERT INTO vpn_traffic_hourly VALUES(?,?,0,?)").bind(t,kind,n).run();
  await insert(start-3600,"udp",3e9);await insert(start,"tcp",22e9);await insert(start,"xudp-443",8e9);
  expect(await trafficReport(db,config,now)).toMatchObject({worker:22e9,container:8e9,current:8e9});
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
  await checkTraffic(db,config,now);await checkTraffic(db,config,now);
  expect(warn).toHaveBeenCalledTimes(3);
  await insert(start,"udp",2e9);
  await checkTraffic(db,config,now);
  expect(warn).toHaveBeenCalledTimes(4);
  expect(await trafficReport(db,{EGRESS_MONITOR_ENABLED:"false"},now)).toEqual({available:false,reason:"disabled"});
});

it("keeps the entire initial DNS datagram on UDP when disabled, and preserves the VLESS header once on a DoH failure",async()=>{
  for(const enabled of [true,false]){
    const lookup=vi.fn(async()=>new Response(null,{status:302,headers:{Location:"https://untrusted.invalid"}}));
    vi.stubGlobal("fetch",lookup);
    const [device,server]=Object.values(new WebSocketPair()),[worker,container]=Object.values(new WebSocketPair());
    device.binaryType=container.binaryType="arraybuffer";
    device.accept();container.accept();
    const frames:Uint8Array[]=[];
    container.addEventListener("message",e=>{
      frames.push(new Uint8Array(e.data as ArrayBuffer));
      if(frames.length===2){
        container.send(Uint8Array.of(0));
        container.send(Uint8Array.of(0,...response));
      }
    });
    const stub={async fetch(){return new Response(null,{status:101,webSocket:worker,headers:{"X-Relay-Key":"aa".repeat(16)}})}};
    const session=serve(server,db,"8.8.8.8",()=>stub as unknown as ReturnType<Parameters<typeof serve>[3]>,
        null,{WORKER_DNS_ENABLED:String(enabled)});
    const output:number[]=[];
    const completed=Promise.withResolvers<void>();
    device.addEventListener("message",e=>{
      output.push(...new Uint8Array(e.data as ArrayBuffer));
      if(output.length>=response.length+2)completed.resolve();
    });
    device.send(Uint8Array.of(0,...bytes(uuid.replaceAll("-","")),0,2,0,53,1,1,1,1,1,...request));
    await completed.promise;device.close();await session;
    expect(lookup).toHaveBeenCalledTimes(enabled?1:0);
    expect(frames).toHaveLength(2);
    expect(frames[0].slice(18)).toEqual(Uint8Array.of(2,0,53,1,1,1,1,1));
    expect(frames[1]).toEqual(request);
    expect(output).toEqual([0,0,...response]);
  }
  expect(await db.prepare("SELECT route FROM vpn_traffic_hourly").first("route")).toBe("udp-dns");
});
it("keeps the existing gateway available during an upgrade with the original D1 schema",async()=>{
  await db.prepare("DROP VIEW vpn_settlement").run();
  const a=new Ledger(db,uuid,"8.8.8.8","a");
  a.transport="tcp";
  const lease=await a.issue();
  const next=await a.renew(lease,{uploadedBytes:3,downloadedBytes:7});
  await a.release(next,{uploadedBytes:2,downloadedBytes:1});
  expect(await db.prepare("SELECT used FROM vpn_meter").first("used")).toBe(13);
  await migrate(upgrade);
});

it("fast close is atomic, keeps the other active IP, and ignores duplicates and wrong owners",async()=>{
  const a=new Ledger(db,uuid,"8.8.8.8","a"),b=new Ledger(db,uuid,"8.8.8.8","b");
  a.transport="tcp";
  const l=await a.issue(),other=await b.issue();
  await db.prepare("INSERT INTO vpn_close_fast VALUES(?,?,'tcp',3,4)").bind(l.id,crypto.randomUUID()).run();
  expect(await db.prepare("SELECT spent FROM vpn_leases WHERE id=?").bind(l.id).first("spent")).toBeNull();
  await a.release(l,{uploadedBytes:2,downloadedBytes:5});
  await a.release(l,{uploadedBytes:2,downloadedBytes:5});
  expect(await db.prepare("SELECT uploaded,downloaded FROM vpn_traffic_hourly").first()).toEqual({uploaded:2,downloaded:5});
  expect(await db.prepare("SELECT ip FROM vpn_meter").first("ip")).toBe("8.8.8.8");
  await b.release(other,{uploadedBytes:0,downloadedBytes:0});
  expect(await db.prepare("SELECT used,ip FROM vpn_meter").first()).toEqual({used:7,ip:""});
});
