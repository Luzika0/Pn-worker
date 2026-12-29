import {mac} from "../fleet/model";

// Use only after admission and destination policy checks during a retry
// burst. A changed account, port, DNS answer set or network gets a fresh try.
export async function retryToken(key:string,uuid:string,peer:string,host:string,port:number,ips:string[]){
  return mac(key,JSON.stringify(["tcp-retry-v1",uuid,peer,host.toLowerCase(),port,[...ips].sort()]))
}
export type RetryState={failures:number;retry:number;expires:number};
export async function checkRetry(db:D1Database,token:string){
  const row=await db.prepare(`SELECT failures,retry,expires FROM pn_tcp_retries
    WHERE token=? AND expires>unixepoch()`).bind(token).first<RetryState>();
  if(!row||row.failures<3)return {wait:0,known:!!row};
  const left=row.retry-Math.floor(Date.now()/1000);
  if(left>0)return {wait:left,known:true};
  // A single caller across all Worker isolates may test recovery. A lost
  // probe cannot keep the circuit open indefinitely.
  const won=await db.prepare(`UPDATE pn_tcp_retries SET retry=unixepoch()+10
    WHERE token=? AND retry<=unixepoch() AND failures>=3 AND expires>unixepoch()
    RETURNING retry`).bind(token).first();
  return {wait:won?0:2,known:true}
}
export async function recordTimeout(db:D1Database,token:string){
  // Concurrent late failures cannot indefinitely extend the cooldown.
  await db.prepare(`INSERT INTO pn_tcp_retries(token,failures,retry,expires)
    VALUES(?,1,0,unixepoch()+30)
    ON CONFLICT(token) DO UPDATE SET
      failures=CASE WHEN expires<=unixepoch() THEN 1 ELSE min(3,failures+1) END,
      retry=CASE WHEN expires<=unixepoch() OR failures<2 THEN 0
                 WHEN failures=2 THEN unixepoch()+10 ELSE retry END,
      expires=CASE WHEN expires<=unixepoch() THEN unixepoch()+30 ELSE expires END`)
    .bind(token).run()
}
export async function recovered(db:D1Database,token:string){
  await db.prepare("DELETE FROM pn_tcp_retries WHERE token=?").bind(token).run()
}
// Do not answer immediately with a close that would encourage rapid reconnects.
export async function waitForRetry(seconds:number,signal:AbortSignal){
  if(signal.aborted)return;
  await new Promise<void>(resolve=>{
    const done=()=>{clearTimeout(timer);signal.removeEventListener("abort",done);resolve()};
    const timer=setTimeout(done,Math.min(5000,seconds*1000)+Math.floor(Math.random()*300));
    signal.addEventListener("abort",done,{once:true})
  })
}
