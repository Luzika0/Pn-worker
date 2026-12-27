// Run with node --env-file=.dev.vars.deploy scripts/telegram-alerts.mjs [--apply].
// Never echo the bot URL, incoming webhook secret or API response.
import {pathToFileURL} from "node:url";

export async function configure(env, apply=false, request=fetch){
  const token=env.TELEGRAM_BOT_TOKEN?.trim();
  const name=env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/,"");
  const secret=env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const host=env.PORTAL_ORIGIN?.trim();
  if(!host||!/^https:\/\/[0-9a-z.-]+\/?$/i.test(host)||!name||!/^[a-z0-9_]{2,29}bot$/i.test(name)
    ||!token||!/^\d+:[\w-]{20,}$/.test(token)||!secret||!/^[\w-]{32,256}$/.test(secret))
    throw Error("Check PORTAL_ORIGIN and the three Telegram bot settings.");
  const url=new URL("/api/portal/telegram/webhook",host).href;
  async function post(target,body,headers={}){
    const res=await request(target,{method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
    if(!res.ok)throw Error();
    const json=await res.json();
    if(json.ok!==true)throw Error();
    return json.result;
  }
  const api=(method,body={})=>post("https://api.telegram.org/bot"+token+"/"+method,body);
  let me,info;
  try{
    me=await api("getMe");
    info=await api("getWebhookInfo");
  }catch{throw Error("Telegram check failed. Verify the bot token and network.");}
  if(me?.username?.toLowerCase()!==name.toLowerCase())throw Error("The bot token belongs to a different username.");
  if(typeof info?.url!=="string"||info.url&&info.url!==url)
    throw Error("Another webhook is already registered. Use a separate bot for alerts.");
  try{await post(url,{},{"X-Telegram-Bot-Api-Secret-Token":secret})}
  catch{throw Error("Portal webhook check failed. Deploy the configured Worker first.");}
  if(!apply)return info.url?"The expected webhook is registered.":"Checks passed. Add --apply to register the webhook.";
  try{
    if(await api("setWebhook",{url,secret_token:secret,allowed_updates:["message"],drop_pending_updates:false})!==true)
      throw Error();
    if((await api("getWebhookInfo"))?.url!==url)throw Error();
  }catch{throw Error("Telegram could not confirm the webhook.");}
  return "Webhook registered. Link a private chat in the PN-CAM dashboard.";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(await configure(process.env,process.argv.includes("--apply")))}
  catch(e){console.error(e.message);process.exitCode=1}
}
