import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
it("health returns 200", async () => {const r=await exports.default.fetch("https://example.com/health");expect(r.status).toBe(200);expect((await r.json() as {status:string}).status).toBe("healthy")});
it("readiness fails closed", async()=>{const r=await exports.default.fetch("https://example.com/ready");expect(r.status).toBe(503)});
it("VLESS upgrade refuses unauthenticated sessions",async()=>{const r=await exports.default.fetch(new Request("https://example.com/vless",{headers:{Upgrade:"websocket"}}));expect(r.status).toBe(503)});
it("unknown route is 404",async()=>{const r=await exports.default.fetch("https://example.com/unknown");expect(r.status).toBe(404)});
