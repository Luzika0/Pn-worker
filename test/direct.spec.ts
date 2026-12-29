import {it,expect,vi} from "vite-plus/test";
import {tcpReader} from "../src/network/tcp-reader";
import {superviseDirect} from "../src/fleet/direct";
import type {Lease} from "../src/security/admission";

it("grows for bulk transfers, reuses each buffer and shrinks again for interactive traffic",async()=>{
  const buffers:ArrayBufferLike[]=[],sizes:number[]=[];
  const stream={getReader(options:{mode:string}){
    expect(options.mode).toBe("byob");
    return {async read(view:Uint8Array){
      buffers.push(view.buffer);sizes.push(view.length);
      return {done:false,value:view.subarray(0,buffers.length<=8?view.length:1)}
    }}
  }} as unknown as ReadableStream<Uint8Array>;
  const reader=tcpReader(stream,true);
  try{
    for(let i=0;i<25;i++){
      const bytes=await reader.read();
      if(i>=8)expect(bytes?.length).toBe(1)
    }
    expect(sizes).toEqual([...[8,16,32,16,8].flatMap((k,i)=>Array([4,4,8,8,1][i]).fill(k*1024))]);
    expect(buffers[0]).toBe(buffers[1]);expect(buffers[7]).not.toBe(buffers[8]);
  }finally{reader.release();reader.release()}
});
it("keeps the normal reader for excluded accounts and unsupported streams",async()=>{
  for(const enabled of [true,false]){
    const read=vi.fn(async()=>({done:false,value:Uint8Array.of(1)}));
    const stream={getReader(options?:unknown){if(options)throw TypeError();return {read}}} as unknown as ReadableStream<Uint8Array>;
    const reader=tcpReader(stream,enabled);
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
