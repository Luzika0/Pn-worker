// Isolated loopback stress test. No external hosts, CF account, real credentials or D1.
import {createServer} from "node:net";
import {once} from "node:events";
import {build} from "esbuild";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import assert from "node:assert/strict";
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
   if(u.uploadedBytes!==16||u.downloadedBytes!==16)bad++;
   settled++;live--;
 }};
 ctx.waitUntil(relayTcp(client,channel,{id:"loop",expiresAt:Math.floor(Date.now()/1000)+120,byteBudget:128},ledger,{signal:client.signal}).catch(()=>bad++));
 return new Response(null,{status:101,webSocket:device});
}};`;
const code=(await build({stdin:{contents:source,resolveDir:process.cwd()},bundle:true,write:false,external:["cloudflare:sockets"],format:"esm",target:"es2022"})).outputFiles[0].text;
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:"loop",modules:true,script:code,compatibilityDate:"2026-12-17"}]}));
const stats=async()=>await(await mf.dispatchFetch("http://localhost/stats")).json();
const clients=[];
try{
  await mf.ready;
  const start=performance.now();
  for(const n of [100,500,1000,5000,10000]){
    if(n>Number(process.argv[2]??1000))break;
    while(clients.length<n){
      await Promise.all(Array.from({length:Math.min(50,n-clients.length)},async()=>{
        const r=await mf.dispatchFetch("http://localhost/ws",{headers:{upgrade:"websocket"},signal:AbortSignal.timeout(10000)});
        if(r.status!==101)throw Error((await r.text()).slice(0,220));
        const ws=r.webSocket;ws.accept();clients.push(ws);
        const id=clients.length;
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error("echo timeout")),10000);
          ws.addEventListener("message",e=>{
            clearTimeout(timer);
            const data=new Uint8Array(e.data);
            if(data.length!==16||data.some(v=>v!==id%256))reject(Error("incorrect echo"));else resolve();
          },{once:true});
          ws.send(new Uint8Array(16).fill(id%256));
        });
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
  for(const ws of clients)ws.close(1000);
  let result;
  for(let i=0;i<120;i++){
    result=await stats();if(result.live===0)break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  console.log("final",result);
  assert.equal(result.live,0);assert.equal(result.settled,clients.length);assert.equal(result.bad,0);
  assert.equal(result.buffers.reserved,0);assert.equal(result.queue.queued,0);
}finally{for(const p of peers)p.destroy();server.close();await mf.dispose()}
