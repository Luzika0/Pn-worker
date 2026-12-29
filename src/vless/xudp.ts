import type { ByteChannel } from "../network/relay";
import { destinationDenial, ipv4Bytes, ipv6Words } from "../security/destination";
import { formatUuid, parseTarget, ProtocolError } from "./protocol";
import type { RouteDecision } from "./hybrid";

// Xray's single-XUDP writer uses command 3, session zero, New then Keep.
// Never let arbitrary Mux frames through to the private multi-session server.
const MAX_META = 4 + 1 + 4 + 255 + 8; // flags, UDP, port/type/length, domain, optional global ID
const MAX_TARGETS = 16;
export const XUDP_HEADER_LIMIT = 19 + 2 + MAX_META + 2;
const uint16 = (b:Uint8Array, i=0) => (b[i]<<8) | b[i+1];
const unsupported = () => new ProtocolError("Disable mux for hybrid transport");

function metaLength(b:Uint8Array, i=0) {
  const n = uint16(b,i);
  if (n<4 || n>MAX_META) throw unsupported();
  return n;
}

function checkSession(bytes:Uint8Array, offset:number, first:boolean) {
  if (uint16(bytes,offset)!==0 || bytes[offset+2] !== (first?1:2) || bytes[offset+3]!==1) throw unsupported();
}

function target(meta:Uint8Array, first:boolean) {
  checkSession(meta,0,first);
  if (!first && meta.length===4) return null; // Original UDP target
  if (meta[4]!==2) throw unsupported();
  const parsed = parseTarget(meta,5);
  if (parsed.end!==meta.length && !(first && parsed.end+8===meta.length)) throw unsupported();
  const denied = destinationDenial(parsed.address,parsed.port);
  if (denied) throw new ProtocolError(denied);
  return parsed;
}

function datagramLength(b:Uint8Array, i=0) {
  const n=uint16(b,i);
  if (!n || n>65507) throw new ProtocolError("Invalid XUDP datagram");
  return n;
}

export function xudpHeader(b:Uint8Array): (RouteDecision & {xudp:true}) | undefined {
  if (b.length<21) return;
  const end=21+metaLength(b,19);
  if (b.length<end+2) return;
  const {address,port}=target(b.subarray(21,end),true)!;
  datagramLength(b,end);
  return {route:"container",xudp:true,request:{
    uuid:formatUuid(b.subarray(1,17)),command:"udp",address,port,payload:b.slice(19)
  }};
}

// Only emit checked IP literals. The Rust relay must never resolve client DNS
// a second time, including when the peer changes mid-call.
export function ipTarget(ip:string, port:number):Uint8Array {
  const v4=ipv4Bytes(ip), v6=ipv6Words(ip);
  if ((!v4 && !v6) || destinationDenial(ip,port)) throw Error("Blocked DNS result");
  const bytes=v4 ?? v6!.flatMap(word=>[word>>8,word&255]);
  return Uint8Array.of(port>>8,port&255,v4?1:3,...bytes);
}

export function xudpChannel(client:ByteChannel, initial:{address:string;port:number}, ip:string,
                           resolve:(address:string,port:number)=>Promise<string>):ByteChannel {
  // One pinned destination per host:port for this connection only.
  const key=(name:string,port:number)=>name.toLowerCase()+"|"+port;
  const pins=new Map([[key(initial.address,initial.port),ipTarget(ip,initial.port)]]);
  const empty=new Uint8Array(0);
  let pending:Uint8Array=empty, first=true;

  // Frames may be split across WebSockets, or packed into a single message.
  // Buffer at most one partial datagram in addition to the bounded input queue.
  async function take(n:number, allowEof=false):Promise<Uint8Array|null> {
    let out:Uint8Array|undefined, offset=0;
    while (offset<n) {
      if (!pending.length) {
        const part=await client.read();
        if (!part) {
          if (!offset && allowEof) return null;
          throw new ProtocolError("Incomplete XUDP frame");
        }
        pending=part;
      }
      const chunk=pending.subarray(0,n-offset);
      pending=pending.subarray(chunk.length);
      if (chunk.length===n) return chunk;
      out??=new Uint8Array(n);
      out.set(chunk,offset);
      offset+=chunk.length;
    }
    return out!;
  }

  return {
    close:code=>client.close(code),
    write:b=>client.write(b), // The Rust peer already returns VLESS + XUDP response frames.
    async read(){
      if(!pending.length){
        const part=await client.read();
        if(!part)return null;
        pending=part;
      }
      // A complete Keep frame without a new address already uses the pinned
      // target. Validate its session, flags and exact datagram boundary before
      // forwarding the view. Leave every following frame for its own check.
      if(!first&&pending.length>=8&&metaLength(pending)===4){
        checkSession(pending,2,false);
        const end=8+datagramLength(pending,6);
        if(end<=pending.length){
          const frame=end===pending.length?pending:pending.subarray(0,end);
          pending=end===pending.length?empty:pending.subarray(end);
          return frame;
        }
      }
      const length=await take(2,true);
      if (!length) return null;
      const dest=target((await take(metaLength(length)))!,first);
      const size=datagramLength((await take(2))!);
      const body=(await take(size))!;
      let encoded:Uint8Array|undefined;
      if (dest) {
        const k=key(dest.address,dest.port);
        encoded=pins.get(k);
        if (!encoded) {
          if (pins.size>=MAX_TARGETS) throw new ProtocolError("XUDP target limit");
          encoded=ipTarget(await resolve(dest.address,dest.port),dest.port);
          pins.set(k,encoded);
        }
      }
      // Construct every field from validated values. Ignore the optional
      // client global ID and never pass through unparsed tail bytes.
      const meta=encoded ? 5+encoded.length : 4;
      const frame=new Uint8Array(2+meta+2+size);
      frame.set([0,meta,0,0,first?1:2,1]);
      if (encoded) { frame[6]=2; frame.set(encoded,7); }
      frame.set([size>>8,size&255],2+meta);
      frame.set(body,4+meta);
      first=false;
      return frame;
    }
  };
}
