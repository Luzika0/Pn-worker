import { PLANS } from "../src/portal/plans";
import { TRIAL } from "../src/portal/subscriptions";
import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
it("health returns 200", async () => {const r=await exports.default.fetch("https://example.com/health");expect(r.status).toBe(200);expect(await r.json()).toMatchObject({status:"healthy",version:"0.4.2"})});
it("readiness fails closed", async()=>{const r=await exports.default.fetch("https://example.com/ready");expect(r.status).toBe(503)});
it("VLESS upgrade refuses unauthenticated sessions",async()=>{const r=await exports.default.fetch(new Request("https://example.com/vless",{headers:{Upgrade:"websocket"}}));expect(r.status).toBe(503)});
it("unknown route is 404",async()=>{const r=await exports.default.fetch("https://example.com/unknown");expect(r.status).toBe(404)});

it("serves a bilingual public landing page with the same offers as checkout",async()=>{
  const response=await exports.default.fetch("https://example.com/");
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toMatch(/^text\/html/);
  const html=await response.text();
  expect(html).toContain("Built on Cloudflare");
  expect(html).toContain("Pause animation");
  expect(html).toContain("prefers-reduced-motion");
  expect(html).toContain("គម្រោង");
  expect(html).toContain('id="plan"');
  expect(html).toContain('href="#plan"');
  expect(html).not.toContain('href="#plans"');
  for(const section of ["home","setup","faq"]){
    expect(html).toContain('id="'+section+'"');
    expect(html).toContain('href="#'+section+'"');
  }
  expect(html.match(/class="horizon"/g)).toHaveLength(1);
  expect(html.match(/<canvas>/g)).toHaveLength(1);
  expect(html).toMatch(/<div class="plan-intro">\s*<div class="horizon">/);
  expect(html).not.toContain("--lift");
  expect(html.match(/class="shield"/g)).toHaveLength(1);
  expect(html).toContain("--azure:#F0FFFF");
  expect(html).toContain("--orange:#FF9000");
  expect(html).not.toContain('class="planet"');
  expect(html).not.toContain("data:image/webp");
  expect(html.match(/<h3 id="title-[^"]+"><svg/g)).toHaveLength(4);
  expect(html).toContain("font-family:Manrope");
  expect(html).toContain("Noto Sans Khmer");
  expect(html.match(/data:font\/woff2;base64,/g)).toHaveLength(2);
  expect(response.headers.get("Content-Security-Policy")).toContain("font-src data:");
  expect(html).toContain(`${TRIAL.bytes/1e9} GB free for ${TRIAL.days} days`);
  for(const plan of PLANS){
    expect(html).toContain(plan.label);
    expect(html).toContain("$"+(plan.cents/100).toFixed(2));
    expect(html).toContain("/portal?plan="+plan.id);
  }
  expect(html).not.toContain("/admin");
  expect(html).not.toContain("/api/portal/me");
  expect(response.headers.has("Set-Cookie")).toBe(false);
  const nonce=html.match(/<script nonce="([0-9a-f]+)"/)?.[1];
  expect(nonce).toBeTruthy();
  expect(response.headers.get("Content-Security-Policy")).toContain("script-src 'nonce-"+nonce+"'");
});

it("keeps the root health response for explicit JSON clients and supports HEAD",async()=>{
  const response=await exports.default.fetch("https://example.com/",{headers:{accept:"application/json"}});
  expect(response.headers.get("Vary")).toBe("Accept");
  expect(await response.json()).toMatchObject({status:"healthy"});
  const head=await exports.default.fetch("https://example.com/",{method:"HEAD"});
  expect(head.headers.get("Content-Type")).toMatch(/^text\/html/);
  expect(await head.text()).toBe("");
});

it("bundles the same network artwork and fonts for Telegram and the customer overview",async()=>{
  const r=await exports.default.fetch("https://example.com/portal");
  expect(r.status).toBe(200);
  expect(r.headers.get("Content-Security-Policy")).toContain("font-src data:");
  const html=await r.text();
  expect(html.match(/class="shield"/g)).toHaveLength(2);
  expect(html.match(/data:font\/woff2;base64,/g)).toHaveLength(2);
  expect(html).toContain("data:image/svg+xml,%3Csvg");
  expect(html).toContain("Pause animation");
  expect(html).toContain("prefers-reduced-motion");
});

it("keeps Telegram support separate from login and sends no customer data in the link",async()=>{
  for(const [path,count] of [["/",2],["/portal",2],["/reseller",1],["/admin/resellers",0],["/admin",0]] as const){
    const r=await exports.default.fetch("https://example.com"+path);
    expect(r.status).toBe(200);
    const html=await r.text();
    const links=html.match(/<a class="tg-support"[^>]*>/g)??[];
    expect(links).toHaveLength(count);
    for(const link of links){
      expect(link).toContain('href="https://t.me/mengleangpanha"');
      expect(link).toContain('rel="noopener noreferrer"');
      expect(link).toContain('referrerpolicy="no-referrer"');
    }
  }
});

it("provides a same-origin, on-demand Happ guide and a private in-app handoff",async()=>{
  const r=await exports.default.fetch("https://example.com/portal");
  expect(r.headers.get("Content-Security-Policy")).toContain("media-src 'self'");
  expect(r.headers.get("Referrer-Policy")).toBe("no-referrer");
  const body=await r.text();
  expect(body).toContain("https://apps.apple.com/app/id6504287215");
  expect(body).toContain('id="watchHapp"');
  expect(body).toContain('id="happVideo" controls playsinline preload="none"');
  expect(body).not.toMatch(/<video[^>]*\ssrc=/);
  expect(body).toContain("/tutorial/pn-cam-happ-v1.mp4");
  expect(body).toContain('location.assign("happ://add/"+link)');
  expect(body).toContain('tip,controls,guide,details');
  expect(body).toContain('v2box://install-config?url=');
  expect(body).toContain('v2rayng://install-config?url=');
  for(const name of ["Happ","V2Box","V2Box Pro","Shadowrocket","v2rayN","v2rayNG","NetMod"]){
    expect(body).toContain('"name":"'+name+'"');
  }
  expect(body).not.toMatch(/href="(?:happ|v2box|v2rayng|vless):/);
});
