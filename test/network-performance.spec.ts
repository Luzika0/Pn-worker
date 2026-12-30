import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vite-plus/test";
import schema from "../schema.sql?raw";
import worker from "../src/index";
import { addresses, connectTcp, gatewayReason } from "../src/network/gateway";
import { databaseReason, checkDatabase, sweepLeases } from "../src/network/database";
import type { ByteChannel } from "../src/network/relay";

afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
const ips=["8.8.8.8","1.1.1.1"];
function channel(){
  return {read:vi.fn(async()=>null),write:vi.fn(async(_chunk:Uint8Array)=>{}),close:vi.fn()};
}

it("starts a second handshake after 250ms, and closes a late socket without writing to it",async()=>{
  vi.useFakeTimers();
  const slow=Promise.withResolvers<ByteChannel>();
  const loser=channel(),winner=channel();
  const dial=vi.fn(async(host:string,_port:number,_signal:AbortSignal)=>host===ips[0]?slow.promise:winner);
  const connecting=connectTcp(ips,443,new AbortController().signal,dial);
  await vi.advanceTimersByTimeAsync(249);
  expect(dial).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  const result=await connecting;
  expect(result).toBe(winner);
  expect(dial.mock.calls.map(c=>c[2].aborted)).toEqual([true,false]);
  await result.write(Uint8Array.of(23));
  slow.resolve(loser);
  await vi.advanceTimersByTimeAsync(1);
  expect(loser.close).toHaveBeenCalledTimes(1);
  expect(loser.write).not.toHaveBeenCalled();
  expect(winner.close).not.toHaveBeenCalled();
  expect(winner.write).toHaveBeenCalledTimes(1);
});

it("keeps one fast connection and immediately tries a second IP on a refused first connection",async()=>{
  vi.useFakeTimers();
  const good=channel();
  const signal=new AbortController().signal;
  const fast=vi.fn(async()=>good);
  expect(await connectTcp(ips,443,signal,fast)).toBe(good);
  await vi.advanceTimersByTimeAsync(300);
  expect(fast).toHaveBeenCalledTimes(1);
  const retry=vi.fn(async(host:string)=>{
    if(host===ips[0])throw Error("connection refused");
    return good;
  });
  expect(await connectTcp(ips,443,signal,retry)).toBe(good);
  expect(retry).toHaveBeenCalledTimes(2);
});

it("cancels outstanding attempts on disconnect and never starts a third address",async()=>{
  vi.useFakeTimers();
  const controller=new AbortController();
  const pending=Promise.withResolvers<ByteChannel>();
  const dial=vi.fn(async(_host:string,_port:number,_signal:AbortSignal)=>pending.promise);
  const connecting=connectTcp([...ips,"9.9.9.9"],443,controller.signal,dial);
  await vi.advanceTimersByTimeAsync(600);
  controller.abort(Error("cancelled"));
  await expect(connecting).rejects.toThrow("cancelled");
  expect(dial.mock.calls.map(c=>c[2].aborted)).toEqual([true,true]);
  pending.reject(Error("late close"));
  await vi.advanceTimersByTimeAsync(1);
});

it("preserves restricted egress fallback and avoids retrying unrelated errors on the container",async()=>{
  const signal=new AbortController().signal;
  await expect(connectTcp(ips,443,signal,async host=>{
    throw Error(host===ips[0]?"proxy request failed":"timeout");
  })).rejects.toThrow("Worker egress restricted");
  await expect(connectTcp(ips,443,signal,async()=>{throw Error("connection refused");})).rejects.toThrow("connection refused");
});

it("reuses only public answers, respects CNAME TTL and response age and never skips port checks",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(100000);
  const lookup=vi.fn(async()=>Response.json({Answer:[
    {type:5,TTL:5,data:"alias.example.org"},{type:1,TTL:80,data:ips[0]},{type:1,TTL:80,data:"127.0.0.1"}
  ]},{headers:{age:"2"}}));
  const name="cache.example.org";
  const first=await addresses(name,443,lookup);
  first[0]="10.0.0.1";
  vi.setSystemTime(102999);
  expect(await addresses(name.toUpperCase(),80,lookup)).toEqual([ips[0]]);
  await expect(addresses(name,25,lookup)).rejects.toThrow("blocked_port");
  expect(lookup).toHaveBeenCalledTimes(1);
  vi.setSystemTime(103000);
  expect(await addresses(name,443,lookup)).toEqual([ips[0]]);
  expect(lookup).toHaveBeenCalledTimes(2);
});

it("never caches missing TTL, private, no-store, zero TTL, rejected or failed lookups",async()=>{
  for(const [i,policy] of ["private","no-store","max-age=0","",""].entries()){
    const lookup=vi.fn(async()=>Response.json({Answer:[
      {type:1,data:ips[1],TTL:i===3?undefined:i===4?0:60}
    ]},{headers:{"Cache-Control":policy}}));
    for(let j=0;j<2;j++)await addresses("skip"+i+".example.org",443,lookup);
    expect(lookup).toHaveBeenCalledTimes(2);
  }
  const host="retry.example.org";
  await expect(addresses(host,443,async()=>new Response(null,{status:503}))).rejects.toThrow("DNS unavailable");
  await expect(addresses(host,443,async()=>Response.json({Answer:[{type:1,data:"10.0.0.1",TTL:60}]}))).rejects.toThrow("Blocked DNS");
  expect(await addresses(host,443,async()=>Response.json({Answer:[{type:1,data:ips[0]}]}))).toEqual([ips[0]]);
});

const authority=[{type:6,TTL:10,data:"ns.example.org. hostmaster.example.org. 1 2 3 4 4"}];
it("distinguishes NXDOMAIN from empty A and AAAA, limiting repeat lookups to the negative TTL",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  for(const status of [3,0]){
    vi.setSystemTime(100000);
    const name="negative"+status+".example.org";
    const lookup=vi.fn(async()=>Response.json({Status:status,Authority:authority},{headers:{Age:"2"}}));
    const reason=status?"dns_nxdomain":"dns_no_address";
    await expect(addresses(name,443,lookup)).rejects.toMatchObject({reason,cached:false});
    vi.setSystemTime(101999);
    await expect(addresses(name.toUpperCase(),80,lookup)).rejects.toMatchObject({reason,cached:true});
    await expect(addresses(name,25,lookup)).rejects.toThrow("blocked_port");
    expect(lookup).toHaveBeenCalledTimes(status?1:2);
    vi.setSystemTime(102000);
    expect(await addresses(name,443,async()=>Response.json({Status:0,Answer:[{type:1,data:ips[0]}]}))).toEqual([ips[0]]);
  }
});
it("does not cache incomplete negatives, no-store, truncation or SERVFAIL",async()=>{
  for(const [i,reply] of [{Status:3},{Status:3,Authority:authority},{Status:2,Authority:authority},
    {Status:3,TC:true,Authority:authority},{Status:0,Authority:[{type:6,TTL:15,data:"invalid"}]}].entries()){
    const lookup=vi.fn(async()=>Response.json(reply,{headers:{"Cache-Control":i===1?"no-store":"max-age=60"}}));
    for(let n=0;n<2;n++)await expect(addresses("retry-negative"+i+".example.org",80,lookup))
      .rejects.toThrow(i===2||i===3?"DNS unavailable":i===4?"dns_no_address":"dns_nxdomain");
    expect(lookup).toHaveBeenCalledTimes(i===4?4:2);
  }
});

it("keeps D1 failure categories safe and returns 503 without leaking exception text",async()=>{
  const spy=vi.spyOn(console,"error").mockImplementation(()=>{});
  const error=Error("D1_ERROR: redacted",{cause:Error("D1 DB is overloaded. Too many requests queued.")});
  const db={prepare:()=>({first:async()=>{throw error;}})} as unknown as D1Database;
  const response=await worker.fetch(new Request("https://example.com/ready"),
    {PORTAL_DB:db,GATEWAY_MODE:"managed",PORTAL_ORIGIN:"https://example.com"},{} as ExecutionContext);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ready:false,reason:"database_busy"});
  expect(spy).toHaveBeenCalledWith("[VPN Gateway] readiness","database_busy");
  expect(gatewayReason(error)).toBe("database_busy");
  expect(databaseReason(Error("D1_ERROR: no such column: confidential"))).toBe("database_schema");
  expect(databaseReason(Error("daily write limit exceeded"))).toBe("database_limit");
  expect(databaseReason(Error("D1_ERROR: Network connection lost."))).toBe("database_unavailable");
  expect(databaseReason(Error("private detail"))).toBe("database_error");
});

it("checks an empty D1 schema and sweeps expired history in batches without touching live leases or usage",async()=>{
  const db=env.PORTAL_DB;
  const statements=schema.replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|DROP VIEW|$)/).filter(Boolean);
  await db.batch(statements.map(s=>db.prepare(s)));
  await checkDatabase(db);
  await db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<1005)
    INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget)
    SELECT 'old-'||i,'old',1,1,'192.0.2.1',unixepoch()-400,1 FROM n`).run();
  await db.prepare(`INSERT INTO vpn_leases(id,uuid,epoch,revision,ip,deadline,budget) VALUES
    ('live','live',1,1,'192.0.2.2',unixepoch()+30,100),
    ('recent','old',1,1,'192.0.2.1',unixepoch()-20,5)`).run();
  await sweepLeases(db);
  expect((await db.prepare("SELECT id FROM vpn_leases ORDER BY id").all()).results).toEqual([{id:"live"},{id:"recent"}]);
  expect((await db.prepare("SELECT uuid,ip,used FROM vpn_meter ORDER BY uuid").all()).results)
    .toEqual([{uuid:"live",ip:"192.0.2.2",used:100},{uuid:"old",ip:"",used:1010}]);
});

it("opens the third address only after both previous dials failed and one was restricted",async()=>{
  const winner=channel();
  const attempts:string[]=[];
  const answer=await connectTcp([...ips,"9.9.9.9"],443,new AbortController().signal,async host=>{
    attempts.push(host);
    if(host===ips[0])throw Error("proxy request failed");
    if(host===ips[1])throw Error("connection refused");
    return winner;
  });
  expect(answer).toBe(winner);
  expect(attempts).toEqual([...ips,"9.9.9.9"]);
});

it("bounds IPv6 reuse by both A NODATA and AAAA lifetimes",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(100000);
  const name="aaaa-only.example.org",ip="2606:4700:4700::1111";
  const lookup=vi.fn(async(input:RequestInfo|URL)=>Response.json(String(input).includes("type=AAAA")?
    {Status:0,Answer:[{type:28,data:ip,TTL:60}]}:
    {Status:0,Authority:[{type:6,data:"a b 1 2 3 4 3",TTL:10}]}));
  expect(await addresses(name,443,lookup)).toEqual([ip]);
  vi.setSystemTime(102999);
  expect(await addresses(name,80,lookup)).toEqual([ip]);
  await expect(addresses(name,25,lookup)).rejects.toThrow("blocked_port");
  expect(lookup).toHaveBeenCalledTimes(2);
  vi.setSystemTime(103000);
  await addresses(name,443,lookup);
  expect(lookup).toHaveBeenCalledTimes(4);
});

it("can recover on the third validated IP after TCP timeouts without relaying payload",async()=>{
  const winner=channel();
  const dial=vi.fn(async(ip:string)=>{
    if(ip==="9.9.9.9")return winner;
    throw Error("TCP connect timeout")
  });
  expect(await connectTcp([...ips,"9.9.9.9"],443,new AbortController().signal,dial)).toBe(winner);
  expect(dial).toHaveBeenCalledTimes(3);
  expect(winner.write).not.toHaveBeenCalled()
});

it("bounds a final timeout probe and closes a late winner",async()=>{
  vi.useFakeTimers();
  const delayed=Promise.withResolvers<ByteChannel>(),late=channel();
  const dial=vi.fn(async(ip:string)=>{
    if(ip==="9.9.9.9")return delayed.promise;
    throw Error("TCP connect timeout")
  });
  const result=expect(connectTcp([...ips,"9.9.9.9"],443,new AbortController().signal,dial)).rejects.toThrow("TCP connect timeout");
  await vi.advanceTimersByTimeAsync(750);
  await result;
  delayed.resolve(late);await vi.advanceTimersByTimeAsync(1);
  expect(late.close).toHaveBeenCalledOnce()
});

it("retires hybrid aliases before any admission, routing or upgrade",async()=>{
  const prepare=vi.fn(),batch=vi.fn();
  const env={GATEWAY_MODE:"managed",PORTAL_ORIGIN:"https://example.com",PORTAL_DB:{prepare,batch} as unknown as D1Database};
  const req=(path:string)=>new Request(env.PORTAL_ORIGIN+path,{headers:{Upgrade:"websocket","CF-Connecting-IP":"8.8.4.4"}});
  const ctx={} as ExecutionContext;
  const id="a".repeat(24);
  expect((await worker.fetch(req("/hybrid/"+id),env,ctx)).status).toBe(410);
  expect((await worker.fetch(req("/api/portal/nodes/"+id+"/direct"),env,ctx)).status).toBe(403);
  expect(prepare).not.toHaveBeenCalled();expect(batch).not.toHaveBeenCalled();
});

it("keeps a secondary IPv6 DNS answer isolated from the regular IPv4 cache",async()=>{
  const lookup=vi.fn(async(input:RequestInfo|URL)=>Response.json({Answer:String(input).includes("type=AAAA")?
    [{type:28,TTL:30,data:"2606:4700:4700::1111"}]:[{type:1,TTL:30,data:"8.8.8.8"}]}));
  const name="dual-fallback.example.org";
  expect(await addresses(name,443,lookup)).toEqual(["8.8.8.8"]);
  expect(await addresses(name,443,lookup,"ipv6")).toEqual(["2606:4700:4700::1111"]);
  expect(await addresses(name,443,lookup)).toEqual(["8.8.8.8"]);
  expect(await addresses(name,443,lookup,"ipv6")).toEqual(["2606:4700:4700::1111"]);
  expect(lookup).toHaveBeenCalledTimes(2);
  await expect(addresses(name,25,lookup,"ipv6")).rejects.toThrow("blocked_port");
  await expect(addresses("8.8.8.8",443,lookup,"ipv6")).rejects.toThrow("dns_no_address");
});
