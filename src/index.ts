import { connect } from "cloudflare:sockets";
import { parseVlessRequest, ProtocolError, responseHeader } from "./vless/protocol";
import { isAllowedDestination } from "./security/destination";

interface Env {
  VPN_GATEWAY_ENABLED?: string;
}
const textHeaders = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (body: object, status = 200): Response => Response.json(body, {status,headers:textHeaders});
const toBytes = (data: unknown): Uint8Array | null =>
  data instanceof ArrayBuffer ? new Uint8Array(data) :
  data instanceof Uint8Array ? data : null;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/" || pathname === "/health") return json({name:"Pn-worker",status:"healthy",version:"0.2.0"});
    if (pathname === "/ready") return json({ready:false,reason:"Trusted account authorization is not configured"},503);
    if (pathname !== "/vless") return json({error:"not_found"},404);
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return json({error:"websocket_required"},426);
    return json({error:"authentication_unavailable",message:"VLESS gateway is not activated until PN-CAM authorization integration is implemented"},503);
  }
} satisfies ExportedHandler<Env>;

// The TCP transport prototype is intentionally not exposed as a public gateway before authorization.
export async function authenticatedTcpSession(ws: WebSocket, firstFrame: Uint8Array): Promise<void> {
  const request = parseVlessRequest(firstFrame);
  if (request.command !== "tcp") { ws.close(1003,"Use Container UDP outbound"); return; }
  if (!isAllowedDestination(request.address,request.port)) { ws.close(1008,"Destination blocked"); return; }
  const socket = connect({hostname:request.address,port:request.port});
  const writer = socket.writable.getWriter();
  let closed = false;
  const finish = () => {if(closed)return;closed=true;try{ws.close(1000,"Closed")}catch{};try{writer.releaseLock()}catch{};try{socket.close()}catch{}};
  ws.addEventListener("close",finish);
  ws.addEventListener("error",finish);
  let queue = Promise.resolve();
  ws.addEventListener("message",event=>{
    const bytes = toBytes(event.data);
    if(!bytes){finish();return;}
    queue = queue.then(async()=>{if(!closed)await writer.write(bytes)}).catch(finish);
  });
  try {
    await socket.opened;
    if(request.payload.length) await writer.write(request.payload);
    ws.send(responseHeader());
    const reader = socket.readable.getReader();
    try {
      while(!closed){
        const {value,done}=await reader.read();
        if(done)break;
        if(value?.byteLength) ws.send(value);
      }
    } finally { reader.releaseLock(); }
  } catch (error) {
    if (!(error instanceof ProtocolError)) console.warn("TCP session closed");
  } finally { finish(); }
}
