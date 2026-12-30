import {it,expect,vi} from "vite-plus/test";
import {bufferStats,memoryPlan,tcpReader} from "../src/network/tcp-reader";
import {superviseDirect} from "../src/fleet/direct";
import type {Lease} from "../src/security/admission";

it("grows for bulk transfers, reuses each buffer and shrinks again for interactive traffic",async()=>{
  const buffers:ArrayBufferLike[]=[],sizes:number[]=[];
  const stream={getReader(options:{mode:string}){
    expect(options.mode).toBe("byob");
    return {async read(view:Uint8Array){
      buffers.push(view.buffer);sizes.push(view.length);
      return {done:false,value:view.subarray(0,buffers.length<=6?view.length:1)}
    }}
  }} as unknown as ReadableStream<Uint8Array>;
  const reader=tcpReader(stream,true);
  try{
    for(let i=0;i<25;i++){
      const bytes=await reader.read();
      if(i>=6)expect(bytes?.length).toBe(1)
    }
    expect(sizes).toEqual([...[8,16,32,64,32,16].flatMap((k,i)=>Array([2,2,2,8,8,3][i]).fill(k*1024))]);
    expect(buffers[0]).toBe(buffers[1]);expect(buffers[5]).not.toBe(buffers[6]);
  }finally{reader.release();reader.release()}
});
it("keeps the normal reader for excluded accounts and unsupported streams",async()=>{
  for(const enabled of [true,false]){
    const read=vi.fn(async()=>({done:false,value:Uint8Array.of(1)}));
    const stream={getReader(options?:unknown){if(options)throw TypeError();return {read}}} as unknown as ReadableStream<Uint8Array>;
    const reader=tcpReader(stream,enabled);
    expect(reader.mode).toBe(enabled?"fallback":"standard");
    expect(await reader.read()).toEqual(Uint8Array.of(1));
    expect(read).toHaveBeenCalledWith();
    reader.release()
  }
});
it("never refunds a missing, excessive, premature or wrong-lease receipt",async()=>{
  const lease:Lease={id:"one",byteBudget:4194304,generation:1,sessionId:"session",expiresAt:Math.floor(Date.now()/1000)+30};
  for(const receipt of [null,{kind:"end",id:"one",up:1,down:lease.byteBudget},{kind:"end",id:"other",up:1,down:1},
      {kind:"renew",id:"one",up:12,down:12},{kind:"end",id:"one",up:-1,down:100}]){
    const channel={async read(){return receipt?new TextEncoder().encode(JSON.stringify(receipt)):null},write(){},close(){}};
    const service={release:vi.fn(),renew:vi.fn()};
    await expect(superviseDirect({send(){}} as unknown as WebSocket,channel,lease,service,"8.8.8.8",443)).rejects.toThrow();
    expect(service.release).not.toHaveBeenCalled();expect(service.renew).not.toHaveBeenCalled()
  }
});

it("reuses full returned views, caps bulk reads at 64 KiB and shrinks after a burst",async()=>{
  const sizes:number[]=[];
  let previous:Uint8Array|undefined;
  const stream={getReader(){
    return {async read(view:Uint8Array){
      if(previous && previous.length===view.length)expect(view).toBe(previous);
      sizes.push(view.length);
      const returned=sizes.length<=16?view:view.subarray(17,18);
      previous=returned;
      return {done:false,value:returned};
    }};
  }} as unknown as ReadableStream<Uint8Array>;
  const reader=tcpReader(stream,true);
  try {
    expect(reader.mode).toBe("adaptive");
    for(let i=0;i<41;i++){
      const bytes=await reader.read();
      if(i>=16)expect(bytes?.length).toBe(1);
    }
    expect(sizes).toEqual([8,16,32,64,32,16,8].flatMap((k,i)=>Array([2,2,2,18,8,8,1][i]).fill(k*1024)));
  }finally{reader.release()}
});

it("respects the isolate buffer limit across concurrency, fallback and a late read",async()=>{
  const pending=Promise.withResolvers<{done:boolean;value:Uint8Array}>();
  let standard=0;
  const stream={getReader(options?:unknown){
    if(!options)standard++;
    return {read:()=>pending.promise};
  }} as unknown as ReadableStream<Uint8Array>;
  const readers=Array.from({length:8192},()=>tcpReader(stream,true));
  try{
    expect(standard).toBe(0);
    const next=readers[0].read();
    const fallback=tcpReader(stream,true);
    expect(standard).toBe(1);
    fallback.release();
    readers[0].release();readers[0].release();
    pending.resolve({done:false,value:Uint8Array.of(1)});
    expect(await next).toBeNull();
    readers.push(tcpReader(stream,true),tcpReader(stream,true));
    expect(standard).toBe(2);
  }finally{readers.forEach(reader=>reader.release())}
});

it("allows a first-dial handback only before usage with an unexpired original grant",async()=>{
  const lease:Lease={id:"one",byteBudget:4194304,generation:1,sessionId:"s",expiresAt:Math.floor(Date.now()/1000)+25};
  const service={release:vi.fn(),renew:vi.fn()};
  const handback=(up:number,l=lease)=>superviseDirect({send(){}} as unknown as WebSocket,
    {async read(){return new TextEncoder().encode(JSON.stringify({kind:"fallback",id:"one",up,down:0}))},write(){},close(){}},
    l,service,"8.8.8.8",443);
  expect(await handback(0)).toBe("fallback");
  await expect(handback(1)).rejects.toThrow();
  await expect(handback(0,{...lease,expiresAt:lease.expiresAt-23})).rejects.toThrow();
  expect(service.release).not.toHaveBeenCalled();
  expect(service.renew).not.toHaveBeenCalled()
});

it("accepts a delayed final receipt without allowing any new traffic after expiry",async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(100000);
    const lease:Lease={id:"receipt",byteBudget:8192,generation:1,sessionId:"s",expiresAt:101};
    const service={release:vi.fn(),renew:vi.fn()};
    const response=Promise.withResolvers<Uint8Array|null>();
    const channel={read:()=>response.promise,write(){},close(){response.resolve(null)}};
    const ws={send:vi.fn()} as unknown as WebSocket;
    const session=superviseDirect(ws,channel,lease,service,"8.8.8.8",443);
    const encode=(kind:string)=>new TextEncoder().encode(JSON.stringify({kind,id:lease.id,up:20,down:30}));
    await vi.advanceTimersByTimeAsync(4800);
    response.resolve(encode("end"));await session;
    expect(service.release).toHaveBeenCalledExactlyOnceWith(lease,{uploadedBytes:20,downloadedBytes:30});
    await expect(superviseDirect(ws,{...channel,read:async()=>encode("renew")},lease,service,"8.8.8.8",443)).rejects.toThrow("invalid renewal");
    const waiting=Promise.withResolvers<null>();
    const late=superviseDirect(ws,{...channel,read:()=>waiting.promise,close(){waiting.resolve(null)}},lease,service,"8.8.8.8",443);
    const timeout=expect(late).rejects.toThrow("receipt_timeout");
    await vi.advanceTimersByTimeAsync(2201);await timeout;
    expect(service.renew).not.toHaveBeenCalled();
    expect(service.release).toHaveBeenCalledOnce();
  }finally{vi.useRealTimers()}
});

it("retains unread bytes when bulk BYOB is unsupported",async()=>{
  const stream=new ReadableStream<Uint8Array>({start(c){
    c.enqueue(Uint8Array.of(1));c.enqueue(Uint8Array.of(2));c.close();
  }});
  const reader=tcpReader(stream,false,true);
  expect((await reader.nativeReader!.read()).value).toEqual(Uint8Array.of(1));
  const fallback=reader.tryBulk!();
  expect((await fallback!.read()).value).toEqual(Uint8Array.of(2));
  expect((await fallback!.read()).done).toBe(true);
  reader.release();
});

it("keeps experimental memory opt-in and releases oversized views on inactivity",async()=>{
  expect(memoryPlan("balanced","1024")).toEqual({poolLimit:64<<20,maximum:65536});
  expect(memoryPlan("aggressive","1024")).toEqual({poolLimit:80<<20,maximum:1<<20});
  const stream={getReader(){return {read:async(value:Uint8Array)=>({value,done:false})}}} as unknown as ReadableStream<Uint8Array>;
  vi.useFakeTimers();
  const before=bufferStats().reserved;
  const r=tcpReader(stream,true,false,memoryPlan("aggressive","1024"));
  try{
    for(let i=0;i<15;i++)await r.read();
    expect(bufferStats().reserved-before).toBe(1<<20);
    vi.advanceTimersByTime(5001);
    await r.read();
    expect(bufferStats().reserved-before).toBe(8192);
  }finally{r.release();vi.useRealTimers()}
  expect(bufferStats().reserved).toBe(before);
});
