export type VlessCommand = "tcp" | "udp" | "mux";
export interface VlessRequest {
  uuid: string;
  command: VlessCommand;
  address: string;
  port: number;
  payload: Uint8Array;
}
export class ProtocolError extends Error {}
const utf8 = new TextDecoder("utf-8", { fatal: true });
const octets = Array.from({length:256},(_,i)=>i.toString(16).padStart(2,"0"));
export function formatUuid(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new ProtocolError("Invalid UUID length");
  let id="";
  for(let i=0;i<16;i++){
    if(i===4||i===6||i===8||i===10)id+="-";
    id+=octets[bytes[i]];
  }
  return id;
}
export function parseVlessRequest(data: Uint8Array): VlessRequest {
  if (data.length < 24) throw new ProtocolError("Incomplete VLESS header");
  if (data[0] !== 0) throw new ProtocolError("Unsupported VLESS version");
  const uuid = formatUuid(data.subarray(1,17));
  const options = data[17];
  let offset = 18 + options;
  if (offset + 4 > data.length) throw new ProtocolError("Incomplete VLESS options");
  const commandId = data[offset++];
  const command = ({1:"tcp",2:"udp",3:"mux"} as const)[commandId as 1|2|3];
  if (!command) throw new ProtocolError("Unsupported VLESS command");
  const {address,port,end} = parseTarget(data,offset);
  return {uuid,command,address,port,payload:data.slice(end)};
}

// Standard VLESS and XUDP use the same port-first destination encoding.
export function parseTarget(data:Uint8Array,offset:number) {
  if (offset + 3 > data.length) throw new ProtocolError("Incomplete header");
  const port = (data[offset++] << 8) | data[offset++];
  if (port < 1) throw new ProtocolError("Invalid port");
  const kind = data[offset++];
  let address = "";
  if (kind === 1) {
    if (offset + 4 > data.length) throw new ProtocolError("Incomplete IPv4 address");
    address = data[offset]+"."+data[offset+1]+"."+data[offset+2]+"."+data[offset+3]; offset += 4;
  } else if (kind === 2) {
    if (offset >= data.length) throw new ProtocolError("Incomplete domain length");
    const length = data[offset++];
    if (length === 0 || offset + length > data.length) throw new ProtocolError("Invalid domain length");
    try { address = utf8.decode(data.subarray(offset,offset+length)); }
    catch { throw new ProtocolError("Invalid domain encoding"); }
    offset += length;
  } else if (kind === 3) {
    if (offset + 16 > data.length) throw new ProtocolError("Incomplete IPv6 address");
    const view = data.subarray(offset, offset+16);
    address = Array.from({length:8},(_,i)=>((view[i*2]<<8)|view[i*2+1]).toString(16)).join(":");
    offset += 16;
  } else throw new ProtocolError("Unsupported address type");
  return {address,port,end:offset};
}
export function responseHeader(): Uint8Array { return new Uint8Array([0,0]); }
