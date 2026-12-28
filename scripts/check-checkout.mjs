import {build} from "esbuild";
import assert from "node:assert/strict";

// Real browser, synthetic data only. Hold the order response open to check
// focus, duplicate clicks and the cold-start message without buying a QR.
export async function checkCheckout(browser){
  const bundle=await build({entryPoints:["src/portal/ui.ts"],bundle:true,write:false,platform:"node",
    format:"esm",loader:{".woff2":"dataurl",".svg":"text"}});
  const {customerPage}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  const page=await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  page.setDefaultTimeout(5000);
  const errors=[],hold=Promise.withResolvers();
  let attempts=0;
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.url()==="https://khpay.site/pay/txn_fixture")return route.fulfill({body:"Fixture",contentType:"text/html"});
    if(path==="/portal"){
      const res=customerPage();
      return route.fulfill({body:await res.text(),headers:Object.fromEntries(res.headers)});
    }
    if(path==="/api/portal/me")return route.fulfill({json:{name:"Sample",status:"No subscription",orders:[],
      plans:[{id:"14d",label:"14 days",days:14,cents:89}],trial:{available:false},paymentsEnabled:true}});
    if(path==="/api/portal/orders"){
      if(++attempts===1){
        await hold.promise;
        return route.fulfill({status:503,json:{error:"No new QR was requested."}});
      }
      return route.fulfill({json:{transaction_id:"txn_fixture",payment_url:"https://khpay.site/pay/txn_fixture"}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto("https://shop.invalid/portal");
  const pay=page.locator("#plans button").first();
  await pay.waitFor();assert.equal(attempts,0);
  await pay.click();
  await page.locator("#paymentWait[open]").waitFor();
  await page.keyboard.press("Escape");
  await page.getByText(/few seconds to start/).waitFor();
  assert.equal(await pay.isDisabled(),true);
  assert.ok(await page.locator("#paymentWait").evaluate(d=>d.scrollWidth<=d.clientWidth));
  assert.equal(attempts,1);
  hold.resolve();
  await page.getByText("No new QR was requested.").first().waitFor();
  await page.click("#paymentBack");
  await page.locator("#paymentWait").waitFor({state:"hidden"});
  await page.click("#lang");
  assert.equal(await page.locator("html").getAttribute("lang"),"km");
  await pay.click();
  await page.waitForURL("https://khpay.site/pay/txn_fixture");
  assert.equal(attempts,2);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("Customer checkout waiting, error recovery and hosted QR OK");
}
