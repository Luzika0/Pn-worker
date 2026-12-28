// Run with Node 24. Measure local JS work, excluding sockets, D1 and Cloudflare.
// Use the same machine and Node version for both revisions. No network access.
import assert from "node:assert/strict";
import {build} from "esbuild";
const {outputFiles}=await build({
  stdin:{contents:'export {relayTcp} from "./src/network/relay";export {webChannel} from "./src/network/channel";',resolveDir:process.cwd()},
  bundle:true,write:false,platform:"node",format:"esm"
});
const {relayTcp,webChannel}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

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
