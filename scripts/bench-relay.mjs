// Run with Node 24. Measure local JS work, excluding sockets, D1 and Cloudflare.
// Use the same machine and Node version for both revisions. No network access.
import assert from "node:assert/strict";
import {build} from "esbuild";
const {outputFiles}=await build({
  stdin:{contents:'export {relayTcp} from "./src/network/relay";export {webChannel} from "./src/network/channel";export {xudpChannel} from "./src/vless/xudp";',resolveDir:process.cwd()},
  bundle:true,write:false,platform:"node",format:"esm"
});
const {relayTcp,webChannel,xudpChannel}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

async function run(count,viaWs){
  const packet=new Uint8Array(1432);
  const source=Object.assign(new EventTarget(),{readyState:1,accept(){},close(){},send(){},bufferedAmount:0});
  const message=new MessageEvent("message",{data:packet.buffer});
  const push=()=>source.dispatchEvent(message);
  let sent=0,read=0,settled=0;
  const input=viaWs?webChannel(source,true):{
    async read(){return read++<count?packet:null},close(){},async write(){}
  };
  const sink=Object.assign(new EventTarget(),{readyState:1,accept(){},close(){},bufferedAmount:0,
    send(b){
      sent+=b.byteLength;
      if(viaWs){
        if(sent===count*packet.length)queueMicrotask(()=>input.close());
        else queueMicrotask(push);
      }
    }});
  const device=webChannel(sink);
  const lease={id:"synthetic",generation:1,sessionId:"bench",expiresAt:30,byteBudget:count*packet.length};
  const service={
    async release(_,u){settled++;assert.deepEqual(u,{uploadedBytes:0,downloadedBytes:count*packet.length})},
    async renew(){throw Error("Unexpected renewal")}
  };
  const start=process.cpuUsage();
  const job=relayTcp(device,input,lease,service,{now:()=>1,signal:device.signal});
  if(viaWs)push();
  await job;
  const cpu=process.cpuUsage(start);
  assert.equal(settled,1);
  assert.equal(sent,count*packet.length);
  return (cpu.user+cpu.system)/1000;
}
for(const ws of [false,true]){
  await run(20000,ws);
  const results=[];
  for(let i=0;i<9;i++)results.push(await run(100000,ws));
  console.log(JSON.stringify({source:ws?"WebSocket":"byte stream",packets:100000,bytesPerPacket:1432,
    medianLocalCpuMs:results.sort((a,b)=>a-b)[4]}));
}

// Compare parser work for a call on a single already-pinned destination.
async function call(count){
  const first=Uint8Array.of(0,12,0,0,1,1,2,13,150,1,8,8,8,8,0,1,42);
  const keep=Uint8Array.of(0,4,0,0,2,1,0,128,...new Uint8Array(128));
  let i=0,bytes=0;
  const stream=xudpChannel({async read(){return i++===0?first:keep}},
    {address:"8.8.8.8",port:3478},"8.8.8.8",async()=>{throw Error("Unexpected DNS")});
  assert.deepEqual(await stream.read(),first);
  const start=process.cpuUsage();
  for(let j=0;j<count;j++)bytes+=(await stream.read()).length;
  const cpu=process.cpuUsage(start);
  assert.equal(bytes,keep.length*count);
  return (cpu.user+cpu.system)/1000;
}
await call(20000);
const samples=[];
for(let i=0;i<9;i++)samples.push(await call(100000));
console.log(JSON.stringify({source:"XUDP Keep",datagrams:100000,bytesPerDatagram:128,
  medianLocalCpuMs:samples.sort((a,b)=>a-b)[4]}));
