import {checkCheckout} from "./check-checkout.mjs";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {chromium} from "playwright";
import QR from "qrcode-generator";
const bundle=await build({entryPoints:["src/portal/reseller-page.ts"],bundle:true,write:false,platform:"node",format:"esm",loader:{".woff2":"dataurl"}});
const {resellerPage}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const cardBundle=await build({entryPoints:["src/portal/customer-card-page.ts"],bundle:true,write:false,platform:"node",format:"esm",loader:{".woff2":"dataurl"}});
const {customerCardPage}=await import("data:text/javascript;base64,"+Buffer.from(cardBundle.outputFiles[0].contents).toString("base64"));
const code=QR(0,"M"), link="vless://example.invalid:443?security=tls&type=ws#"+ "a".repeat(100);
code.addData(link);code.make();
const image=code.createDataURL(4,16);
const checkout="https://khpay.site/pay/txn_mock";
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH});
try{
  await checkCheckout(browser);
  for(const [width,height] of [[280,500],[320,568],[375,350],[390,844],[731,740],[768,1024],[844,390],[1280,720]]){
    const p=await browser.newPage({viewport:{width,height},isMobile:width<1000,hasTouch:width<1000});
    const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    p.on("dialog",d=>d.accept());
    p.setDefaultTimeout(3500);
    let created=false,order,inline=false,checks=0,orders=0;
    const directory={price:{cents:15,revision:0},members:Array.from({length:123},(_,i)=>({owner:String(i+1),enabled:1,name:"Dara "+i,cents:15,custom:0,price_revision:0,purchased:11,allocated:3}))};
    directory.members[99].name+="A".repeat(64);
    Object.assign(directory.members[101],{name:"Dara សុខ",owner:"12345678901234567890",shortfall_cents:65,custom:1,cents:13,allocated:11});
    Object.assign(directory.members[102],{enabled:0,allocated:12});
    directory.members[103].shortfall_cents=150;
    directory.members.push({name:"Applicant",owner:"240",enabled:null,request_id:"request-1",requested_at:1798086600});
    directory.members.push({name:"Another member",owner:"241",enabled:null,request_id:"request-2",requested_at:1798086700});
    const data={...directory,usage:{month:"2026-12",bytes:2.9e9,today:"2026-12-27",days:[{day:"2026-12-02",bytes:1e9},{day:"2026-12-25",bytes:1.2e9},{day:"2026-12-27",bytes:7e8}]},enabled:1,purchased:11,allocated:3,checkout:true,orders:[],history:[{action:"Created",name:"Sok Dara",ip_limit:3,occurred_at:1798086600}],customers:[{expires_at:Math.floor(Date.now()/1000)+3600,name:"Sok Dara",handle:"11111111-1111-4111-8111-111111111111",blocked:0,ip_limit:3,quota_bytes:5000000000,used:0,live:2,revision:1}]};
    let presence=2;
    const t=Math.floor(Date.now()/1000);
    const handle=data.customers[0].handle,cardPage="https://test.invalid/card/"+handle;
    let key="1".repeat(64),cardUrl=cardPage+"#"+key,connects=0,reads=0,branding={cardName:"",revision:0};
    await p.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async v=>window.copied=v}}));
    data.billing={credit_cents:75,lifetime:0,confirmed:11,monthly:11,observed:t,first_day:t-2000000,
      following:t+86400,max_cents:null,invoices:[{due_at:t+86400,paid:0,quantity:10}],
      charges:[{quantity:5,charged_at:t-300,ends_at:t+86400,unit_cents:15,method:"auto"}]};
    await p.route("**/*",async route=>{
      const r=route.request(),path=new URL(r.url()).pathname;
      if(path==="/card/"+handle){
        const response=customerCardPage();
        return route.fulfill({body:await response.text(),headers:Object.fromEntries(response.headers)});
      }
      if(path==="/api/portal/reseller/card-settings"){
        if(r.method()==="PUT"){
          const {cardName,revision}=r.postDataJSON();
          assert.equal(revision,branding.revision);branding={cardName,revision:revision+1}
        }
        return route.fulfill({json:branding})
      }
      if(path==="/api/portal/customer-card"){
        const body=r.postDataJSON();
        assert.equal(r.method(),"POST");assert.equal(body.handle,handle);
        assert.equal(r.headers()["origin"],"https://test.invalid");
        assert.equal(r.headers()["cookie"],undefined);
        assert.ok(!r.url().includes(key));
        if(body.token!==key)return route.fulfill({status:404,json:{error:"Missing"}});
        reads++;if(body.connect)connects++;
        return route.fulfill({json:{name:"<b>Sok</b> "+"x".repeat(50),status:"active",asOf:t,expiresAt:t+86400*5,
          activeIps:1,assignedIps:4,fundedIps:3,usableIps:3,availableIps:2,remainingBytes:1500000000,limitBytes:2000000000,
          cardName:branding.cardName,usedBytes:500000000,directAvailable:true,...(body.connect?{profile:body.direct?
            {image,link:link+"-direct",server:"East"}:{image,link}}:{})}});
      }
      if(path.endsWith("/presence")){
        assert.equal(r.method(),"GET");
        return presence<0?route.fulfill({status:503,json:{error:"Unavailable"}}):
          route.fulfill({json:{customers:[{handle,live:presence}]}});
      }
      if(path.endsWith("/card")){
        if(r.method()==="POST"){
          assert.equal(r.postDataJSON().token,key);key="2".repeat(64);cardUrl=cardPage+"#"+key;
        }
        return route.fulfill({json:{name:"New member",cardUrl}});
      }
      if(r.url()===checkout)return route.fulfill({contentType:"text/html",body:"Mock QR checkout"});
      if(path==="/api/portal/reseller/orders"&&r.method()==="POST"){
        orders++;order=r.postDataJSON();
        return route.fulfill({json:{payment_url:checkout,transaction_id:"txn_mock",...(inline?{id:"mock",
          amountCents:150,expires_in:180,qrImage:image}:{})}});
      }
      if(path==="/api/portal/reseller/orders/mock/check"){
        return route.fulfill({json:++checks===1?{state:"pending"}:{state:"paid",quantity:10,bonus:1}});
      }
      if(path==="/admin/resellers"||path==="/reseller"){
        const response=resellerPage(path.startsWith("/admin"));
        return route.fulfill({body:await response.text(),headers:Object.fromEntries(response.headers)});
      }
      if(path==="/api/portal/reseller/billing"){
        const b=r.postDataJSON();
        assert.equal(b.revision,0);
        if(b.action==="buy"){
          assert.equal(b.quantity,1);assert.equal(b.until,data.billing.following);
          data.billing.credit_cents-=15;data.purchased++;data.billing.invoices[0].quantity++
        }else{
          assert.equal(b.action,"enable");data.billing.max_cents=15
        }
        return route.fulfill({json:{enabled:true}})
      }
      if(path==="/api/portal/admin/resellers/100/price"&&r.method()==="PUT"){
        const {cents,defaultRevision,revision}=r.postDataJSON(),m=directory.members[99];
        assert.equal(revision,m.price_revision);assert.equal(defaultRevision,0);
        assert.ok(cents===null||cents===13);
        m.cents=cents??15;m.custom=Number(cents!=null);m.price_revision=cents===null?"reset":"custom";
        return route.fulfill({json:{ok:true}})
      }
      if(path.endsWith("/customers/renew")){
        assert.deepEqual(r.postDataJSON(),{days:30,customers:[{handle:data.customers[0].handle,revision:1}]});
        data.customers[0].expires_at+=30*86400;
        return route.fulfill({json:{renewed:1}})
      }
      if(path.endsWith("/customers")){
        const b=r.postDataJSON();
        assert.equal(b.name,"New member");assert.equal(b.ipLimit,2);created=true;
        return route.fulfill({json:{handle,cardUrl}});
      }
      if(r.method()==="PATCH"&&path==="/api/portal/admin/resellers"){
        const {owner,decision,requestId}=r.postDataJSON();
        const m=directory.members.find(a=>a.owner===owner);
        assert.equal(requestId,m.request_id);
        if(decision==="approve"){m.enabled=1;m.request_id=null}
        else {assert.equal(decision,"decline");m.declined_at=1798086800}
        return route.fulfill({json:{owner}})
      }
      if(path.endsWith("/config"))return route.fulfill({json:{image,link}});
      return route.fulfill({json:path==="/api/portal/admin/resellers"?directory:data});
    });
    const fits=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth)<=width,"overflow at "+width);
    async function checkDialog(...ids){
      const failures=await p.evaluate(ids=>{
        const dialog=document.querySelector("dialog[open]");
        const box=dialog.getBoundingClientRect(),v=window.visualViewport;
        const failed=[];
        if(box.left<0||box.right>v.width||box.top<v.offsetTop||box.bottom>v.offsetTop+v.height)failed.push("dialog bounds");
        const body=dialog.querySelector(".dialogBody");
        if(body.scrollWidth>body.clientWidth)failed.push("horizontal scroll");
        for(const id of ids){
          const control=document.getElementById(id),r=control.getBoundingClientRect();
          const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          if(!control.contains(hit)||r.left<box.left||r.right>box.right||r.top<box.top||r.bottom>box.bottom)failed.push(id);
        }
        return failed;
      },ids);
      assert.deepEqual(failures,[],"clipped controls at "+width+"x"+height+": "+failures.join(", "));
    }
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
    await p.locator('[data-list="all"]').click();
    if(width<=760)await p.click("#peopleMore");
    await p.selectOption("#peopleStatus","declined");
    assert.equal(await p.locator("#people .row").count(),1);
    assert.match(await p.innerText("#people"),/Another member/);
    await p.locator('[data-list="sellers"]').click();
    assert.equal(await p.inputValue("#peopleStatus"),"");
    await p.click("#lowWallet");await fits();
    assert.equal(await p.locator("#people .row").count(),2);
    await p.selectOption("#peopleSort","gap");
    assert.match(await p.locator("#people .row").first().innerText(),/short \$1.50/);
    await p.selectOption("#peopleRate","custom");await p.selectOption("#peopleSlots","full");
    await p.fill("#peopleSearch","  សុខ  DARA  ");
    assert.match(await p.innerText("#peopleResults"),/^1 match/);
    assert.match(await p.innerText("#people"),/short \$0.65/);
    await p.fill("#peopleSearch","12345678901234567890");
    assert.equal(await p.locator("#people .row").count(),1);
    await p.selectOption("#peopleStatus","suspended");
    assert.match(await p.innerText("#people"),/No matches/);
    await p.click("#resetPeople");assert.equal(await p.inputValue("#peopleSearch"),"");
    assert.equal(await p.getAttribute("#lowWallet","aria-pressed"),"false");
    await p.selectOption("#peopleStatus","suspended");await p.selectOption("#peopleSlots","short");
    assert.equal(await p.locator("#people .row").count(),1);
    assert.match(await p.innerText("#people"),/Dara 102/);
    await p.click("#resetPeople");
    await p.getByText("Next",{exact:true}).click();
    assert.match(await p.innerText("#peopleResults"),/^11–20/);
    await p.locator("#peopleSearch").fill("Dara 99");
    await p.getByText("Price",{exact:true}).click();
    await checkDialog("rateInput","closeRate","saveRate");
    await p.fill("#rateInput","0.13");assert.match(await p.innerText("#sampleRate"),/1.30/);
    await p.click("#saveRate");await p.getByText("$0.13/IP · Custom",{exact:true}).waitFor();await fits();
    await p.getByText("Price",{exact:true}).click();
    await checkDialog("rateInput","resetRate","saveRate");await p.click("#resetRate");
    await p.getByText("$0.15/IP · Default",{exact:true}).waitFor();
    await p.getByText("Manage",{exact:true}).click();
    await p.locator("#supervise").waitFor();await fits();
    const task=async key=>{await p.click('[data-tab="'+key+'"]');await p.locator("#view-"+key).waitFor();await fits()};
    await task("renew");
    assert.equal(await p.locator("#billing button:visible").count(),0);
    assert.equal(await p.locator("#coverNow").isVisible(),false);
    await task("wallet");assert.equal(await p.locator("#funding").isVisible(),false);
    assert.equal(await p.locator('[data-tab="buy"]').isVisible(),false);
    await p.click("#all");await p.locator("#people .row").first().waitFor();
    assert.equal(await p.inputValue("#peopleSearch"),"Dara 99");
    assert.equal(await p.locator("#people .row").count(),1);
    await p.goto("https://test.invalid/reseller");
    await p.locator("#remaining").waitFor();await fits();
    assert.equal(await p.locator("#remaining").textContent(),"8 available");
    assert.match(await p.innerText("#nextBill"),/1.50/);
    assert.equal(await p.locator("#view-renew").isVisible(),true);
    assert.match(await p.innerText("#coverageTitle"),/Wallet short by \$0.75/);
    assert.match(await p.innerText("#coverageDetail"),/Manual renewal/);
    assert.equal(await p.locator("#coverageMeter").evaluate(el=>el.position),0.5);
    await p.click("#coverNow");await fits();
    assert.equal(await p.inputValue("#fundQty"),"0.75");
    assert.match(await p.innerText("#fundForecast"),/Full renewal covered/);
    await p.fill("#fundQty","0.74");assert.match(await p.innerText("#fundForecast"),/0.01 still needed/);
    await p.fill("#fundQty","1.00");assert.match(await p.innerText("#fundForecast"),/0.25 left after renewal/);
    await p.click("#quickUsage");
    assert.match(await p.innerText("#monthlyData"),/2.90 GB in 2026-12/);
    assert.match(await p.innerText("#trafficSummary"),/1.90 GB/);
    await p.selectOption("#trafficPeriod","30");assert.match(await p.innerText("#trafficSummary"),/2.90 GB/);
    await p.click("#dailyUsage summary");assert.equal(await p.locator("#dailyRows .line").count(),30);
    await fits();await p.locator("#usageStats button").first().click();
    assert.equal(await p.locator("#customerFilter").inputValue(),"online");
    await p.evaluate(()=>document.fonts.ready);
    await p.click("#quickWallet");await fits();
    assert.match(await p.innerText("#fundPay"),/0.75/);
    await p.locator("#fundQty").fill("3.00");
    await p.click("#shortfall");assert.equal(await p.locator("#fundQty").inputValue(),"0.75");
    await p.locator("#fundQty").fill("2.25");
    assert.match(await p.innerText("#fundPay"),/2.25/);
    await p.click("#billAction");
    await p.click("#toWallet");assert.equal(await p.locator("#fundQty").inputValue(),"0.75");
    await task("renew");
    await p.getByText("Enable auto-renew",{exact:true}).click();
    await p.getByText("Stop auto-renew").waitFor();await fits();
    assert.match(await p.innerText("#billNotice"),/Add \$0.75/);
    const term=p.locator(".term").first();
    assert.ok(await term.getByText("Renew with wallet").isDisabled());
    await term.getByText("Use wallet balance for 5 paid IPs").click();
    assert.ok(await term.getByText("Renew with wallet").isEnabled());
    assert.match(await term.innerText(),/5 slots for \$0.75/);
    await fits();
    await task("buy");
    const pay=p.getByRole("button",{name:"Pay with QR code",exact:true});
    const inputBox=await p.locator("#quantity").boundingBox(),payBox=await pay.boundingBox();
    assert.equal(payBox.height,inputBox.height);
    if(width>=320){
      assert.equal(payBox.y,inputBox.y,"payment button alignment at "+width);
      assert.ok(payBox.x>inputBox.x+inputBox.width);
    }else{
      assert.equal(payBox.width,inputBox.width);
      assert.ok(payBox.y>inputBox.y+inputBox.height);
    }
    assert.ok(await pay.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight));
    assert.equal(await p.locator("#quantity").inputValue(),"1");
    assert.match(await p.innerText("#quote"),/1 slot · \$0.15/);
    assert.match(await p.innerText("#afterBuy"),/11 → 12 slots · 9 available/);
    assert.equal(await p.locator("#walletBuy.primary").count(),1);
    assert.match(await p.innerText("#purchaseImpact"),/0.60.*1.05.*1.65/);
    await p.locator("#walletBuy").click();
    await p.getByText("IPs added from your wallet.").waitFor();
    assert.equal(await p.locator("#remaining").textContent(),"9 available");
    assert.match(await p.innerText("#creditInfo"),/0.60/);
    assert.match(await p.innerText("#coverageTitle"),/short by \$1.05/);
    assert.match(await p.innerText("#coverageDetail"),/Auto-renew will wait/);
    await p.locator("#quantity").fill("10");
    assert.ok(await p.locator("#walletBuy").isDisabled());
    assert.equal(await p.locator("#pay.primary").count(),1);
    assert.match(await p.locator("#quote").textContent(),/11 slots .*1.50/);
    await p.locator("#quantity").fill("20");
    assert.match(await p.locator("#quote").textContent(),/22 slots .*3.00/);
    await task("customers");
    await p.click('[data-connection=""]');
    const status=p.locator("#customers .connection");
    assert.equal(await status.innerText(),"Online");
    await p.click("#selectPage");await p.waitForSelector("#bulkForm");
    presence=0;await p.click("#presenceRefresh");
    await status.filter({hasText:"Offline"}).waitFor();
    assert.ok(await p.locator("#customers input").isChecked());
    assert.equal(await p.innerText("#onlineTotal"),"0");
    assert.match(await p.innerText("#customers"),/Plan active/);
    await fits();await p.click('[data-connection="online"]');
    assert.equal(await p.locator("#customers .row").count(),0);
    await p.click('[data-connection="offline"]');
    assert.equal(await status.innerText(),"Offline");
    presence=-1;await p.click("#presenceRefresh");
    await p.waitForSelector('#presenceTime[data-stale="true"]');
    assert.equal(await status.innerText(),"Offline");
    presence=2;await p.click("#presenceRefresh");
    await p.waitForSelector('#presenceTime[data-stale="false"]');
    assert.equal(await p.locator("#customers .row").count(),0);
    await p.click('[data-connection=""]');await fits();
    await p.click("#cardSettings summary");
    await p.fill("#brandName","A".repeat(48));await fits();
    await p.click("#brandReset");assert.equal(await p.inputValue("#brandName"),"");
    await p.fill("#brandName","មេឃ VPN");assert.equal(await p.innerText("#brandSample"),"មេឃ VPN");
    await p.click("#brandSave");await p.locator("#brandNote").filter({hasText:"Saved."}).waitFor();
    await p.click("#cardSettings summary");
    if(width<=760)await p.click("#customerMore");
    await p.fill("#search","dArA  SOK");await p.selectOption("#customerIPs","few");
    await p.selectOption("#customerFilter","today");await fits();
    assert.equal(await p.locator("#customers .row").count(),1);
    await p.click("#selectPage");await p.waitForSelector("#bulkForm");
    await p.selectOption("#customerIPs","many");
    assert.ok(await p.isHidden("#bulkForm"));
    assert.equal(await p.locator("#customers .row").count(),0);
    await p.click("#resetCustomers");
    assert.equal(await p.inputValue("#customerIPs"),"");
    assert.equal(await p.inputValue("#search"),"");
    assert.equal(await p.locator("#customers .row").count(),1);
    await p.selectOption("#customerFilter","expired");
    await p.getByText("No matching customers.").waitFor();
    await p.selectOption("#customerFilter","soon");
    await p.click("#selectPage");await p.waitForSelector("#bulkForm");await fits();
    await p.click("#renewSelected");await p.getByText("Renewed 1 customer(s).").waitFor();
    await p.selectOption("#customerFilter","");
    await p.click("#activity summary");await p.getByText("Created · Sok Dara").waitFor();await fits();
    await p.locator("#new").click();await checkDialog("close","name","save");
    await p.locator("#name").fill("New member");
    await p.locator("#limit").fill("2");await p.locator("#save").click();
    await p.locator("#copyCard").waitFor();assert.ok(created);
    const oldCard=cardUrl;
    assert.equal(await p.inputValue("#cardUrl"),cardUrl);
    await p.click("#copyCard");
    assert.equal(await p.evaluate(()=>window.copied),cardUrl);
    await p.click("#rotateCard");
    await p.getByText(/Link replaced/).waitFor();
    assert.notEqual(oldCard,cardUrl);assert.equal(await p.getAttribute("#openCard","href"),cardUrl);
    await p.click("#showVpn");await p.locator("#link").waitFor();
    await p.locator("#qr").evaluate(img=>img.decode());
    for(const id of ["qr","link","copy"]){
      await p.locator("#"+id).scrollIntoViewIfNeeded();
      await checkDialog("hide",id);
    }
    await p.locator("#hide").click();await p.getByText("Edit",{exact:true}).click();
    assert.equal(await p.locator("#name").inputValue(),"Sok Dara");
    await checkDialog("close","name","remove","save");
    if(width===390){
      // Simulate a keyboard that shrinks and pans only the visual viewport.
      await p.focus("#gb");
      await p.evaluate(()=>{
        Object.defineProperties(visualViewport,{height:{value:300,configurable:true},offsetTop:{value:45,configurable:true}});
        visualViewport.dispatchEvent(new Event("resize"));
      });
      await checkDialog("close","gb","remove","save");
      await p.evaluate(()=>{
        delete visualViewport.height;delete visualViewport.offsetTop;
        visualViewport.dispatchEvent(new Event("resize"));
      });
      await checkDialog("close","gb","remove","save");
    }
    await p.click("#close");
    await p.locator("#new").click();await checkDialog("name","save");
    await p.click("#close");
    // An overdue invoice must not hide a different upcoming renewal.
    data.billing.invoices.unshift({due_at:t-5*86400,quantity:3,paid:1});
    await p.click("#refresh");await p.getByText(/Unpaid IPs locked · \$0.30/).waitFor();
    await p.click("#coverNow");assert.equal(await p.inputValue("#fundQty"),"1.05");
    data.billing.credit_cents=165;
    await p.click("#refresh");await p.getByText(/Wallet covers \$1.65/).waitFor();
    assert.equal(await p.locator("#coverNow").isVisible(),false);
    await task("buy");await p.locator("#quantity").fill("10");
    data.billing.invoices.push({due_at:t+31*86400,quantity:10,paid:0});
    data.billing.coverage=[{ends_at:t+31*86400,slots:11,quantity:10}];
    await p.click("#refresh");await task("renew");
    await p.getByText(/11 slots funded until/).waitFor();
    assert.equal(await p.locator("#terms article").count(),3);
    await task("buy");await p.locator("#quantity").fill("10");
    const beforeQR=orders;inline=true;
    await pay.click();await p.locator("#checkout[open]").waitFor();await fits();
    await checkDialog("dismissQR","verifyQR","hostedQR");
    await p.click("#verifyQR");await p.getByText(/Payment pending\./).waitFor();
    assert.equal(await p.innerText("#qrAmount"),"$1.50");
    if(width===390){
      await p.evaluate(()=>{
        document.dispatchEvent(new Event("visibilitychange"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await p.getByText(/Payment verified. 11 slots added/).waitFor();
      assert.equal(checks,2);
      await task("buy");await p.locator("#quantity").fill("10");
    }else await p.click("#dismissQR");
    await p.locator("#checkout").waitFor({state:"hidden"});
    await p.waitForFunction(()=>!document.getElementById("paymentQR").hasAttribute("src"));
    assert.equal(orders,beforeQR+1);
    inline=false;
    await pay.click();await p.waitForURL(checkout);
    assert.deepEqual(order,{quantity:10,revision:0});
    assert.deepEqual(errors,[]);
    await p.context().addCookies([{name:"session",value:"fixture",url:"https://test.invalid"}]);
    await p.goto(cardPage);await p.getByText(/incomplete or no longer works/).waitFor();
    assert.equal(reads,0);
    await p.goto(oldCard);await p.getByText(/incomplete or no longer works/).waitFor();
    await p.goto(cardUrl);await p.locator("#card").waitFor();await fits();
    assert.equal(await p.innerText("#cardBrand"),"មេឃ VPN");
    assert.match(await p.title(),/មេឃ VPN/);assert.doesNotMatch(await p.innerText("body"),/PN-CAM/i);
    assert.equal(await p.innerText("#remaining"),"1.5 GB");
    assert.equal(await p.innerText("#days"),"5 days left");
    assert.equal(await p.innerText("#ips"),"1 / 3");
    assert.equal(await p.locator("#name b").count(),0);
    assert.equal(await p.inputValue("#link"),"");assert.equal(connects,0);
    await p.click("#connect");await p.locator("#connection").waitFor();
    await p.locator("#qr").evaluate(img=>img.decode());
    assert.equal(await p.inputValue("#link"),link);assert.equal(connects,1);
    await p.click("#copy");assert.equal(await p.evaluate(()=>window.copied),link);
    await p.click("#language");await fits();assert.equal(await p.getAttribute("html","lang"),"km");
    await p.click("#language");await p.click("#refresh");await p.locator("#card").waitFor();
    assert.equal(await p.inputValue("#link"),"");assert.equal(await p.getAttribute("#qr","src"),null);
    assert.equal(reads,3);assert.equal(connects,1);
    await p.click("#direct");await p.locator("#connection").waitFor();
    assert.equal(await p.inputValue("#link"),link+"-direct");assert.equal(connects,2);
    assert.match(await p.innerText("#scan"),/East/);await fits();
    await p.click("#connect");assert.equal(await p.inputValue("#link"),"");
    await p.goto(oldCard);await p.getByText(/incomplete or no longer works/).waitFor();
    assert.equal(await p.isVisible("#card"),false);assert.equal(await p.innerText("#name"),"");
    assert.deepEqual(errors,[]);
    await p.close();console.log(width,"OK");
  }
}finally{await browser.close()}
