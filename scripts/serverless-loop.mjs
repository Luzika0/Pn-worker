// Isolated loopback stress test. No external hosts, CF account, real credentials or D1.
import {createServer} from "node:net";
import {once} from "node:events";
import {build} from "esbuild";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createRequire} from "node:module";
const workerd=createRequire(import.meta.url)("workerd").default;
import assert from "node:assert/strict";
const limit=Number(process.argv[2]??1000);
assert.ok([100,500,1000,5000].includes(limit));
const peers=new Set();
const server=createServer(p=>{
  peers.add(p);p.on("error",()=>p.destroy());p.on("close",()=>peers.delete(p));
  p.on("data",chunk=>p.write(chunk));
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const source=`
import {connect} from "cloudflare:sockets";
import {webChannel,queueStats} from "./src/network/channel";
import {relayTcp} from "./src/network/relay";
import {tcpReader,bufferStats} from "./src/network/tcp-reader";
let live=0,settled=0,bad=0;
export default {async fetch(req,env,ctx){
 if(req.url.endsWith("/stats"))return Response.json({live,settled,bad,buffers:bufferStats(),queue:queueStats()});
 const s=connect({hostname:"127.0.0.1",port:${server.address().port}});
 await s.opened;
 const reader=tcpReader(s.readable,true,false,{poolLimit:16*1048576,maximum:65536}),writer=s.writable.getWriter();
 const channel={read:reader.read,write:b=>writer.write(b),close(){reader.release();void s.close().catch(()=>{})}};
 const [device,ws]=Object.values(new WebSocketPair()),client=webChannel(ws);
 live++;
 const ledger={async renew(){throw Error("expired")},async release(_,u){
   if(u.uploadedBytes!==32||u.downloadedBytes!==32)bad++;
   settled++;live--;
 }};
 ctx.waitUntil(relayTcp(client,channel,{id:"loop",expiresAt:Math.floor(Date.now()/1000)+120,byteBudget:128},ledger,{signal:client.signal}).catch(()=>bad++));
 return new Response(null,{status:101,webSocket:device});
}};`;
const code=(await build({stdin:{contents:source,resolveDir:process.cwd()},bundle:true,write:false,external:["cloudflare:sockets"],format:"esm",target:"es2022"})).outputFiles[0].text;
// Use the installed workerd binary directly. Avoid simulating every client
// through a second Worker, HTTP proxy and Miniflare's JS object bridge.
const dir=await mkdtemp(join(tmpdir(),"pn-loop-"));
const clients=[];
async function echo(ws,id,round){
  const sent=new Uint32Array([process.pid,id,round,0xabcdef01]);
  const answer=once(ws,"message",{signal:AbortSignal.timeout(10000)});
  ws.send(sent);
  const [event]=await answer;
  assert.deepEqual(new Uint32Array(event.data),sent);
}

let runtime;
// A failed sibling shard must not leave a listening workerd process.
process.once("SIGTERM",()=>{runtime?.kill();process.exit(1)});
try{
  await writeFile(join(dir,"worker.js"),code);
  await writeFile(join(dir,"loop.capnp"),`using W = import "/workerd/workerd.capnp";
const config :W.Config = (
  services = [
    (name = "loop", worker = (compatibilityDate = "2026-12-17",
      modules = [(name = "worker.js", esModule = embed "worker.js")])),
    (name = "internet", network = (allow = ["127.0.0.1/32"]))
  ],
  sockets = [(name = "local", address = "127.0.0.1:0", http = (), service = "loop")]
);`);
  runtime=spawn(workerd,["serve","loop.capnp","--control-fd","3"],{
    cwd:dir,stdio:["ignore","ignore","inherit","pipe"]});
  const lines=createInterface({input:runtime.stdio[3]});
  const [line]=await Promise.race([
    once(lines,"line",{signal:AbortSignal.timeout(10000)}),
    once(runtime,"exit").then(()=>{throw Error("workerd stopped before listen")})
  ]);
  const {port}=JSON.parse(line);
  assert.ok(Number.isInteger(port)&&port>0&&port<=65535);
  const endpoint="ws://127.0.0.1:"+port+"/ws";
  const stats=async()=>await(await fetch("http://127.0.0.1:"+port+"/stats",{signal:AbortSignal.timeout(10000)})).json();
  const start=performance.now();
  for(const n of [100,500,1000,5000]){
    if(n>limit)break;
    while(clients.length<n){
      await Promise.all(Array.from({length:Math.min(50,n-clients.length)},async()=>{
        const ws=new WebSocket(endpoint);
        ws.binaryType="arraybuffer";
        await once(ws,"open",{signal:AbortSignal.timeout(10000)});
        clients.push(ws);
        await echo(ws,clients.length,1);
      }));
    }
    const s=await stats();
    console.log(n,peers.size,Math.round(performance.now()-start),s);
    assert.equal(peers.size,n);assert.equal(s.live,n);assert.equal(s.bad,0);
    assert.ok(s.buffers.reserved<=16777216);
  }
  if(process.send){
    const signal=once(process,"message",{signal:AbortSignal.timeout(45000)});
    process.send({live:clients.length});
    await signal;
    assert.equal((await stats()).live,clients.length);
    assert.equal(peers.size,clients.length);
    process.disconnect();
  }
  // Check every session after the global barrier, with different data.
  for(let start=0;start<clients.length;start+=50)
    await Promise.all(clients.slice(start,start+50).map((ws,i)=>echo(ws,start+i+1,2)));
  assert.equal((await stats()).live,clients.length);
  for(const ws of clients)ws.close(1000);
  let result;
  for(let i=0;i<120;i++){
    result=await stats();if(result.live===0)break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  console.log("final",result);
  assert.equal(result.live,0);assert.equal(result.settled,clients.length);assert.equal(result.bad,0);
  assert.equal(result.buffers.reserved,0);assert.equal(result.queue.queued,0);
}finally{
  for(const p of peers)p.destroy();
  server.close();
  runtime?.kill();
  await rm(dir,{recursive:true,force:true});
}
