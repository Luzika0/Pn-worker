import { describe, expect, it } from "vite-plus/test";
import { AdmissionError, WorkerAdmissionClient, signAdmission } from "../src/security/admission";

const now = 1_800_000_000;
const secret = "test-only-key-32-characters-minimum";
const config = { origin: "https://auth.example.com", secret };
const input = {
  uuid: "00000000-0000-4000-8000-000000000001",
  sessionId: "test-session-0123456789",
  clientIp: "203.0.113.10",
};
const lease = { id: "test-lease-0123456789", sessionId: input.sessionId, generation: 1, expiresAt: now + 45, byteBudget: 65536 };
const mock = (fn: (url: string, init: RequestInit) => Promise<Response> | Response): typeof fetch =>
  (async (url: RequestInfo | URL, init?: RequestInit) => fn(String(url), init ?? {})) as typeof fetch;
const client = (fn: Parameters<typeof mock>[0]) => new WorkerAdmissionClient(config, mock(fn), () => now);

describe("worker admission contract", () => {
  it("matches an independently generated HMAC test vector", async () => {
    const headers = await signAdmission(secret, "/internal/v1/worker/leases", JSON.stringify(input), now, "0123456789abcdef".repeat(3));
    expect(headers.get("X-PNCAM-Worker-Signature")).toBe("bLOM5S-JNXshtIoJjXIPn-gXIGBrb2GT3_O-iDLGmTk");
  });
  it("uses signed POST, a unique nonce, exact JSON and HTTPS without redirects", async () => {
    const nonces: string[] = [];
    const svc = client(async (url, init) => {
      expect(url).toBe(config.origin + "/internal/v1/worker/leases");
      expect(init.method).toBe("POST");
      expect(init.redirect).toBe("error");
      expect(JSON.parse(String(init.body))).toEqual(input);
      const headers = new Headers(init.headers);
      const nonce = headers.get("X-PNCAM-Worker-Nonce")!;
      nonces.push(nonce);
      const expected = await signAdmission(secret, "/internal/v1/worker/leases", String(init.body), now, nonce);
      expect(headers.get("X-PNCAM-Worker-Signature")).toBe(expected.get("X-PNCAM-Worker-Signature"));
      expect(headers.get("X-PNCAM-Worker-Timestamp")).toBe(String(now));
      return Response.json(lease);
    });
    expect(await svc.admit(input)).toEqual(lease);
    await svc.admit(input);
    expect(nonces[0]).not.toBe(nonces[1]);
  });
  it("rejects invalid configuration and input before network access", async () => {
    expect(() => new WorkerAdmissionClient({ ...config, origin: "http://auth.example.com" })).toThrow(AdmissionError);
    expect(() => new WorkerAdmissionClient({ ...config, secret: "short" })).toThrow(AdmissionError);
    const svc = client(() => { throw new Error("must not fetch"); });
    await expect(svc.admit({ ...input, uuid: "invalid" })).rejects.toMatchObject({ reason: "invalid" });
  });
  it("fails closed on rejection, service failure and transport errors", async () => {
    for (const status of [403, 404, 409, 429]) {
      await expect(client(() => new Response(null, {status})).admit(input)).rejects.toMatchObject({reason:"denied"});
    }
    for (const status of [401, 500, 503]) {
      await expect(client(() => new Response(null, {status})).admit(input)).rejects.toMatchObject({reason:"unavailable"});
    }
    await expect(client(() => {throw new Error("network");}).admit(input)).rejects.toMatchObject({reason:"unavailable"});
  });
  it("rejects malformed, expired, oversized and mismatched leases", async () => {
    for (const invalid of [{...lease,expiresAt:now}, {...lease,expiresAt:now+61}, {...lease,sessionId:"other-session-123456"}, {...lease,byteBudget:0}, {...lease,byteBudget:-1}, {...lease,generation:2}, {}]) {
      await expect(client(() => Response.json(invalid)).admit(input)).rejects.toMatchObject({reason:"unavailable"});
    }
    await expect(client(() => new Response("x".repeat(8193))).admit(input)).rejects.toMatchObject({reason:"unavailable"});
  });
  it("renews and releases with bounded usage", async () => {
    const paths: string[] = [];
    const svc = client((url, init) => {
      paths.push(new URL(url).pathname);
      expect(JSON.parse(String(init.body))).toEqual({sessionId:lease.sessionId,generation:paths.length,uploadedBytes:12,downloadedBytes:34});
      return paths.length===1 ? Response.json({...lease,generation:2,expiresAt:now+50}) : new Response(null,{status:204});
    });
    const usage = {uploadedBytes:12,downloadedBytes:34};
    const renewed = await svc.renew(lease,usage);
    await svc.release(renewed,usage);
    expect(paths).toEqual(["/internal/v1/worker/leases/"+lease.id+"/renew","/internal/v1/worker/leases/"+lease.id+"/release"]);
    await expect(svc.renew(lease,{uploadedBytes:65537,downloadedBytes:0})).rejects.toMatchObject({reason:"invalid"});
  });
});
