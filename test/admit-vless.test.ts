import { expect, it } from "vite-plus/test";
import { admitVlessTcp } from "../src/vless/admit";
import type { AdmissionRequest, Lease } from "../src/security/admission";

const ingress = {clientIp:"203.0.113.10"};
const uuid = Uint8Array.from({length:16}, (_,i) => i);
const packet = (command:number, host:string) => {
  const addr = new TextEncoder().encode(host);
  return new Uint8Array([0,...uuid,0,command,1,187,2,addr.length,...addr,71,69,84]);
};

it("authorizes decoded existing VLESS UUID through the lease service before relay", async () => {
  const received: AdmissionRequest[] = [];
  const result = await admitVlessTcp(packet(1,"example.com"), ingress, {
    async admit(request) {
      received.push(request);
      return {id:"test-lease-0123456789", sessionId:request.sessionId, generation:1, expiresAt:Math.floor(Date.now()/1000)+30, byteBudget:1024};
    },
  });
  expect(received).toHaveLength(1);
  expect(received[0].uuid).toBe("00010203-0405-0607-0809-0a0b0c0d0e0f");
  expect(received[0].clientIp).toBe(ingress.clientIp);
  expect(result.lease.sessionId).toBe(received[0].sessionId);
  expect(result.request.address).toBe("example.com");
});

it("rejects UDP, mux and blocked targets without contacting the lease service", async () => {
  let calls = 0;
  const auth = {async admit(): Promise<Lease> {calls++; throw new Error("unexpected backend call");}};
  for (const frame of [packet(2,"example.com"),packet(3,"example.com"),packet(1,"127.0.0.1")]) {
    await expect(admitVlessTcp(frame,ingress,auth)).rejects.toThrow();
  }
  expect(calls).toBe(0);
});

it("does not return an authorized request when the backend denies the UUID", async () => {
  await expect(admitVlessTcp(packet(1,"example.com"),ingress,{
    async admit():Promise<Lease> {throw new Error("denied");}
  })).rejects.toThrow("denied");
});
