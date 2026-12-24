import { parseVlessRequest, ProtocolError, type VlessRequest } from "./protocol";
import { isAllowedDestination } from "../security/destination";
import { type Lease, type WorkerAdmissionClient } from "../security/admission";

export interface TrustedIngress {
  // Set by the eventual Worker handler from trusted edge metadata, not X-Real-IP.
  clientIp: string;
  // An already-normalized fingerprint, matching the Go gateway's SHA-256 convention.
  deviceFingerprint?: string;
}

export interface AuthorizedRequest {
  request: VlessRequest;
  lease: Lease;
}

/**
 * Integrated protocol/admission gate. Not yet wired to the public route.
 * DNS validation, reservation enforcement, and session cleanup must precede activation.
 */
export async function admitVlessTcp(
  packet: Uint8Array,
  ingress: TrustedIngress,
  authorizer: Pick<WorkerAdmissionClient, "admit">,
): Promise<AuthorizedRequest> {
  const request = parseVlessRequest(packet);
  if (packet[17] !== 0) throw new ProtocolError("VLESS options are unsupported");
  if (request.command !== "tcp") throw new ProtocolError("Use Container outbound for UDP; disable mux on Worker");
  if (!isAllowedDestination(request.address, request.port)) throw new ProtocolError("Destination blocked");
  const lease = await authorizer.admit({
    uuid: request.uuid,
    sessionId: crypto.randomUUID(),
    clientIp: ingress.clientIp,
    deviceFingerprint: ingress.deviceFingerprint,
  });
  return { request, lease };
}
