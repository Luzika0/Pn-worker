// The TCP pump has one read in flight. Its writer must finish before read()
// may lend the returned view to workerd again. Buffers never cross sessions.
const KiB=1024;
const initial=8*KiB;
let reserved=0,peak=0,reuses=0,allocations=0,pressure=0;
const classes:Record<number,number>={};
export function bufferStats(){
  return {reserved,peak,reuses,allocations,pressure,retained:0,classes:{...classes}};
}
// Per-isolate accounting only. Runtime-owned buffers are outside this estimate.
export function memoryPlan(profile?:string,max?:string){
  const aggressive=profile==="aggressive";
  const limit=aggressive?80:64;
  const allowed=aggressive?["64","128","256","512","1024"]:["64","128","256","512"];
  return {poolLimit:limit*1024*KiB,maximum:max&&allowed.includes(max)?Number(max)*KiB:64*KiB};
}
type Plan=ReturnType<typeof memoryPlan>&{deferShrink?:boolean};
const balanced=memoryPlan();

export function tcpReader(stream:ReadableStream<Uint8Array>,enabled:boolean,bulk=false,plan:Plan=balanced){
  const {poolLimit}=plan;
  if(enabled&&reserved+initial>poolLimit)pressure++;
  if(enabled&&reserved+initial<=poolLimit){
    try{return buffered(stream.getReader({mode:"byob"}),initial,plan)}
    catch{/* Non-byte streams retain the standard reader. */}
  }
  let reader=stream.getReader(),large:ReturnType<typeof buffered>|undefined;
  return {
    mode:enabled?"fallback":"standard",
    nativeReader:reader,
    // Called once between completed reads, after the previous write drained.
    tryBulk:!enabled&&bulk?()=>{
      const size=32*KiB;
      if(reserved+size>poolLimit){pressure++;return reader}
      try{reader.releaseLock()}catch{return reader}
      try{large=buffered(stream.getReader({mode:"byob"}),size,plan)}
      catch{reader=stream.getReader();return reader}
      return undefined;
    }:undefined,
    async read(){if(large)return large.read();const r=await reader.read();return r.done?null:r.value},
    release(){large?.release()}
  };
}

function buffered(reader:ReadableStreamBYOBReader,capacity:number,{poolLimit,maximum,deferShrink}:Plan){
  let last=Date.now(),pending=0;
  function track(change:number){
    reserved+=change*capacity;
    peak=Math.max(peak,reserved);
    classes[capacity]=(classes[capacity]??0)+change;
  }
  let view:Uint8Array|undefined,full=0,small=0,released=false;
  track(1);
  function resize(next:number){
    full=small=0;
    if(next>capacity&&reserved+next-capacity>poolLimit*0.875){pressure++;return}
    track(-1);
    capacity=next;
    track(1);
    view=undefined;
  }
  return {
    mode:"adaptive",tryBulk:undefined,
    nativeReader:undefined,
    async read(){
      if(released)return null;
      // Keep the old reservation until the downstream writer releases it.
      if(pending){resize(pending);pending=0}
      // No minimum fill, read-ahead or timer. A single byte can be a complete reply.
      if(view)reuses++;else allocations++;
      const r=await reader.read(view??new Uint8Array(capacity));
      if(released||r.done)return null;
      const bytes=r.value;
      // A BYOB read can transfer the supplied buffer. Only reuse the returned
      // view, and restore the full capacity after a short or offset read.
      if(bytes.buffer.byteLength!==capacity)view=undefined;
      else view=bytes.byteLength===capacity?bytes:new Uint8Array(bytes.buffer);
      const now=Date.now(),idle=now-last>=5000;
      last=now;
      if(capacity>initial&&(idle||reserved>poolLimit*0.875)){
        if(!idle)pressure++;
        const next=idle?initial:capacity/2;
        if(deferShrink)pending=next;else resize(next);
      }else if(bytes.byteLength>=capacity*3/4){
        small=0;
        if(capacity<maximum && ++full===2)resize(capacity*2);
      }else{
        full=0;
        if(bytes.byteLength>capacity/4)small=0;
        else if(capacity>initial && ++small===8){if(deferShrink)pending=capacity/2;else resize(capacity/2)}
      }
      return bytes
    },
    release(){
      if(released)return;
      released=true;track(-1);view=undefined;
    }
  }
}
