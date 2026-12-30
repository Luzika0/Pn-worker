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

export type RelayEnd="client_closed"|"upstream_closed"|"idle_timeout"|"lease_deadline"|"relay_fault"|"renewal_failed";
export interface RelayOptions {
  ended?:RelayEnd;
  now?:()=>number;
  deadlineMs?:number;
  signal?:AbortSignal;
  gameIdle?:boolean;
  awaitPayload?:boolean;
  dnsIdle?:boolean;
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
  // Activity is already recorded for quota accounting. Reuse the hard-stop
  // timer rather than starting an interval or resetting a timer per packet.
  const empty=()=>options.awaitPayload&&lease===initial&&usage.uploadedBytes===0&&usage.downloadedBytes<=2;
  function arm(){
    clearTimeout(timer??null);clearTimeout(refresh??null);
    const left=lease.expiresAt-clock();
    const hardStop=Math.max(0,Math.min(timeout,left*1000));
    const expire=()=>{void abort(false,"lease_deadline")};
    if(options.dnsIdle||empty()){
      const deadline=Date.now()+hardStop,id=lease.id;
      const check=()=>{
        if(closed||id!==lease.id)return;
        const remaining=deadline-Date.now();
        if(remaining<=0||lease.expiresAt<=clock())return expire();
        if(empty())return void abort(false,"idle_timeout");
        if(options.dnsIdle){
          const idleLeft=10-(clock()-lastActivity);
          if(idleLeft<=0)return void abort(false,"idle_timeout");
          timer=setTimeout(check,Math.min(remaining,idleLeft*1000));
        }else timer=setTimeout(expire,remaining);
      };
      const first=options.dnsIdle?10000:12000;
      timer=hardStop<=first?setTimeout(expire,hardStop):setTimeout(check,first);
    }else timer=setTimeout(expire,hardStop);
    // A quiet lobby may have no packet in the final five seconds. Request
    // another normal lease, retaining the hard stop if D1 stalls or denies.
    if(!options.gameIdle||options.dnsIdle||left<=5)return;
    const current=lease.id;
    refresh=setTimeout(()=>{
      void locked(async()=>{
        if(closed||lease.id!==current||clock()-lastActivity>=120)return;
        if(empty())return;
        if(clock()>=lease.expiresAt)throw Error("lease expired");
        await renew();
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
      if(options.gameIdle||options.dnsIdle)lastActivity=clock();
      usage[side]+=bytes;
    });
  }
  const pump=async(source:ByteChannel,target:ByteChannel,side:keyof LeaseUsage)=>{
    const upload=side==="uploadedBytes";
    let native=source.nativeReader,probe=upload?undefined:source.tryBulk,downloadedBeforeProbe=0;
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
            if(options.gameIdle||options.dnsIdle)lastActivity=now;
            if(upload)usage.uploadedBytes+=bytes;
            else usage.downloadedBytes+=bytes;
          }else{
            await reserveLocked(bytes,side);
            if(closed)break;
          }
          const write=target.write(part);
          if(write)await write;
        }
        // Lease renewals reset usage, but bulk enrollment is a stream property.
        // Count only while the optional probe is pending; do not touch billing.
        if(probe&&!closed){
          downloadedBeforeProbe+=chunk.byteLength;
          if(downloadedBeforeProbe>=128*1024){
            native=probe();probe=undefined;
            options.bulkRead=!native;
          }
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
