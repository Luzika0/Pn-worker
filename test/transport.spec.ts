import { expect, it } from "vite-plus/test";
import { openRelay } from "../src/network/upgrade";
import { addresses, gatewayReason, isWorkerEgressBlocked } from "../src/network/gateway";
import { relayTcp, type ByteChannel } from "../src/network/relay";

it("retries cold listener and transient HTTP errors before forwarding",async()=>{
  let calls=0;
  const ok={status:101,webSocket:{}} as Response;
  const response=await openRelay(async()=>{
    calls++;
    if(calls===1)throw Error("The container is not listening in the TCP address 10.0.0.1:8080");
    if(calls===2)return new Response(null,{status:503});
    return ok;
  },async()=>{});
  expect(response).toBe(ok);
  expect(calls).toBe(3);
});
it("bounds cold starts and stops immediately on a rejected handshake",async()=>{
  let calls=0;
  await expect(openRelay(async()=>{calls++;throw Error("not listening")},async()=>{})).rejects.toThrow("listener unavailable");
  expect(calls).toBe(24);
  await expect(openRelay(async()=>{calls++;return new Response(null,{status:403})},async()=>{})).rejects.toThrow("upgrade rejected");
  expect(calls).toBe(25);
});
it("only selects distinct validated public IPv4 answers",async()=>{
  const lookup=async()=>Response.json({Answer:["10.0.0.1","8.8.8.8","8.8.8.8","1.1.1.1"].map(data=>({type:1,data}))});
  expect(await addresses("example.com",443,lookup)).toEqual(["8.8.8.8","1.1.1.1"]);
  await expect(addresses("example.com",443,async()=>Response.json({Answer:[{type:1,data:"127.0.0.1"}]}))).rejects.toThrow("Blocked DNS result");
});
it("does not include raw errors or credential values in logs",()=>{
  expect(gatewayReason(Error("D1_ERROR: secret"))).toBe("database_error");
  expect(gatewayReason(Error("secret"))).toBe("unexpected");
  expect(gatewayReason(Error("ip_mismatch"))).toBe("ip_mismatch");
});
it("recognizes Worker socket egress errors for Container TCP fallback",()=>{
  expect(isWorkerEgressBlocked(new TypeError("proxy request failed, cannot connect to the specified address"))).toBe(true);
  expect(gatewayReason(Error("Worker egress restricted"))).toBe("egress_restricted");
  expect(isWorkerEgressBlocked(Error("connection refused"))).toBe(false);
});

it("settles a replacement reservation even if the peer closes during renewal",async()=>{
  let end!: (v:null)=>void;
  let released="";
  const client:ByteChannel={async read(){return new Uint8Array([1,2]);},async write(){},close(){}};
  const upstream:ByteChannel={read(){return new Promise<null>(resolve=>{end=resolve;});},async write(){throw Error("unexpected write");},close(){}};
  await expect(relayTcp(client,upstream,{id:"old",sessionId:"s",generation:1,expiresAt:99,byteBudget:1},{
    async renew(l){end(null);await Promise.resolve();return {...l,id:"new",generation:2};},
    async release(l){released=l.id;}
  },{now:()=>1})).resolves.toBeUndefined();
  expect(released).toBe("new");
});

it("treats the peer socket close caused by normal disconnect as a clean relay end",async()=>{
  let rejectPendingRead!:(error:TypeError)=>void;
  let released=false;
  const client:ByteChannel={async read(){return null;},async write(){},close(){}};
  const upstream:ByteChannel={
    read(){return new Promise<null>((_resolve,reject)=>{rejectPendingRead=reject;});},
    async write(){},
    close(){rejectPendingRead?.(new TypeError("This socket has been closed."));}
  };
  await expect(relayTcp(client,upstream,{id:"lease",sessionId:"session",generation:1,expiresAt:99,byteBudget:10},{
    async renew(){throw Error("unexpected renewal");},
    async release(){released=true;}
  },{now:()=>1})).resolves.toBeUndefined();
  expect(released).toBe(true);
});

import { serve } from "../src/network/gateway";
it("forwards UDP over a private socket with a separate service credential and settles usage",async()=>{
  const [device,server]=Object.values(new WebSocketPair());
  const [worker,container]=Object.values(new WebSocketPair());
  device.binaryType=container.binaryType="arraybuffer";
  device.accept();
  container.accept();
  let spent=-1;
  const db={
    prepare(query:string){return {bind(...values:unknown[]){return {run(){
      if(query.startsWith("UPDATE vpn_leases SET spent"))spent=Number(values[0]);
      if(query.startsWith("INSERT INTO vpn_settlement")||query.startsWith("INSERT INTO vpn_close"))spent=Number(values[3])+Number(values[4]);
      if(query.startsWith("INSERT INTO vpn_leases"))return {results:[{deadline:Math.floor(Date.now()/1000)+30,budget:4194304}]};
      return {results:[]};
    }};}};},
    async batch(statements:{run():unknown}[]){return statements.map(statement=>statement.run());}
  } as unknown as D1Database;
  const frames:number[][]=[];
  container.addEventListener("message",e=>{
    frames.push([...new Uint8Array(e.data as ArrayBuffer)]);
    if(frames.length===2)container.send(new Uint8Array([0,0,0,1,42]));
  });
  const stub={async fetch(){return new Response(null,{status:101,webSocket:worker,headers:{"X-Relay-Key":"ab".repeat(16)}});}};
  const session=serve(server,db,"1.1.1.1",()=>stub as unknown as ReturnType<Parameters<typeof serve>[3]>);
  const reply=new Promise<number[]>(resolve=>device.addEventListener("message",e=>resolve([...new Uint8Array(e.data as ArrayBuffer)])));
  device.send(new Uint8Array([0,...new Uint8Array(16),0,2,0,53,1,8,8,8,8,0,1,41]));
  expect(await reply).toEqual([0,0,0,1,42]);
  device.close();
  await session;
  expect(frames).toEqual([[0,...Array(16).fill(171),0,2,0,53,1,8,8,8,8],[0,1,41]]);
  expect(spent).toBe(8);
});

it("reads standard TCP directly and bills each downloaded byte once",async()=>{
  const nativeReader=new ReadableStream<Uint8Array>({start(c){
    c.enqueue(Uint8Array.of(1));c.enqueue(Uint8Array.of(2,3));c.close();
  }}).getReader();
  const end=Promise.withResolvers<null>(),sent:number[]=[];
  const client:ByteChannel={read:()=>end.promise,write(b){sent.push(...b)},close(){end.resolve(null)}};
  const upstream:ByteChannel={nativeReader,async read(){throw Error("wrapped read")},write(){},close(){}};
  let bytes=0;
  await relayTcp(client,upstream,{id:"l",sessionId:"s",generation:1,expiresAt:99,byteBudget:3},{
    async renew(){throw Error("unexpected renewal")},async release(_,usage){bytes=usage.downloadedBytes}
  },{now:()=>1});
  expect(sent).toEqual([1,2,3]);expect(bytes).toBe(3);
});

it("enrolls a long TCP transfer in bulk reads across lease renewals without changing accounting",async()=>{
  const end=Promise.withResolvers<null>(),sizes=[65536,65536,3],sent:number[]=[];
  const client:ByteChannel={read:()=>end.promise,write(b){sent.push(b.length)},close(){end.resolve(null)}};
  let calls=0,bytes=0,renewals=0;
  const upstream:ByteChannel={
    tryBulk(){calls++;return undefined},
    async read(){const n=sizes.shift();return n===undefined?null:new Uint8Array(n)},write(){},close(){}
  };
  const options={now:()=>1,bulkRead:false};
  await relayTcp(client,upstream,{id:"a",sessionId:"s",generation:1,expiresAt:99,byteBudget:65536},{
    async renew(l,u){bytes+=u.downloadedBytes;renewals++;return {...l,id:String(renewals),generation:l.generation+1}},
    async release(_,u){bytes+=u.downloadedBytes}
  },options);
  expect(calls).toBe(1);expect(options.bulkRead).toBe(true);
  expect(sent).toEqual([65536,65536,3]);expect(bytes).toBe(131075);expect(renewals).toBe(2);
});
