// Offline only. One local agent + mock Rust peer per process. No real domains,
// credentials, public traffic, cloud resources, payments or database access.
import {fork} from "node:child_process";
import {once} from "node:events";
import http from "node:http";
import {fileURLToPath} from "node:url";
import {randomBytes} from "node:crypto";
import WebSocket,{WebSocketServer} from "ws";
import {proxy,mac} from "../node/agent.mjs";

const sizes=[1000,2000,5000,10000,20000];
const target=Number(process.argv[2]??1000);
if(!sizes.includes(target))throw Error("Use 1000, 2000, 5000, 10000 or 20000");
const host="127.0.0.1";
const start=Date.now();
const packet=Buffer.alloc(192,0x73);
const percentile=(values,p)=>values.sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
const listen=async server=>{server.listen(0,host);await once(server,"listening");return server.address().port};
if(process.send){
  const config={id:randomBytes(12).toString("hex"),key:randomBytes(32).toString("hex")};
  const state={sessions:0,until:Math.floor(Date.now()/1000)+600,ready:true,max:2500};
  const upstream=http.createServer();
  const echo=new WebSocketServer({server:upstream,path:"/ws",perMessageDeflate:false});
  echo.on("connection",s=>{s.on("error",()=>{});s.on("message",m=>s.send(m))});
  const port=await listen(upstream);
  const gateway=proxy(config,state,{hostname:host,port});
  const remote=await listen(gateway);
  const clients=[];
  let errors=0;
  async function dial(){
    const nonce=randomBytes(16).toString("hex"),t=Math.floor(Date.now()/1000);
    const token=t+"."+nonce+"."+mac(config.key,"relay:"+config.id+":"+t+":"+nonce);
    const c=new WebSocket("ws://"+host+":"+remote+"/relay",{perMessageDeflate:false,headers:{"X-PN-Auth":token}});
    c.on("error",()=>errors++);
    await once(c,"open");clients.push(c)
  }
  process.on("message",async cmd=>{
    if(cmd==="stop"){process.exit(0)}
    if(cmd==="sample"){
      state.until=0; // Drained node should keep all current sessions alive.
      const latencies=[];
      for(let tick=0;tick<4;tick++){
        await Promise.all(clients.map(c=>new Promise(resolve=>{
          const a=performance.now();
          c.once("message",m=>{
            if(!packet.equals(m))errors++;
            latencies.push(performance.now()-a);resolve()
          });
          c.send(packet)
        })))
      }
      process.send({active:state.sessions,errors,frames:latencies.length,p99:percentile(latencies,.99),rss:process.memoryUsage().rss});
      return
    }
    for(let i=0;i<cmd;i+=40)await Promise.all(Array.from({length:Math.min(40,cmd-i)},dial));
    process.send({active:state.sessions,errors})
  })
}else{
  const children=[];
  const exchange=async (p,x)=>{const r=Promise.race([once(p,"message").then(([m])=>m),once(p,"exit").then(()=>{throw Error("Child exited")})]);p.send(x);return r};
  const timeout=setTimeout(()=>{children.forEach(p=>p.kill());process.exit(1)},300000);
  try{
    let live=0;
    for(const size of sizes){
      if(size>target)break;
      const joins=[];
      while(live<size){
        const n=Math.min(size-live,2000);
        const child=fork(fileURLToPath(import.meta.url),[String(target)]);
        children.push(child);joins.push(exchange(child,n));live+=n
      }
      const results=await Promise.all(joins);
      if(results.some(r=>r.errors))throw Error("Handshake error");
      console.log(JSON.stringify({connections:size,shards:children.length,elapsedMs:Date.now()-start}))
    }
    const results=await Promise.all(children.map(p=>exchange(p,"sample")));
    const sum=k=>results.reduce((x,y)=>x+y[k],0);
    const report={peakVerified:sum("active"),echoes:sum("frames"),errors:sum("errors"),
      worstShardP99Ms:Math.round(Math.max(...results.map(r=>r.p99))),totalRSSMiB:Math.round(sum("rss")/1048576)};
    console.log(JSON.stringify(report));
    if(report.peakVerified!==target||report.echoes!==4*target||report.errors)throw Error("Load check failed")
  }finally{clearTimeout(timeout);for(const p of children)if(p.connected)p.send("stop")}
}
