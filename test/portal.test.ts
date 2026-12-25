import { describe, expect, it, vi } from "vite-plus/test";
import { PLANS,vlessLink } from "../src/portal/plans";
import { approvedPayment,checkPayment,purchaseForm,requestTime } from "../src/portal/payway";
import { hasRole } from "../src/portal/http";
import { exchangeTelegram,telegramAuthUrl,verifyTelegramIdToken } from "../src/portal/telegram";
import { b64url } from "../src/portal/crypto";
import { ContainerApi,accountPatch } from "../src/portal/container";
const id="0123456789abcdefabcd",uuid="00000000-0000-4000-8000-000000000001";
describe("portal roles and plans",()=>{
  it("only admin sessions can use admin role",()=>{expect(hasRole(null,"admin")).toBe(false);expect(hasRole({role:"user",subject:"1"},"admin")).toBe(false);expect(hasRole({role:"admin",subject:"administrator"},"admin")).toBe(true);expect(hasRole({role:"admin",subject:"administrator"},"user")).toBe(false)});
  it("uses the requested plans and VLESS address with correct Host and SNI",()=>{expect(PLANS.map(p=>[p.days,p.cents])).toEqual([[14,89],[30,149],[90,399]]);const url=new URL(vlessLink(uuid,"worker.kh-host.site"));expect(url.hostname).toBe("104.18.36.89");expect(url.port).toBe("443");expect(url.searchParams.get("host")).toBe("worker.kh-host.site");expect(url.searchParams.get("sni")).toBe("worker.kh-host.site");expect(url.searchParams.get("path")).toBe("/ws");});
  it("whitelists admin account settings",()=>{expect(accountPatch({enabled:false,deviceLimit:2,role:"admin",uuid:"fake"})).toEqual({enabled:false,deviceLimit:2});expect(()=>accountPatch({deviceLimit:0})).toThrow();});
});
describe("PayWay sandbox",()=>{
  const valid={status:{code:"00",tran_id:id},data:{payment_status_code:0,payment_status:"APPROVED",payment_currency:"USD",original_amount:0.89,total_amount:"0.89",payment_amount:0.89,refund_amount:0,discount_amount:0}};
  it("checks a sandbox payment in the Worker without following redirects",async()=>{
    const check:typeof fetch=async(input,init)=>{
      const req=new Request(input,init);
      expect(req.redirect).toBe("manual");
      expect(req.method).toBe("POST");
      expect(new URL(req.url).origin).toBe("https://checkout-sandbox.payway.com.kh");
      return Response.json(valid);
    };
    expect(await checkPayment("merchant","test-key",id,89,check)).toBe(true);
    await expect(checkPayment("merchant","test-key",id,89,async()=>Response.redirect("https://example.org/",307)))
      .rejects.toThrow("PayWay verification unavailable");
  });
  it("verifies approval, exact price, currency and transaction ID",()=>{expect(approvedPayment(valid,id,89)).toBe(true);for(const patch of [{payment_currency:"KHR"},{payment_amount:0.01},{refund_amount:0.01},{payment_status:"PENDING"},{payment_status_code:1}])expect(approvedPayment({...valid,data:{...valid.data,...patch}},id,89)).toBe(false);expect(approvedPayment(valid,"another",89)).toBe(false);expect(approvedPayment(valid,id,149)).toBe(false);});
  it("creates a signed checkout using only server plan prices",async()=>{const p=await purchaseForm("merchant","test-key",id,PLANS[0],"https://worker.kh-host.site","a".repeat(48),new Date("2026-12-24T02:00:00Z"));expect(p.action).toContain("checkout-sandbox.payway.com.kh");expect(p.fields.amount).toBe("0.89");expect(p.fields.currency).toBe("USD");expect(p.fields.hash.length).toBe(88);expect(p.fields.req_time).toBe("20261224020000");expect(requestTime(new Date("2026-01-02T03:04:05Z"))).toBe("20260102030405");});
});
describe("Telegram OIDC",()=>{
  it("distinguishes unsuccessful HTTP 200 responses without logging private data",async()=>{
    const log=vi.spyOn(console,"error").mockImplementation(()=>{});
    try{
      for(const [body,label] of [
        ['{"error":"invalid_client","error_description":"private"}',"token_invalid_client"],
        ['{"error":"invalid_grant"}',"token_invalid_grant"],
        ['{"access_token":"private"}',"token_access_only"],
        ['{"error":"private"}',"token_rejected"],
        ['{}',"token_missing_id"],["","token_empty"],["<html>private","token_html"],["private","token_invalid_json"]
      ]){
        await expect(exchangeTelegram("code","verifier","123","private","https://example.org/callback",
          async()=>new Response(body))).rejects.toThrow();
        expect(log.mock.calls).toEqual([["[Telegram Login]",label,200]]);
        log.mockClear();
      }
    }finally{log.mockRestore();}
  });
  it("rejects redirects from both Telegram endpoints",async()=>{
    for(const redirectAt of [1,2]){
      let calls=0;
      const mock:typeof fetch=async()=>++calls===redirectAt
        ?Response.redirect("https://example.org/untrusted",307):Response.json({id_token:"unused"});
      await expect(exchangeTelegram("code","verifier","123","private","https://example.org/callback",mock))
        .rejects.toThrow(redirectAt===1?"Telegram token exchange failed":"Telegram keys unavailable");
      expect(calls).toBe(redirectAt);
    }
  });
  it("constructs a PKCE authorization URL",()=>{const u=new URL(telegramAuthUrl("123","https://worker.kh-host.site/callback","state","challenge"));expect(u.search).toContain("scope=openid%20profile");expect(u.origin).toBe("https://oauth.telegram.org");expect(u.searchParams.get("code_challenge_method")).toBe("S256");expect(u.searchParams.get("state")).toBe("state");});
  it("verifies RSA signature, issuer, audience, expiry and rejects tampering",async()=>{
    const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]) as CryptoKeyPair;
    const key={...(await crypto.subtle.exportKey("jwk",pair.publicKey) as JsonWebKey),kid:"test",alg:"RS256"};
    const t=Math.floor(Date.now()/1000),enc=new TextEncoder();
    const header=b64url(enc.encode(JSON.stringify({alg:"RS256",kid:"test"})));
    const payload=b64url(enc.encode(JSON.stringify({iss:"https://oauth.telegram.org",aud:"123",sub:"42",name:"Member",iat:t,exp:t+120})));
    const text=header+"."+payload,signature=b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,enc.encode(text))));
    const token=text+"."+signature;
    const calls:Request[]=[];
    const mock:typeof fetch=async(input,init)=>{
      const req=new Request(input,init);
      calls.push(req);
      return Response.json(calls.length===1?{id_token:token}:{keys:[key]});
    };
    expect(await exchangeTelegram("code","verifier","123","private","https://example.org/callback",mock)).toEqual({sub:"42",name:"Member"});
    expect(calls[0].headers.get("Accept")).toBe("application/json");
    expect(new URLSearchParams(await calls[0].text()).get("code_verifier")).toBe("verifier");
    expect(calls.map(r=>[r.method,r.redirect,r.headers.has("Authorization")])).toEqual([
      ["POST","manual",true],["GET","manual",false]
    ]);
    expect(await verifyTelegramIdToken(token,"123",[key],t)).toEqual({sub:"42",name:"Member"});
    await expect(verifyTelegramIdToken(token,"456",[key],t)).rejects.toThrow();
    await expect(verifyTelegramIdToken(token,"123",[key],t+121)).rejects.toThrow();
    await expect(verifyTelegramIdToken(header+"."+b64url(enc.encode("{}"))+"."+signature,"123",[key],t)).rejects.toThrow();
  });
});
it("calls only fixed Container API routes and logs out without revealing credentials",async()=>{
  const paths:string[]=[];
  const request=(async (url:RequestInfo|URL,init?:RequestInit)=>{const p=new URL(String(url)).pathname;paths.push(p);if(p==="/api/login"){expect(JSON.parse(String(init?.body))).toEqual({password:"secret"});return Response.json({token:"a".repeat(64)});}expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer "+"a".repeat(64));return Response.json(p==="/api/accounts"?{accounts:[{uuid,name:"Member",enabled:true,deviceLimit:1}]}:{ok:true});}) as typeof fetch;
  const api=new ContainerApi({origin:"https://container.example.com",password:"secret"},request);
  expect((await api.accounts())[0].uuid).toBe(uuid);expect(paths).toEqual(["/api/login","/api/accounts","/api/logout"]);
  await expect(api.remove("../bad")).rejects.toThrow();
});

it("enforces admin route authorization server-side before accessing the Container",async()=>{
  const {handlePortal}=await import("../src/portal/http");
  const fakeDb={prepare(sql:string){expect(sql).toContain("portal_sessions");return {bind(){return {async first(){return {role:"user",subject:"42"}}}}}}} as unknown as D1Database;
  const request=new Request("https://worker.kh-host.site/api/portal/admin/accounts",{method:"DELETE",headers:{Origin:"https://worker.kh-host.site",Cookie:"__Host-pn_admin="+"a".repeat(64)}});
  const r=await handlePortal(request,{PORTAL_DB:fakeDb,PORTAL_ORIGIN:"https://worker.kh-host.site"});
  expect(r.status).toBe(403);
});
it("blocks cross-origin administrator mutations",async()=>{
  const {handlePortal}=await import("../src/portal/http");
  const r=await handlePortal(new Request("https://worker.kh-host.site/api/portal/admin/accounts",{method:"POST",headers:{Origin:"https://evil.invalid","Content-Type":"application/json"},body:"{}"}),{PORTAL_DB:{} as D1Database,PORTAL_ORIGIN:"https://worker.kh-host.site"});
  expect(r.status).toBe(403);
});

it("separates sandbox and live PayWay checkout destinations",async()=>{
  const p=await purchaseForm("merchant","secret",id,PLANS[0],"https://worker.kh-host.site","a".repeat(48),new Date("2026-12-24T02:00:00Z"),"live");
  expect(p.action).toBe("https://checkout.payway.com.kh/api/payment-gateway/v1/payments/purchase");
  expect(p.fields.amount).toBe("0.89");
});
it("does not open live checkout or claim a trial before gateway readiness",async()=>{
  const {handlePortal}=await import("../src/portal/http");
  const fakeDb={prepare(sql:string){expect(sql).toContain("portal_sessions");return {bind(){return {async first(){return {role:"user",subject:"42"}}}}}}} as unknown as D1Database;
  const env={PORTAL_DB:fakeDb,PORTAL_ORIGIN:"https://worker.kh-host.site",PAYWAY_MODE:"live",PAYWAY_MERCHANT_ID:"merchant",PAYWAY_API_KEY:"secret",PROVISION_ORIGIN:"https://authority.example",PROVISION_TOKEN:"a".repeat(32)};
  const plans=await handlePortal(new Request("https://worker.kh-host.site/api/portal/plans"),env);
  expect((await plans.json() as {paymentsEnabled:boolean}).paymentsEnabled).toBe(false);
  const r=await handlePortal(new Request("https://worker.kh-host.site/api/portal/trial",{method:"POST",headers:{Origin:"https://worker.kh-host.site",Cookie:"__Host-pn_session="+"a".repeat(64)}}),env);
  expect(r.status).toBe(503);
});


it("serves independent dashboards and isolates their session cookies",async()=>{
  const {handlePortal}=await import("../src/portal/http");
  const origin="https://worker.kh-host.site";
  const env={PORTAL_ORIGIN:origin,PORTAL_DB:{} as D1Database};
  const admin=await (await handlePortal(new Request(origin+"/admin"),env)).text();
  const member=await (await handlePortal(new Request(origin+"/portal"),env)).text();
  expect(admin).toContain("adminForm");
  for(const id of ["accountsView","membersView","settingsView","createView"]){
    expect(admin).toContain('aria-controls="'+id+'"');
    expect(admin).toContain('id="'+id+'"');
  }
  expect(admin).not.toContain("login/telegram");
  expect(member).toContain('href="/api/portal/login/telegram"');
  expect(member).toContain("Sign in to PN-CAM");
  expect(member).toContain('id="offer"');
  expect(member).toContain('href="/#plan"');
  expect(member).toContain("Pause animation");
  expect(admin).not.toContain("Continue with Telegram");
  expect(member).not.toContain("/admin");
  expect(member).toContain("config-qr");
  expect(member).toContain("ភាសាខ្មែរ");
  const qr=await handlePortal(new Request(origin+"/api/portal/config-qr",{headers:{Cookie:"__Host-pn_admin="+"a".repeat(64)}}),env);
  expect(qr.status).toBe(401);
  for(const [prefix,other] of [["/admin","__Host-pn_session"],["","__Host-pn_admin"]]){
    const response=await handlePortal(new Request(origin+"/api/portal"+prefix+"/me",{headers:{Cookie:other+"="+"a".repeat(64)}}),env);
    expect(response.status).toBe(401);
    const logout=await handlePortal(new Request(origin+"/api/portal"+prefix+"/logout",{method:"POST",headers:{Origin:origin,Cookie:other+"="+"a".repeat(64)}}),env);
    expect(logout.headers.get("Set-Cookie")).toContain(prefix?"__Host-pn_admin=":"__Host-pn_session=");
    expect(logout.headers.get("Set-Cookie")).not.toContain(other+"=");
  }
});

it("uses the saved address and selected SNI for VLESS links",()=>{
  const link=new URL(vlessLink("b5b2a785-5290-4182-8ac8-2511ad9b2248","edge.example.net","192.0.2.9"));
  expect(link.hostname).toBe("192.0.2.9");
  expect(link.searchParams.get("host")).toBe("edge.example.net");
  expect(link.searchParams.get("sni")).toBe("edge.example.net");
});

it("only generates a private QR for a currently usable customer link",async()=>{
  const {handlePortal}=await import("../src/portal/http");
  const origin="https://worker.kh-host.site";
  const managed={uuid,plan_id:"trial",expires_at:Math.floor(Date.now()/1000)+3600};
  const db={prepare(sql:string){
    return {
      bind(){return this},
      async first(){
        if(sql.includes("portal_sessions"))return {role:"user",subject:"1"};
        if(sql.includes("portal_members"))return {display_name:"Customer"};
        if(sql.includes("portal_managed"))return managed;
        return null;
      },
      async all(){return {results:[]}}
    };
  }} as unknown as D1Database;
  const get=()=>handlePortal(new Request(origin+"/api/portal/config-qr",{
    headers:{Cookie:"__Host-pn_session="+"a".repeat(64)}
  }),{PORTAL_ORIGIN:origin,PORTAL_DB:db,GATEWAY_MODE:"managed"});
  const qr=await get();
  expect(qr.status).toBe(200);
  expect(qr.headers.get("Cache-Control")).toBe("no-store");
  expect((await qr.json<{image:string}>()).image).toMatch(/^data:image\/gif;base64,/);
  managed.expires_at=1;
  expect((await get()).status).toBe(409);
});

it("labels VLESS imports without changing the connection",()=>{
  const id="b5b2a785-5290-4182-8ac8-2511ad9b2248";
  for(const plan of [...PLANS,{id:"trial",label:"Free trial"},{id:null,label:"Manual"}]){
    const link=new URL(vlessLink(id,"worker.kh-host.site",undefined,plan.id));
    expect(decodeURIComponent(link.hash.slice(1))).toBe("PN-CAM · "+plan.label);
    expect(link.searchParams.get("path")).toBe("/ws");
  }
});
