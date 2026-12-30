import { it,expect,vi,afterEach } from "vite-plus/test";
import { planDial,addresses } from "../src/network/dns";
import { relayName, readerPercent } from "../src/network/tuning";
import { connectTcp,webChannel } from "../src/network/gateway";
import type { ByteChannel } from "../src/network/relay";
import { Ledger } from "../src/network/ledger";

afterEach(()=>vi.useRealTimers());
const flags={FASTEST_IP_ENABLED:"true",ADAPTIVE_TCP_ENABLED:"true"};
const lookup=async()=>Response.json({Answer:["8.8.8.8","1.1.1.1"].map(data=>({data,type:1,TTL:5}))});

it("remembers only the winning TCP handshake in the current DNS lifetime, per port",async()=>{
    vi.useFakeTimers();
    const name="winner.example.org", ips=await addresses(name,443,lookup);
    expect(planDial(name,443,ips,{})).toBeUndefined();
    const first=planDial(name,443,ips,flags)!;
    const slow=Promise.withResolvers<ByteChannel>();
    const ch={read:async()=>null,write:async()=>{},close:vi.fn()};
    const dial=vi.fn(async(ip:string)=>{
        if(ip===ips[0])return slow.promise;
        await new Promise(r=>setTimeout(r,75));
        return ch;
    });
    const connection=connectTcp(first.ips,443,new AbortController().signal,dial,first);
    await vi.advanceTimersByTimeAsync(325);
    expect(await connection).toBe(ch);
    slow.resolve({...ch,close:vi.fn()});
    await vi.advanceTimersByTimeAsync(1);
    const next=planDial(name,443,ips,flags)!;
    expect(next.ips).toEqual([...ips].reverse());
    expect(next.delay).toBe(150);
    expect(planDial(name,443,ips,{FLEET_KEY:"fixture"})?.ips).toEqual(next.ips);
    expect(planDial(name,443,ips,{FLEET_KEY:"fixture",FASTEST_IP_ENABLED:"false"})).toBeUndefined();
    expect(planDial(name,80,ips,flags)?.ips).toEqual(ips);
    expect(planDial(name,443,ips,{ADAPTIVE_TCP_ENABLED:"true"})?.ips).toEqual(ips);
    expect(planDial(name,443,ips,{FASTEST_IP_ENABLED:"true"})?.delay).toBe(250);
    const pending=Promise.withResolvers<ByteChannel>();
    const retry=vi.fn(async(ip:string)=>ip===ips[1]?pending.promise:ch);
    const again=connectTcp(next.ips,443,new AbortController().signal,retry,next);
    await vi.advanceTimersByTimeAsync(149);
    expect(retry).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await again).toBe(ch);
    pending.resolve({...ch,close:vi.fn()});
    expect(planDial(name,443,ips,flags)?.delay).toBe(100);
    await vi.advanceTimersByTimeAsync(5000);
    expect(planDial(name,443,ips,flags)).toBeUndefined();
    await addresses(name,443,lookup);
    next.won(ips[1],20);
    expect(planDial(name,443,ips,flags)).toMatchObject({ips,delay:250});
});

it("bounds timing history and ignores out-of-set addresses and uncached results",async()=>{
    const name="bound.example.org", ips=await addresses(name,80,lookup);
    for(let i=1;i<=9;i++)planDial(name,i,ips,flags)!.won(ips[1],500);
    expect(planDial(name,1,ips,flags)?.ips).toEqual(ips);
    expect(planDial(name,9,ips,flags)?.delay).toBe(250);
    planDial(name,9,ips,flags)!.won("127.0.0.1",5);
    expect(planDial(name,9,ips,flags)?.ips[0]).toBe(ips[1]);
    expect(planDial("no-cache.example.org",443,ips,flags)).toBeUndefined();
});

it("uses stable bounded relay names without including account identifiers",()=>{
    const ids=Array.from({length:128},(_,i)=>"AABBCCDD-1111-4111-8111-"+String(i).padStart(12,"0"));
    for(const count of [undefined,"0","1","17","bogus"])
        expect(relayName(ids[0],count)).toBe("pn-worker-udp-v1");
    const names=ids.map(id=>relayName(id,"4"));
    expect(new Set(names).size).toBe(4);
    expect(names).toEqual(ids.map(id=>relayName(id.toLowerCase(),"4")));
    expect(names.every(name=>/^pn-worker-udp-v1(-[123])?$/.test(name))).toBe(true);
});

it("wakes a blocked WebSocket writer on close without waiting for the next poll",async()=>{
    vi.useFakeTimers();
    const ws=Object.assign(new EventTarget(),{readyState:1,bufferedAmount:1048576,accept(){},close(){},send:vi.fn()});
    const ch=webChannel(ws as unknown as WebSocket);
    const writing=ch.write(Uint8Array.of(5));
    await vi.advanceTimersByTimeAsync(20);
    ch.close();
    await expect(writing).rejects.toThrow();
    expect(vi.getTimerCount()).toBe(0);
    expect(ws.send).not.toHaveBeenCalled();
});

it("uses just the reservation statement for a new admission",async()=>{
    const run=vi.fn(async()=>({results:[{deadline:10,budget:100}]}));
    const prepare=vi.fn((_sql:string)=>({bind:()=>({run})}));
    const db={prepare} as unknown as D1Database;
    const ledger=new Ledger(db,"abc","1.1.1.1","s");
    const lease=await ledger.issue();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0][0]).toMatch(/^INSERT INTO vpn_leases/);
    await ledger.release(lease,{uploadedBytes:3,downloadedBytes:4});
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(prepare.mock.calls[1][0]).toMatch(/^INSERT INTO vpn_close/);
    expect(run).toHaveBeenCalledTimes(2);
});

it("keeps non-fleet TCP reader rollout independent of the TCP dial policy",()=>{
    expect(readerPercent({})).toBe(5);
    expect(readerPercent({ADAPTIVE_TCP_ENABLED:"true",TCP_READER_PERCENT:"0"})).toBe(0);
    for(const value of ["1","25","100"])expect(readerPercent({TCP_READER_PERCENT:value})).toBe(Number(value));
    for(const value of ["","1.1","101","-1","bad"])expect(readerPercent({TCP_READER_PERCENT:value})).toBe(0);
});

it("falls back only for a missing fast view and never replays a timed out close",async()=>{
  for(const absent of [true,false]){
    const run=vi.fn().mockRejectedValueOnce(Error(absent?"no such table: vpn_close_fast":"D1 timeout")).mockResolvedValueOnce({});
    const prepare=vi.fn((_query:string)=>({bind:()=>({run})}));
    const ledger=new Ledger({prepare} as unknown as D1Database,"sample","8.8.8.8","s");
    const closing=ledger.release({id:"id",sessionId:"s",generation:1,expiresAt:99,byteBudget:9},{uploadedBytes:1,downloadedBytes:1});
    if(absent){
      await closing;
      expect(prepare.mock.calls[1][0]).toMatch(/^INSERT INTO vpn_close\(/);
    }else await expect(closing).rejects.toThrow("D1 timeout");
    expect(run).toHaveBeenCalledTimes(absent?2:1);
    expect(ledger.finished).toBe(absent)
  }
});

import {AdmissionHints} from "../src/network/metadata.ts";
import {freshRoute,invalidate,warmRoute} from "../src/fleet/routing";
it("bounds metadata, expires denials and tracks changed revisions",()=>{
  const m=new AdmissionHints();
  m.unknown("a",0);
  expect(m.skipDiagnostic("a",1)).toBe(true);
  expect(m.skipDiagnostic("a",5001)).toBe(false);
  m.accepted("a",1,0);m.accepted("a",2,1);
  expect(m.recent("a",2)).toBe(true);
  expect(m.stats().changed).toBe(1);
  expect(m.recent("a",30002)).toBe(false);
  for(let i=0;i<10000;i++){m.accepted(String(i),1,0);m.unknown("n"+i,0)}
  expect(m.stats().estimatedBytes).toBe(4<<20);
  expect(m.recent("0",1)).toBe(false);
  expect(m.recent("9999",1)).toBe(true);
});
it("deduplicates speculative route loads and rejects late cache fills after invalidation",async()=>{
  const pending=Promise.withResolvers<unknown[]>();
  const batch=vi.fn(()=>pending.promise);
  const db={prepare:()=>({}),batch} as unknown as D1Database;
  const first=warmRoute(db);
  expect(warmRoute(db)).toBeUndefined();
  expect(batch).toHaveBeenCalledTimes(1);
  invalidate(db);
  pending.resolve(Array.from({length:4},()=>({results:[]})));
  await first;
  expect(freshRoute(db)).toBeUndefined();
  await warmRoute(db);
  expect(freshRoute(db)).toBeDefined();
});

import {safePreconnectRetry} from "../src/network/dns";
it("never retries an explicit restriction, ambiguous multi-address outcome or literal IP",()=>{
  for(const why of ["timeout","connection_refused","connection_lost"])
    expect(safePreconnectRetry("example.org",["8.8.8.8"],why)).toBe(true);
  for(const why of ["egress_restricted","blocked","type_error","unexpected"])
    expect(safePreconnectRetry("example.org",["8.8.8.8"],why)).toBe(false);
  expect(safePreconnectRetry("example.org",["8.8.8.8","1.1.1.1"],"timeout")).toBe(false);
  expect(safePreconnectRetry("8.8.8.8",["8.8.8.8"],"timeout")).toBe(false);
  expect(safePreconnectRetry("example.org",["2606:4700:4700::1111"],"timeout")).toBe(false);
});

import {runtimeMetrics} from "../src/fleet/pressure";
it("reports only recent warm Container samples and never labels the first CPU sample as measured",()=>{
  const sample={at:1000,cpuUs:200000,ram:8388608,connections:12};
  expect(runtimeMetrics(false,sample,[20,10,2],true,1001)).toBeNull();
  expect(runtimeMetrics(true,sample,[20,10,2],true,46000)).toBeNull();
  expect(runtimeMetrics(true,sample,[20,10,2],false,1001)).toEqual({sampledAt:1000,cpuPercent:null,memoryMiB:8,memoryPercent:10,listenerSockets:12});
  expect(runtimeMetrics(true,sample,[20,10,2],true,1001)?.cpuPercent).toBe(20);
});
