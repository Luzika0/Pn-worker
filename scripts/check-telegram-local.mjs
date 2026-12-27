import assert from "node:assert/strict";
import test from "node:test";
import {configure} from "./telegram-alerts.mjs";

const env={PORTAL_ORIGIN:"https://portal.invalid",TELEGRAM_BOT_USERNAME:"test_bot",
  TELEGRAM_BOT_TOKEN:"123:"+"a".repeat(32),TELEGRAM_WEBHOOK_SECRET:"w".repeat(32)};
const url=env.PORTAL_ORIGIN+"/api/portal/telegram/webhook";
test("checks portal authentication, leaves an existing webhook untouched and requires opt-in for changes",async()=>{
  let webhook="https://other.invalid/handler",registrations=0;
  const request=async(target,init)=>{
    const method=target.split("/").at(-1);
    assert.equal(init.redirect,"error");
    if(target===url){
      assert.equal(init.headers["X-Telegram-Bot-Api-Secret-Token"],env.TELEGRAM_WEBHOOK_SECRET);
      return Response.json({ok:true});
    }
    if(method==="getMe")return Response.json({ok:true,result:{username:"test_bot"}});
    if(method==="getWebhookInfo")return Response.json({ok:true,result:{url:webhook}});
    assert.equal(method,"setWebhook");
    const data=JSON.parse(init.body);
    assert.equal(data.secret_token,env.TELEGRAM_WEBHOOK_SECRET);
    assert.equal(data.drop_pending_updates,false);
    webhook=data.url;registrations++;
    return Response.json({ok:true,result:true});
  };
  await assert.rejects(configure(env,true,request),/Another webhook/);
  webhook="";
  await configure(env,false,request);
  assert.equal(registrations,0);
  await configure(env,true,request);
  assert.equal(registrations,1);
  assert.equal(webhook,url);
  await assert.rejects(configure(env,true,async target=>{throw Error(target)}),e=>!e.message.includes(env.TELEGRAM_BOT_TOKEN));
});
