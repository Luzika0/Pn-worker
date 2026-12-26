import assert from "node:assert/strict";
import {build} from "esbuild";
import {chromium} from "playwright";
const bundle=await build({entryPoints:["src/portal/reseller-page.ts"],bundle:true,write:false,platform:"node",format:"esm",loader:{".woff2":"dataurl"}});
const {resellerPage}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH});
try{
  for(const width of [320,390,768,1280]){
    const p=await browser.newPage({viewport:{width,height:860}});
    const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    p.on("dialog",d=>d.accept());
    p.setDefaultTimeout(3500);
    let created=false;
    const directory={price:{cents:15,revision:0},members:Array.from({length:123},(_,i)=>({owner:String(i+1),enabled:1,name:"Dara "+i,purchased:11,allocated:3}))};
    directory.members.push({name:"Applicant",owner:"240",enabled:null,request_id:"request-1",requested_at:1798086600});
    directory.members.push({name:"Another member",owner:"241",enabled:null,request_id:"request-2",requested_at:1798086700});
    const data={...directory,enabled:1,purchased:11,allocated:3,checkout:true,orders:[],customers:[{name:"Sok Dara",handle:"11111111-1111-4111-8111-111111111111",blocked:0,ip_limit:3,quota_bytes:5000000000,used:0,live:2,revision:1}]};
    await p.route("**/*",async route=>{
      const r=route.request(),path=new URL(r.url()).pathname;
      if(path==="/admin/resellers"||path==="/reseller"){
        const response=resellerPage(path.startsWith("/admin"));
        return route.fulfill({body:await response.text(),headers:Object.fromEntries(response.headers)});
      }
      if(path.endsWith("/customers")){
        const b=r.postDataJSON();
        assert.equal(b.name,"New member");assert.equal(b.ipLimit,2);created=true;
        return route.fulfill({json:{handle:data.customers[0].handle}});
      }
      if(r.method()==="PATCH"&&path==="/api/portal/admin/resellers"){
        const {owner,decision,requestId}=r.postDataJSON();
        const m=directory.members.find(a=>a.owner===owner);
        assert.equal(requestId,m.request_id);
        if(decision==="approve"){m.enabled=1;m.request_id=null}
        else {assert.equal(decision,"decline");m.declined_at=1798086800}
        return route.fulfill({json:{owner}})
      }
      if(path.endsWith("/config"))return route.fulfill({json:{image:"data:,",link:"vless://example"}});
      return route.fulfill({json:path==="/api/portal/admin/resellers"?directory:data});
    });
    const fits=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"overflow at "+width);
    await p.goto("https://test.invalid/admin/resellers");
    await p.locator("#people .row").first().waitFor();await fits();
    assert.equal(await p.innerText("#priceLabel"),"$0.15");
    assert.equal(await p.locator("#priceForm").isVisible(),false);
    await p.click("#editPrice");await p.locator("#price").waitFor();await fits();
    await p.click("#editPrice");
    assert.equal(await p.innerText("#requestCount"),"2");
    await p.getByText("Approve",{exact:true}).first().click();
    await p.waitForFunction(()=>document.querySelector("#requestCount").textContent==="1");
    await p.getByText("Decline",{exact:true}).click();
    await p.getByText("No pending reseller requests.").waitFor();
    await p.locator('[data-list="sellers"]').click();
    await p.getByText("Next",{exact:true}).click();
    await p.locator("#peopleSearch").fill("Dara 99");
    await p.getByText("Manage",{exact:true}).click();
    await p.locator("#supervise").waitFor();await fits();
    await p.goto("https://test.invalid/reseller");
    await p.locator("#remaining").waitFor();await fits();
    assert.equal(await p.locator("#remaining").textContent(),"8");
    assert.match(await p.locator("#quote").textContent(),/11 slots .*1.50/);
    await p.locator("#quantity").fill("20");
    assert.match(await p.locator("#quote").textContent(),/22 slots .*3.00/);
    await p.locator("#new").click();await p.locator("#name").fill("New member");
    await p.locator("#limit").fill("2");await p.locator("#save").click();
    await p.locator("#link").waitFor();assert.ok(created);
    await p.locator("#hide").click();await p.getByText("Edit",{exact:true}).click();
    assert.equal(await p.locator("#name").inputValue(),"Sok Dara");
    assert.deepEqual(errors,[]);
    await p.close();console.log(width,"OK");
  }
}finally{await browser.close()}
