// Local UI checks with synthetic data, no network or administrator secrets.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles } = await build({
  stdin: {
    contents:'export {adminPage} from "./src/portal/admin";export {customerPage} from "./src/portal/ui"',
    resolveDir:process.cwd()
  },
  bundle:true,write:false,format:"esm",platform:"node",loader:{".woff2":"dataurl",".svg":"text"}
});
const {adminPage,customerPage}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH});
try{
  const p=await browser.newPage({viewport:{width:1440,height:900},hasTouch:true});
  p.setDefaultTimeout(4500);
  const base="https://pn-cam.invalid";
  const errors=[],calls=[];
  p.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
  p.on("dialog",d=>d.accept());
  const plans=[{id:"14d",label:"14 days",days:14,cents:89},{id:"1m",label:"1 month",days:30,cents:149},{id:"3m",label:"3 months",days:90,cents:399}];
  const names=["Sok Dara","Srey Neang","Chhay Visal","Mony Roth","Chan Vicheka","Nita Lim","Sokha Kim","Davin Heng"];
  const accounts=Array.from({length:200},(_,i)=>({
    uuid:crypto.randomUUID(),name:i<8?names[i]:i===199?"Last Customer":"Member "+i,telegram_sub:String(6100000+i),
    plan_id:["1m","3m","trial","14d"][i%4],ip_limit:i%4===2?1:3,blocked:i%13===6?1:0,
    expires_at:Math.floor(Date.now()/1000)+((i*19+5)%61)*86400,used:2400000000,quota_bytes:i%4===2?30000000000:0
  }));
  const members=accounts.map((a,i)=>({telegram_sub:a.telegram_sub,vpn_uuid:a.uuid,display_name:a.name,revision:1,plan_id:a.plan_id,
    request_kind:i===4?"ips":null,requested_at:1798086600}));
  members.unshift({display_name:"New member",telegram_sub:"999",request_kind:"trial",requested_at:1798086500,trial_eligible:1});
  const live=accounts.flatMap((a,i)=>i%7<4?Array.from({length:i%4===1?2:1},(_,n)=>({uuid:a.uuid,ip:"192.0."+n+"."+(i+1)})):[]);
  const profile={name:"Test",plans,orders:[],trial:{eligible:true,available:true},status:"No subscription"};
  await p.route("**/*",async r=>{
    const req=r.request(),url=new URL(req.url());
    assert.equal(url.origin,base);
    if(["/admin","/portal"].includes(url.pathname)){
      const res=url.pathname==="/admin"?adminPage():customerPage();
      return r.fulfill({headers:Object.fromEntries(res.headers),body:await res.text()});
    }
    const path=url.pathname.slice("/api/portal/".length);
    if(req.method()!=="GET")calls.push([path,req.postDataJSON()]);
    if(path==="admin/members/999/trial")members[0].request_kind=null;
    if(path==="trial")profile.request={kind:"trial",declined:false};
    if(path==="ip-request")profile.request={kind:"ips",declined:false};
    const json={
      "admin/me":{ok:true},"admin/accounts":{accounts},"admin/members":{members,plans,managed:true},"admin/live":{live},
      "admin/settings":{address:"104.18.36.89",host:"pn-cam.invalid",hosts:["pn-cam.invalid"]},
      "admin/khpay":{usage:{},payway_link_set:true,aba_available:true,webhookConfigured:true,migrated:true,live:true,callback:base},
      me:profile,trial:profile,"ip-request":profile
    }[path]??{ok:true};
    return r.fulfill({json});
  });
  const fit=async label=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
    Array.from(document.querySelectorAll("dialog[open]")).every(x=>x.scrollWidth<=x.clientWidth+1)),label);
  await p.goto(base+"/admin");
  await p.waitForSelector("#accounts tr");
  await p.evaluate(()=>document.fonts.ready);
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
  await p.locator("#requests button").first().click();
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
  await p.click('[aria-controls="settingsView"]');await fit("settings");
  await p.click("#checkKhpay");await p.getByText(/Live checkout enabled/).waitFor();
  await p.setViewportSize({width:375,height:812});
  await p.goto(base+"/portal");
  await p.getByText("Request free trial",{exact:true}).click();
  await p.getByText("Trial requested",{exact:true}).waitFor();
  Object.assign(profile,{status:"Active",plan:"1 month",vless:"vless://"+accounts[0].uuid+"@104.18.36.89:443",canRequestIps:true,usage:{clientIpLimit:3},request:null});
  await p.click("#refresh");
  await p.getByText("Ask admin for more IPs",{exact:true}).click();
  await p.getByText(/Your request for more IPs/).waitFor();
  await p.click("#lang");await fit("Khmer profile");
  assert.deepEqual(errors,[]);
  console.log("Passed 200-account navigation, search, trial approval, IP editing, KHPAY, customer requests and responsive layout.");
}finally{await browser.close()}
