// Loopback workerd + node integration. All customers, grants and keys are local.
// Exercise the native upgrade, failure before upgrade and failure before payload.
import {readFileSync} from "node:fs";
import {createServer,connect,Socket} from "node:net";
import {once} from "node:events";
import {createHash,createHmac,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {build} from "esbuild";
import WebSocket,{WebSocketServer} from "ws";
import {verifier} from "../node/agent.mjs";
import {directSession} from "../node/direct.mjs";

const auto=process.argv.includes("--auto");
const loop="127.0.0.1",peer="8.8.4.4",id="9".repeat(24),fleet=randomBytes(32).toString("hex");
const key=createHmac("sha256",fleet).update("node:"+id+":1").digest("hex");
const config={id,key,origin:"https://fixture.invalid"},proof=verifier(config);
const original="11111111-1111-4111-8111-111111111111",alias="22222222-2222-4222-8222-222222222222";
const bulk=randomBytes(8*1024*1024+3);
const upstream=createServer(s=>s.once("data",b=>{
  assert.deepEqual(b,Buffer.of(99));
  s.end(bulk)
}));
upstream.listen(0,loop);
const ingress=new WebSocketServer({host:loop,port:0,perMessageDeflate:false});
await Promise.all([once(upstream,"listening"),once(ingress,"listening")]);
let mf,base,mode,done,controlBytes;
ingress.on("headers",(headers,r)=>{
  const ref=r.headers["x-pn-peer"];
  if(auto)assert.match(ref,/^fd71:/);else assert.equal(ref,peer);
  const signed=proof("hybrid:"+ref,r.headers["x-pn-auth"]);
  assert.ok(signed);
  headers.push("X-PN-Proof: "+signed)
});
ingress.on("connection",(ws,r)=>{
  directSession(ws,config,r.headers["x-pn-peer"],(_,opts)=>{
    const ctl=new WebSocket(base+"/control",opts);
    const send=ctl.send.bind(ctl);
    ctl.send=(data,...rest)=>{controlBytes+=data.length;return send(data,...rest)};
    ctl.on("message",data=>{controlBytes+=data.length});
    return ctl
  },(ip,port)=>{
    assert.equal(ip,mode==="restricted"||mode==="alternate"?"8.8.4.4":"8.8.8.8");assert.equal(port,443);
    if(mode==="refused"||mode==="restricted"||mode==="alternate"){
      const s=new Socket();setImmediate(()=>s.destroy());return s
    }
    return connect(upstream.address().port,loop)
  }).then(done.resolve,done.reject)
});
const source=`
import {serve} from "./src/network/gateway";
import {automaticUpgrade,hybridUpgrade} from "./src/fleet/hybrid";
import {authorizeDirect} from "./src/fleet/direct";
import {release,defaults} from "./src/fleet/model";
const id="${id}", env={FLEET_KEY:"${fleet}",PORTAL_ORIGIN:"https://fixture.invalid"};
const dial=globalThis.fetch.bind(globalThis);
globalThis.fetch=async url=>{
  if(!String(url).startsWith("https://cloudflare-dns.com/"))throw Error("nonlocal request");
  const answers=String(url).includes("multi.example.org")?["8.8.4.4","8.8.8.8"]:["8.8.8.8"];
  return Response.json({Status:0,Answer:answers.map(data=>({TTL:30,type:1,data}))})
};
export default {async fetch(req,{DB},ctx){
  const mode=new URL(req.url).pathname.slice(1);
  if(mode==="config")return Response.json({release,policy:{...defaults,mode:"vps",directRollout:100,tcpRollout:100}});
  let node,backup;
  if(mode==="control"){
    node=await authorizeDirect(req,DB,env,id);
    if(!node)return new Response(null,{status:403});
  }else{
    const send=(_,init)=>mode==="offline"?
      Promise.resolve(new Response(null,{status:503})):dial("http://127.0.0.1:${ingress.address().port}/hybrid",init);
    const r=${auto}?await automaticUpgrade(DB,env,"${peer}","PNH",send):await hybridUpgrade(DB,env,id,"${peer}",true,send);
    if(r instanceof Response)return r;
    if(!r&&!${auto})throw Error("no route");backup=r;
  }
  const [a,b]=Object.values(new WebSocketPair());
  const fallbackRelay=()=>({fetch:async()=>{
    const [x,y]=Object.values(new WebSocketPair());
    y.binaryType="arraybuffer";y.accept();let header=true;
    y.addEventListener("message",event=>{
      const bytes=new Uint8Array(event.data);
      if(header){
        if(bytes.length!==26||bytes[18]!==1||bytes.slice(19).join(".")!=="1.187.1.8.8.4.4")throw Error("wrong relay header");
        y.send(Uint8Array.of(0,0));header=false;
      }else{
        if(bytes.length!==1||bytes[0]!==99)throw Error("duplicate payload");
        y.send(Uint8Array.of(77));y.close(1000);
      }
    });
    return new Response(null,{status:101,webSocket:x,headers:{"X-Relay-Key":"a".repeat(32)}})
  }});
  ctx.waitUntil(serve(b,DB,node?.ip??"${peer}",fallbackRelay,null,env,"PNH",undefined,node,backup));
  return new Response(null,{status:101,webSocket:a})
}}`;
try{
 const built=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:"ts"},format:"esm",target:"es2022",bundle:true,write:false,
  external:["cloudflare:sockets","cloudflare:workers"],plugins:[{name:"test-address",setup(b){
    b.onLoad({filter:/network\/gateway\.ts$/},args=>{
      const text=readFileSync(args.path,"utf8").replace('import { connect } from "cloudflare:sockets";',
        'import {connect as local} from "cloudflare:sockets"; function connect(addr){if(addr.hostname==="8.8.4.4")throw Error("Worker egress restricted");if(addr.hostname!=="8.8.8.8"||addr.port!==443)throw Error("unexpected address");return local({hostname:"127.0.0.1",port:'+upstream.address().port+'})}');
      assert.ok(text.includes("connect as local"));return {contents:text,loader:"ts"}
    })
  }}]});
 mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:"fixture",modules:true,d1Databases:["DB"],script:built.outputFiles[0].text,compatibilityDate:"2026-12-17"}]}));
 const url=await mf.ready;base="ws://"+url.host;
 const db=await mf.getD1Database("DB");
 const sql=readFileSync("schema.sql","utf8").replace(/^--.*$/gm,"").trim().split(/;\s*(?=CREATE\s|DROP VIEW|$)/).filter(Boolean);
 await db.batch(sql.map(s=>db.prepare(s)));
 const {release,policy}=await (await mf.dispatchFetch("http://localhost/config")).json();
 if(auto)Object.assign(policy,{autoNodes:[id+":1"],vpsTcpPercent:100,directRollout:0});
 if(process.argv.includes("--manual")){
   policy.hybridManual=true;policy.directRollout=0;
   policy.hybridRules={[createHash("sha256").update(original).digest("hex")]:"include"};
 }
 await db.prepare("INSERT INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes) VALUES(?,'fixture',1,1,1,0,100000000)").bind(original).run();
 await db.prepare("INSERT INTO pn_policy(id,settings,revision,updated,observed,start) VALUES(1,?,1,unixepoch()-3,unixepoch(),unixepoch('now','start of month'))").bind(JSON.stringify(policy)).run();
 await db.prepare(`INSERT INTO pn_nodes(id,name,host,region,state,max_sessions,cost,allowance,billing_day,mbps,weight,created,changed,ready,beat_ms,checked,rtt,cpu,ram,version)
   VALUES(?,'local','node.example.org','SIN','active',512,1,9999999999,1,200,10,1,1,1,unixepoch()*1000,unixepoch(),25,10,20,?)`).bind(id,release).run();
 if(!auto)await db.prepare("INSERT INTO pn_direct_profiles VALUES(?,?,1,?,1)").bind(original,id,alias).run();
 let expected=0;
 for(mode of ["healthy",...(auto?["literal","restricted","alternate"]:[]),"refused","offline"]){
  controlBytes=0;done=Promise.withResolvers();
  const ws=new WebSocket(base+"/"+mode),parts=[];
  const closed=once(ws,"close",{signal:AbortSignal.timeout(12000)});
  ws.on("message",b=>parts.push(b));await once(ws,"open");
  const host=Buffer.from(mode==="alternate"?"multi.example.org":"bulk.example.org");
  const target=mode==="restricted"?Buffer.of(1,8,8,4,4):mode==="literal"?Buffer.of(1,8,8,8,8):Buffer.concat([Buffer.of(2,host.length),host]);
  ws.send(Buffer.concat([Buffer.of(0),Buffer.from((auto?original:alias).replaceAll("-",""),"hex"),Buffer.of(0,1,1,187),target,Buffer.of(99)]));
  await Promise.all(mode==="offline"?[closed]:[closed,done.promise]);
  const payload=mode==="restricted"?Buffer.of(77):bulk;
  assert.equal(Buffer.concat(parts).equals(Buffer.concat([Buffer.of(0,0),payload])),true,"missing or duplicate bytes in "+mode);
  if(mode==="healthy"||mode==="literal")assert.ok(controlBytes>0&&controlBytes<1500);
  expected+=payload.length+1+(mode==="restricted"?2:0);
  for(let i=0;i<50;i++){
    if((await db.prepare("SELECT used FROM vpn_meter").first("used"))===expected)break;
    await new Promise(r=>setTimeout(r,20))
  }
  assert.deepEqual(await db.prepare("SELECT used,ip FROM vpn_meter").first(),{used:expected,ip:""});
  assert.equal(await db.prepare("SELECT count(*) FROM vpn_leases WHERE spent IS NULL").first("count(*)"),0);
  if(auto)assert.equal(await db.prepare("SELECT count(*) AS n FROM pn_tcp_handoffs").first("n"),0);
  console.log({mode,download:payload.length,controlBytes,accounted:expected})
 }
 assert.equal((await db.prepare("SELECT sum(downloaded) AS total FROM vpn_traffic_hourly WHERE route LIKE 'vps:%:tcp'").first("total")),(auto?2:1)*bulk.length);
 assert.equal((await db.prepare("SELECT sum(downloaded) AS total FROM vpn_traffic_hourly WHERE route='tcp'").first("total")),(auto?3:2)*bulk.length);
}finally{
 for(const ws of ingress.clients)ws.terminate();
 ingress.close();upstream.close();await mf?.dispose()
}
