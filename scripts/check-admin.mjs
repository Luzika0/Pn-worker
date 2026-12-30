// Local UI checks with synthetic data, no network or administrator secrets.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles } = await build({
  stdin: {
    contents:'export {landingPage} from "./src/portal/landing";export {adminPage} from "./src/portal/admin";export {customerPage} from "./src/portal/ui"',
    resolveDir:process.cwd()
  },
  bundle:true,write:false,format:"esm",platform:"node",loader:{".woff2":"dataurl",".svg":"text"}
});
const {landingPage,adminPage,customerPage}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH});
async function checkPortal(){
  const p=await browser.newPage({viewport:{width:1440,height:900},hasTouch:true});
  p.setDefaultTimeout(4500);
  const base="https://pn-cam.invalid";
  const errors=[],calls=[],directoryReads=[];
  // Drive the admin timer deterministically without real 30-second waits.
  await p.addInitScript(()=>{
    if(location.pathname!=="/admin")return;
    const original=window.setInterval;
    window.directoryTimers=[];
    window.setInterval=(fn,ms,...args)=>{
      if([5000,15000,30000].includes(ms))return window.directoryTimers.push({fn,ms});
      return original(fn,ms,...args);
    };
  });
  let mediaRequests=0,appNavigation="";
  const cdp=await p.context().newCDPSession(p);
  await cdp.send("Page.enable");
  cdp.on("Page.frameRequestedNavigation",e=>{if(/^(?:happ|v2box|v2rayng):/.test(e.url))appNavigation=e.url});
  p.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
  p.on("dialog",d=>d.accept());
  const plans=[{id:"14d",label:"14 days",days:14,cents:89},{id:"1m",label:"1 month",days:null,months:1,cents:149},{id:"3m",label:"3 months",days:90,cents:399}];
  const names=["Sok Dara","Srey Neang","Chhay Visal","Mony Roth","Chan Vicheka","Nita Lim","Sokha Kim","Davin Heng"];
  const accounts=Array.from({length:200},(_,i)=>({
    uuid:crypto.randomUUID(),name:i<8?names[i]:i===199?"Last Customer":"Member "+i,telegram_sub:String(6100000+i),
    plan_id:["1m","3m","trial","14d"][i%4],ip_limit:i%4===2?1:3,blocked:i%13===6?1:0,
    expires_at:Math.floor(Date.now()/1000)+((i*19+5)%61)*86400,used:2400000000,quota_bytes:i%4===2?30000000000:0
  }));
  const members=accounts.map((a,i)=>({telegram_sub:a.telegram_sub,vpn_uuid:a.uuid,display_name:a.name,revision:1,plan_id:a.plan_id,
    request_kind:i===4?"ips":null,requested_at:1798086600}));
  members.unshift({display_name:"New member",telegram_sub:"999",request_kind:null,trial_eligible:1,offer_revision:0});
  const live=accounts.flatMap((a,i)=>i%7<4?Array.from({length:i%4===1?2:1},(_,n)=>({uuid:a.uuid,ip:"192.0."+n+"."+(i+1)})):[]);
  let guest=false,costs=null,accountChallenge=false;
  const paired=new Set();
  const campaigns={program:{inviter_days:3,friend_days:3,enabled:0,revision:0},coupons:[],stats:{accepted:0,paid:0}};
  let offer={revision:0,days:3,bytes:30e9,cooldownDays:7,headline:"",headlineKm:"",published:true};
  const profile={name:"Test",resellerProgram:{state:"eligible",cents:15},plans,orders:[],trial:{...offer,eligible:true,available:true},status:"No subscription"};
  await p.route("**/*",async r=>{
    const req=r.request(),url=new URL(req.url());
    assert.equal(url.origin,base);
    if(url.pathname==="/tutorial/pn-cam-happ-v1.mp4"){
      mediaRequests++;
      assert.equal(url.search,"");
      const body=readFileSync(new URL("../public/tutorial/pn-cam-happ-v1.mp4",import.meta.url));
      assert.equal(body.toString("ascii",4,8),"ftyp");
      return r.fulfill({contentType:"video/mp4",body});
    }
    if(["/","/admin","/portal"].includes(url.pathname)){
      const shown=offer.published?offer:null;
      const res=url.pathname==="/admin"?adminPage():url.pathname==="/"?landingPage(base,false,shown):customerPage(shown);
      return r.fulfill({headers:Object.fromEntries(res.headers),body:await res.text()});
    }
    const path=url.pathname.slice("/api/portal/".length);
    if(["admin/accounts","admin/members","admin/live"].includes(path))directoryReads.push(path);
    if(path==="me"&&guest)return r.fulfill({status:401,json:{error:"Sign in first"}});
    if(req.method()!=="GET")calls.push([path,req.postDataJSON()]);
    if(path==="admin/khpay"&&accountChallenge){
      return r.fulfill({status:503,json:{error:"KHPAY challenged the server request."}});
    }
    if(path==="admin/offers"){
      if(req.method()==="POST"){
        const b=req.postDataJSON();
        if(b.action==="create")campaigns.coupons.push({...b,expires_at:b.expiresAt,enabled:1,reserved:0,paid:0,max_uses:b.limit});
        if(b.action==="settings")campaigns.program={inviter_days:b.inviterDays,friend_days:b.friendDays,enabled:Number(b.enabled),revision:b.revision+1};
      }
      return r.fulfill({json:campaigns});
    }
    if(path==="offers"){
      const b=req.postDataJSON();
      if(b.action==="quote")return r.fulfill({json:{code:"SAVE20",plan:"14d",cents:20}});
      if(b.action==="accept")profile.offers.promised=2;
      if(b.action==="invite")profile.offers.invite="f".repeat(24);
      return r.fulfill({json:profile.offers});
    }
    if(path==="admin/business"){
      if(req.method()==="PUT"){costs=req.postDataJSON().cents;return r.fulfill({json:{ok:true}})}
      return r.fulfill({json:{month:url.searchParams.get("month")||"2026-12",revenue:299,slots:150,plans:149,sales:2,costs,profit:costs===null?null:299-costs,
        daily:[{day:"2026-12-25",plans:149,slots:150}],sellers:members.slice(0,17).map((m,i)=>({owner:m.telegram_sub,
          name:i?m.display_name:"VeryLongName".repeat(7),enabled:1,allocated:8,purchased:11,cents:150,bytes:12e9}))}});
    }
    if(path==="admin/alerts"||path==="alerts"){
      if(req.method()==="POST")req.postDataJSON().action==="enable"?paired.add(path):paired.delete(path);
      return r.fulfill({json:{available:true,enabled:paired.has(path),bot:"test_bot"}});
    }
    if(path==="admin/trial-offer"){
      if(req.method()==="PUT"){
        const {dataGb,...body}=req.postDataJSON();
        offer={...body,revision:offer.revision+1,bytes:dataGb*1e9};
        Object.assign(profile.trial,offer,{available:offer.published});
      }
      return r.fulfill({json:offer});
    }
    if(path==="admin/members/999/trial")members[0].trial_eligible=0;
    if(path==="trial"){
      profile.trial.eligible=false;
      Object.assign(profile,{status:"Active",plan:"Free trial",request:null,
        vless:"vless://"+accounts[0].uuid+"@104.18.36.89:443?security=tls&type=ws&path=%2Fws#PN-CAM%20%C2%B7%20Free%20trial",
        usage:{clientIpLimit:1,usedBytes:0,limitBytes:offer.bytes,activeIps:0}});
    }
    if(path==="reseller-request"){
      profile.resellerProgram.state="pending";return r.fulfill({status:202,json:profile})
    }
    if(path==="ip-request")profile.request={kind:"ips",declined:false};
    const json={
      "admin/me":{ok:true},"admin/accounts":{accounts},"admin/members":{members,plans,managed:true,resellerRequests:2},"admin/live":{live},
      "admin/performance":{now:1798596280,end:1798596000,active:234,closes:4000,statements:2.5,
        quality:{early:12,dns:1,switches:5,failures:0},nodes:[{name:"Relay A",region:"SIN",fresh:true,cpu:12,sessions:104,speed:12}],
        top:{bytes:[{kind:"Manual",name:"<em>Example</em>",active:3,bytes:9e9,closes:50}],closes:[{kind:"Member",name:"Another",active:0,bytes:2e9,closes:117}],active:[]},
        hours:Array.from({length:24},(_,i)=>({hour:1798509600+i*3600,bytes:(i%7+2)*1e9,worker:(i%7+1)*0.75e9,vps:1e9})),
        bytes:117e9,cpuPerGB:105200,history:{start:1798509600,ws:{count:1700000,cpuMs:19900000,median:5,p99:128},
        edges:[{name:"PNH",count:99999,median:4,timing:{admissionMs:160,totalMs:201}}],sessions:{tcp:{count:500,duration:490000,empty:5}},
        outcomes:{exceededCpu:2,exception:0,loadShed:3},timeouts:82,wsErrors:30}},
      "admin/traffic":{available:true,start:1796083200,end:1798761600,budget:500e9,warning:80,spike:2e9,
        container:410e9,worker:1e12,current:2.7e9,alerts:[{kind:"spike"}],
        routes:["Worker TCP","Worker DNS","TCP fallback","UDP · other","UDP · 443","UDP · DNS port","XUDP · other","XUDP · 443"].map(label=>({label,uploaded:1234567,downloaded:55555555}))},
      "admin/settings":{address:"104.18.36.89",host:"pn-cam.invalid",hosts:["pn-cam.invalid"]},
      "admin/khpay/qr-test":{dryRun:true},
      "admin/khpay":{usage:{},payway_link_set:true,aba_available:true,webhookConfigured:true,migrated:true,live:true,callback:base},
      "config-qr":{image:"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"},me:profile,trial:profile,"ip-request":profile
    }[path]??{ok:true};
    return r.fulfill({json});
  });
  const fit=async label=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
    Array.from(document.querySelectorAll("dialog[open]")).every(x=>x.scrollWidth<=x.clientWidth+1)),label);
  await p.goto(base+"/admin");
  await p.waitForSelector("#accounts tr");
  await p.evaluate(()=>document.fonts.ready);
  assert.deepEqual(await p.evaluate(()=>window.directoryTimers.map(t=>t.ms)),[15000]);
  directoryReads.length=0;
  await p.evaluate(()=>Promise.all([window.directoryTimers[0].fn(),window.directoryTimers[0].fn()]));
  assert.deepEqual(directoryReads,["admin/live"]);
  directoryReads.length=0;
  for(let i=0;i<2;i++){
    await p.evaluate(()=>window.directoryTimers[0].fn());
    assert.deepEqual(directoryReads,["admin/live"]);directoryReads.length=0;
  }
  await p.evaluate(()=>window.directoryTimers[0].fn());
  assert.deepEqual(directoryReads.sort(),["admin/accounts","admin/live","admin/members"]);
  directoryReads.length=0;
  await p.evaluate(async()=>{
    Object.defineProperty(document,"hidden",{value:true,configurable:true});
    await window.directoryTimers[0].fn();
    delete document.hidden;
  });
  assert.deepEqual(directoryReads,[]);
  await p.locator('[aria-controls="performanceView"]').click();
  await p.locator("#pfBody .pfStat").first().waitFor();
  assert.match(await p.innerText("#pfBody"),/105.2 s/);
  assert.equal(await p.locator("#pfBody em").count(),0);
  assert.equal(await p.locator("#pfBody rect").count(),72);
  assert.equal(await p.locator("#directory").isVisible(),false);
  await p.evaluate(()=>window.directoryTimers[0].fn());assert.deepEqual(directoryReads,[]);
  for(const width of [300,375,768,950,1440]){
    await p.setViewportSize({width,height:920});await fit("performance "+width);
    if(process.env.PERF_SHOTS)await p.screenshot({path:process.env.PERF_SHOTS+"/perf-"+width+".png",fullPage:true})
  }
  await p.locator("#pfBody select").selectOption("closes");
  assert.match(await p.innerText("#pfBody"),/Another/);
  await p.locator('[aria-controls="accountsView"]').click();
  assert.equal(await p.locator("#pfBody").innerText(),"");
  assert.equal(await p.locator("#sellerBadge").innerText(),"2");
  assert.equal(await p.getByRole("link",{name:/^Resellers/}).getAttribute("href"),"/admin/resellers");
  assert.equal(await p.getByRole("link",{name:"Servers",exact:true}).getAttribute("href"),"/admin/infrastructure");
  assert.equal(await p.locator("#reviewSellers").getAttribute("href"),"/admin/resellers?view=requests");
  assert.equal(await p.locator("#total").textContent(),"200");
  assert.equal(await p.locator("#accounts tr").count(),8);
  assert.equal(await p.locator("#page option").count(),25);
  assert.equal(await p.locator("body").innerText().then(s=>s.includes("Connections")),false);
  if(process.env.SCREEN_DIR)await p.screenshot({path:process.env.SCREEN_DIR+"/desktop.png"});
  await p.locator("#next").click();
  await p.selectOption("#page","25");
  assert.ok(await p.locator("#accounts").innerText().then(x=>x.includes("Last Customer")));
  await p.fill("#search","192.0.1.2");
  assert.ok(await p.locator("#accounts").innerText().then(x=>x.includes(names[1])));
  await p.fill("#search","6100000");
  await p.locator("#accounts button").first().click();
  await p.getByLabel("Public IP limit",{exact:true}).fill("5");
  await p.getByText("Save IP limit").click();
  await p.locator("#drawer").waitFor({state:"hidden"});
  assert.deepEqual(calls.at(-1),["admin/accounts/"+accounts[0].uuid,{clientIpLimit:5}]);
  await p.click('[aria-controls="requestsView"]');
  assert.equal(await p.locator("#requests tr").count(),1);
  assert.match(await p.innerText("#requests"),/More IPs/);
  await p.click('[aria-controls="membersView"]');
  await p.fill("#search","New member");
  await p.getByRole("button",{name:"Manage New member"}).click();
  await p.getByText("Grant trial",{exact:true}).click();
  await p.locator("#drawer").waitFor({state:"hidden"});
  assert.equal(calls.at(-1)[0],"admin/members/999/trial");
  await p.click('[aria-controls="accountsView"]');
  for(const width of [1280,1040,1001,980,800,768,540,412,390,360,320,280]){
    await p.setViewportSize({width,height:820});
    await fit("accounts "+width);
    if(width===390&&process.env.SCREEN_DIR)await p.screenshot({path:process.env.SCREEN_DIR+"/mobile.png"});
    await p.locator("#accounts button").first().click();
    await fit("details "+width);
    if(width===1280&&process.env.SCREEN_DIR)await p.screenshot({path:process.env.SCREEN_DIR+"/drawer.png"});
    await p.click("#close");
  }
  await p.click('[aria-controls="membersView"]');
  await fit("members");
  await p.click("#new");await fit("new");
  await p.click('[aria-controls="trialsView"]');
  await p.locator("#trialDays:enabled").waitFor();
  assert.equal(await p.inputValue("#trialDays"),"3");
  await p.fill("#trialDays","5");await p.fill("#trialGb","12.5");await p.fill("#trialWait","2");
  await p.fill("#trialHeadline","New Year special");await p.fill("#trialHeadlineKm","រីករាយឆ្នាំថ្មី");
  assert.equal(await p.textContent("#previewQuota"),"12.5 GB · 5 days");
  await p.click("#previewLang");
  assert.equal(await p.textContent("#previewTitle"),"រីករាយឆ្នាំថ្មី");
  for(const width of [280,320,375,768,1024,1280]){
    await p.setViewportSize({width,height:850});await fit("trial editor "+width);
    if(process.env.SCREEN_DIR&&[375,1280].includes(width))await p.screenshot({path:process.env.SCREEN_DIR+"/trial-"+width+".png",fullPage:true});
  }
  await p.uncheck("#trialPublished");await p.click("#saveTrial");
  await p.getByText(/Trial hidden/).waitFor();
  await p.check("#trialPublished");await p.click("#saveTrial");
  await p.getByText(/Trial published/).waitFor();
  assert.equal(calls.at(-1)[1].revision,1);
  await p.locator("#trafficAlert").click();await fit("settings");
  assert.match(await p.textContent("#trafficTotals"),/410 GB/);
  assert.match(await p.textContent("#trafficAlert"),/82%.*High hourly/);
  await p.click("#traffic summary");
  assert.equal(await p.locator("#trafficRoutes .trafficRow").count(),8);
  for(const width of [320,390,768,1280]){
    await p.setViewportSize({width,height:850});await fit("traffic "+width);
    if(process.env.SCREEN_DIR)await p.locator("#traffic").screenshot({path:process.env.SCREEN_DIR+"/traffic-"+width+".png"});
  }
  accountChallenge=true;
  await p.click("#checkKhpay");await p.getByText(/Account check failed/).waitFor();
  await p.click("#testKhpayQr");await p.getByText(/Dry run passed/).waitFor();
  assert.deepEqual(calls.at(-1),["admin/khpay/qr-test",{}]);
  assert.match(await p.innerText("#khpayStatus"),/Account check failed/);
  accountChallenge=false;
  await p.click("#checkKhpay");await p.getByText(/Live checkout enabled/).waitFor();
  await p.click('[aria-controls="businessView"]');
  await p.waitForSelector("#bizSellers .bizSeller");
  assert.equal(await p.innerText("#bizProfit"),"—");
  await p.fill("#monthlyCost","4.00");await p.click("#costForm button");
  await p.getByText("-$1.01",{exact:true}).waitFor();
  assert.deepEqual(calls.at(-1),["admin/business",{month:"2026-12",cents:400}]);
  await p.click("#bizNext");assert.match(await p.innerText("#bizRange"),/9–16/);
  await p.fill("#bizSearch","VeryLongName");assert.equal(await p.locator(".bizSeller").count(),1);
  assert.equal(await p.getAttribute("#openBot","href"),"https://t.me/test_bot?start=alerts");
  for(const width of [320,375,768,950,1440]){
    await p.setViewportSize({width,height:850});await fit("business "+width);
    if(process.env.SCREEN_DIR)await p.screenshot({path:process.env.SCREEN_DIR+"/business-"+width+".png"});
  }
  await p.fill("#couponName","SAVE20");await p.selectOption("#couponPlan","14d");
  await p.fill("#couponCents","0.20");await p.fill("#couponUntil","2030-01-01");
  await p.click("#createCoupon button");await p.getByText("SAVE20 · $0.20 off").waitFor();
  assert.equal(calls.at(-1)[1].cents,20);
  await p.check("#referralOn");await p.fill("#inviterDays","5");await p.fill("#friendDays","2");
  await p.click("#referralForm button");await p.getByText("Referral settings saved.").waitFor();
  assert.deepEqual(calls.at(-1),["admin/offers",{action:"settings",revision:0,enabled:true,inviterDays:5,friendDays:2}]);
  for(const width of [280,320,375,820,1440]){
    await p.setViewportSize({width,height:850});await fit("offers "+width);
    if(process.env.SCREEN_DIR)await p.locator("#offerAdmin").screenshot({path:process.env.SCREEN_DIR+"/offers-"+width+".png"});
  }
  await p.fill("#pairCode","1234567812345678");await p.click("#enableAlerts");await p.waitForSelector("#stopAlerts");
  assert.ok(paired.has("admin/alerts"));
  if(process.argv.includes("--admin-only")){
    assert.deepEqual(errors,[]);
    console.log("Passed administrator dashboard, KHPAY account challenge and independent QR dry run.");
    return;
  }
  await p.setViewportSize({width:375,height:812});
  guest=true;
  await p.goto(base+"/#plan");
  await p.locator(".promo").waitFor();
  assert.match(await p.textContent(".promo"),/New Year special/);
  await fit("trial promotion");
  await p.click("#language");
  assert.match(await p.textContent(".promo"),/រីករាយឆ្នាំថ្មី/);
  await fit("Khmer promotion");
  await p.click("#language");
  await p.click(".promo");
  await p.waitForSelector("#signin");
  assert.equal(await p.textContent("#passTerms"),"5 days · 12.5 GB");
  await fit("trial sign-in");
  offer.published=false;
  await p.reload();await p.waitForSelector("#signin");
  assert.ok(await p.isHidden("#offer"));
  await p.goto(base+"/#plan");
  await p.waitForSelector("#plan");
  assert.equal(await p.locator(".tier").count(),3);
  assert.equal(await p.locator(".promo").count(),0);
  await fit("hidden trial");
  guest=false;offer.published=true;
  await p.goto(base+"/portal#alertsCard");
  await p.waitForFunction(()=>!location.hash&&!document.getElementById("alertsCard").hidden);
  assert.ok(await p.locator("#alertsCard").evaluate(el=>el.getBoundingClientRect().top<innerHeight));
  await p.getByText("New Year special",{exact:true}).last().waitFor();
  await p.getByText(/12.5 GB · 5 days · 1 public IP/).waitFor();
  await p.waitForSelector("#pairBot");await p.fill("#pairCode","1234567812345678");await p.click("#enableAlerts");
  await p.waitForSelector("#stopAlerts");await p.click("#stopAlerts");await p.waitForSelector("#pairBot");
  assert.ok(!paired.has("alerts")&&paired.has("admin/alerts"));
  assert.equal(await p.locator("#openHapp,#vpnApp").count(),0);
  assert.equal(mediaRequests,0);
  await p.click("#lang");
  await p.getByText("ចាប់ផ្ដើមសាកល្បងឥតគិតថ្លៃ",{exact:true}).waitFor();
  await fit("Khmer trial");
  await p.click("#lang");
  assert.match(await p.innerText("#sellerInfo"),/0.15/);
  await p.click("#applySeller");
  await p.getByText("Reseller request pending").waitFor();
  assert.equal(await p.locator("#resellerAccess").isVisible(),false);
  profile.resellerProgram.state="declined";
  await p.click("#refresh");await p.getByText("Apply again").waitFor();
  profile.resellerProgram.state="active";profile.reseller=true;
  await p.click("#refresh");await p.locator("#resellerAccess").waitFor();
  assert.equal(await p.locator("#resellerAccess").getAttribute("href"),"/reseller");
  profile.resellerProgram.walletGap={amount_cents:130,credit_cents:42,due_at:1801414800};
  await p.click("#refresh");await p.locator("#sellerInfo .lowWallet").waitFor();
  assert.match(await p.innerText("#sellerInfo"),/0.88/);
  assert.equal(await p.locator("#sellerInfo a").getAttribute("href"),"/reseller#wallet");
  delete profile.resellerProgram.walletGap;
  await p.click("#refresh");await p.locator("#sellerInfo .lowWallet").waitFor({state:"detached"});
  await p.getByText("Start free trial",{exact:true}).click();
  await p.waitForSelector("#vpnApp");
  await p.selectOption("#vpnApp","happ");
  await p.waitForSelector("#openHapp");
  assert.equal(await p.innerText("#status"),"Active");
  assert.equal(await p.innerText("#currentPlan"),"Free trial");
  assert.match(await p.innerText("#usage"),/12.5 GB/);
  assert.equal(await p.locator("#actions button").count(),2);
  assert.equal(await p.locator("#task").innerText().then(s=>/approv|request/i.test(s)),false);
  assert.deepEqual(calls.at(-1),["trial",{revision:2}]);
  Object.assign(profile,{status:"Active",plan:"1 month",vless:"vless://"+accounts[0].uuid+"@104.18.36.89:443?security=tls&type=ws&path=%2Fws#PN-CAM%20%C2%B7%201%20month",canRequestIps:true,usage:{clientIpLimit:3},request:null});
  await p.click("#refresh");
  await p.waitForSelector("#openHapp");
  assert.equal(await p.getAttribute("#getHapp","href"),"https://apps.apple.com/app/id6504287215");
  assert.ok(await p.evaluate(()=>document.getElementById("openHapp").nextElementSibling.nextElementSibling.id==="actions"));
  assert.equal(mediaRequests,0);
  await p.click("#openHapp");
  await p.waitForSelector("#happTip");
  assert.equal(appNavigation,"happ://add/"+profile.vless);
  await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async v=>{window.testCopy=v}}}));
  await p.getByText("Copy link",{exact:true}).click();
  assert.equal(await p.evaluate(()=>window.testCopy),profile.vless);
  await p.getByText("QR code",{exact:true}).click();
  await p.waitForSelector("#qr[open]");
  await p.click("#close");
  const options=await p.locator("#vpnApp option").allTextContents();
  assert.deepEqual(options,["Happ","V2Box","V2Box Pro","Shadowrocket","v2rayNG","v2rayN","NetMod"]);
  const stores={
    v2box:["apps.apple.com","play.google.com"],v2boxpro:["apps.apple.com"],shadowrocket:["apps.apple.com"],
    v2rayng:["github.com"],v2rayn:["github.com"],netmod:["play.google.com","sourceforge.net"]
  };
  for(const [id,hosts] of Object.entries(stores)){
    appNavigation="";
    await p.selectOption("#vpnApp",id);
    assert.equal(appNavigation,"");
    assert.ok(await p.locator("#happHelp").isHidden());
    assert.equal(await p.locator("#privateConfig textarea").inputValue(),"");
    assert.equal(await p.evaluate(()=>document.body.innerHTML.includes(window.testCopy)),false);
    assert.deepEqual(await p.locator(".appMeta a").evaluateAll(links=>links.map(a=>new URL(a.href).hostname)),hosts);
    for(const width of [280,375,810,1440]){
      await p.setViewportSize({width,height:812});await fit(id+" "+width);
      if(process.env.SCREEN_DIR&&width===375)await p.locator("#task").screenshot({path:process.env.SCREEN_DIR+"/"+id+".png"});
    }
    await p.setViewportSize({width:375,height:812});
    if(id==="v2box"||id==="v2rayng"){
      await p.click("#openClient");
      await p.waitForSelector("#importTip");
      const uri=new URL(appNavigation);
      assert.equal(uri.protocol,id+":");assert.equal(uri.host,"install-config");
      assert.equal(uri.hash,"");
      const data=uri.searchParams.get("url");
      assert.equal(id==="v2box"?data:Buffer.from(decodeURIComponent(data),"base64url").toString("utf8"),profile.vless);
    }else{
      assert.equal(await p.locator(".openClient").count(),0);
      assert.ok(await p.locator("#appHelp[open]").isVisible());
    }
    await p.evaluate(()=>{window.testCopy=""});
    await p.getByText("Copy link",{exact:true}).click();
    assert.equal(await p.evaluate(()=>window.testCopy),profile.vless);
    await p.getByText("QR code",{exact:true}).click();
    await p.waitForSelector("#qr[open]");
    assert.ok((await p.innerText("#scan")).includes(await p.locator("#vpnApp option:checked").textContent()));
    await p.click("#close");
    assert.equal(await p.evaluate(()=>localStorage.getItem("pn-vpn-app")),id);
    assert.equal(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes("vless://")),false);
  }
  await p.reload();await p.waitForSelector("#vpnApp");
  assert.equal(await p.inputValue("#vpnApp"),"netmod");
  await p.click("#lang");
  assert.equal(await p.inputValue("#vpnApp"),"netmod");
  assert.match(await p.innerText("#appHelp"),/នាំចូល/);
  await p.click("#lang");
  await p.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async()=>{throw Error("test denied")}}}));
  await p.getByText("Copy link",{exact:true}).click();
  await p.waitForSelector("#privateConfig[open]");
  assert.equal(await p.inputValue("#privateConfig textarea"),profile.vless);
  await p.selectOption("#vpnApp","happ");
  assert.equal(await p.inputValue("#privateConfig textarea"),"");
  await p.click("#watchHapp");
  await p.waitForSelector("#happPlayer[open]");
  await p.waitForFunction(()=>document.querySelector("#happVideo").readyState>=2||!document.querySelector("#videoError").hidden);
  assert.ok(mediaRequests>0);
  if(await p.evaluate(()=>document.createElement("video").canPlayType('video/mp4; codecs="avc1.640028"'))){
    await p.waitForFunction(()=>document.querySelector("#happVideo").currentTime>0);
    assert.ok(Math.abs(await p.evaluate(()=>document.querySelector("#happVideo").duration)-44)<0.2);
  }
  for(const [width,height] of [[320,568],[844,390],[375,812]]){
    await p.setViewportSize({width,height});await fit("video "+width);
  }
  await p.click("#closeHapp");
  await p.waitForFunction(()=>!document.querySelector("#happVideo").hasAttribute("src"));
  await p.getByText("Ask admin for more IPs",{exact:true}).click();
  await p.getByText(/Your request for more IPs/).waitFor();
  await p.click("#lang");await fit("Khmer profile");
  assert.equal(await p.textContent("#openHapp"),"បើកក្នុង Happ");
  for(const width of [280,320,375,768,1024]){
    await p.setViewportSize({width,height:844});await fit("Khmer connect "+width);
  }
  await p.click("#lang");
  profile.paymentsEnabled=true;
  profile.offers={program:campaigns.program,active:0,paid:0,coupons:1,banked:0,earned:0,friends:0};
  await p.click("#refresh");await p.waitForSelector("#dealCode");
  await p.goto(base+"/portal#invite="+"b".repeat(24));
  await p.getByText("Accept invitation",{exact:true}).waitFor();
  await p.reload();
  await p.getByText("Accept invitation",{exact:true}).click();
  await p.getByText(/Invitation accepted/).waitFor();
  assert.deepEqual(calls.at(-1),["offers",{action:"accept",code:"b".repeat(24),revision:1}]);
  await p.fill("#dealCode","SAVE20");await p.click("#applyCode");
  await p.getByRole("button",{name:"Pay with KHPAY $0.69"}).waitFor();
  await p.getByRole("button",{name:"Pay with KHPAY $1.49"}).click();
  await p.getByText(/This code is for a different plan/).waitFor();
  await p.click("#dropCode");await p.getByRole("button",{name:"Pay with KHPAY $0.89"}).waitFor();
  Object.assign(profile.offers,{active:1,paid:1,promised:null});
  await p.click("#refresh");await p.getByText("Create invitation link").click();
  await p.getByText("Copy invitation").waitFor();
  assert.equal(await p.locator("#inviteCard input").inputValue(),base+"/portal#invite="+"f".repeat(24));
  for(const width of [280,320,375,768,1024]){
    await p.setViewportSize({width,height:844});await fit("invitation "+width);
  }
  for(const [agent,id] of [["iPhone","happ"],["Android","v2rayng"],["Windows NT 10.0","v2rayn"]]){
    await cdp.send("Network.setUserAgentOverride",{userAgent:"Mozilla/5.0 ("+agent+")"});
    await p.evaluate(()=>localStorage.removeItem("pn-vpn-app"));
    await p.reload();await p.waitForSelector("#vpnApp");
    assert.equal(await p.inputValue("#vpnApp"),id);
  }
  const start=Date.parse("2026-12-25T19:12:00+07:00"),day=86400000;
  const iso=days=>new Date(start+days*day).toISOString();
  Object.assign(profile,{status:"Active",plan:"14 days",serverTime:start,expiresAt:iso(14),
    plans:plans.map((plan,i)=>({...plan,extendsTo:iso([28,45,104][i])}))});
  await p.click("#refresh");await p.getByText("14 days left",{exact:true}).waitFor();
  await p.click("#extendPlan");
  assert.match(await p.locator(".newExpiry").nth(1).innerText(),/8 Feb 2027.*19:12 GMT\+7/);
  assert.equal(await p.locator("#dueSoon").isVisible(),false);
  // Simulate a backgrounded phone without waiting for a real day to pass.
  const advance=async ms=>p.evaluate(ms=>{
    const before=Date.now();
    Date.now=()=>before+ms;
    document.dispatchEvent(new Event("visibilitychange"));
  },ms);
  await advance(day);
  assert.equal(await p.innerText("#remainingTime"),"13 days left");
  await advance(10*day);
  assert.equal(await p.innerText("#remainingTime"),"3 days left");
  assert.ok(await p.locator("#dueSoon").isVisible());
  for(const lang of ["English","Khmer"]){
    if(lang==="Khmer")await p.click("#lang");
    for(const width of [280,320,375,768,1024]){
      await p.setViewportSize({width,height:844});await fit(lang+" renewal "+width);
    }
  }
  await p.click("#lang");
  assert.equal(await p.innerText("#remainingTime"),"3 days left");
  Object.assign(profile,{plan:"1 month",serverTime:start,expiresAt:iso(45),plans});
  await p.click("#refresh");await p.getByText("45 days left",{exact:true}).waitFor();
  assert.equal(await p.locator("#dueSoon").isVisible(),false);
  await advance(45*day-90*60000);
  assert.equal(await p.innerText("#remainingTime"),"1h 30m left");
  Object.assign(profile,{status:"Expired",vless:null,serverTime:start+45*day});
  await advance(90*60000);
  await p.waitForSelector("#vpnApp",{state:"detached"});
  assert.equal(await p.locator("#remainingTime").isVisible(),false);
  assert.equal(await p.locator("#privateConfig,#actions,.openClient").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Passed 200-account navigation, search, trial publication, instant activation, manual grant, IP editing, KHPAY, seven VPN apps, import handoffs and video, customer requests and responsive layout.");
}
async function checkPortalRouting(){
  const p=await browser.newPage({viewport:{width:320,height:720},serviceWorkers:"block"});
  const response=customerPage(),body=await response.text();
  await p.route("**/*",r=>r.request().isNavigationRequest()
    ? r.fulfill({headers:Object.fromEntries(response.headers),body})
    : r.fulfill({status:401,json:{error:"Sign in first"}}));
  await p.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>window.copied=text}}));
  await p.goto("https://pn-cam.invalid/portal");
  assert.equal(await p.evaluate(()=>portalRoutingHelp({id:"happ"})),null);
  await p.goto("https://worker.kh-host.site/portal");
  for(const [id,expected] of [["shadowrocket","DOMAIN,worker.kh-host.site,DIRECT"],["v2rayn","full:worker.kh-host.site"],
    ["v2rayng","full:worker.kh-host.site"],["happ","worker.kh-host.site"]]){
    await p.evaluate(id=>{
      window.copied=null;
      const box=portalRoutingHelp({id});
      document.body.replaceChildren(box);
    },id);
    assert.equal(await p.locator("#portalRouting input").isVisible(),false);
    await p.locator("#portalRouting summary").click();
    assert.equal(await p.evaluate(()=>window.copied),null);
    await p.locator("#portalRouting button").click();
    assert.equal(await p.evaluate(()=>window.copied),expected);
  }
  await p.close();
  console.log("Optional portal-only routing and clipboard checks passed");
}
try{await checkPortalRouting();await checkPortal()}finally{await browser.close()}
