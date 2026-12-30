// Only completed, reusable DNS messages cross requests. No streams, Request
// objects, credentials, ECS data or DNS transaction identifiers are retained.
type Entry={created:number;expires:number;data:Uint8Array;fields:number[]};
const entries=new Map<string,Entry>();
const pending=new Map<string,Promise<void>>();
let hits=0,misses=0,joins=0;
export function dnsStats(){return {hits,misses,joins,entries:entries.size}}
const word=(a:Uint8Array,i:number)=>a[i]*256+a[i+1];
export function wireKey(endpoint:string,q:Uint8Array,end:number){
  if(end!==q.length||q.length>271||q[2]!==1||q[3]!==0||word(q,10)||![1,28].includes(word(q,end-4)))return;
  return endpoint+"|"+String.fromCharCode(...q.subarray(2));
}
function nameEnd(a:Uint8Array,i:number){
  const start=i;
  while(i<a.length&&i-start<255){
    const n=a[i++];
    if(!n)return i;
    if(n>=192){
      const p=(n&63)*256+a[i];
      return p>=12&&p<start?i+1:-1;
    }
    if(n>63)return -1;
    i+=n;
  }
  return -1;
}
export function storeWire(key:string,a:Uint8Array,end:number,headers:Headers,now=Date.now()){
  const cc=headers.get("cache-control")??"",age=Number(headers.get("age")??0);
  if(!Number.isSafeInteger(age)||age<0||/private|no-store|no-cache/i.test(cc)||headers.has("vary")||
    a.length>2048||a.length<end||a[2]!==129||![128,160,131,163].includes(a[3])||word(a,10))return;
  const dv=new DataView(a.buffer,a.byteOffset,a.byteLength),fields:number[]=[];
  const count=word(a,6),type=word(a,end-4);
  let i=end,ttl=Math.min(30,Number(cc.match(/\bmax-age\s*=\s*"?(\d+)/i)?.[1]??30));
  if(count){
    if(count>32||word(a,8)||(a[3]&15))return;
    for(let j=0;j<count;j++){
      const n=type===1?4:16;
      if(i+12+n>a.length||word(a,i)!==0xc00c||word(a,i+2)!==type||word(a,i+4)!==1||word(a,i+10)!==n)return;
      fields.push(i+6);ttl=Math.min(ttl,dv.getUint32(i+6));i+=12+n;
    }
  }else{
    if(word(a,8)!==1)return;
    i=nameEnd(a,i);
    if(i<0||i+10>a.length||word(a,i)!==6||word(a,i+2)!==1||i+10+word(a,i+8)!==a.length)return;
    fields.push(i+4);
    const m=nameEnd(a,i+10);
    if(m<0||nameEnd(a,m)!==a.length-20||a.length-20<=m)return;
    ttl=Math.min(ttl,5,dv.getUint32(i+4),dv.getUint32(a.length-4));i=a.length;
  }
  if(i!==a.length||ttl<=age)return;
  const data=new Uint8Array(a);data.fill(0,0,2);
  if(entries.size>=256)entries.delete(entries.keys().next().value!);
  entries.set(key,{data,fields,created:now-age*1000,expires:now+(ttl-age)*1000});
}
export function lookupWire(key:string,q:Uint8Array,now=Date.now()){
  const item=entries.get(key);
  if(!item)return;
  if(now>=item.expires){entries.delete(key);return}
  const data=item.data.slice(),view=new DataView(data.buffer);
  data[0]=q[0];data[1]=q[1];
  const elapsed=Math.max(0,Math.floor((now-item.created)/1000));
  for(const offset of item.fields)view.setUint32(offset,Math.max(0,view.getUint32(offset)-elapsed));
  hits++;return data;
}
export async function cachedAnswer(key:string,q:Uint8Array,signal:AbortSignal,load:()=>Promise<Uint8Array|undefined>){
  const hit=lookupWire(key,q);
  if(hit)return hit;
  const current=pending.get(key);
  if(current){
    joins++;
    // Never depend indefinitely on another invocation completing.
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{await Promise.race([current,new Promise<void>(resolve=>{timer=setTimeout(resolve,150)})])}
    finally{if(timer!==undefined)clearTimeout(timer)}
    signal.throwIfAborted();
    const answer=lookupWire(key,q);
    if(answer)return answer;
    // A joined lookup that cannot reuse the completed response makes an
    // independent resolver request; count it as a miss, not a cache hit.
    misses++;return load();
  }
  misses++;
  if(pending.size>=64)return load();
  const {promise,resolve}=Promise.withResolvers<void>();
  pending.set(key,promise);
  try{return await load()}finally{pending.delete(key);resolve()}
}
