import { sampleDiagnostic } from "../src/network/diagnostics";
import { it, expect, vi } from "vite-plus/test";
import { webChannel } from "../src/network/channel";
import { relayTcp, type ByteChannel } from "../src/network/relay";
import { RelayListener } from "../src/network/upgrade";
import { relayLimits } from "../src/relay-container";

function socket(upstream = false) {
  const ws = Object.assign(new EventTarget(), {
    readyState: 1, bufferedAmount: 0, accept() {}, close: vi.fn(), send: vi.fn()
  });
  const channel = webChannel(ws as unknown as WebSocket, upstream);
  const receive = (data: Uint8Array) => ws.dispatchEvent(new MessageEvent("message", {data:data.buffer}));
  return {ws,channel,receive};
}

it("preserves queued call bytes, including split datagrams and a prepended payload", async () => {
  const {channel,receive} = socket();
  const bytes = Uint8Array.from({length:64000},(_,i)=>i%251);
  for (let i=0;i<bytes.length;i+=64) receive(bytes.slice(i,i+64));
  channel.prepend(new Uint8Array([17,22]));
  expect(channel.signal.aborted).toBe(false);
  expect(await channel.read()).toEqual(new Uint8Array([17,22]));
  const received = new Uint8Array(bytes.length);
  let offset=0,reads=0;
  while (offset<bytes.length) {
    const part = (await channel.read())!;
    received.set(part,offset);
    offset+=part.byteLength;
    reads++;
  }
  expect(reads).toBeLessThan(32);
  expect(received.every((value,i)=>value===bytes[i])).toBe(true);
  channel.close();
});
it("rejects excessive buffered bytes and identifies the affected leg", async () => {
  for (const upstream of [true,false]) {
    const {channel,receive,ws}=socket(upstream);
    receive(new Uint8Array(1024*1024));
    receive(new Uint8Array(1));
    expect(ws.close).toHaveBeenCalledWith(1009,"Unavailable");
    await expect(channel.read()).rejects.toMatchObject({message:"receive_limit",side:upstream?"container":"client"});
  }
});
it("survives a temporary send backlog and sends exactly once",async()=>{
  const {channel,ws}=socket();
  ws.bufferedAmount=1024*1024;
  const chunk=new Uint8Array([33,44]);
  const write=channel.write(chunk);
  expect(ws.send).not.toHaveBeenCalled();
  ws.bufferedAmount=0;
  await write;
  expect(ws.send).toHaveBeenCalledExactlyOnceWith(chunk);
  channel.close();
});
it("stops a stalled send on disconnect or a hard deadline",async()=>{
  for (const disconnect of [true,false]) {
    const {channel,ws}=socket();
    ws.bufferedAmount=1024*1024;
    const write=channel.write(new Uint8Array([5]));
    if (disconnect) {
      channel.close();
      await expect(write).rejects.toBe(channel.signal.reason);
    } else {
      await expect(write).rejects.toMatchObject({message:"write_backpressure",side:"client"});
    }
    expect(ws.send).not.toHaveBeenCalled();
    channel.close();
  }
});
it("retains the origin of real socket faults, ignoring errors after shutdown",async()=>{
  for(const upstream of [true,false]) {
    const {channel,ws}=socket(upstream);
    ws.dispatchEvent(new Event("error"));
    await expect(channel.read()).rejects.toMatchObject({message:"websocket_error",side:upstream?"container":"client"});
  }
  const {channel,ws}=socket();
  channel.close();
  ws.dispatchEvent(new Event("error"));
  expect(await channel.read()).toBeNull();
});
it("keeps uploads flowing during a stalled download without losing quota accounting",async()=>{
  const slow=Promise.withResolvers<void>(), started=Promise.withResolvers<void>();
  const eof=Promise.withResolvers<null>(), sent=Promise.withResolvers<void>();
  const release=vi.fn(async()=>{});
  let uploads=0,downloads=0;
  const client:ByteChannel={
    async read(){await started.promise;return uploads++ ? eof.promise : new Uint8Array(17);},
    async write(){started.resolve();await slow.promise;},
    close(){eof.resolve(null);}
  };
  const remote:ByteChannel={
    async read(){return downloads++ ? eof.promise : new Uint8Array(21);},
    async write(){sent.resolve();},
    close(){eof.resolve(null);}
  };
  const initial={id:"a",sessionId:"s",generation:1,expiresAt:30,byteBudget:30};
  const renew=vi.fn(async()=>({...initial,id:"b",generation:2}));
  const task=relayTcp(client,remote,initial,{release,renew},{now:()=>1});
  try{
    await sent.promise;
    expect(renew).toHaveBeenCalledExactlyOnceWith(initial,{uploadedBytes:0,downloadedBytes:21});
  } finally {slow.resolve();eof.resolve(null);await task;}
  expect(release).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({id:"b"}),{uploadedBytes:17,downloadedBytes:0});
});
it("uses one cold readiness sequence but separate private sockets for concurrent sessions",async()=>{
  const listener=new RelayListener();
  const start=vi.fn(async()=>{});
  const ready=Promise.withResolvers<void>();
  const attempt=vi.fn(async()=>{
    await ready.promise;
    return {status:101,webSocket:{}} as Response;
  });
  const sessions=Array.from({length:64},()=>listener.connect(false,start,attempt));
  await Promise.resolve();
  expect(start).toHaveBeenCalledTimes(1);
  expect(attempt).toHaveBeenCalledTimes(1);
  ready.resolve();
  const sockets=(await Promise.all(sessions)).map(r=>r.webSocket);
  expect(new Set(sockets).size).toBe(64);
  await listener.connect(true,start,attempt);
  expect(start).toHaveBeenCalledTimes(1);
  await listener.connect(false,start,attempt);
  expect(start).toHaveBeenCalledTimes(2);
});
it("recovers after failed cold start and bounds retries on a busy warm listener",async()=>{
  const listener=new RelayListener();
  const start=vi.fn(async()=>{});
  const fail=vi.fn(async()=>new Response(null,{status:503}));
  const noWait=async()=>{};
  const [one,two]=await Promise.allSettled([1,2].map(()=>listener.connect(false,start,fail,undefined,noWait)));
  expect([one.status,two.status]).toEqual(["rejected","rejected"]);
  expect(fail).toHaveBeenCalledTimes(24);
  await listener.connect(true,start,async()=>({status:101,webSocket:{}} as Response));
  expect(start).toHaveBeenCalledTimes(2);
  fail.mockClear();
  await expect(listener.connect(true,start,fail,undefined,noWait)).rejects.toThrow("upgrade unavailable");
  expect(fail).toHaveBeenCalledTimes(4);
});
it("cancels a waiting request without cancelling another customer's upgrade", async()=>{
  const listener=new RelayListener(), ready=Promise.withResolvers<void>();
  const start=async()=>ready.promise;
  const attempt=vi.fn(async()=>({status:101,webSocket:{}} as Response));
  const stop=new AbortController();
  const first=listener.connect(false,start,attempt);
  const second=listener.connect(true,start,attempt,stop.signal);
  stop.abort();
  ready.resolve();
  await expect(first).resolves.toMatchObject({status:101});
  await expect(second).rejects.toMatchObject({name:"AbortError"});
  expect(attempt).toHaveBeenCalledTimes(1);
});
it("avoids an accidental shared 48-peer bottleneck even with legacy settings",()=>{
  expect(relayLimits(512,{RELAY_MAX_CONNECTIONS_PER_IP:"auto"}).maxPerIp).toBe(512);
  expect(relayLimits(16,{})).toEqual({maxPerIp:16,maxHandshakes:16});
  expect(relayLimits(512,{RELAY_MAX_CONNECTIONS_PER_IP:"48"}).maxPerIp).toBe(512);
});

it("drains complete upstream frames before reporting 1006 and never sends a reserved close code",async()=>{
  const {channel,ws,receive}=socket(true);
  receive(Uint8Array.of(0,0));
  receive(Uint8Array.of(8,9));
  ws.dispatchEvent(Object.assign(new Event("close"),{code:1006}));
  expect(await channel.read()).toEqual(Uint8Array.of(0,0));
  expect(await channel.read()).toEqual(Uint8Array.of(8,9));
  await expect(channel.read()).rejects.toMatchObject({message:"websocket_error",code:1006,side:"container"});
  expect(ws.close).toHaveBeenCalledExactlyOnceWith(1011,"Unavailable");
  const client=socket();
  client.receive(Uint8Array.of(12));
  client.ws.dispatchEvent(Object.assign(new Event("close"),{code:1006}));
  await expect(client.channel.read()).rejects.toMatchObject({side:"client",code:1006});
});

it("closes the client with 1011 on upstream loss without replay or duplicate settlement",async()=>{
  const client=socket(),relay=socket(true);
  const release=vi.fn(async()=>{}),renew=vi.fn();
  const sent=Promise.withResolvers<void>();
  relay.ws.send.mockImplementation(()=>sent.resolve());
  const initial={id:"a",sessionId:"s",generation:1,expiresAt:30,byteBudget:30};
  const task=relayTcp(client.channel,relay.channel,initial,{release,renew},{signal:client.channel.signal,now:()=>1});
  client.receive(Uint8Array.of(1,2,3));
  await sent.promise;
  relay.ws.dispatchEvent(Object.assign(new Event("close"),{code:1006}));
  await expect(task).rejects.toMatchObject({message:"relay_closed_early",side:"container",code:1006});
  expect(client.ws.close).toHaveBeenCalledExactlyOnceWith(1011,"Unavailable");
  expect(relay.ws.send).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledExactlyOnceWith(initial,{uploadedBytes:3,downloadedBytes:0});
});

it("serializes both directions behind a pending renewal even when one packet fits the old lease",async()=>{
  const client=socket(),remote=socket(true),ready=Promise.withResolvers<void>(),resume=Promise.withResolvers<void>();
  const initial={id:"a",sessionId:"s",generation:1,expiresAt:30,byteBudget:3};
  const next={...initial,id:"b",generation:2,byteBudget:8};
  const release=vi.fn(async()=>{}),renew=vi.fn(async()=>{ready.resolve();await resume.promise;return next});
  const task=relayTcp(client.channel,remote.channel,initial,{release,renew},{now:()=>1,signal:client.channel.signal});
  client.receive(new Uint8Array(5));
  await ready.promise;
  remote.receive(new Uint8Array(2));
  await Promise.resolve();await Promise.resolve();
  expect(client.ws.send).not.toHaveBeenCalled();
  const written=Promise.withResolvers<void>();
  client.ws.send.mockImplementation(()=>written.resolve());
  resume.resolve();await written.promise;
  client.channel.close();await task;
  expect(renew).toHaveBeenCalledExactlyOnceWith(initial,{uploadedBytes:0,downloadedBytes:0});
  expect(release).toHaveBeenCalledExactlyOnceWith(next,{uploadedBytes:5,downloadedBytes:2});
  expect(remote.ws.send).toHaveBeenCalledTimes(1);
});

it("delivers waiting WebSocket reads in order without relaxing the frame limit",async()=>{
  const {channel,receive,ws}=socket();
  const first=channel.read();
  receive(Uint8Array.of(1));
  receive(Uint8Array.of(2));
  expect(await first).toEqual(Uint8Array.of(1));
  expect(await channel.read()).toEqual(Uint8Array.of(2));
  const next=channel.read();
  receive(new Uint8Array(1024*1024+1));
  await expect(next).rejects.toMatchObject({message:"receive_limit",side:"client"});
  expect(ws.close).toHaveBeenCalledExactlyOnceWith(1009,"Unavailable");
});

it("keeps immediate sends synchronous and applies the drain guard only during backpressure",async()=>{
  const {ws,channel}=socket();
  const part=Uint8Array.of(9);
  expect(channel.write(part)).toBeUndefined();
  ws.bufferedAmount=1024*1024;
  const drain=channel.write(part);
  expect(ws.send).toHaveBeenCalledTimes(1);
  ws.bufferedAmount=0;
  await drain;
  expect(ws.send).toHaveBeenCalledTimes(2);
  channel.close();
});

it("coalesces queued short frames without waiting for more bytes or crossing large frames",async()=>{
  const {channel,receive}=socket();
  const original=Uint8Array.from({length:16384},(_,i)=>i%239);
  for(let i=0;i<original.length;i+=128)receive(original.slice(i,i+128));
  const large=new Uint8Array(16384).fill(239);
  receive(large);
  receive(Uint8Array.of(5,7));
  const output=new Uint8Array(original.length);
  let offset=0,reads=0;
  while(offset<original.length){
    const part=(await channel.read())!;
    output.set(part,offset);offset+=part.length;reads++;
  }
  expect(reads).toBe(4);
  expect(output.every((b,i)=>original[i]===b)).toBe(true);
  expect((await channel.read())!.buffer).toBe(large.buffer);
  expect(await channel.read()).toEqual(Uint8Array.of(5,7));
  channel.close();
});

it("delivers an advisory overload close over a Workers WebSocket pair",async()=>{
  const [peer,server]=Object.values(new WebSocketPair());
  const channel=webChannel(server);
  const done=Promise.withResolvers<CloseEvent>();
  peer.addEventListener("close",event=>done.resolve(event));
  peer.accept();
  channel.fail(1013,undefined,6);
  await expect(done.promise).resolves.toMatchObject({code:1013,reason:"Retry in 6s"});
});

it("reports the first fault per label and counts repeats without a flush timer",()=>{
  expect(sampleDiagnostic("test-vps",10)).toBe(0);
  for(let i=0;i<200;i++)expect(sampleDiagnostic("test-vps",100+i)).toBeUndefined();
  expect(sampleDiagnostic("test-client",301)).toBe(0);
  expect(sampleDiagnostic("test-vps",10010)).toBe(200);
  expect(sampleDiagnostic("test-vps",20010)).toBe(0);
});

it("packs only ready TCP bytes, keeps large views intact and delivers the next small reply immediately",async()=>{
  const {channel,receive}=socket(true);
  channel.packQueuedTcp();
  const first=Uint8Array.of(4,5);
  const ready=channel.read();
  receive(first);
  expect((await ready)?.buffer).toBe(first.buffer);
  receive(Uint8Array.of(7));
  receive(Uint8Array.of(8,9));
  channel.prepend(Uint8Array.of(6));
  const large=new Uint8Array(65536).fill(17);
  receive(large);
  expect(await channel.read()).toEqual(Uint8Array.of(6,7,8,9));
  expect((await channel.read())?.buffer).toBe(large.buffer);
  const next=channel.read();
  await expect(channel.read()).rejects.toThrow("Concurrent channel read");
  receive(Uint8Array.of(10));
  expect(await next).toEqual(Uint8Array.of(10));
  channel.close();
  expect(await channel.read()).toBeNull();
});

it("preserves packed burst order through the last partial block and reports a late upstream loss",async()=>{
  const {channel,receive,ws}=socket(true);
  channel.packQueuedTcp();
  const input=Uint8Array.from({length:70007},(_,i)=>i%251);
  for(let i=0;i<input.length;i+=151)receive(input.slice(i,i+151));
  ws.dispatchEvent(Object.assign(new Event("close"),{code:1006}));
  let at=0;
  while(at<input.length){
    const bytes=(await channel.read())!;
    expect(bytes.length).toBeLessThanOrEqual(16384);
    expect(bytes.every((b,i)=>input[at+i]===b)).toBe(true);
    at+=bytes.length;
  }
  expect(at).toBe(input.length);
  await expect(channel.read()).rejects.toMatchObject({code:1006,side:"container"});
});

it("settles a queued TCP burst once and stops before an over-budget download",async()=>{
  const client=socket(),remote=socket(true);
  remote.channel.packQueuedTcp();
  remote.receive(Uint8Array.of(11,12));
  remote.receive(Uint8Array.of(13));
  remote.receive(new Uint8Array(65536));
  const initial={id:"a",sessionId:"s",generation:1,expiresAt:30,byteBudget:3};
  const release=vi.fn(async()=>{}),renew=vi.fn(async()=>{throw Error("quota_exhausted")});
  await expect(relayTcp(client.channel,remote.channel,initial,{release,renew},{now:()=>1}))
    .rejects.toThrow("quota_exhausted");
  expect(client.ws.send).toHaveBeenCalledExactlyOnceWith(Uint8Array.of(11,12,13));
  expect(renew).toHaveBeenCalledExactlyOnceWith(initial,{uploadedBytes:0,downloadedBytes:3});
  expect(release).toHaveBeenCalledExactlyOnceWith(initial,{uploadedBytes:0,downloadedBytes:3});
});

it("packs a partial queued TCP tail into the same outgoing message",async()=>{
  const {channel,receive}=socket(true);
  channel.packQueuedTcp();
  for(let i=1;i<=6;i++)receive(Uint8Array.of(i));
  expect(await channel.read()).toEqual(Uint8Array.of(1,2,3,4,5,6));
  channel.close();
});

it("measures queued payload without retaining the close reason or changing the stream",async()=>{
  const {channel,receive,ws}=socket();
  receive(Uint8Array.of(1,2));receive(Uint8Array.of(3,4));
  expect(await channel.read()).toEqual(Uint8Array.of(1,2));
  expect(await channel.read()).toEqual(Uint8Array.of(3,4));
  ws.dispatchEvent(Object.assign(new Event("close"),{code:1001,reason:"private"}));
  expect(channel.diagnostics()).toEqual({queuedPeak:4,drains:0,peakBacklog:0,peerCode:1001});
  expect(await channel.read()).toBeNull();
});
it("counts a backlogged write once and never replays it",async()=>{
  vi.useFakeTimers();
  const {channel,ws}=socket();
  try{
    ws.bufferedAmount=1048576;
    const pending=channel.write(Uint8Array.of(1));
    expect(ws.send).not.toHaveBeenCalled();
    ws.bufferedAmount=0;
    await vi.advanceTimersByTimeAsync(32);await pending;
    expect(channel.diagnostics()).toMatchObject({drains:1,peakBacklog:1048576});
    expect(ws.send).toHaveBeenCalledTimes(1);
  }finally{channel.close();vi.useRealTimers()}
});
