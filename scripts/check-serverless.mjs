import {build} from "esbuild";
import {chromium} from "playwright";
import assert from "node:assert/strict";
const bundle=await build({entryPoints:["src/portal/serverless.ts"],bundle:true,write:false,platform:"node",format:"esm",loader:{".woff2":"dataurl"}});
const {serverPage}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH});
try{
  const page=await browser.newPage();
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const response=serverPage(),html=await response.text();
  const fixture={options:{rollout:0,adaptive:0,dns:true,cache:true,maxKiB:64,poolMiB:16,budgetGB:500,allowListedQuic:false,exceptionalTcp:true},version:0,live:125,accounts:25,slots:35,mix:{hours:24,udp:20e9,port443:19e9},daily:12,
    usage:{worker:1000,container:10,vps:0,routes:[]},instances:[{running:true}],history:null,plan:{mode:"Normal",remaining:123456789,forecast:12345},
    buffers:{reserved:0,peak:0,classes:{}},queues:{queued:0,high:0},routing:{hits:2,misses:1},dns:{hits:0,misses:0},circuits:0};
  await page.route("**/*",r=>{
    if(r.request().url().endsWith("/admin/infrastructure"))return r.fulfill({body:html,headers:Object.fromEntries(response.headers)});
    if(r.request().url().endsWith("/admin/serverless")){
      if(r.request().method()==="POST"){fixture.options=r.request().postDataJSON().options;fixture.version++}
      return r.fulfill({json:fixture});
    }
    return r.abort();
  });
  await page.goto("https://example.invalid/admin/infrastructure");
  await page.getByText("Open leases").waitFor({timeout:3000});
  await page.getByText("600.00 GB",{exact:true}).waitFor({timeout:3000});
  await page.getByText("Public IP slots",{exact:true}).waitFor({timeout:3000});
  for(const width of [280,320,390,768,1280]){
    await page.setViewportSize({width,height:800});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width));
  }
  page.on("dialog",d=>d.accept());
  await page.selectOption("#rollout","1");
  await page.click("#save");
  await page.getByText(/Revision 1/).waitFor({timeout:3000});
  assert.equal(fixture.options.rollout,1);
  assert.deepEqual(errors,[]);
  console.log("Serverless dashboard, 280–1280 px, save and refresh passed");
}finally{await browser.close()}
