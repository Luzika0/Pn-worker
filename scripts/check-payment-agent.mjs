// Run with Node 24. All provider requests are pinned to a local TLS fixture.
// No production key, provider traffic or live database.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:https";
import {execFileSync,spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {checkAgent,agentRequest} from "../src/portal/payment-agent.ts";

test("fixed-origin payment agent preserves QR JSON and status, keeps secrets out of argv and refuses redirects",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"pn-test-")),crt=join(dir,"test.pem"),key=join(dir,"key.pem");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=khpay.site",
    "-addext","subjectAltName=DNS:khpay.site","-keyout",key,"-out",crt],{stdio:"ignore"});
  const calls=[];
  const server=createServer({cert:readFileSync(crt),key:readFileSync(key)},async(req,res)=>{
    const parts=[];
    for await(const part of req)parts.push(part);
    calls.push({path:req.url,method:req.method,headers:req.headers,body:Buffer.concat(parts).toString()});
    if(req.url.endsWith("/me")){
      res.writeHead(403,{"cf-ray":"0123456789abcdef-SIN","cf-mitigated":"challenge"});
      res.end("challenge");return;
    }
    if(req.url.includes("/check/")){
      res.writeHead(302,{Location:"https://khpay.site/other"});res.end();return;
    }
    if(req.url.includes("/expire/")){res.writeHead(200);res.end("x".repeat(300000));return}
    res.writeHead(201,{"content-type":"application/json"});
    res.end('{"success":true}\n');
  });
  server.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>server.close());
  const secret="fixture-merchant",id="rs_"+"b".repeat(20);
  const container={async exec([file,...args],opts){
    assert.equal(file,"/usr/bin/curl");
    assert.equal(args[0],"-q");
    assert.doesNotMatch(JSON.stringify(args),/fixture-merchant|rs_bbb|txn_example/);
    assert.equal(opts.stderr,"ignore");
    const stdin=opts.stdin?await new Response(opts.stdin).text():"";
    if(stdin)assert.match(stdin,/^url = "https:\/\/khpay\.site\/api\/v1\//);
    const child=spawn(file,[...args,"--cacert",crt,"--connect-to","khpay.site:443:127.0.0.1:"+server.address().port],{signal:opts.signal});
    const chunks=[];
    child.stdout.on("data",b=>chunks.push(b));child.stderr.resume();
    const exitCode=once(child,"close").then(([status])=>status);
    child.stdin.end(stdin);
    return {exitCode,async output(){return {exitCode:await exitCode,stdout:Buffer.concat(chunks)}}};
  }};
  await checkAgent(container);
  const call=arg=>agentRequest(container,secret,{requestId:crypto.randomUUID(),dryRun:false,...arg});
  const body=JSON.stringify({note:'QR "quoted" \\ path • ថ្ងៃ',amount:1.5,metadata:{order_id:id}});
  const result=await call({path:"/qr/generate",body,idempotency:id});
  assert.equal(result.status,201);assert.equal(result.body,'{"success":true}\n');
  const first=calls[0];
  assert.equal(first.path,"/api/v1/qr/generate");assert.equal(first.method,"POST");
  assert.equal(first.body,body);assert.equal(first.headers.authorization,"Bearer "+secret);
  assert.equal(first.headers["idempotency-key"],"pncam-"+id);
  assert.equal(first.headers["x-dry-run"],undefined);
  await call({path:"/qr/generate",body,dryRun:true});
  assert.equal(calls[1].headers["x-dry-run"],"true");
  const denied=await call({path:"/me"});
  assert.deepEqual(denied,{status:403,body:"challenge",ray:"0123456789abcdef-SIN",mitigated:"challenge"});
  assert.equal(calls[2].method,"GET");
  assert.equal((await call({path:"/qr/check/txn_example"})).status,302);
  await assert.rejects(call({path:"/qr/expire/txn_example",body:"{}"}),/transport failed/);
  for(const input of [{path:"/qr/generate",body},{path:"/qr/check/txn_example?x=1"},
    {path:"/me",body:"{}"},{path:"https://example.org"},{path:"/me",requestId:"bad\nheader"}]){
    await assert.rejects(call(input),/Invalid payment request/);
  }
  assert.equal(calls.length,5);
});
