import { openRelay } from "./network/upgrade";
import { DurableObject } from "cloudflare:workers";

export class PnRelay extends DurableObject {
  private starting?:Promise<void>;
  private async start(){
    const container=this.ctx.container;
    if(!container)throw Error("Missing relay container");
    if(!container.running){
      let key=await this.ctx.storage.get<string>("service-uuid");
      if(!key){
        key=crypto.randomUUID();
        await this.ctx.storage.put("service-uuid",key);
      }
      container.start({image:container.images.base,enableInternet:true,
        instance:{vcpu:0.25,memoryMib:512,diskMb:2000},
        env:{VLESS_UUIDS:key}});
    }
    await container.setInactivityTimeout(900000);
  }
  private async upgrade(){
    return openRelay(async signal=>{
      this.starting??=this.start().finally(()=>{this.starting=undefined;});
      await this.starting;
      const port=this.ctx.container!.getTcpPort(8080);
      return port.fetch("http://vpn:8080/ws",{headers:{Upgrade:"websocket"},signal});
    });
  }
  async fetch(request:Request):Promise<Response>{
    if(new URL(request.url).pathname!=="/udp"||request.headers.get("Upgrade")?.toLowerCase()!=="websocket")return new Response(null,{status:404});
    let r:Response;
    try { r=await this.upgrade(); }
    catch(error){
      const message=error instanceof Error ? error.message : "";
      const status=message==="Relay listener unavailable"?503:502;
      console.error("[PnRelay]",status===503?"listener_timeout":message==="Relay upgrade rejected"?"upgrade_rejected":"startup_failed");
      return new Response(null,{status});
    }
    const key=await this.ctx.storage.get<string>("service-uuid");
    if(!key)throw Error("Missing service credential");
    if(!r.webSocket)return new Response(null,{status:502});
    // Private DO response only. The outer Worker constructs a fresh handshake.
    return new Response(null,{status:101,webSocket:r.webSocket,headers:{"X-Relay-Key":key.replaceAll("-","")}});
  }
  async probe(){
    const response=await this.upgrade();
    const ws=response.webSocket!;
    ws.accept();
    ws.close(1000,"probe");
    return {listener:true,service:"pn-worker-udp"};
  }
}
