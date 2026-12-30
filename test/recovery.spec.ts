import {expect,it,vi} from "vite-plus/test";
import {fallbackReason,RecoveryHints} from "../src/network/recovery";
import {pendingWithGrace} from "../src/network/tcp-retry";
import {countDialFailure,countLookupFailure,countEvent,diagnosticTotals} from "../src/network/diagnostics";
import {PnRelay} from "../src/relay-container";

const opts={VPN_PRECONNECT_FALLBACK:"true"};
const ip=["8.8.8.8"];
it("requires an eligible unambiguous preconnect failure, time and an enabled policy",()=>{
  const choose=(reason:string,unsupported=false)=>fallbackReason(true,opts,"www.example.org",ip,443,reason,unsupported,20,0);
  for(const reason of ["timeout","connection_refused","connection_lost"])expect(choose(reason)).toBe("preconnect_failure");
  for(const reason of ["blocked","egress_restricted","database_busy","invalid_name","non_public_ipv4","lease expired"])
    expect(choose(reason,true)).toBeUndefined();
  expect(choose("unexpected",true)).toBe("unsupported_transport");
  expect(choose("unexpected")).toBeUndefined();
  expect(fallbackReason(false,opts,"www.example.org",ip,443,"timeout",false,20,0)).toBeUndefined();
  expect(fallbackReason(true,{},"www.example.org",ip,443,"timeout",false,20,0)).toBeUndefined();
  expect(fallbackReason(true,opts,"www.example.org",ip,443,"timeout",false,14,0)).toBeUndefined();
  expect(fallbackReason(true,opts,"www.example.org",ip,53,"timeout",false,20,0)).toBeUndefined();
  expect(fallbackReason(true,opts,"www.example.org",[...ip,"1.1.1.1"],443,"timeout",false,20,0)).toBeUndefined();
});
it("consumes a successful relay hint once, bound to token, policy and expiry",()=>{
  const map=new RecoveryHints();
  map.remember("a",1,2,0);
  expect(map.take("a",1,1)).toBe(false);
  map.remember("a",1,3,0);
  expect(map.take("b",1,1)).toBe(false);
  expect(map.take("a",1,1)).toBe(true);
  expect(map.take("a",1,2)).toBe(false);
  map.remember("a",1,3,0);
  expect(map.take("a",2,1)).toBe(false);
  map.remember("a",1,3,0);
  expect(map.take("a",1,10000)).toBe(false);
  for(let i=0;i<257;i++)map.remember(String(i),1,3,0);
  expect(map.take("0",1,1)).toBe(false);
  map.clear("1");
  expect(map.take("1",1,1)).toBe(false);
});
it("releases a pending permit if a disconnect races its D1 grant",async()=>{
  const ctrl=new AbortController(),release=vi.fn(async()=>{});
  const mock={prepare:()=>({bind:()=>({first:async()=>{ctrl.abort();return {ok:1}},run:release})})} as unknown as D1Database;
  await expect(pendingWithGrace(mock,"scope","lease",443,ctrl.signal)).rejects.toBeDefined();
  expect(release).toHaveBeenCalledTimes(1);
});
it.each([["Relay upgrade unavailable",503],["Relay listener unavailable",503],["Relay upgrade rejected",502],["invalid credentials",502]] as const)(
  "classifies private relay failure %s without retrying rejected upgrades",async(message,expected)=>{
    const relay:PnRelay=Object.assign(Object.create(PnRelay.prototype),{
      underPressure:()=>false,upgrade:async()=>{throw Error(message)}
    });
    const r=await relay.fetch(new Request("https://relay.invalid/udp",{headers:{Upgrade:"websocket"}}));
    expect(r.status).toBe(expected);
    expect(await r.text()).toBe("");
  });
it("returns isolated counter snapshots with no identifying information",()=>{
  const before=diagnosticTotals();
  countEvent("idleClosed");
  const after=diagnosticTotals();
  expect(after.idleClosed).toBe(before.idleClosed+1);
  expect(Object.values(after).every(Number.isSafeInteger)).toBe(true);
});

import worker from "../src/index";
it("separates failed WebSocket upgrades from HTTP probes and successful admissions",async()=>{
  const before=diagnosticTotals();
  const url="https://example.org/ws";
  expect((await worker.fetch(new Request(url),{})).status).toBe(426);
  expect(diagnosticTotals().upgradeAttempts).toBe(before.upgradeAttempts);
  expect((await worker.fetch(new Request(url,{headers:{Upgrade:"websocket"}}),{})).status).toBe(503);
  const after=diagnosticTotals();
  expect(after.upgradeAttempts).toBe(before.upgradeAttempts+1);
  expect(after.upgradeAccepted).toBe(before.upgradeAccepted);
  expect(after.admitted).toBe(before.admitted);
});
it("categorizes destination failures without storing arbitrary strings",()=>{
  const before=diagnosticTotals();
  for(const reason of ["dns_nxdomain","dns_no_address","DNS unavailable","Blocked DNS result","private.example"])countLookupFailure(reason);
  for(const reason of ["egress_restricted","connection_refused","connection_lost","timeout","private.example"])countDialFailure(reason);
  const after=diagnosticTotals();
  expect(after.dnsFailure-before.dnsFailure).toBe(4);
  for(const name of ["dnsMissing","dnsNoAddress","dnsUnavailable","dnsBlocked","tcpRestricted","tcpRefused","tcpLost","connectTimeout"] as const)
    expect(after[name]-before[name]).toBe(1);
  expect(Object.keys(after)).toEqual(Object.keys(before));
});
