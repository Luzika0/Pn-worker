// Optional node ingress. Never accept a raw target or the main VPN credential
// as authorization. Only an authenticated Worker can grant a pinned connection.
import {createHmac} from "node:crypto";
import {connect,isIP} from "node:net";
import {once} from "node:events";
import WebSocket,{WebSocketServer} from "ws";
import {relayTcp} from "../src/network/relay.ts";
import {canonicalIp,isAllowedDestination} from "../src/security/destination.ts";

const now=()=>Math.floor(Date.now()/1000);
const sign=(key,value)=>createHmac("sha256",key).update(value).digest("hex");
const bytes=v=>Buffer.from(v);
function check(ok){if(!ok)throw Error("direct session unavailable")}
function send(ws,b){
  return new Promise((resolve,reject)=>{
    if(ws.readyState!==1)return reject(Error("closed"));
    ws.send(b,{binary:true},e=>e?reject(e):resolve())
  })
}

// Pause reads while the other direction is writing. Bound even the tail of
// frames delivered in the same network packet. No timer per data message.
function inbox(ws,stop,client=false){
  const q=[];let size=0,waiting,ended=false;
  function finish(){
    if(ended)return;
    ended=true;waiting?.(null);waiting=null;stop.abort();
  }
  ws.on("close",finish).on("error",finish);
  ws.on("message",(b,binary)=>{
    if(ended)return;
    if(!b.length||client&&!binary||size+b.length>1048576||q.length>=256){finish();ws.terminate();return}
    const value=binary?b:b.toString();
    if(waiting){const resolve=waiting;waiting=null;resolve(value);return}
    q.push(value);size+=b.length;
    if(size>=65536||q.length>=16)ws.pause()
  });
  return ()=>{
    if(q.length){
      const b=q.shift();size-=Buffer.byteLength(b);
      if(!q.length&&!ended)ws.resume();
      return Promise.resolve(b)
    }
    if(ended)return Promise.resolve(null);
    check(!waiting);
    return new Promise(r=>{waiting=r})
  }
}

async function initial(read){
  let b=Buffer.alloc(0);
  const ensure=async n=>{
    while(b.length<n){
      const part=await read();check(part);
      b=b.length?Buffer.concat([b,part]):part
    }
  };
  await ensure(19);
  check(b[0]===0&&b[17]===0&&[1,2,3].includes(b[18]));
  if(b[18]!==1)return {head:b};
  await ensure(23);
  const len=b[21]===1?26:b[21]===2?23+b[22]:b[21]===3?38:0;
  check(len>23);await ensure(len);
  return {head:b.subarray(0,len),payload:b.subarray(len)}
}
function dial(ip,port){
  check(isIP(ip)&&isAllowedDestination(ip,port));
  const tcp=connect({host:ip,port,family:isIP(ip)});
  tcp.setNoDelay(true);
  tcp.on("error",()=>tcp.destroy());
  return tcp
}
async function bridge(read,target){
  for(;;){
    const frame=await read();
    if(frame===null)return;
    check(Buffer.isBuffer(frame));
    await send(target,frame)
  }
}
function close(ws){
  if(!ws||ws.readyState>=2)return;
  if(ws.readyState===0)ws.terminate();else ws.close(1000)
}

export async function directSession(client,config,peer,open=(url,options)=>new WebSocket(url,options),dialTcp=dial){
  const stopped=new AbortController(),signal=stopped.signal;
  const read=inbox(client,stopped,true);
  let ctl,tcp;
  const timer=setTimeout(()=>stopped.abort(),12000);
  const end=()=>{tcp?.destroy();close(client);close(ctl)};
  signal.addEventListener("abort",end,{once:true});
  try{
    const {head,payload}=await initial(read);
    const stamp=Date.now().toString(),auth=sign(config.key,["direct",config.id,stamp,peer].join(":"));
    signal.throwIfAborted();
    ctl=open(config.origin.replace(/^https:/,"wss:")+"/api/portal/nodes/"+config.id+"/direct",{
      perMessageDeflate:false,maxPayload:1048576,handshakeTimeout:5000,followRedirects:false,
      headers:{"X-PN-Time":stamp,"X-PN-Auth":auth,"X-PN-Peer":peer}
    });
    const control=new AbortController(),commands=inbox(ctl,control);
    control.signal.addEventListener("abort",()=>{tcp?.destroy();close(client)},{once:true});
    const nonce=await commands();check(typeof nonce==="string"&&/^[a-f0-9]{48}$/.test(nonce));
    await send(ctl,bytes(sign(config.key,"prove:"+auth+":"+nonce)));
    await send(ctl,head);
    // UDP and mux stay on the original gateway, including fragmented headers.
    let decision;
    if(payload!==undefined){
      const raw=await commands();check(typeof raw==="string");
      decision=JSON.parse(raw)
    }
    clearTimeout(timer);
    const useGateway=async()=>{
      if(payload?.length)await send(ctl,payload);
      await Promise.race([bridge(read,ctl),bridge(commands,client)]);
    };
    if(payload===undefined||decision?.kind==="gateway")return await useGateway();
    check(decision?.kind==="tcp"&&decision.port===head.readUInt16BE(19));
    function grant(g){
      check(Number.isSafeInteger(g.byteBudget)&&g.byteBudget>0&&g.byteBudget<=16777216&&
        Number.isSafeInteger(g.expiresAt)&&g.expiresAt>now()&&g.expiresAt<=now()+35&&
        Number.isSafeInteger(g.generation)&&typeof g.id==="string");
      return {...g,sessionId:"local"}
    }
    const first=grant(decision.lease);
    const report=async(kind,l,u)=>{
      const deadline=setTimeout(()=>ctl.terminate(),6000);
      try{
        await send(ctl,bytes(JSON.stringify({kind,id:l.id,up:u.uploadedBytes,down:u.downloadedBytes})));
        const raw=await commands();check(typeof raw==="string");return JSON.parse(raw)
      }finally{clearTimeout(deadline)}
    };
    const service={
      async renew(l,u){return grant((await report("renew",l,u)).lease)},
      async release(l,u){if(ctl.readyState===1)check((await report("end",l,u)).kind==="settled")}
    };
    // From now on a client disconnect must still allow the final receipt.
    signal.removeEventListener("abort",end);
    let started=false;
    try{
      signal.throwIfAborted();
      tcp=dialTcp(decision.ip,decision.port);
      const cancel=()=>tcp.destroy();
      signal.addEventListener("abort",cancel,{once:true});
      const timeout=setTimeout(cancel,Math.min(decision.fallback===true?3000:8000,(first.expiresAt-now())*1000));
      try{
        await Promise.race([once(tcp,"connect"),once(tcp,"close").then(()=>{throw Error("closed")})]);
      }catch(error){
        // A single handback is allowed only before acknowledging the client
        // or sending a single payload byte. The original grant stays in force.
        tcp.destroy();
        if(decision.fallback!==true||signal.aborted||control.signal.aborted||first.expiresAt<=now()+5)throw error;
        started=true;
        const reply=await report("fallback",first,{uploadedBytes:0,downloadedBytes:0});
        check(reply.kind==="gateway");
        return await useGateway()
      }finally{clearTimeout(timeout);signal.removeEventListener("abort",cancel)}
      signal.throwIfAborted();control.signal.throwIfAborted();check(first.expiresAt>now());
      await send(client,Buffer.from([0,0]));
      let prefix=payload;
      const source={
        read(){if(prefix?.length){const b=prefix;prefix=null;return Promise.resolve(b)}return read()},
        write:b=>send(client,b),close:()=>close(client)
      };
      const iterator=tcp[Symbol.asyncIterator]();
      const dest={
        async read(){
          try{const r=await iterator.next();return r.done?null:r.value}
          catch(e){if(signal.aborted&&e.code==="ERR_STREAM_PREMATURE_CLOSE")return null;throw e}
        },
        write(b){return new Promise((resolve,reject)=>tcp.write(b,e=>e?reject(e):resolve()))},
        close:()=>tcp.destroy()
      };
      started=true;
      await relayTcp(source,dest,first,service,{signal:AbortSignal.any([signal,control.signal])})
    }finally{
      if(!started)await service.release(first,{uploadedBytes:0,downloadedBytes:0})
    }
  }finally{clearTimeout(timer);end()}
}

export function directIngress(config,state){
  const server=new WebSocketServer({noServer:true,maxPayload:1048576,perMessageDeflate:false,clientTracking:false});
  const proofs=new WeakMap();
  server.on("headers",(headers,req)=>{
    const proof=proofs.get(req);
    if(proof)headers.push("X-PN-Proof: "+proof)
  });
  return (req,socket,head,proof)=>{
    const peer=canonicalIp(String(req.headers["x-pn-peer"]??""));
    if(!peer||!state.direct||!state.ready||state.until<=now()||state.sessions>=state.max||
       req.method!=="GET"||req.headers.origin&&req.headers.origin!=="https://"+config.host||req.headers["sec-websocket-protocol"]){
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");return
    }
    if(proof)proofs.set(req,proof);
    server.handleUpgrade(req,socket,head,client=>{
      state.sessions++;
      client.once("close",()=>{state.sessions--});
      void directSession(client,config,peer).catch(()=>client.terminate())
    })
  }
}
