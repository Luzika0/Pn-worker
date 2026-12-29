import { expect, it, vi } from "vite-plus/test";
import { header, serve } from "../src/network/gateway";
import type { ByteChannel } from "../src/network/relay";
import { xudpChannel } from "../src/vless/xudp";

const outer=Uint8Array.of(0,...new Uint8Array(16),0,3);
const dst=[13,150,1,8,8,8,8];
const initial={address:"8.8.8.8",port:3478};
const data=[0,0,1,222];
const domain=(name:string)=>[13,150,2,name.length,...new TextEncoder().encode(name)];
const frame=(meta:number[],body=data)=>Uint8Array.of(meta.length>>8,meta.length&255,...meta,body.length>>8,body.length&255,...body);
const start=frame([0,0,1,1,2,...dst]);
const keep=frame([0,0,2,1]);
const join=(...parts:Uint8Array[])=>Uint8Array.from(parts.flatMap(p=>[...p]));
const input=(...parts:Uint8Array[]):ByteChannel=>({
  async read(){return parts.shift()??null;},async write(){},close(){}
});
const fragment=(b:Uint8Array)=>Array.from(b,v=>Uint8Array.of(v));

it("reads Xray single-XUDP even with a split outer header, session ID and datagram length",async()=>{
  const result=await header(input(...fragment(join(outer,start))));
  expect(result).toMatchObject({route:"container",xudp:true,request:{...initial,command:"udp",
    uuid:"00000000-0000-0000-0000-000000000000"}});
  const source=xudpChannel(input(result.request.payload,...fragment(Uint8Array.from(data)),keep),initial,initial.address,vi.fn());
  expect(await source.read()).toEqual(start);
  expect(await source.read()).toEqual(keep);
  expect(await source.read()).toBeNull();
});

it("rejects TCP Mux, nonzero IDs, invalid metadata and non-public first destinations before D1",async()=>{
  for(const meta of [
    [0,0,1,1,1,...dst],[0,1,1,1,2,...dst],[0,0,2,1,2,...dst],[0,0,1,3,2,...dst],
    [0,0,1,1,2,...dst,255],[0,0,1,1,2,0,25,1,8,8,8,8],[0,0,1,1,2,13,150,1,127,0,0,1],
    [0,0,1,1,2,...domain("service.internal")],[0,0,1,1,2,13,150,3,...Array(15).fill(0),1],
  ]){
    await expect(header(input(join(outer,frame(meta))))).rejects.toThrow();
  }
  await expect(header(input(join(outer,Uint8Array.of(1,17))))).rejects.toThrow();
  await expect(header(input(join(outer,frame([0,0,1,1,2,...dst],[]))))).rejects.toThrow("datagram");
});

it("pins DNS answers, strips the global ID, and validates server changes within one call",async()=>{
  const first=frame([0,0,1,1,2,...domain("voice.example.org"),1,2,3,4,5,6,7,8]);
  const changed=frame([0,0,2,1,2,...domain("voice2.example.org")]);
  const ip6=[13,150,3,0x20,1,0x48,0x60,0x48,0x60,...Array(8).fill(0),0x88,0x88];
  const expected=frame([0,0,2,1,2,...ip6]);
  const resolve=vi.fn(async()=>"2001:4860:4860::8888");
  const stream=xudpChannel(input(join(first,changed,changed,keep)),{address:"voice.example.org",port:3478},"8.8.8.8",resolve);
  for(const sample of [start,expected,expected,keep])expect(await stream.read()).toEqual(sample);
  expect(resolve).toHaveBeenCalledExactlyOnceWith("voice2.example.org",3478);
});
it("never forwards unchecked tail bytes, extra sessions, private targets or invalid DNS results",async()=>{
  for(const bad of [
    start,frame([0,1,2,1]),frame([0,0,2,1,1,...dst]),frame([0,0,2,1,2,13,150,1,10,0,0,1]),
    frame([0,0,2,1,2,...domain("voice.example.org")]),frame([0,0,2,1,2,...dst,0]),keep.slice(0,-1)
  ]){
    const stream=xudpChannel(input(join(start,bad)),initial,initial.address,async()=>"169.254.169.254");
    expect(await stream.read()).toEqual(start);
    await expect(stream.read()).rejects.toThrow();
  }
});
it("validates complete Keep frames in place and checks every split and trailing frame",async()=>{
  const stream=xudpChannel(input(start,keep,join(keep,frame([0,1,2,1]))),initial,initial.address,vi.fn());
  expect(await stream.read()).toEqual(start);
  expect(await stream.read()).toBe(keep);
  expect(await stream.read()).toEqual(keep);
  await expect(stream.read()).rejects.toThrow("Disable mux");
  for(let split=1;split<keep.length;split++){
    const parts=xudpChannel(input(join(start,keep.slice(0,split)),keep.slice(split)),initial,initial.address,vi.fn());
    expect(await parts.read()).toEqual(start);
    expect(await parts.read()).toEqual(keep);
    expect(await parts.read()).toBeNull();
  }
});
it("bounds peer changes per UDP session",async()=>{
  const changes=Array.from({length:16},(_,i)=>frame([0,0,2,1,2,13,150,1,8,8,4,i+1]));
  const stream=xudpChannel(input(start,...changes),initial,initial.address,async h=>h);
  for(const request of [start,...changes.slice(0,15)])expect(await stream.read()).toEqual(request);
  await expect(stream.read()).rejects.toThrow("target limit");
});

it("relays a real WebSocket pair using a separate service credential, XUDP replies and one D1 lease",async()=>{
  const [device,server]=Object.values(new WebSocketPair());
  const [worker,peer]=Object.values(new WebSocketPair());
  peer.binaryType=device.binaryType="arraybuffer";
  peer.accept();device.accept();
  const reply=frame([0,0,2,1,2,...dst],[99,33]);
  const expectedReply=join(Uint8Array.of(0,0),reply);
  const seen:Uint8Array[]=[];
  const response=Promise.withResolvers<Uint8Array>();
  device.addEventListener("message",e=>response.resolve(new Uint8Array(e.data as ArrayBuffer)));
  peer.addEventListener("message",e=>{
    seen.push(new Uint8Array(e.data as ArrayBuffer));
    if(seen.length===3)peer.send(expectedReply);
  });
  const fakeKey="ab".repeat(16);
  const stub={fetch:vi.fn(async()=>new Response(null,{status:101,webSocket:worker,headers:{"X-Relay-Key":fakeKey}}))};
  const spent:number[]=[];
  let leases=0;
  const db={
    prepare(query:string){return {bind(...values:unknown[]){return {run(){
      if(query.startsWith("UPDATE vpn_leases SET spent"))spent.push(Number(values[0]));
      if(query.startsWith("INSERT INTO vpn_settlement")||query.startsWith("INSERT INTO vpn_close"))spent.push(Number(values[3])+Number(values[4]));
      if(query.startsWith("INSERT INTO vpn_leases")){
        leases++;
        return {results:[{deadline:Math.floor(Date.now()/1000)+30,budget:4194304}]};
      }
      return {results:[]};
    }};}};},
    async batch(statements:{run():unknown}[]){return statements.map(s=>s.run());}
  } as unknown as D1Database;
  const session=serve(server,db,"192.0.2.1",()=>stub as unknown as ReturnType<Parameters<typeof serve>[3]>);
  device.send(outer);
  device.send(start.slice(0,8));
  device.send(join(start.slice(8),keep));
  try {
    expect(await Promise.race([response.promise,session])).toEqual(expectedReply);
    expect(seen).toEqual([Uint8Array.of(0,...Array(16).fill(171),0,3),start,keep]);
  }finally{device.close();await session;}
  expect(leases).toBe(1);
  expect(stub.fetch).toHaveBeenCalledTimes(1);
  expect(spent).toEqual([start.length+keep.length+expectedReply.length]);
});
