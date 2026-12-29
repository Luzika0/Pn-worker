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
    assert.equal(JSON.parse(init.body).installedLimit,100);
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

import net from "node:net";
import {directSession} from "./direct.mjs";
test("direct profile keeps application data on the node, renews, and settles exactly once",{timeout:8000},async t=>{
  const peer="203.0.113.9",nonce="4".repeat(48);
  const receipts=[],done=Promise.withResolvers();
  const server=new WebSocketServer({host:"127.0.0.1",port:0});
  const ingress=new WebSocketServer({host:"127.0.0.1",port:0});
  const echo=net.createServer(s=>s.pipe(s));
  echo.listen(0,"127.0.0.1");
  await Promise.all([once(ingress,"listening"),once(server,"listening"),once(echo,"listening")]);
  t.after(()=>{for(const s of [server,ingress]){for(const ws of s.clients)ws.terminate();s.close()}echo.close()});
  const head=Buffer.alloc(26);head.set([1,1,187,1,8,8,8,8],18);
  server.on("connection",(ws,r)=>{
    const at=r.headers["x-pn-time"],auth=r.headers["x-pn-auth"];
    assert.equal(auth,mac(config.key,["direct",config.id,at,peer].join(":")));
    let stage=0;
    const grant=i=>ws.send(JSON.stringify({kind:"tcp",ip:"8.8.8.8",port:443,
      lease:{id:"lease"+i,generation:i,expiresAt:now()+28,byteBudget:8}}));
    ws.on("message",b=>{
      stage++;
      if(stage===1)return assert.equal(b.toString(),mac(config.key,"prove:"+auth+":"+nonce));
      if(stage===2){assert.deepEqual(b,head);grant(1);return}
      const r=JSON.parse(b);receipts.push(r);
      if(r.kind==="renew")grant(receipts.length+1);
      else ws.send(JSON.stringify({kind:"settled"}))
    });
    ws.send(nonce)
  });
  ingress.on("connection",client=>directSession(client,config,peer,
    (url,opts)=>new WebSocket("ws://127.0.0.1:"+server.address().port,opts),
    (ip,port)=>{assert.equal(ip,"8.8.8.8");assert.equal(port,443);return net.connect(echo.address().port,"127.0.0.1")}
  ).then(done.resolve,done.reject));
  const client=new WebSocket("ws://127.0.0.1:"+ingress.address().port);
  const received=[];
  client.on("message",b=>{
    received.push(b.toString("hex"));
    if(received.length===2)client.send("hello",{binary:true});
    if(received.length===3)client.close()
  });
  await once(client,"open");
  client.send(head.subarray(0,8));client.send(Buffer.concat([head.subarray(8),Buffer.from("abc")]));
  await done.promise;
  assert.deepEqual(received,["0000","616263","68656c6c6f"]);
  assert.deepEqual(receipts,[{kind:"renew",id:"lease1",up:3,down:3},{kind:"renew",id:"lease2",up:5,down:0},{kind:"end",id:"lease3",up:0,down:5}])
});

test("a disabled direct listener refuses upgrades even with a healthy private relay",async t=>{
  const state={ready:true,max:20,until:now()+30,sessions:0,direct:false};
  const srv=proxy(config,state);
  srv.listen(0,"127.0.0.1");await once(srv,"listening");t.after(()=>srv.close());
  const open=()=>new WebSocket("ws://127.0.0.1:"+srv.address().port+"/direct",{headers:{"X-PN-Peer":"8.8.4.4"}});
  await assert.rejects(once(open(),"open"),/403/);
  state.direct=true;state.until=0;
  await assert.rejects(once(open(),"open"),/403/);
  assert.equal(state.sessions,0)
});

for(const cmd of [1,2,3])test("gateway forwarding preserves the first bytes without a second TCP dial for command "+cmd,{timeout:5000},async t=>{
  const ingress=new WebSocketServer({host:"127.0.0.1",port:0});
  const gateway=new WebSocketServer({host:"127.0.0.1",port:0});
  await Promise.all([once(ingress,"listening"),once(gateway,"listening")]);
  t.after(()=>{for(const s of [ingress,gateway]){for(const ws of s.clients)ws.terminate();s.close()}});
  const head=Buffer.alloc(26);head.set([cmd,1,187,1,8,8,8,8],18);
  const data=Buffer.from([0,1,44]),all=Buffer.concat([head,data]),response=Buffer.from([0,0,0,1,42]);
  const done=Promise.withResolvers();
  gateway.on("connection",ws=>{
    ws.send("a".repeat(48));let i=0;
    ws.on("message",b=>{
      if(++i===1)return;
      if(cmd===1&&i===2){assert.deepEqual(b,head);ws.send(JSON.stringify({kind:"gateway"}));return}
      assert.deepEqual(b,cmd===1?data:all);
      ws.send(response)
    })
  });
  ingress.on("connection",client=>directSession(client,config,"8.8.4.4",
    (url,opts)=>new WebSocket("ws://127.0.0.1:"+gateway.address().port,opts),
    ()=>assert.fail("unexpected TCP dial")).then(done.resolve,done.reject));
  const client=new WebSocket("ws://127.0.0.1:"+ingress.address().port);
  await once(client,"open");client.send(all);
  assert.deepEqual((await once(client,"message"))[0],response);
  client.close();await done.promise
});

test("a rejected upstream cannot permanently occupy the last relay slot",{timeout:4000},async t=>{
  const state={ready:true,until:now()+30,sessions:0,max:1};
  const reject=http.createServer((_,res)=>res.writeHead(503).end());
  reject.listen(0,"127.0.0.1");await once(reject,"listening");
  const api=proxy(config,state,{hostname:"127.0.0.1",port:reject.address().port});
  api.listen(0,"127.0.0.1");await once(api,"listening");
  const peer=net.connect({host:"127.0.0.1",port:api.address().port,allowHalfOpen:true});
  t.after(()=>{peer.destroy();api.close();reject.close()});
  peer.write(["GET /relay HTTP/1.1","Host: localhost","Connection: Upgrade","Upgrade: websocket",
    "Sec-WebSocket-Version: 13","Sec-WebSocket-Key: "+randomBytes(16).toString("base64"),
    "X-PN-Auth: "+auth("relay"),"",""].join("\r\n"));
  assert.match((await once(peer,"data"))[0].toString(),/^HTTP\/1.1 502/);
  await once(peer,"end");
  for(let i=0;state.sessions&&i<25;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(state.sessions,0);
  assert.equal(peer.writable,true)
});

test("a refused node TCP dial hands the first payload back to the gateway once",{timeout:5000},async t=>{
  const ingress=new WebSocketServer({host:"127.0.0.1",port:0});
  const ctl=new WebSocketServer({host:"127.0.0.1",port:0});
  await Promise.all([once(ingress,"listening"),once(ctl,"listening")]);
  t.after(()=>{for(const s of [ingress,ctl]){for(const ws of s.clients)ws.terminate();s.close()}});
  const done=Promise.withResolvers(),host=Buffer.from("example.org");
  const head=Buffer.concat([Buffer.alloc(18),Buffer.from([1,1,187,2,host.length]),host]);
  const first=Buffer.from("hello"),sent=[];
  ctl.on("connection",ws=>{
    ws.send("b".repeat(48));let index=0;
    ws.on("message",b=>{
      if(++index===1)return;
      if(index===2){
        assert.deepEqual(b,head);
        return ws.send(JSON.stringify({kind:"tcp",port:443,ip:"8.8.8.8",fallback:true,
          lease:{id:"one",generation:1,expiresAt:now()+28,byteBudget:4194304}}))
      }
      if(index===3){
        assert.deepEqual(JSON.parse(b),{kind:"fallback",id:"one",up:0,down:0});
        return ws.send('{"kind":"gateway"}')
      }
      sent.push(b);ws.send(Buffer.of(0,0,1))
    })
  });
  ingress.on("connection",c=>directSession(c,config,"203.0.113.10",
    (_,opts)=>new WebSocket("ws://127.0.0.1:"+ctl.address().port,opts),
    ()=>{const sock=new net.Socket();setImmediate(()=>sock.destroy());return sock})
    .then(done.resolve,done.reject));
  const c=new WebSocket("ws://127.0.0.1:"+ingress.address().port);
  await once(c,"open");c.send(Buffer.concat([head,first]));
  assert.deepEqual((await once(c,"message"))[0],Buffer.of(0,0,1));
  c.close();await done.promise;
  assert.deepEqual(sent,[first])
});

test("hybrid upgrade requires a fresh signature bound to the true peer",{timeout:4000},async t=>{
  const state={ready:true,until:now()+60,max:4,sessions:0,direct:true};
  const srv=proxy(config,state);
  srv.listen(0,"127.0.0.1");await once(srv,"listening");
  t.after(()=>srv.close());
  const ip="203.0.113.10",token=auth("hybrid:"+ip);
  const open=(peer,auth)=>new WebSocket("ws://127.0.0.1:"+srv.address().port+"/hybrid",{
    headers:{"X-PN-Peer":peer,"X-PN-Auth":auth}});
  for(const [peer,h] of [[ip,"invalid"],[ip,auth("relay")],["203.0.113.20",token]])
    await assert.rejects(once(open(peer,h),"open"),/403/);
  const ws=open(ip,token);
  const proof=once(ws,"upgrade");
  await once(ws,"open");
  assert.equal((await proof)[0].headers["x-pn-proof"],mac(config.key,"proof:"+token));
  ws.close();await once(ws,"close");
  await assert.rejects(once(open(ip,token),"open"),/403/);
  assert.equal(state.sessions,0)
});
