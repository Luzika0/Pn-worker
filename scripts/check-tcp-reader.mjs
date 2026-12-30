// Local workerd TCP -> relay -> WebSocket check. No external destinations or D1.
// The peer waits for a one-byte echo before sending a bulk transfer with a short tail.
import {createServer} from "node:net";
import {once} from "node:events";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {readFileSync,readdirSync} from "node:fs";
import {execFileSync} from "node:child_process";
const rounds=Number(process.env.PN_TEST_ROUNDS??3);
assert.ok(Number.isInteger(rounds)&&rounds>=1&&rounds<=50);
function cpuClock(){
  if(process.platform!=="linux"||!process.env.PN_TEST_ROUNDS)return ()=>null;
  const hz=Number(execFileSync("getconf",["CLK_TCK"]));
  const processes=readdirSync("/proc").filter(s=>/^\d+$/.test(s)).flatMap(id=>{
    try{
      const fields=readFileSync("/proc/"+id+"/stat","utf8").split(" ");
      return fields[1]==="(workerd)"&&Number(fields[3])===process.pid?[id]:[];
    }catch{return []}
  });
  if(processes.length!==1)return ()=>null;
  return ()=>{
    const f=readFileSync("/proc/"+processes[0]+"/stat","utf8").split(" ");
    return 1000*(Number(f[13])+Number(f[14]))/hz;
  };
}
const blocks=Array.from({length:128},(_,i)=>Buffer.alloc(65536,i));
const size=blocks.length*65536;
const server=createServer(peer=>{
  let index=0;
  peer.on("error",()=>peer.destroy());
  peer.write(Buffer.of(123));
  peer.once("data",bytes=>{
    if(bytes.length!==1||bytes[0]!==123)return peer.destroy();
    function flush(){
      while(index<blocks.length)if(!peer.write(blocks[index++]))return peer.once("drain",flush);
      peer.end(Buffer.of(197,198,199))
    }
    flush()
  })
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const source=`
import {connect} from "cloudflare:sockets";
import {bufferStats,memoryPlan,tcpReader} from "./src/network/tcp-reader";
import {webChannel} from "./src/network/channel";
import {relayTcp} from "./src/network/relay";
export default {async fetch(req){
  const sock=connect({hostname:"127.0.0.1",port:${server.address().port}});
  await sock.opened;
  const [mode,cap]=new URL(req.url).pathname.slice(1).split("-");
  const reader=tcpReader(sock.readable,mode==="adaptive",mode==="bulk",{...memoryPlan("balanced",cap),poolLimit:16*1048576,deferShrink:true});
  const writer=sock.writable.getWriter();
  const tcp={tryBulk:reader.tryBulk,nativeReader:reader.nativeReader,read:reader.read,write:b=>writer.write(b),close(){
    reader.release();void sock.close().catch(()=>{})
  }};
  const [peer,server]=Object.values(new WebSocketPair());
  const client=webChannel(server);
  let first=true,frames=0,size=0,largest=0,settled=0;
  const done=Promise.withResolvers();
  peer.binaryType="arraybuffer";
  peer.addEventListener("message",event=>{
    const bytes=new Uint8Array(event.data);
    if(first){
      first=false;
      if(bytes.length!==1||bytes[0]!==123){done.reject(Error("short read"));peer.close();return}
      peer.send(bytes);
      return;
    }
    for(let j=0;j<bytes.length;j++){
      const i=size+j;
      if(bytes[j]!== (i<${size} ? i>>>16 : 197+i-${size})){
        done.reject(Error("corrupt at "+i));peer.close();return
      }
    }
    size+=bytes.length;frames++;largest=Math.max(largest,bytes.length)
  });
  peer.addEventListener("close",()=>done.resolve());
  peer.accept();
  const lease={id:"local",sessionId:"loop",generation:1,expiresAt:100,byteBudget:${size+5}};
  const service={
    async renew(){throw Error("unexpected renewal")},
    async release(_,u){
      if(u.uploadedBytes!==1||u.downloadedBytes!==${size+4})throw Error("wrong byte totals");
      settled++;
    }
  };
  await Promise.all([relayTcp(client,tcp,lease,service,{now:()=>1,signal:client.signal}),done.promise]);
  return Response.json({reserved:bufferStats().reserved,frames,size,largest,settled,reader:reader.mode});
}}`;
let mf;
try{
  const built=await build({stdin:{contents:source,loader:"ts",resolveDir:process.cwd()},write:false,bundle:true,
    external:["cloudflare:sockets"],platform:"browser",format:"esm",target:"es2022"});
  mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:"tcp-read",modules:true,
    script:built.outputFiles[0].text,compatibilityDate:"2026-12-17"}]}));
  await mf.ready;
  const modes=["default","bulk-64","bulk-128","adaptive"];
  const readCpu=cpuClock();
  for(let round=0;round<rounds;round++)for(const mode of modes.reverse()){
    const start=performance.now(),cpu=readCpu();
    const response=await mf.dispatchFetch("http://localhost/"+mode,{signal:AbortSignal.timeout(10000)});
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.size,size+3);
    assert.equal(result.settled,1);
    assert.equal(result.reader,mode==="adaptive"?"adaptive":"standard");
    assert.ok(result.frames>0);
    assert.equal(result.reserved,0);
    if(mode.startsWith("bulk"))assert.ok(result.largest>4096);
    if(mode==="adaptive")assert.ok(result.largest<=65536);
    console.log(mode,result.frames,result.largest,Math.round(performance.now()-start),cpu===null?"unavailable":readCpu()-cpu)
  }
}finally{server.close();await mf?.dispose()}
