import {expect,it,vi,afterEach} from "vite-plus/test";
import {baseProfiles,classifyHost,gameCatalog,readProfiles} from "../src/fleet/profiles";
import {directAnswers,dnsChannel} from "../src/network/worker-dns";
import {relayTcp,type ByteChannel} from "../src/network/relay";

it("matches all 20 opt-in presets at label boundaries and keeps payment names separate",()=>{
  const auto=readProfiles({games:"auto"});
  expect(gameCatalog).toHaveLength(20);
  for(const [,host] of gameCatalog){
    expect(classifyHost(baseProfiles,host)).toBeUndefined();
    expect(classifyHost(auto,"Play."+host.toUpperCase()+".")).toBe("game");
    expect(classifyHost(auto,host+".example.org")).toBeUndefined();
  }
  for(const host of ["khpay.site","www.khpay.site","link.payway.com.kh"])
    expect(classifyHost(auto,host)).toBe("payment");
  for(const host of ["evilkhpay.site","khpay.site.spoof.org","evilroblox.com"])
    expect(classifyHost(auto,host)).toBeUndefined();
  expect(classifyHost({...auto,paymentContainer:false},"khpay.site")).toBeUndefined();
});
it("enforces exact IP matching and rejects invalid or unsafe manual rules",()=>{
  const manual=readProfiles({games:"manual",gameRules:["Match.Game.Net.","match.game.net","8.8.8.8","2606:4700:4700::1111"]});
  expect(manual.gameRules).toHaveLength(3);
  for(const host of ["us.match.game.net","8.8.8.8","2606:4700:4700:0:0:0:0:1111"])expect(classifyHost(manual,host)).toBe("game");
  for(const host of ["roblox.com","8.8.8.9","evil.8.8.8.8","other.game.net"])expect(classifyHost(manual,host)).toBeUndefined();
  for(const bad of ["10.0.0.1","::1","localhost","*.net","com","co.uk","com.kh","host.local","https://game.net","a.khpay.site","10.5","game.net:443",null])
    expect(()=>readProfiles({gameRules:[bad]})).toThrow();
  expect(()=>readProfiles({gameRules:Array(33).fill("game.net")})).toThrow();
});
it("learns a short-lived public address from a validated resolver response without changing its bytes",async()=>{
  const q=Uint8Array.of(0x12,0x34,1,0,0,1,0,0,0,0,0,0,5,107,104,112,97,121,4,115,105,116,101,0,0,1,0,1);
  const a=Uint8Array.of(...q,192,12,0,1,0,1,0,0,0,60,0,4,8,8,8,8);
  a[2]=129;a[7]=1;
  const observed=vi.fn();
  const chan=dnsChannel("https://dns.google/dns-query",()=>{throw Error("Unexpected fallback")},new AbortController().signal,
    async()=>new Response(a,{headers:{"Content-Type":"application/dns-message"}}),observed);
  await chan.read();
  const write=chan.write(Uint8Array.of(0,q.length,...q));
  expect(await chan.read()).toEqual(Uint8Array.of(0,a.length,...a));
  await write;await chan.close();
  expect(observed).toHaveBeenCalledWith("khpay.site","8.8.8.8",30);
  expect(directAnswers(a.slice(0,-1),q.length)).toEqual([]);
  a[a.length-4]=127;
  expect(directAnswers(a,q.length)).toEqual([]);
});
afterEach(()=>vi.useRealTimers());
it.each(["game","regular","blocked"])("enforces authorized quiet-game lease renewal and final release (%s)",async mode=>{
  vi.useFakeTimers();
  const clock=()=>Math.floor(Date.now()/1000);
  const pending=Promise.withResolvers<null>();
  const client:ByteChannel={read:()=>pending.promise,close(){pending.resolve(null)},async write(){}};
  const first={id:"a",sessionId:"s",generation:1,expiresAt:clock()+30,byteBudget:1000};
  const renew=vi.fn(async(l:typeof first)=>{
    if(mode==="blocked")throw Error("blocked");
    return {...l,id:"b"+l.generation,generation:l.generation+1,expiresAt:clock()+30}
  });
  const release=vi.fn(async()=>{});
  const task=relayTcp(client,client,first,{renew,release},{gameIdle:mode!=="regular"});
  await vi.advanceTimersByTimeAsync(31000);
  expect(renew).toHaveBeenCalledTimes(mode==="regular"?0:1);
  expect(release).toHaveBeenCalledTimes(mode==="game"?0:1);
  await vi.advanceTimersByTimeAsync(130000);
  await task;
  expect(release).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledWith(expect.objectContaining({generation:mode==="game"?5:1}),{uploadedBytes:0,downloadedBytes:0});
});

function idleSession(options:import("../src/network/relay").RelayOptions,seconds=30){
  vi.useFakeTimers();
  const clock=()=>Math.floor(Date.now()/1000);
  function peer(){
    let pending=Promise.withResolvers<Uint8Array|null>();
    return {read:()=>pending.promise,write:vi.fn(),close:vi.fn(()=>pending.resolve(null)),
      send(n:number){pending.resolve(new Uint8Array(n));pending=Promise.withResolvers<Uint8Array|null>()}};
  }
  const client=peer(),upstream=peer();
  const initial={id:"first",sessionId:"s",generation:1,expiresAt:clock()+seconds,byteBudget:1000};
  const renew=vi.fn(async(l:typeof initial)=>({...l,id:"next"+l.generation,generation:l.generation+1,expiresAt:clock()+30}));
  const release=vi.fn(async()=>{});
  const task=relayTcp(client,upstream,initial,{renew,release},options);
  return {task,renew,release,client,upstream,options};
}
it("drops an unused private relay after its acknowledgement without refreshing a game lease",async()=>{
  const s=idleSession({awaitPayload:true,gameIdle:true});
  s.upstream.send(2);
  await vi.advanceTimersByTimeAsync(11999);
  expect(s.release).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);await s.task;
  expect(s.options.ended).toBe("idle_timeout");
  expect(s.upstream.close).toHaveBeenCalledTimes(1);
  expect(s.client.close).toHaveBeenCalledTimes(1);
  expect(s.renew).not.toHaveBeenCalled();
  expect(s.release).toHaveBeenCalledExactlyOnceWith(expect.anything(),{uploadedBytes:0,downloadedBytes:2});
});
it.each(["upload","download"])("keeps active one-way %s alive and releases on client network loss",async side=>{
  const ctrl=new AbortController();
  const s=idleSession({awaitPayload:true,signal:ctrl.signal,gameIdle:true});
  await vi.advanceTimersByTimeAsync(11000);
  if(side==="upload")s.client.send(1);else s.upstream.send(3);
  await vi.advanceTimersByTimeAsync(15000);
  expect(s.renew).toHaveBeenCalledTimes(1);
  expect(s.release).not.toHaveBeenCalled();
  ctrl.abort();await s.task;
  expect(s.release).toHaveBeenCalledTimes(1);
  expect(s.upstream.close).toHaveBeenCalledTimes(1);
  expect(s.options.ended).toBe("client_closed");
});
it("reaps quiet DNS only after the most recent response, with accurate settlement",async()=>{
  const s=idleSession({dnsIdle:true});
  s.client.send(18);
  await vi.advanceTimersByTimeAsync(7000);
  s.upstream.send(48);
  await vi.advanceTimersByTimeAsync(9999);
  expect(s.release).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);await s.task;
  expect(s.release).toHaveBeenCalledExactlyOnceWith(expect.anything(),{uploadedBytes:18,downloadedBytes:48});
});
it("never extends a shorter hard deadline during idle cleanup",async()=>{
  const s=idleSession({awaitPayload:true,deadlineMs:15000});
  s.client.send(10);
  await vi.advanceTimersByTimeAsync(15000);await s.task;
  expect(s.options.ended).toBe("lease_deadline");
  expect(s.release).toHaveBeenCalledTimes(1);
});
