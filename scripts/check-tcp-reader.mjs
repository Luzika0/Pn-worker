// Standalone, local-only comparison. The peer never connects to a public host.
import {createServer} from "node:net";
import {once} from "node:events";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
const blocks=Array.from({length:128},(_,i)=>Buffer.alloc(65536,i));
const server=createServer(peer=>{
  let index=0;
  peer.on("error",()=>peer.destroy());
  // The tiny request/response must complete before any bulk data is sent.
  peer.write(Buffer.of(123));
  peer.once("data",()=>{
    function flush(){
      while(index<blocks.length)if(!peer.write(blocks[index++]))return peer.once("drain",flush);
      peer.end()
    }
    flush()
  })
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const source=`
import {connect} from "cloudflare:sockets";
import {tcpReader} from "./src/network/tcp-reader";
export default {async fetch(req){
  const sock=connect({hostname:"127.0.0.1",port:${server.address().port}});
  await sock.opened;
  const reader=tcpReader(sock.readable,req.url.endsWith("/adaptive"));
  let frames=0,size=0,largest=0;
  try{
    const first=await reader.read();
    if(first?.length!==1||first[0]!==123)throw Error("short read");
    await sock.writable.getWriter().write(Uint8Array.of(1));
    for(;;){
      const bytes=await reader.read();
      if(!bytes)break;
      for(let j=0;j<bytes.length;j++)if(bytes[j]!==((size+j)>>>16))throw Error("corrupt");
      size+=bytes.length;frames++;largest=Math.max(largest,bytes.length)
    }
    return Response.json({frames,size,largest});
  }finally{reader.release();void sock.close().catch(()=>{})}
}}`;
let mf;
try{
  const built=await build({stdin:{contents:source,loader:"ts",resolveDir:process.cwd()},write:false,bundle:true,
    external:["cloudflare:sockets"],platform:"browser",format:"esm",target:"es2022"});
  mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:"tcp-read",modules:true,
    script:built.outputFiles[0].text,compatibilityDate:"2026-12-17"}]}));
  await mf.ready;
  for(const mode of ["default","adaptive","adaptive","default"]){
    const response=await mf.dispatchFetch("http://localhost/"+mode,{signal:AbortSignal.timeout(10000)});
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.size,blocks.length*65536);
    if(mode==="adaptive")assert.ok(result.largest<=32768);
    console.log(mode,result)
  }
}finally{server.close();await mf?.dispose()}
