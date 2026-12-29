// Private relay proxy plus an independently authorized, opt-in direct endpoint.
import {directIngress} from "./direct.mjs";
import http from "node:http";
import {connect} from "node:net";
import {createHmac,timingSafeEqual} from "node:crypto";
import {readFile,stat} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import os from "node:os";

export const mac=(key,value)=>createHmac("sha256",key).update(value).digest("hex");
const epoch=()=>Math.floor(Date.now()/1000);
export function verifier({id,key},clock=epoch){
  const nonces=new Map();
  return (kind,header)=>{
    if(typeof header!=="string"||!/^\d{10}\.[0-9a-f]{32}\.[0-9a-f]{64}$/.test(header))return;
    const [at,nonce,signature]=header.split("."),now=clock();
    if(Math.abs(Number(at)-now)>30||nonces.has(nonce))return;
    const expected=mac(key,[kind,id,at,nonce].join(":"));
    if(!timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return;
    for(const [n,until] of nonces){if(until>=now)break;nonces.delete(n)}
    if(nonces.size>=100000)return;
    nonces.set(nonce,now+61);
    return mac(key,"proof:"+header)
  }
}
// Upgraded HTTP sockets can be half open. After flushing the final bytes,
// free the session even if the other peer never returns a FIN.
function finishSocket(socket,reply){
  if(socket.destroyed)return;
  socket.setTimeout(5000,()=>socket.destroy());
  socket.end(reply,()=>socket.destroy())
}
const fail=(socket,status=403)=>finishSocket(socket,"HTTP/1.1 "+status+" Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
export function proxy(config,state,upstream={hostname:"vpn",port:8080}){
  const verify=verifier(config);
  const direct=directIngress(config,state);
  const server=http.createServer({headersTimeout:6000,requestTimeout:10000,maxHeaderSize:8192},(req,res)=>{
    const proof=req.method==="GET"&&req.url==="/health"&&verify("health",req.headers["x-pn-auth"]);
    if(!proof){res.writeHead(404).end();return}
    res.writeHead(state.ready?204:503,{"cache-control":"no-store","x-pn-proof":proof}).end()
  });
  server.on("upgrade",(req,socket,head)=>{
    socket.on("error",()=>socket.destroy());
    if(req.url==="/direct")return direct(req,socket,head);
    if(req.url==="/hybrid"){
      const ip=req.headers["x-pn-peer"];
      if(typeof ip!=="string"||ip.length>45)return fail(socket);
      const proof=verify("hybrid:"+ip,req.headers["x-pn-auth"]);
      if(!proof)return fail(socket);
      return direct(req,socket,head,proof)
    }
    const key=req.headers["sec-websocket-key"];
    const proof=req.method==="GET"&&req.url==="/relay"&&verify("relay",req.headers["x-pn-auth"]);
    if(!proof||req.headers.upgrade?.toLowerCase()!=="websocket"||req.headers["sec-websocket-version"]!=="13"||
      !/^[A-Za-z0-9+/]{22}==$/.test(key)||head.length)return fail(socket);
    if(!state.ready||state.until<epoch()||state.sessions>=state.max)return fail(socket,503);
    state.sessions++;
    const rust=http.request({...upstream,method:"GET",path:"/ws",agent:false,headers:{
      Host:"vpn:8080",Connection:"Upgrade",Upgrade:"websocket","Sec-WebSocket-Key":key,"Sec-WebSocket-Version":"13"
    }});
    let peer;
    socket.once("close",()=>{state.sessions--;if(peer)peer.destroy();else rust.destroy()});
    rust.setTimeout(3000,()=>rust.destroy());
    rust.on("error",()=>{if(!peer&&!socket.destroyed)fail(socket,502)});
    rust.on("response",r=>{r.destroy();fail(socket,502)});
    rust.on("upgrade",(res,stream,first)=>{
      const accept=res.headers["sec-websocket-accept"];
      if(socket.destroyed||res.statusCode!==101||!/^[A-Za-z0-9+/]{27}=$/.test(accept)){
        stream.destroy();fail(socket,502);return
      }
      peer=stream;
      stream.setTimeout(0);
      socket.setTimeout(0);
      stream.on("error",()=>socket.destroy());
      stream.on("close",()=>finishSocket(socket));
      socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: "+accept+"\r\nX-PN-Proof: "+proof+"\r\n\r\n");
      if(first.length)socket.write(first);
      // Native stream backpressure in each direction. No whole-message buffers.
      socket.pipe(stream).pipe(socket,{end:false})
    });
    rust.end()
  });
  server.on("clientError",(_,s)=>s.destroy());
  return server
}
export function netCounters(raw){
  let tx=0,rx=0,interfaces=0;
  for(const line of raw.trim().split("\n")){
    if(!line.includes(":"))continue;
    const [iface,fields]=line.split(":");
    if(!/^(?:en|eth|em|ens|eno|bond|venet|vtnet)/.test(iface.trim()))continue;
    const values=fields.trim().split(/\s+/).map(Number);
    rx+=values[0];tx+=values[8];interfaces++
  }
  if(!interfaces||!Number.isSafeInteger(tx)||!Number.isSafeInteger(rx))throw Error("Missing interface counters");
  return {tx,rx}
}
function checkRust(){
  return new Promise(resolve=>{
    const sock=connect({host:"vpn",port:8080});
    const finish=v=>{sock.destroy();resolve(v)};
    sock.setTimeout(1500,()=>finish(false));
    sock.on("error",()=>finish(false));
    sock.once("connect",()=>finish(true))
  })
}
function cpu(){
  let total=0,idle=0;
  for(const core of os.cpus()){idle+=core.times.idle;total+=Object.values(core.times).reduce((x,y)=>x+y,0)}
  return {idle,total}
}
export async function report(config,state,sample,post=fetch){
  const body=JSON.stringify({...sample,installedLimit:config.limit}),stamp=Date.now().toString();
  const response=await post(config.origin+"/api/portal/nodes/"+config.id+"/heartbeat",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),body,
    headers:{"Content-Type":"application/json","X-PN-Time":stamp,"X-PN-Auth":mac(config.key,"beat:"+config.id+":"+stamp+":"+body)}
  });
  if(!response.ok){if(response.status===403)state.until=0;throw Error("heartbeat refused")}
  const {accept,max,direct}=await response.json();
  if(!Number.isSafeInteger(max)||max<=0||max>10000)throw Error("bad policy");
  state.max=Math.min(config.limit,max);
  state.direct=direct===true&&accept===true;
  state.until=accept===true?epoch()+55:0
}
export async function run(){
  const config=JSON.parse(await readFile("/run/secrets/node.json","utf8"));
  const state={ready:false,until:0,max:0,sessions:0};
  const server=proxy(config,state);
  server.listen(9080,"0.0.0.0");
  let prev=cpu();
  async function beat(){
    try{
      if(Date.now()-(await stat("/host/net-dev")).mtimeMs>45000)throw Error("Stale counters");
      state.ready=await checkRust();
      const stats=cpu(),memory=await readFile("/proc/meminfo","utf8");
      const available=Number(memory.match(/^MemAvailable:\s+(\d+)/m)?.[1])*1024;
      const sample={ready:state.ready,sessions:state.sessions,version:config.version,
        cpu:Math.min(100,Math.max(0,Math.round(100*(1-(stats.idle-prev.idle)/Math.max(1,stats.total-prev.total))))),
        ram:Math.min(100,Math.max(0,Math.round(100*(1-(available||os.freemem())/os.totalmem())))),
        ...netCounters(await readFile("/host/net-dev","utf8"))};
      prev=stats;
      await report(config,state,sample)
    }catch{state.ready=false;console.warn("Control unavailable. New sessions stop when the current grant expires.")}
    finally{setTimeout(beat,20000)}
  }
  await beat()
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();
