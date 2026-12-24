import {connect} from "cloudflare:sockets";
import {classifyVless} from "../vless/hybrid";
import {isAllowedDestination} from "../security/destination";
import {Ledger} from "./ledger";
import {relayTcp,type ByteChannel} from "./relay";
import type {PnRelay} from "../relay-container";

export function webChannel(ws:WebSocket):ByteChannel & {prepend(b:Uint8Array):void}{
  const q:Uint8Array[]=[];
  let size=0,ended=false,wake:undefined|(()=>void);
  const close=()=>{if(ended)return;ended=true;wake?.();try{ws.close(1000,"closed");}catch{}};
  ws.binaryType="arraybuffer";
  ws.addEventListener("close",close);
  ws.addEventListener("error",close);
  ws.addEventListener("message",e=>{
    if(ended)return;
    if(!(e.data instanceof ArrayBuffer)||e.data.byteLength>262144||size+e.data.byteLength>1048576||q.length>=128)return close();
    if(e.data.byteLength){q.push(new Uint8Array(e.data));size+=e.data.byteLength;wake?.();}
  });
  ws.accept();
  return {close,prepend(b){if(b.length){q.unshift(b);size+=b.length;}},
    async read(){while(!ended&&!q.length)await new Promise<void>(r=>{wake=r;});
      if(ended)return null;const b=q.shift()!;size-=b.length;return b;},
    async write(b){if(ended||ws.readyState!==1||(ws as unknown as {bufferedAmount?:number}).bufferedAmount!>1048576)throw Error("Socket unavailable");ws.send(b);}
  };
}
export async function header(client:ByteChannel){
  let first=new Uint8Array(0);
  for(let i=0;i<280;i++){
    const bytes=await client.read();if(!bytes)break;
    const joined=new Uint8Array(first.length+bytes.length);joined.set(first);joined.set(bytes,first.length);first=joined;
    if(first.length<23)continue;
    if(first[17]!==0)throw Error("Extensions unsupported");
    const length=first[21]===1?26:first[21]===2?23+first[22]:first[21]===3?38:0;
    if(first.length>=length)return classifyVless(first);
  }
  throw Error("Incomplete header");
}
function literal(host:string){return /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(host);}
export async function destination(host:string,port:number):Promise<string>{
  if(!isAllowedDestination(host,port))throw Error("Blocked");
  if(literal(host))return host;
  if(/^[\d.]+$/.test(host)||new URL("https://"+host).hostname!==host.toLowerCase())throw Error("Ambiguous destination");
  const r=await fetch("https://cloudflare-dns.com/dns-query?type=A&name="+encodeURIComponent(host),{
    headers:{accept:"application/dns-json"},redirect:"error",signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error("DNS unavailable");
  const data=await r.json() as {Answer?:{type:number;data:string}[]};
  const ip=data.Answer?.find(x=>x.type===1)?.data;
  if(!ip||!literal(ip)||!isAllowedDestination(ip,port))throw Error("Blocked DNS result");
  return ip;
}
async function tcp(hostname:string,port:number):Promise<ByteChannel>{
  const socket=connect({hostname,port});
  void socket.closed.catch(()=>{});
  const reader=socket.readable.getReader(),writer=socket.writable.getWriter();
  const close=()=>{void socket.close().catch(()=>{});};
  const timer=setTimeout(close,8000);
  try{await socket.opened;}catch(e){close();throw e;}finally{clearTimeout(timer);}
  return {async read(){const r=await reader.read();return r.done?null:r.value;},async write(b){await writer.write(b);},close};
}
async function udp(stub:DurableObjectStub<PnRelay>,ip:string,port:number){
  const r=await stub.fetch("https://relay.invalid/udp",{headers:{Upgrade:"websocket"}});
  const key=r.headers.get("X-Relay-Key");
  if(!r.webSocket||!key||!/^[a-f0-9]{32}$/.test(key))throw Error("Relay unavailable");
  const channel=webChannel(r.webSocket);
  const frame=new Uint8Array(26);
  frame.set(key.match(/../g)!.map(v=>parseInt(v,16)),1);
  frame.set([2,port>>8,port&255,1,...ip.split(".").map(Number)],18);
  try{await channel.write(frame);}catch(e){channel.close();throw e;}
  return channel;
}
export async function serve(ws:WebSocket,db:D1Database,ip:string,relay:()=>DurableObjectStub<PnRelay>){
  const client=webChannel(ws);
  const timeout=setTimeout(()=>client.close(),10000);
  let stage="header";
  try{
    const {route,request:v}=await header(client);
    stage="admission";
    clearTimeout(timeout);
    const ledger=new Ledger(db,v.uuid,ip,crypto.randomUUID());
    const lease=await ledger.issue();
    let upstream:ByteChannel|undefined,started=false;
    try{
      stage="destination";
      const host=await destination(v.address,v.port);
      if(lease.expiresAt*1000<=Date.now()||ws.readyState!==1)throw Error("Expired");
      stage=route==="worker"?"tcp-connect":"udp-connect";
      upstream=route==="worker"?await tcp(host,v.port):await udp(relay(),host,v.port);
      if(lease.expiresAt*1000<=Date.now()||ws.readyState!==1)throw Error("Expired");
      stage="response";
      if(route==="worker")await client.write(new Uint8Array([0,0]));
      client.prepend(v.payload);
      started=true;
      stage="relay";
      await relayTcp(client,upstream,lease,ledger);
    }finally{
      if(!started){await upstream?.close();await ledger.release(lease,{uploadedBytes:0,downloadedBytes:0});}
    }
  }catch(e){
    console.error("[VPN Gateway]",stage,e instanceof Error?e.name:"Unknown error");
    throw e;
  }finally{clearTimeout(timeout);client.close();}
}
