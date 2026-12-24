/**
 * Worker-side client for the proposed PN-CAM admission service.
 * The existing customer API is deliberately NOT used: its HMAC key also
 * authorizes account mutations and its GET response is not a session admission.
 */
export interface AdmissionConfig {
  origin: string;
  secret: string;
}

export interface AdmissionRequest {
  uuid: string;
  sessionId: string;
  clientIp: string;
  deviceFingerprint?: string;
}

export interface Lease {
  id: string;
  sessionId: string;
  generation: number; // Monotonic reservation generation, starting at 1
  expiresAt: number; // Unix seconds
  byteBudget: number; // Maximum total payload bytes reserved by the backend
}

export interface LeaseUsage {
  uploadedBytes: number;
  downloadedBytes: number;
}

export class AdmissionError extends Error {
  constructor(public readonly reason: "denied" | "unavailable" | "invalid") {
    super(reason);
    this.name = "AdmissionError";
  }
}

const LEASE_PATH = "/internal/v1/worker/leases";
const MAX_LEASE_SECONDS = 60;
const MAX_RESPONSE_BYTES = 8192;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[A-Za-z0-9_-]{16,128}$/;
const encoder = new TextEncoder();

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");

const safeCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function validAdmissionConfig(config: AdmissionConfig): boolean {
  try {
    const url = new URL(config.origin);
    return url.protocol === "https:" && !url.username && !url.password &&
      url.pathname === "/" && !url.search && !url.hash &&
      config.secret.trim().length >= 32;
  } catch {
    return false;
  }
}

export async function signAdmission(
  secret: string,
  path: string,
  body: string,
  timestamp: number,
  nonce: string,
): Promise<Headers> {
  const bodyHash = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(body))));
  const canonical = ["pn-worker-v1", "POST", path, String(timestamp), nonce, bodyHash].join("\n");
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(canonical)));
  const signature = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return new Headers({
    "Content-Type": "application/json",
    "X-PNCAM-Worker-Timestamp": String(timestamp),
    "X-PNCAM-Worker-Nonce": nonce,
    "X-PNCAM-Worker-Content-SHA256": bodyHash,
    "X-PNCAM-Worker-Signature": signature,
  });
}

function validLease(value: unknown, sessionId: string, now: number, leaseId?: string, generation = 1): value is Lease {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && ID.test(item.id) &&
    (leaseId === undefined || item.id === leaseId) && item.sessionId === sessionId && item.generation === generation &&
    safeCount(item.expiresAt) && item.expiresAt > now && item.expiresAt <= now + MAX_LEASE_SECONDS &&
    safeCount(item.byteBudget) && item.byteBudget > 0;
}

async function readBoundedJSON(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new AdmissionError("unavailable");
  try {
    let size = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new AdmissionError("unavailable");
      }
      chunks.push(value);
    }
    const buffer = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
  } finally { reader.releaseLock(); }
}

export class WorkerAdmissionClient {
  private readonly origin: string;
  private readonly secret: string;
  constructor(
    config: AdmissionConfig,
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = () => Math.floor(Date.now() / 1000),
  ) {
    if (!validAdmissionConfig(config)) throw new AdmissionError("invalid");
    this.origin = new URL(config.origin).origin;
    this.secret = config.secret;
  }

  private async post(path: string, payload: object): Promise<Response> {
    try {
      const body = JSON.stringify(payload);
      const nonce = hex(crypto.getRandomValues(new Uint8Array(24)));
      const headers = await signAdmission(this.secret, path, body, this.now(), nonce);
      const response = await this.request(this.origin + path, {
        method: "POST", headers, body, redirect: "error",
        cache: "no-store", signal: AbortSignal.timeout(5000),
      });
      // 401 means a broken service credential, not a rejected VPN user.
      if ([403, 404, 409, 429].includes(response.status)) {
        await response.body?.cancel();
        throw new AdmissionError("denied");
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new AdmissionError("unavailable");
      }
      return response;
    } catch (error) {
      if (error instanceof AdmissionError) throw error;
      throw new AdmissionError("unavailable");
    }
  }

  private async parseLease(response: Response, sessionId: string, id?: string, generation = 1): Promise<Lease> {
    try {
      const value = await readBoundedJSON(response);
      if (!validLease(value, sessionId, this.now(), id, generation)) throw new AdmissionError("unavailable");
      return value;
    } catch {
      throw new AdmissionError("unavailable");
    }
  }

  async admit(input: AdmissionRequest): Promise<Lease> {
    if (!UUID.test(input.uuid) || !ID.test(input.sessionId) ||
      !input.clientIp || input.clientIp.length > 64 ||
      !/^[0-9a-f:.]+$/i.test(input.clientIp) ||
      (input.deviceFingerprint !== undefined && input.deviceFingerprint.length > 256)) {
      throw new AdmissionError("invalid");
    }
    return this.parseLease(await this.post(LEASE_PATH, input), input.sessionId);
  }

  async renew(lease: Lease, usage: LeaseUsage): Promise<Lease> {
    this.validateUsage(lease, usage);
    if (lease.expiresAt <= this.now()) throw new AdmissionError("denied");
    return this.parseLease(
      await this.post(LEASE_PATH + "/" + lease.id + "/renew", { sessionId: lease.sessionId, generation: lease.generation, ...usage }),
      lease.sessionId, lease.id, lease.generation + 1,
    );
  }

  async release(lease: Lease, usage: LeaseUsage): Promise<void> {
    this.validateUsage(lease, usage);
    const response = await this.post(
      LEASE_PATH + "/" + lease.id + "/release", { sessionId: lease.sessionId, generation: lease.generation, ...usage },
    );
    await response.body?.cancel();
  }

  private validateUsage(lease: Lease, usage: LeaseUsage): void {
    if (!ID.test(lease.id) || !ID.test(lease.sessionId) || !safeCount(lease.byteBudget) ||
      !safeCount(lease.generation) || lease.generation < 1 || lease.generation >= Number.MAX_SAFE_INTEGER ||
      !safeCount(usage.uploadedBytes) || !safeCount(usage.downloadedBytes) ||
      usage.uploadedBytes + usage.downloadedBytes > lease.byteBudget) {
      throw new AdmissionError("invalid");
    }
  }
}
