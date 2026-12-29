import {monitor} from "./fleet/monitor";
import {automaticUpgrade,isTicket,hybridUpgrade,type HybridFallback} from "./fleet/hybrid";
import {authorizeDirect} from "./fleet/direct";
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
  if(!fleetEnabled(env)||!env.PORTAL_DB)return env;
  return {...env,paymentRoute:paymentRoute(()=>routingTable(env.PORTAL_DB!),()=>primaryRelay(ctx))};
}
const json=(data:object,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});

export default {
  async scheduled(_controller:ScheduledController,env:Env,ctx?:ExecutionContext):Promise<void>{
    await Promise.all([reconcilePortal(forPortal(env,ctx)),env.PORTAL_DB?monitor(env.PORTAL_DB,env).catch(()=>console.warn("[Fleet] monitor unavailable")):undefined])
  },
  async fetch(request:Request,env:Env,ctx?:ExecutionContext):Promise<Response>{
    const relay=(uuid:string,primary=false)=>{
      if(primary)return primaryRelay(ctx);
      if(!ctx)throw Error("Missing Worker context");
      return (ctx.exports as unknown as {PnRelay:DurableObjectNamespace<import("./relay-container").PnRelay>}).PnRelay.getByName(relayName(uuid,env.RELAY_INSTANCE_COUNT));
    };
    const configured=env.GATEWAY_MODE==="managed"&&!!env.PORTAL_DB&&!!env.PORTAL_ORIGIN&&!!ctx;
    const {pathname:path,origin}=new URL(request.url);
    const direct=path.match(/^\/api\/portal\/nodes\/([a-f0-9]{24})\/direct$/);
    if(direct){
      if(!configured||origin!==env.PORTAL_ORIGIN)return json({error:"Unavailable"},403);
      const node=await authorizeDirect(request,env.PORTAL_DB!,env,direct[1]).catch(()=>null);
      if(!node)return json({error:"Unavailable"},403);
      const [client,server]=Object.values(new WebSocketPair());
      ctx!.waitUntil(serve(server,env.PORTAL_DB!,node.ip,relay,null,env,String(request.cf?.colo??""),undefined,node)
        .catch(()=>{try{server.close(1011,"Unavailable")}catch{}}));
      return new Response(null,{status:101,webSocket:client});
    }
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
    const hybrid=path.match(/^\/hybrid\/([a-f0-9]{24})$/);
    if(hybrid||path==="/vless"||path==="/ws"){
      if(request.headers.get("upgrade")?.toLowerCase()!=="websocket")return json({error:"websocket_required"},426);
      if(configured&&request.method==="GET"&&vpnHosts(env.PORTAL_ORIGIN!,env.VPN_CUSTOM_DOMAINS).some(host=>origin==="https://"+host)){
        const ip=canonicalIp(request.headers.get("CF-Connecting-IP")??"");
        if(!ip)return json({error:"missing_ip"},403);
        let fallback:HybridFallback|undefined;
        if(hybrid){
          if(isTicket(ip)||request.headers.has("Origin"))return json({error:"Unavailable"},403);
          const route=await hybridUpgrade(env.PORTAL_DB!,env,hybrid[1],ip,
            !request.headers.has("Sec-WebSocket-Protocol")).catch(()=>null);
          if(!route)return json({error:"Unavailable"},403);
          if(route instanceof Response)return route;
          fallback=route;
        }else if(fleetEnabled(env)&&!request.headers.has("Sec-WebSocket-Protocol")&&!request.headers.has("Origin")){
          // Only switch before accepting a socket. Keep early data on the Worker.
          const route=await automaticUpgrade(env.PORTAL_DB!,env,ip,String(request.cf?.colo??"")).catch(()=>null);
          if(route)return route;
        }
        const [client,server]=Object.values(new WebSocketPair());
        const shard=env.ACCOUNT_BATCHING==="true"?async(uuid:string)=>{
          const ns=(ctx!.exports as unknown as {AccountShard:DurableObjectNamespace<import("./network/shard").AccountShard>}).AccountShard;
          return ns.getByName(await sha256(uuid));
        }:undefined;
        ctx!.waitUntil(serve(server,env.PORTAL_DB!,ip,relay,request.headers.get("Sec-WebSocket-Protocol"),env,String(request.cf?.colo??""),shard,undefined,fallback).catch(()=>{try{server.close(1011,"Unavailable");}catch{}}));
        return new Response(null,{status:101,webSocket:client});
      }
      const colo=String(request.cf?.colo??"");
      console.warn("[VPN Gateway] upgrade unavailable",{
        colo:/^[A-Z]{3}$/.test(colo)?colo:"unknown",
        reason:!configured?"configuration":request.method!=="GET"?"method":"origin",status:503
      });
      return json({error:"gateway_unavailable",message:"Live VPN gateway remains disabled until shared admission and relay verification"},503);
    }
    return json({error:"not_found"},404);
  }
} satisfies ExportedHandler<Env>;
