// The TCP pump has one read in flight. Its writer must finish before read()
// may lend the returned view to workerd again. Buffers never cross sessions.
const KiB=1024;
const initial=8*KiB, maximum=64*KiB, poolLimit=16*1024*KiB;
let reserved=0;

export function tcpReader(stream:ReadableStream<Uint8Array>,enabled:boolean,bulk=false){
  if(enabled&&reserved+initial<=poolLimit){
    try{return buffered(stream.getReader({mode:"byob"}),initial)}
    catch{/* Non-byte streams retain the standard reader. */}
  }
  let reader=stream.getReader(),large:ReturnType<typeof buffered>|undefined;
  return {
    mode:enabled?"fallback":"standard",
    nativeReader:reader,
    // Called once between completed reads, after the previous write drained.
    tryBulk:!enabled&&bulk?()=>{
      const size=32*KiB;
      if(reserved+size>poolLimit)return reader;
      try{reader.releaseLock()}catch{return reader}
      try{large=buffered(stream.getReader({mode:"byob"}),size)}
      catch{reader=stream.getReader();return reader}
      return undefined;
    }:undefined,
    async read(){if(large)return large.read();const r=await reader.read();return r.done?null:r.value},
    release(){large?.release()}
  };
}

function buffered(reader:ReadableStreamBYOBReader,capacity:number){
  let view:Uint8Array|undefined,full=0,small=0,released=false;
  reserved+=capacity;
  function resize(next:number){
    full=small=0;
    if(reserved+next-capacity>poolLimit)return;
    reserved+=next-capacity;
    capacity=next;
    view=undefined;
  }
  return {
    mode:"adaptive",tryBulk:undefined,
    nativeReader:undefined,
    async read(){
      if(released)return null;
      // No minimum fill, read-ahead or timer. A single byte can be a complete reply.
      const r=await reader.read(view??new Uint8Array(capacity));
      if(released||r.done)return null;
      const bytes=r.value;
      // A BYOB read can transfer the supplied buffer. Only reuse the returned
      // view, and restore the full capacity after a short or offset read.
      if(bytes.buffer.byteLength!==capacity)view=undefined;
      else view=bytes.byteLength===capacity?bytes:new Uint8Array(bytes.buffer);
      if(bytes.byteLength>=capacity*3/4){
        small=0;
        if(capacity<maximum && ++full===2)resize(capacity*2);
      }else{
        full=0;
        if(bytes.byteLength>capacity/4)small=0;
        else if(capacity>initial && ++small===8)resize(capacity/2);
      }
      return bytes
    },
    release(){
      if(released)return;
      released=true;reserved-=capacity;view=undefined;
    }
  }
}
