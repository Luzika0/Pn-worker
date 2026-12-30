import {cachedAnswer,wireKey,storeWire} from "./dns-cache";
import {canonicalIp,isAllowedDestination} from "../security/destination";
type Observe=(host:string,ip:string,ttl:number)=>void;
import type { ByteChannel } from "./relay";

// Never substitute a different resolver or use user input as a URL.
export function dohEndpoint(ip:string){
  switch(ip){
    case "1.1.1.1": case "1.0.0.1":
    case "2606:4700:4700::1111": case "2606:4700:4700::1001":
      return "https://cloudflare-dns.com/dns-query";
    case "8.8.8.8": case "8.8.4.4":
    case "2001:4860:4860::8888": case "2001:4860:4860::8844":
      return "https://dns.google/dns-query";
  }
}

const word=(b:Uint8Array,i:number)=>b[i]*256+b[i+1];
const MAX_QUERY=4096;
// Only ordinary, single-question IN queries. Leave custom DNS transports,
// dynamic updates, zone transfers and non-DNS datagrams on the UDP relay.
function questionEnd(q:Uint8Array) {
  if(q.length<17||q.length>MAX_QUERY||(q[2]&0xfa)||word(q,4)!==1||word(q,6)||word(q,8))return 0;
  let i=12;
  while(i<q.length&&q[i]){
    if(q[i]>63)return 0;
    i+=1+q[i];
  }
  if(i>266||i+5>q.length||word(q,i+3)!==1||[251,252].includes(word(q,i+1)))return 0;
  const end=i+5;
  // Accept one optional EDNS record, but never forward extra unparsed data.
  if(word(q,10)===0)return end===q.length?end:0;
  return word(q,10)===1&&end+11<=q.length&&q[end]===0&&word(q,end+1)===41&&
    end+11+word(q,end+9)===q.length?end:0;
}

async function answer(endpoint:string,q:Uint8Array,signal:AbortSignal,lookup:typeof fetch,observe?:Observe,cache=false){
  const end=questionEnd(q);
  if(!end)return;
  const key=cache?wireKey(endpoint,q,end):undefined;
  let fetched=false;
  const load=async()=>{
    fetched=true;
    const type="application/dns-message";
    const response=await lookup(endpoint,{
      method:"POST",headers:{accept:type,"content-type":type},body:q.slice(),
      redirect:"manual",signal:AbortSignal.any([signal,AbortSignal.timeout(2500)])
    });
    if(response.status!==200||response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!==type
      ||Number(response.headers.get("content-length"))>65507){
      await response.body?.cancel();
      return;
    }
    const a=new Uint8Array(await response.arrayBuffer());
    if(a.length<end||a.length>65507||!(a[2]&128)||word(a,0)!==word(q,0)||word(a,4)!==1||
       !q.subarray(12,end).every((b,i)=>b===a[12+i]))return;
    if(observe&&!/no-store|private|no-cache/i.test(response.headers.get("cache-control")??"")){
      const age=Number(response.headers.get("age")??0);
      if(Number.isSafeInteger(age)&&age>=0)
        for(const {host,ip,ttl} of directAnswers(a,end))if(ttl>age)observe(host,ip,ttl-age);
    }
    if(key)storeWire(key,a,end,response.headers);
    return a;
  };
  const a=key?await cachedAnswer(key,q,signal,load):await load();
  if(!a)return;
  if(observe&&!fetched)
    for(const {host,ip,ttl} of directAnswers(a,end))observe(host,ip,ttl);
  const result=new Uint8Array(2+a.length);
  result.set([a.length>>8,a.length&255]);result.set(a,2);
  return result;
}

// An upstream native VLESS UDP channel. Only one request and one answer
// can be pending. Switch permanently to the original, pinned UDP target
// on an unsupported packet or resolver failure, without replaying answers.
export function dnsChannel(endpoint:string,open:()=>Promise<ByteChannel>,signal:AbortSignal,
                           lookup:typeof fetch=(input,init)=>fetch(input,init),observe?:Observe,cache=false):ByteChannel{
  let rest:Uint8Array=new Uint8Array(),peer:ByteChannel|undefined;
  let closed=false,header=true,skip=2;
  const stop=new AbortController();
  const active=AbortSignal.any([signal,stop.signal]);
  let reply:Uint8Array|undefined;
  let ready=Promise.withResolvers<void>(),consumed=Promise.withResolvers<void>();
  return {
    async read(){
      if(header){header=false;return Uint8Array.of(0,0);}
      while(!closed&&!reply&&!peer)await ready.promise;
      if(closed)return null;
      if(reply){
        const b=reply;reply=undefined;ready=Promise.withResolvers<void>();consumed.resolve();
        return b;
      }
      // The Worker already sent the VLESS response header.
      while(!closed){
        const part=await peer!.read();
        if(!part)return null;
        let i=0;
        while(skip&&i<part.length){
          if(part[i++]!==0)throw Error("Relay unavailable");
          skip--;
        }
        if(i<part.length)return part.subarray(i);
      }
      return null;
    },
    async write(b){
      active.throwIfAborted();
      if(peer)return peer.write(b);
      let data=b;
      if(rest.length){
        data=new Uint8Array(rest.length+b.length);data.set(rest);data.set(b,rest.length);
        rest=new Uint8Array();
      }
      while(data.length){
        if(data.length<2){rest=data.slice();return;}
        const n=word(data,0);
        if(n<=MAX_QUERY&&data.length<n+2){rest=data.slice();return;}
        let result:Uint8Array|undefined;
        if(n<=MAX_QUERY){
          try{result=await answer(endpoint,data.subarray(2,n+2),active,lookup,observe,cache);}
          catch{active.throwIfAborted();}
        }
        active.throwIfAborted();
        if(!result){
          const upstream=await open();
          if(active.aborted){await upstream.close();active.throwIfAborted();}
          peer=upstream;ready.resolve();
          return peer.write(data);
        }
        consumed=Promise.withResolvers<void>();
        reply=result;ready.resolve();
        await consumed.promise;
        active.throwIfAborted();
        data=data.subarray(n+2);
      }
    },
    close(){
      if(closed)return;
      closed=true;stop.abort();ready.resolve();consumed.resolve();
      return peer?.close();
    }
  };
}

// Optional routing hints only. Do not follow aliases, additional records or
// user-supplied answers. Restrict this to direct public A/AAAA answers for
// the exact question verified by answer(). Routing never changes the IP.
export function directAnswers(a:Uint8Array,end:number){
  const output:{host:string;ip:string;ttl:number}[]=[];
  if(end<17||a.length<end||(a[2]&2)||(a[3]&15)||word(a,6)>32)return output;
  const type=word(a,end-4);
  if(type!==1&&type!==28)return output;
  const labels=[];
  for(let i=12;i<end-5;){
    const len=a[i++];
    if(!len||len>63||i+len>end-5)return output;
    const label=String.fromCharCode(...a.subarray(i,i+len));
    if(!/^[a-z0-9-]+$/i.test(label))return output;
    labels.push(label);i+=len;
  }
  const host=labels.join(".").toLowerCase();
  const view=new DataView(a.buffer,a.byteOffset,a.length);
  for(let j=0,i=end;j<word(a,6);j++){
    if(i+12>a.length||word(a,i)!==0xc00c||word(a,i+2)!==type||word(a,i+4)!==1)return [];
    const ttl=Math.min(30,view.getUint32(i+6)),length=word(a,i+10);
    i+=12;
    if(length!==(type===1?4:16)||i+length>a.length)return [];
    const addr=type===1?a.subarray(i,i+4).join("."):
      Array.from({length:8},(_,k)=>word(a,i+2*k).toString(16)).join(":");
    const ip=canonicalIp(addr);
    if(ttl&&ip&&isAllowedDestination(ip,443))output.push({host,ip,ttl});
    i+=length;
  }
  return output;
}
