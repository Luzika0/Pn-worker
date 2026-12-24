export { PnRelay } from "./relay-container";
import { handlePortal, reconcilePortal, type PortalEnv } from "./portal/http";

interface Env extends PortalEnv {}
const json=(data:object,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});

export default {
  async scheduled(_controller:ScheduledController,env:Env):Promise<void>{await reconcilePortal(env);},
  async fetch(request:Request,env:Env,ctx?:ExecutionContext):Promise<Response>{
    const path=new URL(request.url).pathname;
    if(path==="/admin"||path==="/admin/"||path==="/portal"||path==="/portal/"||path.startsWith("/api/portal/"))return handlePortal(request,env,async()=>{
      if(!ctx)throw Error("Missing Worker context");
      const ns=(ctx.exports as unknown as {PnRelay:DurableObjectNamespace<import("./relay-container").PnRelay>}).PnRelay;
      return ns.getByName("pn-worker-udp-v1").probe();
    });
    if(path==="/"||path==="/health")return json({name:"Pn-worker",status:"healthy",version:"0.3.0"});
    if(path==="/ready")return json({ready:false,reason:"Shared admission and trusted Container relay are not configured"},503);
    if(path==="/vless"||path==="/ws"){
      if(request.headers.get("upgrade")?.toLowerCase()!=="websocket")return json({error:"websocket_required"},426);
      return json({error:"gateway_unavailable",message:"Live VPN gateway remains disabled until shared admission and relay verification"},503);
    }
    return json({error:"not_found"},404);
  }
} satisfies ExportedHandler<Env>;

