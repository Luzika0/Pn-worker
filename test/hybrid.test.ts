import { expect,it } from "vite-plus/test";
import { dispatchHybrid } from "../src/vless/hybrid";
import { relayTcp,type ByteChannel } from "../src/network/relay";
import type { Lease,LeaseUsage } from "../src/security/admission";
const packet=(command:number)=>{const name=new TextEncoder().encode("example.com");return new Uint8Array([0,...new Uint8Array(16),0,command,1,187,2,name.length,...name,1,2,3]);};
it("selects Worker TCP or Container UDP with the original header and payload",async()=>{
  const calls:string[]=[];const udp=packet(2);
  const handlers={worker:async()=>{calls.push("tcp")},container:async(_request:unknown,raw:Uint8Array)=>{expect(raw).toBe(udp);calls.push("udp")}};
  expect(await dispatchHybrid(packet(1),handlers)).toBe("worker");expect(await dispatchHybrid(udp,handlers)).toBe("container");await expect(dispatchHybrid(packet(3),handlers)).rejects.toThrow();expect(calls).toEqual(["tcp","udp"]);
});
it("does not retry TCP through UDP fallback on a failed send",async()=>{let calls=0;await expect(dispatchHybrid(packet(1),{worker:async()=>{throw Error("failed")},container:async()=>{calls++}})).rejects.toThrow();expect(calls).toBe(0);});
it("writes payload with shared lease and releases reserved bytes",async()=>{
  const initial:Lease={id:"test-lease-0123456789",sessionId:"test-session-0123456789",generation:1,expiresAt:100,byteBudget:10};
  let reads=0,release:LeaseUsage|undefined;const writes:number[]=[];
  let resolveUp:(value:null)=>void=()=>{};
  const client:ByteChannel={async read(){return reads++===0?new Uint8Array([1,2,3]):null},async write(){},close(){}};
  const upstream:ByteChannel={read(){return new Promise<null>(resolve=>{resolveUp=resolve})},async write(bytes){writes.push(...bytes)},close(){resolveUp(null)}};
  await relayTcp(client,upstream,initial,{async renew(){throw Error("unexpected renewal")},async release(_lease,usage){release=usage}}, {now:()=>10});
  expect(writes).toEqual([1,2,3]);expect(release).toEqual({uploadedBytes:3,downloadedBytes:0});
});
