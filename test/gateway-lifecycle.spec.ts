import { expect, it, vi } from "vite-plus/test";
import { addresses, earlyData, header, relayFrame, serve, webChannel } from "../src/network/gateway";
import { relayTcp, type ByteChannel } from "../src/network/relay";
import { canonicalIp, isAllowedDestination } from "../src/security/destination";
import { parseVlessRequest } from "../src/vless/protocol";

const packet=(command=2, address=[1,8,8,8,8])=>
  new Uint8Array([0,...new Uint8Array(16),0,command,0,53,...address,0,1,29]);
const read=(...chunks:Uint8Array[])=>header({
  async read(){return chunks.shift()??null;},async write(){},close(){}
});
const ip6="2001:4860:4860::8888";
const fakeKey="ab".repeat(16);

it("supports public IPv6 in both VLESS routes and encodes all 16 bytes to the relay",async()=>{
  for(const command of [1,2] as const){
    const frame=relayFrame(fakeKey,ip6,53,command);
    expect(frame).toHaveLength(38);
    expect(frame[21]).toBe(3);
    const decision=await read(...Array.from(frame,n=>new Uint8Array([n])));
    expect(decision.route).toBe(command===1?"worker":"container");
    expect(await addresses(decision.request.address,53)).toEqual([ip6]);
    expect(parseVlessRequest(frame).address).toBe("2001:4860:4860:0:0:0:0:8888");
  }
  expect(canonicalIp("0:0:0:0:0:ffff:808:808")).toBe("8.8.8.8");
  expect(canonicalIp("::ffff:8.8.8.8")).toBe("8.8.8.8");
  expect(canonicalIp("2001:4860:4860:0:0:0:0:8888")).toBe(ip6);
});
it("excludes local, reserved, transition, malformed and mapped private literals",()=>{
  for(const host of ["::","::1","::ffff:127.0.0.1","0:0:0:0:0:ffff:0a00:1","::ffff:169.254.169.254",
    "fe80::123","fd00::1","ff01::2","64:ff9b::7f00:1","2001::1","2001:db8::1","2002:7f00::1",
    "3fff:fff::1","2001:4860::1%eth0","2606:4700:::1","2606::1::1","[::1]","127.1","0x7f.0.0.1",
    "10.0.0.1.","203.0.113.8","198.51.100.2","192.0.2.9","192.88.99.2"]){
    expect(isAllowedDestination(host,53),host).toBe(false);
    expect(()=>relayFrame(fakeKey,host,53,2)).toThrow();
  }
  for(const host of ["203.0.114.8","198.51.101.2","192.0.3.9"])expect(isAllowedDestination(host,443)).toBe(true);
  expect(isAllowedDestination(ip6,25)).toBe(false);
});
it("uses AAAA only for empty A, never to retry a denied answer",async()=>{
  const lookup=vi.fn(async (input:RequestInfo|URL)=>Response.json({
    Answer:String(input).includes("type=AAAA")?[{type:28,data:"fe80::1"},{type:28,data:ip6}]:[]
  }));
  expect(await addresses("example.com",443,lookup)).toEqual([ip6]);
  expect(lookup).toHaveBeenCalledTimes(2);
  const blocked=vi.fn(async()=>Response.json({Answer:[{type:1,data:"10.0.0.1"}]}));
  await expect(addresses("example.com",443,blocked)).rejects.toThrow("Blocked DNS result");
  expect(blocked).toHaveBeenCalledTimes(1);
});
it("parses split early data while preserving payload and fails closed on malformed input",async()=>{
  const bytes=packet();
  const token=btoa(String.fromCharCode(...bytes.slice(0,20))).replace(/=+$/,"");
  const r=await read(earlyData(token),bytes.slice(20));
  expect([...r.request.payload]).toEqual([0,1,29]);
  for(const invalid of ["abc,def","%","X".repeat(8200)])expect(()=>earlyData(invalid)).toThrow();
  await expect(read(packet(3).slice(0,19))).rejects.toThrow("Disable mux");
  await expect(read(packet(1,[99]))).rejects.toThrow("Unsupported address type");
  await expect(read(bytes.slice(0,21))).rejects.toThrow("Incomplete header");
  for(const command of [1,2])await expect(read(packet(command,[1,10,0,0,1]))).rejects.toThrow("non_public_ipv4");
});

function mockDb(){
  const spent:number[]=[];
  const db={
    prepare(query:string){return {bind(...values:unknown[]){return {run(){
      if(query.startsWith("UPDATE vpn_leases SET spent"))spent.push(Number(values[0]));
      if(query.startsWith("INSERT INTO vpn_settlement")||query.startsWith("INSERT INTO vpn_close"))spent.push(Number(values[3])+Number(values[4]));
      if(query.startsWith("INSERT INTO vpn_leases"))return {results:[{deadline:Math.floor(Date.now()/1000)+30,budget:4194304}]};
      return {results:[]};
    }};}};},
    async batch(statements:{run():unknown}[]){return statements.map(statement=>statement.run());}
  } as unknown as D1Database;
  return {db,spent};
}

it("frees a reservation exactly once on disconnect during a cold container start",async()=>{
  const [device,server]=Object.values(new WebSocketPair());
  device.accept();
  const {db,spent}=mockDb();
  const started=Promise.withResolvers<void>();
  const delayed=Promise.withResolvers<Response>();
  const relay={async fetch(){started.resolve();return delayed.promise;}};
  const session=serve(server,db,"8.8.8.8",()=>relay as unknown as ReturnType<Parameters<typeof serve>[3]>);
  device.send(packet());
  await started.promise;
  device.close();
  await session;
  expect(spent).toEqual([0]);
  delayed.resolve(new Response(null,{status:503}));
  await Promise.resolve();
  expect(spent).toEqual([0]);
});
it("does not query D1 for a disallowed UDP packet or empty probe",async()=>{
  for(const input of [packet(2,[1,127,0,0,1]),null]){
    const [device,server]=Object.values(new WebSocketPair());
    device.accept();
    const prepare=vi.fn();
    const session=serve(server,{prepare} as unknown as D1Database,"8.8.8.8",()=>{throw Error("unexpected relay")});
    if(input)device.send(input);else device.close();
    await session;
    expect(prepare).not.toHaveBeenCalled();
    device.close();
  }
});
it("settles once if a write is interrupted, while genuine failures still propagate",async()=>{
  const lease={id:"id",generation:1,sessionId:"s",expiresAt:100,byteBudget:1000};
  for(const interrupted of [true,false]){
    const stop=new AbortController();
    const release=vi.fn(async()=>{});
    const pending=Promise.withResolvers<null>();
    const client:ByteChannel={async read(){return new Uint8Array([9]);},async write(){},close(){}};
    const remote:ByteChannel={read(){return pending.promise;},close(){pending.resolve(null);},async write(){
      if(interrupted)stop.abort();
      throw new TypeError("This socket has been closed.");
    }};
    const result=relayTcp(client,remote,lease,{async renew(){throw Error("unexpected")},release},{now:()=>1,signal:stop.signal});
    if(interrupted)await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toThrow("socket has been closed");
    expect(release).toHaveBeenCalledExactlyOnceWith(lease,{uploadedBytes:1,downloadedBytes:0});
  }
});
it("retains the final buffered container packet after a clean close",async()=>{
  const [peer,ws]=Object.values(new WebSocketPair());
  peer.accept();
  const reader=webChannel(ws,true);
  const closed=new Promise<void>(resolve=>ws.addEventListener("close",()=>resolve()));
  peer.send(new Uint8Array([0,0,9]));
  peer.close(1000);
  await closed;
  expect(await reader.read()).toEqual(new Uint8Array([0,0,9]));
  expect(await reader.read()).toBeNull();
});

it("uses a split WebSocket early header and DNS answer through a full IPv6 UDP relay",async()=>{
  const [device,server]=Object.values(new WebSocketPair());
  const [worker,container]=Object.values(new WebSocketPair());
  device.binaryType=container.binaryType="arraybuffer";
  device.accept();container.accept();
  const {db,spent}=mockDb();
  const name=new TextEncoder().encode("example.com");
  const bytes=packet(2,[2,name.length,...name]);
  const frames:Uint8Array[]=[];
  const stub={async fetch(){
    return new Response(null,{status:101,webSocket:worker,headers:{"X-Relay-Key":fakeKey}});
  }};
  container.addEventListener("message",e=>{
    frames.push(new Uint8Array(e.data as ArrayBuffer));
    if(frames.length===2)container.send(new Uint8Array([0,0,0,1,31]));
  });
  vi.stubGlobal("fetch",async(input:RequestInfo|URL,init:RequestInit)=>{
    const query = new Request(input,init);
    const v6 = query.url.includes("type=AAAA");
    return Response.json({Status:0,Answer:v6?[{type:28,data:ip6}]:[]});
  });
  try {
    const prefix=btoa(String.fromCharCode(...bytes.slice(0,24)));
    const session=serve(server,db,"8.8.8.8",()=>stub as unknown as ReturnType<Parameters<typeof serve>[3]>,prefix);
    const reply=Promise.withResolvers<Uint8Array>();
    device.addEventListener("message",e=>reply.resolve(new Uint8Array(e.data as ArrayBuffer)));
    device.addEventListener("close",()=>reply.reject(Error("closed before response")));
    device.send(bytes.slice(24));
    await Promise.race([reply.promise,session]);
    expect(frames).toEqual([relayFrame(fakeKey,ip6,53,2),new Uint8Array([0,1,29])]);
    expect(await reply.promise).toEqual(new Uint8Array([0,0,0,1,31]));
    device.close();await session;
    expect(spent).toEqual([8]);
  }finally{vi.unstubAllGlobals();}
});

it("reports a pre-header client 1006 without admission or surfacing it as a relay failure",async()=>{
  const ws=Object.assign(new EventTarget(),{readyState:1,accept(){},send:vi.fn(),close:vi.fn()});
  const prepare=vi.fn(),relay=vi.fn(),warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
  try{
    const task=serve(ws as unknown as WebSocket,{prepare} as unknown as D1Database,"8.8.8.8",relay,null,{},"SIN");
    ws.dispatchEvent(Object.assign(new Event("close"),{code:1006}));
    await task;
    expect(warn).toHaveBeenCalledExactlyOnceWith("[VPN Disconnect] client 1006",
      expect.objectContaining({stage:"header",code:1006,clientData:false,side:"client",colo:"SIN"}));
    expect(prepare).not.toHaveBeenCalled();
    expect(relay).not.toHaveBeenCalled();
  }finally{warn.mockRestore()}
});

it("settles a mid-stream client 1006 once and attributes the loss to the client",async()=>{
  const ws=Object.assign(new EventTarget(),{readyState:1,accept(){},send:vi.fn(),close:vi.fn()});
  const {db,spent}=mockDb(),sent=Promise.withResolvers<void>();
  const [peer,worker]=Object.values(new WebSocketPair());
  peer.accept();
  let count=0;
  peer.addEventListener("message",()=>{if(++count===2)sent.resolve()});
  const stub={fetch:vi.fn(async()=>new Response(null,{status:101,webSocket:worker,headers:{"X-Relay-Key":fakeKey}}))};
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
  try{
    const task=serve(ws as unknown as WebSocket,db,"8.8.8.8",()=>stub as unknown as ReturnType<Parameters<typeof serve>[3]>,null,{},"PNH");
    ws.dispatchEvent(new MessageEvent("message",{data:packet().buffer}));
    await sent.promise;
    ws.dispatchEvent(Object.assign(new Event("close"),{code:1006}));
    await task;
    expect(spent).toEqual([3]);
    expect(stub.fetch).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledExactlyOnceWith("[VPN Disconnect] client 1006",
      expect.objectContaining({stage:"relay",code:1006,clientData:true,side:"client",colo:"PNH",backend:"container"}));
    expect(JSON.stringify(warn.mock.calls)).not.toContain("8.8.8.8");
  }finally{warn.mockRestore();peer.close()}
});

it("handles a byte-at-a-time header followed by a large payload without losing the tail",async()=>{
  const name=new TextEncoder().encode("a".repeat(63)+".example.org");
  const prefix=packet(1,[2,name.length,...name]).slice(0,-3);
  const bytes=Uint8Array.from({length:65537},(_,i)=>i%229);
  const final=new Uint8Array(bytes.length+1);
  final[0]=prefix[prefix.length-1];final.set(bytes,1);
  const result=await read(...Array.from(prefix.slice(0,-1),b=>Uint8Array.of(b)),final);
  expect(result.request.address).toBe(new TextDecoder().decode(name));
  expect(result.request.payload.length).toBe(bytes.length);
  expect(result.request.payload.every((b,i)=>b===bytes[i])).toBe(true);
});

import {Ledger} from "../src/network/ledger";
it("totals confirmed usage across renewals without counting unresolved reservations",async()=>{
  const {db}=mockDb();
  const ledger=new Ledger(db,"customer","192.0.2.1","session");
  const first=await ledger.issue();
  const next=await ledger.renew(first,{uploadedBytes:80,downloadedBytes:40});
  expect(ledger).toMatchObject({uploaded:80,downloaded:40,finished:false});
  await expect(ledger.release(next,{uploadedBytes:0,downloadedBytes:next.byteBudget+1})).rejects.toThrow();
  expect(ledger).toMatchObject({uploaded:80,downloaded:40,finished:false});
  await ledger.release(next,{uploadedBytes:11,downloadedBytes:59});
  expect(ledger).toMatchObject({uploaded:91,downloaded:99,finished:true});
});
it("samples a settled disconnect without logging customer or destination details",async()=>{
  const [client,server]=Object.values(new WebSocketPair());
  client.accept();
  const {db}=mockDb(),started=Promise.withResolvers<void>(),delayed=Promise.withResolvers<Response>();
  const relay={async fetch(){started.resolve();return delayed.promise}};
  const info=vi.spyOn(console,"info").mockImplementation(()=>{});
  const sampler=vi.spyOn(Math,"random").mockReturnValue(0);
  try{
    const session=serve(server,db,"192.0.2.1",()=>relay as unknown as ReturnType<Parameters<typeof serve>[3]>);
    client.send(packet());await started.promise;client.close();await session;
    const entry=info.mock.calls.find(c=>c[0]==="[VPN Session]");
    expect(entry?.[1]).toMatchObject({finished:true,uploaded:0,downloaded:0,empty:true,reason:"peer_closed",durationMs:expect.any(Number)});
    expect(JSON.stringify(entry)).not.toMatch(/192\.0\.2\.1|8\.8\.8\.8|00000000-/);
  }finally{info.mockRestore();sampler.mockRestore();delayed.resolve(new Response(null,{status:503}))}
});
