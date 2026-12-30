// Hold every loopback shard at a barrier, then close and verify each ledger.
import {fork} from "node:child_process";
import {once} from "node:events";
import assert from "node:assert/strict";
const count=Number(process.argv[2]??5);
assert.ok(Number.isInteger(count)&&count>=1&&count<=10);
const workers=Array.from({length:count},()=>fork(new URL("./serverless-loop.mjs",import.meta.url),["1000"],{stdio:["ignore","ignore","inherit","ipc"]}));
try{
  const exits=workers.map(w=>once(w,"exit"));
  const ready=await Promise.all(workers.map((w,i)=>Promise.race([once(w,"message"),exits[i].then(()=>{throw Error("shard lost before barrier")})])));
  assert.equal(ready.reduce((n,[m])=>n+m.live,0),1000*count);
  await new Promise(resolve=>setTimeout(resolve,3000));
  for(const w of workers)w.send("release");
  for(const [code] of await Promise.all(exits))assert.equal(code,0);
  console.log(count*1000,"concurrent loopback WebSocket/TCP echoes and final settlements across",count,"workerd processes");
}finally{for(const w of workers)if(w.exitCode===null)w.kill()}
