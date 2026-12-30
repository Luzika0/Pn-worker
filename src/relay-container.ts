import {inspectCommand,parseCounters,pressure,runtimeMetrics,type Counters} from "./fleet/pressure";
import { RelayListener } from "./network/upgrade";
import { DurableObject } from "cloudflare:workers";
import {agentRequest,checkAgent,type AgentRequest} from "./portal/payment-agent";
import {sampleDiagnostic} from "./network/diagnostics";

interface RelayRuntimeEnv {
  SERVERLESS_IDLE?:string;
  KHPAY_API_KEY?: string;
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

// The private Rust listener sees the Cloudflare TCP peer, not the device.
// Ledger still enforces the active public IP limit per UUID.
export function relayLimits(maxConnections:number, env:RelayRuntimeEnv) {
  // Older deployments may still supply a numeric private-peer limit. Ignore it.
  return {
    maxHandshakes:numberSetting(env.RELAY_MAX_TLS_HANDSHAKES,Math.min(32,maxConnections),1,maxConnections,true),
    maxPerIp:maxConnections,
  };
}

export class PnRelay extends DurableObject<RelayRuntimeEnv> {
  async runtimeStatus(){
    const running=!!this.ctx.container?.running;
    return {running,idleSeconds:this.idleMs()/1000,metrics:runtimeMetrics(running,this.counters,this.load,this.cpuMeasured,Date.now())};
  }
  private readonly listener = new RelayListener();
  private counters?:Counters;
  private sampleAt=0;
  private cpuMeasured=false;
  private checkingPayment?:Promise<boolean>;
  private paymentReadyUntil=0;
  private load=[0,0,0];
  private underPressure(raw:string){
    const c=this.ctx.container;
    if(!c?.running||!/^\d{2,3},\d{2,3},\d{2,3}$/.test(raw))return false;
    const now=Date.now(),limits=raw.split(",").map(Number);
    if(now-this.sampleAt>20000){
      this.sampleAt=now;
      // Sample asynchronously once per warm object, never on the dial path.
      this.ctx.waitUntil((async()=>{
        try{
          const child=await c.exec(["/bin/sh","-c",inspectCommand],{signal:AbortSignal.timeout(2000)});
          const out=await child.output();
          const sample=parseCounters(new TextDecoder().decode(out.stdout),Date.now());
          if(!sample||out.exitCode)return;
          this.cpuMeasured=!!this.counters&&sample.at>this.counters.at&&sample.cpuUs>=this.counters.cpuUs;
          this.load=pressure(sample,this.counters,
            numberSetting(this.env.RELAY_VCPU,.25,.0625,8),
            numberSetting(this.env.RELAY_MEMORY_MIB,512,256,24576,true),
            numberSetting(this.env.RELAY_MAX_CONNECTIONS,512,1,10000,true));
          this.counters=sample
        }catch{ /* Some container hosts do not expose cgroup v2. */ }
      })())
    }
    return !!this.counters&&now-this.counters.at<45000&&this.load.some((n,i)=>n>=limits[i])
  }
  constructor(ctx: DurableObjectState, env: RelayRuntimeEnv) {
    super(ctx, env);
    if (ctx.container?.running) ctx.waitUntil(ctx.container.setInactivityTimeout(this.idleMs()));
  }
  private idleMs() {
    return numberSetting(this.env.SERVERLESS_IDLE??this.env.RELAY_IDLE_TIMEOUT_SECONDS,900,60,21600,true)*1000;
  }
  private async start(){
    const container=this.ctx.container;
    if(!container)throw Error("Missing relay container");
    const instance={
      vcpu:numberSetting(this.env.RELAY_VCPU,0.25,0.0625,8),
      memoryMib:numberSetting(this.env.RELAY_MEMORY_MIB,512,256,24576,true),
      diskMb:numberSetting(this.env.RELAY_DISK_MB,2000,2000,40960,true),
    };
    const idleSeconds=this.idleMs()/1000;
    const maxConnections=numberSetting(this.env.RELAY_MAX_CONNECTIONS,512,1,10000,true);
    const {maxHandshakes, maxPerIp}=relayLimits(maxConnections,this.env);
    const shutdownSeconds=numberSetting(this.env.RELAY_SHUTDOWN_TIMEOUT_SECONDS,25,1,300,true);
    const runtimeKey=JSON.stringify({instance,idleSeconds,maxConnections,maxHandshakes,maxPerIp,shutdownSeconds});
    // Apply resource changes on the next natural cold start. Replacing
    // a live instance here would drop unrelated UDP and payment sessions.
    if(!container.running){
      this.paymentReadyUntil=0;
      this.counters=undefined;this.cpuMeasured=false;this.sampleAt=0;
      let key=await this.ctx.storage.get<string>("service-uuid");
      if(!key){
        key=crypto.randomUUID();
        await this.ctx.storage.put("service-uuid",key);
      }
      console.info("[PnRelay] starting");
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
  private async upgrade(signal?:AbortSignal){
    const container=this.ctx.container;
    if(!container)throw Error("Missing relay container");
    try{
      return await this.listener.connect(container.running,()=>this.start(),attemptSignal=>
        container.getTcpPort(8080).fetch("http://vpn:8080/ws",{
          headers:{Upgrade:"websocket"},signal:attemptSignal
        }),signal);
    }catch(error){
      if(!signal?.aborted)this.paymentReadyUntil=0;
      throw error;
    }
  }
  async fetch(request:Request):Promise<Response>{
    if(new URL(request.url).pathname!=="/udp"||request.headers.get("Upgrade")?.toLowerCase()!=="websocket")return new Response(null,{status:404});
    if(this.underPressure(request.headers.get("X-PN-Pressure")??""))return new Response(null,{status:503});
    let r:Response;
    try { r=await this.upgrade(request.signal); }
    catch(error){
      if(request.signal.aborted)return new Response(null,{status:499});
      const message=error instanceof Error ? error.message : "";
      const reason=message==="Relay listener unavailable"?"listener_timeout":
        message==="Relay upgrade unavailable"?"warm_upgrade_failed":
        message==="Relay upgrade rejected"?"upgrade_rejected":"startup_failed";
      const status=reason==="listener_timeout"||reason==="warm_upgrade_failed"?503:502;
      const suppressed=sampleDiagnostic("listener:"+reason);
      if(suppressed!==undefined)console.error("[PnRelay]",reason,{suppressed});
      return new Response(null,{status});
    }
    const key=await this.ctx.storage.get<string>("service-uuid");
    if(!key)throw Error("Missing service credential");
    if(!r.webSocket)return new Response(null,{status:502});
    // Private DO response only. The outer Worker constructs a fresh handshake.
    return new Response(null,{status:101,webSocket:r.webSocket,headers:{"X-Relay-Key":key.replaceAll("-","")}});
  }
  // Private RPC only. The VPN upgrade path never dispatches merchant calls.
  // Share a cold check, never a payment request or its response.
  async preparePayment(pressure:string):Promise<boolean>{
    const c=this.ctx.container;
    if(!c||!this.env.KHPAY_API_KEY?.trim()||this.underPressure(pressure))return false;
    if(!c.running)this.paymentReadyUntil=0;
    if(Date.now()<this.paymentReadyUntil)return true;
    this.checkingPayment??=(async()=>{
      await this.probe();
      await checkAgent(c);
      if(!c.running)return false;
      this.paymentReadyUntil=Date.now()+30000;
      return true;
    })().finally(()=>{this.checkingPayment=undefined});
    return await this.checkingPayment&&c.running&&!this.underPressure(pressure);
  }
  async sendPayment(request:AgentRequest,pressure:string){
    if(!await this.preparePayment(pressure))throw Error("Payment connection unavailable");
    try{
      return await agentRequest(this.ctx.container!,this.env.KHPAY_API_KEY!.trim(),request);
    }catch{
      this.paymentReadyUntil=0;
      throw Error("Payment transport unavailable");
    }
  }
  async probe(){
    const response=await this.upgrade();
    const ws=response.webSocket!;
    ws.accept();
    ws.close(1000,"probe");
    return {listener:true,service:"pn-worker-udp"};
  }
}
