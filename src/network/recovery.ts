import {safePreconnectRetry} from "./dns";
import type {NetworkOptions} from "./tuning";

// Only called during setup, after admission and public destination validation.
// A socket that already carried application data can never enter this path.
export function canRetryDial(host:string,ips:string[],port:number,reason:string,expiresAt:number,now=Date.now()){
  return port!==53 && expiresAt*1000-now>=15000 && safePreconnectRetry(host,ips,reason);
}
export function fallbackReason(enabled:boolean,options:NetworkOptions,host:string,ips:string[],port:number,
                               reason:string,unsupported:boolean,expiresAt:number,now=Date.now()){
  if(!enabled||reason==="egress_restricted"||reason==="blocked"||port===53||expiresAt*1000<=now)return;
  if(unsupported&&reason==="unexpected")return "unsupported_transport";
  if(options.VPN_PRECONNECT_FALLBACK==="true"&&canRetryDial(host,ips,port,reason,expiresAt,now))
    return "preconnect_failure";
}

// A timeout circuit may use one previously working private route instead of
// forcing another reconnect. The key is the existing keyed digest over the
// account, network, destination and resolved addresses. Never cache a payload.
export class RecoveryHints {
  private entries=new Map<string,{until:number;version:number}>();
  remember(key:string,version:number,downloaded:number,now=Date.now()){
    if(downloaded<=2||!Number.isSafeInteger(downloaded))return; // VLESS acknowledgement alone
    this.entries.delete(key);
    if(this.entries.size>=256)this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key,{until:now+10000,version});
  }
  take(key:string,version:number,now=Date.now()){
    const entry=this.entries.get(key);
    this.entries.delete(key);
    return !!entry&&entry.version===version&&entry.until>now;
  }
  clear(key:string){this.entries.delete(key)}
}
export const recoveryHints=new RecoveryHints();
