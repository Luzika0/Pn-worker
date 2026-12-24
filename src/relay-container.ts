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
    const port=container.getTcpPort(8080);
    for(let i=0;i<60;i++){
      const socket=port.connect("10.0.0.1:8080");
      try{await socket.opened;return;}
      catch{await new Promise(resolve=>setTimeout(resolve,200));}
      finally{void socket.close().catch(()=>{});}
    }
    throw Error("Relay listener unavailable");
  }
  async fetch(request:Request):Promise<Response>{
    if(new URL(request.url).pathname!=="/udp"||request.headers.get("Upgrade")?.toLowerCase()!=="websocket")return new Response(null,{status:404});
    await this.probe();
    const key=await this.ctx.storage.get<string>("service-uuid");
    if(!key)throw Error("Missing service credential");
    const r=await this.ctx.container!.getTcpPort(8080).fetch("http://vpn:8080/ws",{headers:{Upgrade:"websocket"}});
    if(!r.webSocket)return new Response(null,{status:502});
    // Private DO response only. The outer Worker constructs a fresh handshake.
    return new Response(null,{status:101,webSocket:r.webSocket,headers:{"X-Relay-Key":key.replaceAll("-","")}});
  }
  async probe(){
    this.starting??=this.start().finally(()=>{this.starting=undefined;});
    await this.starting;
    return {listener:true,service:"pn-worker-udp"};
  }
}
