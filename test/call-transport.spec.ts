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
it("avoids an accidental shared 48-peer bottleneck but respects custom limits",()=>{
  expect(relayLimits(512,{RELAY_MAX_CONNECTIONS_PER_IP:"auto"}).maxPerIp).toBe(512);
  expect(relayLimits(16,{})).toEqual({maxPerIp:16,maxHandshakes:16});
  expect(relayLimits(512,{RELAY_MAX_CONNECTIONS_PER_IP:"48"}).maxPerIp).toBe(48);
});
