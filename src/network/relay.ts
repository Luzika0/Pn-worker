import type { Lease, LeaseUsage, WorkerAdmissionClient } from "../security/admission";

// A peer closed normally while a write was queued. Transport faults and
// backpressure have distinct errors and must still propagate.
export class PeerClosed extends Error {}

export interface ByteChannel {
  tryBulk?:()=>ReadableStreamDefaultReader<Uint8Array>|undefined;
  nativeReader?:ReadableStreamDefaultReader<Uint8Array>;
  read():Promise<Uint8Array|null>;
  write(data:Uint8Array):void|Promise<void>;
  close(code?:1000|1011):void|Promise<void>;
}
type LeaseService=Pick<WorkerAdmissionClient,"renew"|"release">;
const MAX_CHUNK=256*1024;

export type RelayEnd="client_closed"|"upstream_closed"|"lease_deadline"|"relay_fault"|"renewal_failed";
export interface RelayOptions {
  ended?:RelayEnd;
  now?:()=>number;
  deadlineMs?:number;
  signal?:AbortSignal;
  gameIdle?:boolean;
  reuseIdle?:boolean;
  idleRenewals?:number;
  bulkRead?:boolean;
}
function isClosedSocket(error: unknown): boolean {
  return error instanceof TypeError && /socket has been closed/i.test(error.message);
}
/**
 * Bounded, fail-closed transport core. Channels are injected so socket and WebSocket
 * adapters can be tested independently. A read is followed by an awaited write:
 * no accumulated application-level write queue. Both directions share one lease.
 */
export async function relayTcp(client:ByteChannel,upstream:ByteChannel,initial:Lease,service:LeaseService,options:RelayOptions={}):Promise<void>{
  let lease=initial,usage:LeaseUsage={uploadedBytes:0,downloadedBytes:0},closed=false;
  const clock=options.now??(()=>Math.floor(Date.now()/1000)),timeout=options.deadlineMs??65000;
  let chain=Promise.resolve(),queued=0,timer:ReturnType<typeof setTimeout>|undefined;
  const abort=async(failed=false,end?:RelayEnd)=>{
    if(closed)return;
    closed=true;
    if(end)options.ended=end;
    await Promise.allSettled([
      Promise.resolve().then(()=>client.close(failed?1011:1000)),
      Promise.resolve().then(()=>upstream.close())
    ]);
  };
  let lastActivity=clock(),refresh:ReturnType<typeof setTimeout>|undefined;
  function activity(now:number){
    lastActivity=now;
    // Short requests never allocate a refresh timer. Only a later packet
    // within the current lease can qualify a normal session for reuse.
    const left=lease.expiresAt-now;
    if(options.reuseIdle&&!options.gameIdle&&refresh===undefined&&left>5&&left<=20) schedule(left);
  }
  function arm(){
    clearTimeout(timer??null);clearTimeout(refresh??null);
    refresh=undefined;
    const left=lease.expiresAt-clock();
    timer=setTimeout(()=>{void abort(false,"lease_deadline")},Math.max(0,Math.min(timeout,left*1000)));
    // A quiet lobby may have no packet in the final five seconds. Request
    // another normal lease, retaining the hard stop if D1 stalls or denies.
    if(options.gameIdle&&left>5)schedule(left);
  }
  function schedule(left:number){
    const current=lease.id;
    refresh=setTimeout(()=>{
      void locked(async()=>{
        if(closed||lease.id!==current)return;
        const quiet=clock()-lastActivity;
        if(options.gameIdle?quiet>=120:quiet>15||!usage.uploadedBytes||usage.downloadedBytes<=2)return;
        if(clock()>=lease.expiresAt)throw Error("lease expired");
        await renew();
        options.idleRenewals=(options.idleRenewals??0)+1;
      }).catch(()=>{ /* locked() already aborts the stream on denial */ });
    },(left-5)*1000);
  }
  async function renew(){
    const next=await service.renew(lease,{...usage});
    if(!next.id||next.sessionId!==lease.sessionId||next.generation!==lease.generation+1)throw new Error("invalid renewal");
    lease=next;usage={uploadedBytes:0,downloadedBytes:0};
    // A disconnect during renewal still needs to settle the new reservation.
    if(closed)return;
    if(lease.expiresAt<=clock())throw new Error("lease expired");
    arm();
  }
  function locked(action:()=>Promise<void>):Promise<void>{
    queued++;
    const next=chain.then(action);
    chain=next.then(()=>{queued--;},()=>{queued--;void abort(true,"renewal_failed");});
    return next;
  }
  // Serialize accounting and renewals only. A slow device must not block
  // microphone traffic in the opposite direction. Each pump still waits for
  // its own write and never replays a partially sent chunk.
  // Only the renewal path captures a packet's size in a queued closure.
  function reserveLocked(bytes:number,side:keyof LeaseUsage){
    return locked(async()=>{
      if(closed)return;
      if(lease.expiresAt<=clock())throw new Error("lease expired");
      if(usage.uploadedBytes+usage.downloadedBytes+bytes>lease.byteBudget||lease.expiresAt-clock()<=5){
        await renew();
        if(closed)return;
      }
      if(lease.expiresAt<=clock()||usage.uploadedBytes+usage.downloadedBytes+bytes>lease.byteBudget)throw new Error("lease exhausted");
      if(options.gameIdle||options.reuseIdle)activity(clock());
      usage[side]+=bytes;
    });
  }
  const pump=async(source:ByteChannel,target:ByteChannel,side:keyof LeaseUsage)=>{
    const upload=side==="uploadedBytes";
    let native=source.nativeReader,probe=upload?undefined:source.tryBulk;
    try{
      while(!closed){
        // Standard TCP can await the runtime read directly, avoiding an
        // async wrapper and a second promise continuation per download chunk.
        let chunk:Uint8Array|null;
        if(native){
          const result=await native.read();
          if(result.done)break;
          chunk=result.value;
        }else{
          chunk=await source.read();
          if(chunk===null)break;
        }
        // TCP reads are streams and can exceed the per-write bound.
        for(let i=0;!closed && i<chunk.byteLength;i+=MAX_CHUNK){
          const part=chunk.byteLength<=MAX_CHUNK?chunk:chunk.subarray(i,i+MAX_CHUNK);
          const bytes=part.byteLength,now=clock();
          // Both directions share one budget. A synchronous increment cannot
          // interleave with the other pump. Never overtake a pending renewal.
          if(!queued && lease.expiresAt-now>5 && usage.uploadedBytes+usage.downloadedBytes+bytes<=lease.byteBudget){
            if(options.gameIdle||options.reuseIdle)activity(now);
            if(upload)usage.uploadedBytes+=bytes;
            else usage.downloadedBytes+=bytes;
          }else{
            await reserveLocked(bytes,side);
            if(closed)break;
          }
          const write=target.write(part);
          if(write)await write;
        }
        if(probe&&!closed&&usage.downloadedBytes>=128*1024){
          native=probe();probe=undefined;
          options.bulkRead=!native;
        }
      }
    }
    catch(error){
      // Closing either peer also closes the other channel. Its pending read/write
      // can reject with this runtime TypeError after an otherwise normal disconnect.
      if(error instanceof PeerClosed)return;
      if(!closed)await abort(true,"relay_fault");
      else if(isClosedSocket(error))return;
      throw error;
    }finally{await abort(false,upload?"client_closed":"upstream_closed");}
  };
  const disconnect=()=>{void abort(false,"client_closed");};
  options.signal?.addEventListener("abort",disconnect,{once:true});
  arm();
  try{
    if(options.signal?.aborted)return;
    if(initial.expiresAt<=clock()||initial.byteBudget<=0)throw new Error("invalid initial lease");
    const results=await Promise.allSettled([pump(client,upstream,"uploadedBytes"),pump(upstream,client,"downloadedBytes")]);
    const failure=results.find(r=>r.status==="rejected");
    if(failure?.status==="rejected")throw failure.reason;
  }finally{
    options.signal?.removeEventListener("abort",disconnect);
    clearTimeout(timer??null);clearTimeout(refresh??null);
    await abort();
    await chain;
    // Never retry a release automatically if its outcome is ambiguous.
    await service.release(lease,{...usage});
  }
}
