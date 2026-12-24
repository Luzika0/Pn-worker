import { openRelay } from "./network/upgrade";
import { DurableObject } from "cloudflare:workers";

interface RelayRuntimeEnv {
  RELAY_VCPU?: string;
  RELAY_MEMORY_MIB?: string;
  RELAY_DISK_MB?: string;
  RELAY_IDLE_TIMEOUT_SECONDS?: string;
  RELAY_MAX_CONNECTIONS?: string;
  RELAY_MAX_TLS_HANDSHAKES?: string;
  RELAY_MAX_CONNECTIONS_PER_IP?: string;
  RELAY_SHUTDOWN_TIMEOUT_SECONDS?: string;
}

function numberSetting(raw: string | undefined, fallback: number, min: number, max: number, integer = false) {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    console.warn("[PnRelay] invalid_runtime_setting_using_default");
    return fallback;
  }
  return value;
}

export class PnRelay extends DurableObject<RelayRuntimeEnv> {
  private starting?:Promise<void>;
  private async start(){
    const container=this.ctx.container;
    if(!container)throw Error("Missing relay container");
    const instance={
      vcpu:numberSetting(this.env.RELAY_VCPU,0.25,0.0625,8),
      memoryMib:numberSetting(this.env.RELAY_MEMORY_MIB,512,256,24576,true),
      diskMb:numberSetting(this.env.RELAY_DISK_MB,2000,2000,40960,true),
    };
    const idleSeconds=numberSetting(this.env.RELAY_IDLE_TIMEOUT_SECONDS,900,60,86400,true);
    const maxConnections=numberSetting(this.env.RELAY_MAX_CONNECTIONS,512,1,10000,true);
    const maxHandshakes=numberSetting(this.env.RELAY_MAX_TLS_HANDSHAKES,32,1,maxConnections,true);
    const maxPerIp=numberSetting(this.env.RELAY_MAX_CONNECTIONS_PER_IP,48,1,maxConnections,true);
    const shutdownSeconds=numberSetting(this.env.RELAY_SHUTDOWN_TIMEOUT_SECONDS,25,1,300,true);
    const runtimeKey=JSON.stringify({instance,idleSeconds,maxConnections,maxHandshakes,maxPerIp,shutdownSeconds});
    const previousKey=await this.ctx.storage.get<string>("runtime-config");
    if(container.running&&previousKey!==runtimeKey)await container.destroy();
    if(!container.running){
      let key=await this.ctx.storage.get<string>("service-uuid");
      if(!key){
        key=crypto.randomUUID();
        await this.ctx.storage.put("service-uuid",key);
      }
      container.start({image:container.images.base,enableInternet:true,
        instance,
        env:{
          VLESS_UUIDS:key,
          PNCAM_SERVER_MAX_CONNECTIONS:String(maxConnections),
          PNCAM_SERVER_MAX_TLS_HANDSHAKES:String(maxHandshakes),
          PNCAM_SERVER_MAX_CONNECTIONS_PER_IP:String(maxPerIp),
          PNCAM_SERVER_SHUTDOWN_TIMEOUT_SECS:String(shutdownSeconds),
        }});
      await this.ctx.storage.put("runtime-config",runtimeKey);
    }
    await container.setInactivityTimeout(idleSeconds*1000);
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
