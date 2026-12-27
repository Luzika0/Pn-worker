import {test} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import http from "node:http";
import WebSocket,{WebSocketServer} from "ws";
import {verifier,proxy,mac,netCounters,report} from "./agent.mjs";
import {randomBytes} from "node:crypto";
const config={id:"a".repeat(24),key:"b".repeat(64),origin:"https://test.invalid",limit:100};
const now=()=>Math.floor(Date.now()/1000);
function auth(kind,t=now()){
  const nonce=randomBytes(16).toString("hex");
  return t+"."+nonce+"."+mac(config.key,[kind,config.id,t,nonce].join(":"))
}
test("kind, node, timestamp and nonce are bound to a single upgrade",()=>{
  const verify=verifier(config);
  const token=auth("relay");
  assert.ok(!verify("health",token));
  assert.ok(!verifier({...config,id:"other"})("relay",token));
  assert.equal(verify("relay",token),mac(config.key,"proof:"+token));
  assert.ok(!verify("relay",token));
  assert.ok(!verify("relay",auth("relay",now()-80)));
  assert.ok(!verify("relay",auth("relay",now()+80)));
  assert.ok(!verify("relay","garbage"))
});
test("heartbeat signs the exact body, expires admission and ignores docker networking",async()=>{
  const state={};
  const counters=netCounters("eth0: 10 0 0 0 0 0 0 0 20\nveth0: 99 0 0 0 0 0 0 0 99");
  assert.deepEqual(counters,{rx:10,tx:20});
  assert.throws(()=>netCounters("lo: 0 0 0 0 0 0 0 0 0"));
  await report(config,state,counters,async(url,init)=>{
    assert.equal(init.headers["X-PN-Auth"],mac(config.key,"beat:"+config.id+":"+init.headers["X-PN-Time"]+":"+init.body));
    return Response.json({max:200,accept:true})
  });
  assert.equal(state.max,100);
  assert.ok(state.until>now());
  await assert.rejects(report(config,state,counters,async()=>new Response(null,{status:403})));
  assert.equal(state.until,0)
});
test("authenticated upgrades relay binary frames, reject new work on drain, preserve live calls", {timeout:10000},async t=>{
  const state={ready:true,until:now()+60,sessions:0,max:2};
  const echo=http.createServer();
  const wss=new WebSocketServer({server:echo,path:"/ws"});
  wss.on("connection",(socket,req)=>{
    assert.equal(req.headers.host,"vpn:8080");
    assert.ok(!req.headers["x-pn-auth"]);
    socket.on("message",m=>socket.send(m))
  });
  echo.listen(0,"127.0.0.1");await once(echo,"listening");
  const entry=proxy(config,state,{hostname:"127.0.0.1",port:echo.address().port});
  entry.listen(0,"127.0.0.1");await once(entry,"listening");
  t.after(()=>{for(const c of wss.clients)c.terminate();entry.close();wss.close();echo.close()});
  const origin="127.0.0.1:"+entry.address().port;
  const probe=auth("health"),healthy=await fetch("http://"+origin+"/health",{headers:{"X-PN-Auth":probe}});
  assert.equal(healthy.status,204);assert.equal(healthy.headers.get("x-pn-proof"),mac(config.key,"proof:"+probe));
  const dial=token=>new WebSocket("ws://"+origin+"/relay",{headers:{"X-PN-Auth":token}});
  await assert.rejects(once(dial("no"),"open"),/403/);
  const token=auth("relay"),client=dial(token);
  client.on("upgrade",r=>assert.equal(r.headers["x-pn-proof"],mac(config.key,"proof:"+token)));
  await once(client,"open");
  await assert.rejects(once(dial(token),"open"),/403/);
  assert.equal(state.sessions,1);
  state.max=1;await assert.rejects(once(dial(auth("relay")),"open"),/503/);
  state.until=0;state.max=2;await assert.rejects(once(dial(auth("relay")),"open"),/503/);
  for(const n of [8,513,262144]){
    const payload=randomBytes(n);client.send(payload);assert.deepEqual((await once(client,"message"))[0],payload)
  }
  client.close();await once(client,"close");
  await new Promise(r=>setTimeout(r,30));assert.equal(state.sessions,0)
});
