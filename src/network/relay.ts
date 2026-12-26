import type { Lease, LeaseUsage, WorkerAdmissionClient } from "../security/admission";

// A peer closed normally while a write was queued. Transport faults and
// backpressure have distinct errors and must still propagate.
export class PeerClosed extends Error {}

export interface ByteChannel {
  read():Promise<Uint8Array|null>;
  write(data:Uint8Array):Promise<void>;
  close():void|Promise<void>;
}
type LeaseService=Pick<WorkerAdmissionClient,"renew"|"release">;
const MAX_CHUNK=256*1024;

export interface RelayOptions {
  now?:()=>number;
  deadlineMs?:number;
  signal?:AbortSignal;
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
  let chain=Promise.resolve(),timer:ReturnType<typeof setTimeout>|undefined;
  const abort=async()=>{if(closed)return;closed=true;await Promise.allSettled([Promise.resolve().then(()=>client.close()),Promise.resolve().then(()=>upstream.close())]);};
  const arm=()=>{if(timer)clearTimeout(timer);timer=setTimeout(()=>{void abort();},Math.max(0,Math.min(timeout,(lease.expiresAt-clock())*1000)));};
  function locked(action:()=>Promise<void>):Promise<void>{const next=chain.then(action);chain=next.catch(()=>{void abort();});return next;}
  // Serialize accounting and renewals only. A slow device must not block
  // microphone traffic in the opposite direction. Each pump still waits for
  // its own write and never replays a partially sent chunk.
  const reserve=(chunk:Uint8Array,side:keyof LeaseUsage)=>locked(async()=>{
    if(closed)return;
    if(lease.expiresAt<=clock())throw new Error("lease expired");
    if(usage.uploadedBytes+usage.downloadedBytes+chunk.byteLength>lease.byteBudget||lease.expiresAt-clock()<=5){
      const next=await service.renew(lease,{...usage});
      if(!next.id||next.sessionId!==lease.sessionId||next.generation!==lease.generation+1)throw new Error("invalid renewal");
      lease=next;usage={uploadedBytes:0,downloadedBytes:0};
      // A disconnect during renewal still needs to settle the new reservation.
      if(closed)return;
      if(lease.expiresAt<=clock())throw new Error("lease expired");
      arm();
    }
    if(closed||lease.expiresAt<=clock()||usage.uploadedBytes+usage.downloadedBytes+chunk.byteLength>lease.byteBudget)throw new Error("lease exhausted");
    // Reserve before write. If a socket fails mid-write, conservatively count the attempt.
    usage[side]+=chunk.byteLength;
  });
  const pump=async(source:ByteChannel,target:ByteChannel,side:keyof LeaseUsage)=>{
    try{
      while(!closed){
        const chunk=await source.read();
        if(chunk===null)break;
        // TCP reads are streams and can exceed the per-write bound.
        for(let i=0;!closed && i<chunk.byteLength;i+=MAX_CHUNK){
          const part=chunk.subarray(i,i+MAX_CHUNK);
          await reserve(part,side);
          if(!closed)await target.write(part);
        }
      }
    }
    catch(error){
      // Closing either peer also closes the other channel. Its pending read/write
      // can reject with this runtime TypeError after an otherwise normal disconnect.
      if(error instanceof PeerClosed)return;
      if(!closed||!isClosedSocket(error))throw error;
    }finally{await abort();}
  };
  const disconnect=()=>{void abort();};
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
    if(timer)clearTimeout(timer);
    await abort();
    await chain;
    // Never retry a release automatically if its outcome is ambiguous.
    await service.release(lease,{...usage});
  }
}
