import assert from "node:assert/strict";
import {build} from "esbuild";
import {chromium} from "playwright";

const out=await build({entryPoints:["src/fleet/page.ts"],bundle:true,write:false,format:"esm",platform:"node",loader:{".woff2":"dataurl"}});
const {fleetPage}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].contents).toString("base64"));
const res=fleetPage(),html=await res.text();
const node={generation:1,id:"a".repeat(24),name:"Singapore",host:"vps.example.org",region:"SIN",state:"active",ready:true,reason:"",
  sessions:10,cpu:10,ram:20,rtt:62,reset:1800000000,speed:25,mbps:1000,cost:500,used:125e9,allowance:500e9,
  settled:110e9,tcpOffloaded:23500,version:"f".repeat(40),weight:10,billing_day:1,max_sessions:500,beat_ms:Date.now(),joined:1,revision:1};
const fixture={tcpHour:{offloaded:4000000,total:5000000},now:1800000000,observed:1800000000,configured:true,dns:false,provider:false,bytes:250e9,revision:2,
  capacity:{load:150,usable:6000,projected:1600e9,sessions:100,spend:3500,headroom:4050},hours:[{hour:1800000000,mbps:120}],forecast:{peak:120,projected:140},
  nodes:Array.from({length:7},(_,i)=>({...node,id:String(i).repeat(24),name:node.name+" "+i})),alerts:[],orders:[],release:node.version,
  policy:{mode:"vps",canary:5,cpu:75,ram:80,sessions:85,bandwidth:85,drain:90,containerGB:500,day:1,marginGB:0,timeout:2200,monthlyCents:0,nodeCents:0,maxNodes:0,automatic:false}};
const submitted=[],errors=[];
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH});
try{
  const page=await browser.newPage();page.setDefaultTimeout(5500);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
  await page.route("**/*",async route=>{
    const r=route.request(),path=new URL(r.url()).pathname;
    if(path==="/admin/infrastructure")return route.fulfill({body:html,headers:Object.fromEntries(res.headers)});
    if(path.endsWith("/business"))return route.fulfill({json:{revenue:7600,month:"2026-12"}});
    if(path.endsWith("/fleet")){
      if(r.method()==="GET")return route.fulfill({json:fixture});
      const data=r.postDataJSON();submitted.push(data);
      return route.fulfill({json:data.action==="create"?{host:data.host,token:"e".repeat(64),command:"fixture"}:{ok:true}})
    }
    return route.abort()
  });
  const click=label=>page.getByRole("button",{name:label,exact:true}).first().click();
  for(const width of [280,320,390,768,1024,1440]){
    fixture.policy.mode=width===320?"vps-only":"vps";
    await page.setViewportSize({width,height:790});
    await page.goto("https://portal.example.org/admin/infrastructure");
    await page.locator("article").first().waitFor();
    const fit=async()=>assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll("dialog[open]")].every(e=>e.scrollWidth<=e.clientWidth+1)),"Overflow at "+width);
    await fit();
    assert.match(await page.innerText("#profileSummary"),/VPS TCP offload this hour · 80% · 4 MB of 5 MB/);
    assert.match(await page.locator("article").first().innerText(),/TCP offload this hour · 23.5 KB/);
    await click("Next");assert.equal(await page.locator("article").count(),1);
    await page.fill("#search","Singapore 2");assert.equal(await page.locator("article").count(),1);
    await click("Edit");await fit();await click("Save server");await page.locator("dialog").waitFor({state:"hidden"});
    assert.equal(submitted.at(-1).allowance,500);assert.equal(submitted.at(-1).cost,500);
    await click("Games & payments");await fit();
    assert.equal(await page.locator("[name=paymentContainer]").isEnabled(),true);
    assert.match(await page.innerText("#profileSummary"),/Payments · Container only/);
    await page.selectOption("[name=games]","manual");
    await page.selectOption("[name=gameTarget]",fixture.nodes[1].id);
    await page.fill("[name=gameAddress]","play.world.net");
    await click("Add game address");
    await page.getByText("20 game presets").click();await fit();
    assert.equal(await page.locator("#games .catalog div").count(),20);
    await page.getByText("20 game presets").click();
    await page.getByRole("button",{name:"Remove play.world.net"}).click();
    await page.fill("[name=gameAddress]","lobby.world.net");
    await click("Save preferences");await page.locator("dialog").waitFor({state:"hidden"});
    assert.deepEqual(submitted.at(-1).gameRules,["lobby.world.net"]);
    assert.equal(submitted.at(-1).gameTarget,fixture.nodes[1].id);
    assert.equal(submitted.at(-1).paymentContainer,true);
    await click("Routing settings");await fit();
    await page.getByText("TCP performance & hybrid profiles",{exact:true}).click();
    assert.equal(await page.inputValue("[name=tcpRollout]"),"5");
    await page.fill("[name=vpsTcpPercent]","70");
    await page.locator("[name=trustedTcp]").first().check();
    assert.match(await page.innerText("dialog[open]"),/VPS 70% \/ Worker 30%/);
    assert.equal(await page.inputValue("[name=directRollout]"),"0");
    await page.fill("[name=tcpRollout]","35");await click("100%");
    assert.equal(await page.inputValue("[name=directRollout]"),"100");
    await page.fill("[name=directRollout]","65");await fit();
    await page.selectOption("[name=mode]","balanced");await click("Save routing");await page.locator("dialog").waitFor({state:"hidden"});
    assert.equal(submitted.at(-1).vpsTcpPercent,70);
    assert.deepEqual(submitted.at(-1).autoNodes,[fixture.nodes[0].id+":1"]);
    assert.equal(submitted.at(-1).tcpRollout,35);assert.equal(submitted.at(-1).directRollout,65);
    assert.equal(submitted.at(-1).hybridAssignment,undefined);
    assert.equal(submitted.at(-1).mode,"balanced");assert.equal(submitted.at(-1).automatic,false);
    await click("Routing settings");
    await page.getByText("TCP performance & hybrid profiles",{exact:true}).click();
    await page.check("[name=hybridManual]");
    assert.equal(await page.isDisabled("[name=directRollout]"),true);
    const uuid="11111111-1111-4111-8111-111111111111";
    await page.fill("[name=hybridUuid]",uuid);
    assert.equal(await page.getAttribute("[name=hybridUuid]","type"),"password");
    await page.selectOption("[name=hybridChoice]","include");
    await page.getByText(/#.{10} · Follows rollout/).waitFor();await fit();
    await click("Save routing");await page.locator("dialog").waitFor({state:"hidden"});
    assert.deepEqual(submitted.at(-1).hybridAssignment,{uuid,choice:"include"});
    assert.equal(submitted.at(-1).hybridManual,true);assert.equal(submitted.at(-1).directRollout,0);
    await click("+ Add VPS");await fit();
    for(const [key,value] of Object.entries({name:"Test",host:"sg2.example.org",mbps:"500",allowance:"750",cost:"4.50"}))
      await page.fill("[name="+key+"]",value);
    await click("Get install command");await page.locator("#code").waitFor();await fit();
    assert.equal(submitted.at(-1).cost,450);assert.equal(await page.getAttribute("#code","type"),"password");
    await click("Close");await page.locator("#code").waitFor({state:"detached"});
    console.log("Passed at "+width+" px")
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
