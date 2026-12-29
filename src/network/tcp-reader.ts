// One in-flight read per TCP download. A returned BYOB view belongs to the
// writer until its write completes. relayTcp always waits before reading again.
const KiB=1024;
const poolLimit=16*1024*KiB;
let reserved=0;
export function tcpReader(stream:ReadableStream<Uint8Array>,enabled:boolean){
  function standard(){
    const reader=stream.getReader();
    return {async read(){const r=await reader.read();return r.done?null:r.value},release(){}};
  }
  if(!enabled||reserved+8*KiB>poolLimit)return standard();
  let reader:ReadableStreamBYOBReader;
  try{reader=stream.getReader({mode:"byob"})}
  catch{return standard()} // Non-byte stream. No read was issued.
  let capacity=8*KiB,buffer:ArrayBufferLike|undefined,full=0,small=0,released=false;
  reserved+=capacity;
  function resize(next:number){
    if(reserved+next-capacity>poolLimit)return;
    reserved+=next-capacity;capacity=next;buffer=undefined;
    full=small=0;
  }
  return {
    async read(){
      if(released)return null;
      // read() returns whatever is available. Never wait for a minimum fill.
      const r=await reader.read(new Uint8Array(buffer??new ArrayBuffer(capacity)));
      if(released||r.done)return null;
      const bytes=r.value;
      buffer=bytes.buffer.byteLength===capacity?bytes.buffer:undefined;
      full=bytes.byteLength>=capacity*3/4?full+1:0;
      small=bytes.byteLength<=capacity/4?small+1:0;
      if(full>=4&&capacity<32*KiB)resize(capacity*2);
      else if(small>=8&&capacity>8*KiB)resize(capacity/2);
      return bytes
    },
    release(){
      if(released)return;
      released=true;reserved-=capacity;buffer=undefined;
    }
  }
}
