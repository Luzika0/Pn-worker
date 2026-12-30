import {countEvent,sampleDiagnostic} from "./network/diagnostics";
import {config} from "./network/serverless";
import {monitor} from "./fleet/monitor";
import {configured as fleetEnabled} from "./fleet/model";
import {paymentRoute} from "./fleet/payment";
import {routingTable} from "./fleet/routing";
import {publicOffer} from "./portal/trial-offer";
import {landingPage} from "./portal/landing";
import {vpnHosts} from "./portal/accounts";
import {canonicalIp} from "./security/destination";
import {serve} from "./network/gateway";
import {checkDatabase, databaseReason} from "./network/database";
import {sha256} from "./portal/crypto";
export {AccountShard} from "./network/shard";
export { PnRelay } from "./relay-container";
import { handlePortal, reconcilePortal, type PortalEnv } from "./portal/http";

import {relayName,type NetworkOptions} from "./network/tuning";

interface Env extends PortalEnv,NetworkOptions {ACCOUNT_BATCHING?:string}
function primaryRelay(ctx?:ExecutionContext){
  if(!ctx)throw Error("Missing Worker context");
  const ns=(ctx.exports as unknown as {PnRelay:DurableObjectNamespace<import("./relay-container").PnRelay>}).PnRelay;
  return ns.getByName(relayName(""));
}
function forPortal(env:Env,ctx?:ExecutionContext):PortalEnv{
  if((!fleetEnabled(env)&&env.SERVERLESS_V3!=="true")||!env.PORTAL_DB)return env;
  return {...env,relayStatus:async()=>{
    if(!ctx)throw Error("Missing Worker context");
    const ns=(ctx.exports as unknown as {PnRelay:DurableObjectNamespace<import("./relay-container").PnRelay>}).PnRelay;
    const n=/^(?:[1-9]|1[0-6])$/.test(env.RELAY_INSTANCE_COUNT??"")?Number(env.RELAY_INSTANCE_COUNT):1;
    return Promise.all(Array.from({length:n},(_,i)=>ns.getByName(relayName("")+(i?"-"+i:"")).runtimeStatus().catch(()=>null)));
  },paymentRoute:paymentRoute(async()=>{
    if(env.SERVERLESS_V3==="true"){
      const state=await config(env.PORTAL_DB!);
      if(state.options.rollout===100||!fleetEnabled(env))return state.table;
    }
    return routingTable(env.PORTAL_DB!);
  },()=>primaryRelay(ctx))};
}
const json=(data:object,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});

let hosts:{base:string;extra?:string;origins:Set<string>}|undefined;
function allowedOrigin(base:string,extra:string|undefined,origin:string){
  if(!hosts||hosts.base!==base||hosts.extra!==extra)
    hosts={base,extra,origins:new Set(vpnHosts(base,extra).map(h=>"https://"+h))};
  return hosts.origins.has(origin);
}
export default {
  async scheduled(_controller:ScheduledController,env:Env,ctx?:ExecutionContext):Promise<void>{
    await Promise.all([reconcilePortal(forPortal(env,ctx)),env.PORTAL_DB?(async()=>{
      if(env.SERVERLESS_V3==="true"&&(!fleetEnabled(env)||(await config(env.PORTAL_DB!,true)).options.rollout===100))return;
      await monitor(env.PORTAL_DB!,env);
    })().catch(()=>console.warn("[Fleet] monitor unavailable")):undefined])
  },
  async fetch(request:Request,env:Env,ctx?:ExecutionContext):Promise<Response>{
    const relay=(uuid:string,primary=false,alternate=false)=>{
      if(primary)return primaryRelay(ctx);
      if(!ctx)throw Error("Missing Worker context");
      return (ctx.exports as unknown as {PnRelay:DurableObjectNamespace<import("./relay-container").PnRelay>}).PnRelay.getByName(relayName(uuid,env.RELAY_INSTANCE_COUNT,alternate));
    };
    const configured=env.GATEWAY_MODE==="managed"&&!!env.PORTAL_DB&&!!env.PORTAL_ORIGIN&&!!ctx;
    const {pathname:path,origin}=new URL(request.url);
    const direct=path.match(/^\/api\/portal\/nodes\/([a-f0-9]{24})\/direct$/);
    if(direct)return json({error:"Use your regular profile"},403);
    if(path==="/admin/infrastructure"||path==="/reseller"||path==="/admin/resellers"||path==="/admin"||path==="/admin/"||path==="/portal"||path==="/portal/"||path.startsWith("/api/portal/")||path.startsWith("/card/"))
      return handlePortal(request,forPortal(env,ctx),()=>primaryRelay(ctx).probe());
    if(path==="/"&&(request.method==="GET"||request.method==="HEAD")){
      const accept=request.headers.get("Accept")??"";
      if(!accept.includes("application/json")||accept.includes("text/html")){
        const page=landingPage(env.PORTAL_ORIGIN,request.method==="HEAD",await publicOffer(env.PORTAL_DB));
        page.headers.set("Vary","Accept");
        return page;
      }
    }
    if(path==="/"||path==="/health"){
      const status=json({name:"Pn-worker",status:"healthy",version:"0.4.2"});
      if(path==="/")status.headers.set("Vary","Accept");
      return status;
    }
    if(path==="/ready"&&configured){
      try {
        await checkDatabase(env.PORTAL_DB!);
        return json({ready:true,mode:"managed",relay:"on-demand"});
      } catch(error) {
        const reason=databaseReason(error);
        console.error("[VPN Gateway] readiness",reason);
        return json({ready:false,reason},503);
      }
    }
    if(path==="/ready")return json({ready:false,reason:"Shared admission and trusted Container relay are not configured"},503);
    if(path.startsWith("/hybrid/"))return json({error:"Use your regular profile"},410);
    if(path==="/vless"||path==="/ws"){
      if(request.headers.get("upgrade")?.toLowerCase()!=="websocket")return json({error:"websocket_required"},426);
      countEvent("upgradeAttempts");
      if(configured&&request.method==="GET"&&allowedOrigin(env.PORTAL_ORIGIN!,env.VPN_CUSTOM_DOMAINS,origin)){
        const ip=canonicalIp(request.headers.get("CF-Connecting-IP")??"");
        if(!ip)return json({error:"missing_ip"},403);
        const [client,server]=Object.values(new WebSocketPair());
        const shard=env.ACCOUNT_BATCHING==="true"?async(uuid:string)=>{
          const ns=(ctx!.exports as unknown as {AccountShard:DurableObjectNamespace<import("./network/shard").AccountShard>}).AccountShard;
          return ns.getByName(await sha256(uuid));
        }:undefined;
        ctx!.waitUntil(serve(server,env.PORTAL_DB!,ip,relay,request.headers.get("Sec-WebSocket-Protocol"),env,String(request.cf?.colo??""),shard).catch(()=>{try{server.close(1011,"Unavailable");}catch{}}));
        const response=new Response(null,{status:101,webSocket:client});
        countEvent("upgradeAccepted");
        return response;
      }
      const colo=String(request.cf?.colo??"");
      const suppressed=sampleDiagnostic("upgrade-unavailable");
      if(suppressed!==undefined)console.warn("[VPN Gateway] upgrade unavailable",{suppressed,
        colo:/^[A-Z]{3}$/.test(colo)?colo:"unknown",
        reason:!configured?"configuration":request.method!=="GET"?"method":"origin",status:503
      });
      return json({error:"gateway_unavailable",message:"Live VPN gateway remains disabled until shared admission and relay verification"},503);
    }
    return json({error:"not_found"},404);
  }
} satisfies ExportedHandler<Env>;
