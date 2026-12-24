import { parseVlessRequest, ProtocolError, type VlessRequest } from "./protocol";
import { isAllowedDestination } from "../security/destination";

export type HybridRoute = "worker" | "container";
export interface RouteDecision { route:HybridRoute; request:VlessRequest }

/** Parse the VLESS command once; never classify by application, DNS name or port. */
export function classifyVless(packet:Uint8Array):RouteDecision {
  const request=parseVlessRequest(packet);
  if(packet[17]!==0)throw new ProtocolError("VLESS extensions not supported");
  if(request.command==="mux")throw new ProtocolError("Disable mux for hybrid transport");
  // UDP goes to the existing Container, which must enforce its own destination policy.
  if(request.command==="udp")return {route:"container",request};
  if(!isAllowedDestination(request.address,request.port))throw new ProtocolError("Destination blocked");
  return {route:"worker",request};
}
export interface HybridHandlers {
  // Must validate a shared admission lease before opening a TCP socket.
  worker(request:VlessRequest,packet:Uint8Array):Promise<void>;
  // Must forward the original VLESS request and obtain Container admission.
  container(request:VlessRequest,packet:Uint8Array):Promise<void>;
}
export async function dispatchHybrid(packet:Uint8Array,handlers:HybridHandlers):Promise<HybridRoute>{
  const decision=classifyVless(packet);
  // Do not retry partially transmitted TCP data through another backend.
  await handlers[decision.route](decision.request,packet);
  return decision.route;
}


// Intentional release gate: do not issue client profiles before live shared-policy tests.
export function hybridGatewayReady():boolean{return false;}
