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

// Established streams never occupy a permit. The ceiling is for handshakes,
// with a separate lane for ordinary web connections under extreme pressure.
export function pendingScope(key:string,uuid:string,ip:string,port:number){
  return mac(key,JSON.stringify(["pending-v1",uuid,ip,port===80||port===443?"web":"other"]))
}
export async function acquirePending(db:D1Database,scope:string,lease:string,port:number){
  const limit=port===80||port===443?32:16;
  return !!await db.prepare(`INSERT INTO pn_tcp_pending(scope,lease,expires)
    SELECT ?1,?2,unixepoch()+12 WHERE (SELECT count(*) FROM pn_tcp_pending
    WHERE scope=?1 AND expires>unixepoch())<?3 RETURNING 1 AS ok`).bind(scope,lease,limit).first()
}
export async function releasePending(db:D1Database,scope:string,lease:string){
  await db.prepare("DELETE FROM pn_tcp_pending WHERE scope=? AND lease=?").bind(scope,lease).run()
}

// Give an in-flight dial a chance to release its slot. If cancellation races
// the database acknowledgement, return the permit before propagating it.
export async function pendingWithGrace(db:D1Database,scope:string,id:string,port:number,signal:AbortSignal){
  for(let attempt=0;attempt<2;attempt++){
    signal.throwIfAborted();
    const granted=await acquirePending(db,scope,id,port).catch(()=>null);
    if(signal.aborted){
      if(granted)await releasePending(db,scope,id).catch(()=>{});
      signal.throwIfAborted();
    }
    if(granted!==false)return granted;
    if(!attempt)await waitForRetry(1,signal);
  }
  return false;
}
