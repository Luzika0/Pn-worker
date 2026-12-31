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

it.each(["recent","early","one-way","blocked","cancel"])("limits ordinary idle renewals to recent two-way activity (%s)",async mode=>{
  vi.useFakeTimers();
  const clock=()=>Math.floor(Date.now()/1000);
  const pending=Promise.withResolvers<null>(),abort=new AbortController();
  function channel(size:number):ByteChannel{
    let sent=false;
    return {read(){
      if(sent)return pending.promise;
      sent=true;
      return new Promise<Uint8Array>(resolve=>setTimeout(()=>resolve(new Uint8Array(size)),mode==="early"?2000:13000));
    },close(){pending.resolve(null)},write(){}};
  }
  const first={id:"a",sessionId:"s",generation:1,expiresAt:clock()+30,byteBudget:1000};
  const renew=vi.fn(async(l:typeof first)=>{
    if(mode==="blocked")throw Error("blocked");
    return {...l,id:"b",generation:l.generation+1,expiresAt:clock()+30};
  });
  const release=vi.fn(async()=>{});
  const task=relayTcp(channel(10),channel(mode==="one-way"?2:12),first,{renew,release},{reuseIdle:true,signal:abort.signal});
  await vi.advanceTimersByTimeAsync(20000);
  if(mode==="cancel")abort.abort();
  await vi.advanceTimersByTimeAsync(11000);
  expect(renew).toHaveBeenCalledTimes(mode==="blocked"||mode==="recent"?1:0);
  expect(release).toHaveBeenCalledTimes(mode==="recent"?0:1);
  await vi.advanceTimersByTimeAsync(30000);
  await task;
  expect(release).toHaveBeenCalledTimes(1);
  if(mode==="recent"){
    expect(renew).toHaveBeenCalledWith(first,{uploadedBytes:10,downloadedBytes:12});
    expect(release).toHaveBeenCalledWith(expect.objectContaining({generation:2}),{uploadedBytes:0,downloadedBytes:0});
  }
});
