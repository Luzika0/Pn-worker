import { UUID } from "./plans";

export interface ContainerAccount { uuid:string; name:string; enabled:boolean; deviceLimit:number; expiresAt?:string|null; firstUsedAt?:string|null; validityDays?:number; bandwidthLimitBytes?:number; usedBytes?:number; clientIpLimit?:number; }
export interface ContainerSettings { origin:string; password:string }
export interface AccountPatch { name?:string; enabled?:boolean; deviceLimit?:number; validityDays?:number; restartValidity?:boolean; bandwidthLimitGb?:number; clientIpLimit?:number; }
export class ContainerApi {
  private origin:string;
  constructor(private settings:ContainerSettings,private request:typeof fetch=fetch){
    const u=new URL(settings.origin);
    if(u.protocol!=="https:"||u.username||u.password||u.pathname!=="/"||u.search||u.hash||!settings.password)throw new Error("Container backend not configured");
    this.origin=u.origin;
  }
  private async call(path:string,method:string,body?:object,token?:string):Promise<Response>{
    return this.request(this.origin+path,{method,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
  }
  private async authorized(path:string,method:string,body?:object):Promise<unknown>{
    const login=await this.call("/api/login","POST",{password:this.settings.password});
    if(!login.ok)throw new Error("Container authentication failed");
    const auth=await login.json() as {token?:string};
    if(typeof auth.token!=="string"||!/^[A-Za-z0-9_-]{24,256}$/.test(auth.token))throw new Error("Invalid Container session");
    try{
      const r=await this.call(path,method,body,auth.token);
      if(!r.ok)throw new Error("Container request failed ("+r.status+")");
      return await r.json();
    }finally{
      try{const response=await this.call("/api/logout","POST",undefined,auth.token);await response.body?.cancel();}catch{/* Session expires on backend. */}
    }
  }
  async accounts():Promise<ContainerAccount[]>{
    const data=await this.authorized("/api/accounts","GET") as {accounts?:ContainerAccount[]};
    if(!Array.isArray(data.accounts))throw new Error("Invalid Container accounts response");
    return data.accounts.filter(a=>a&&typeof a.uuid==="string"&&UUID.test(a.uuid)&&typeof a.enabled==="boolean"&&typeof a.name==="string");
  }
  async create(data:AccountPatch&{uuid:string}):Promise<unknown>{if(!UUID.test(data.uuid))throw new Error("Invalid UUID");return this.authorized("/api/accounts","POST",data);}
  async patch(uuid:string,data:AccountPatch):Promise<unknown>{if(!UUID.test(uuid))throw new Error("Invalid UUID");return this.authorized("/api/accounts/"+uuid,"PATCH",data);}
  async remove(uuid:string):Promise<unknown>{if(!UUID.test(uuid))throw new Error("Invalid UUID");return this.authorized("/api/accounts/"+uuid,"DELETE");}
}

export function accountPatch(body:Record<string,unknown>,isCreate=false):AccountPatch{
  const out:AccountPatch={};
  if(typeof body.name==="string"&&body.name.trim().length<=64)out.name=body.name.trim();
  else if(body.name!==undefined)throw new Error("Invalid name");
  if(!isCreate&&body.enabled!==undefined){if(typeof body.enabled!=="boolean")throw new Error("Invalid status");out.enabled=body.enabled;}
  for(const key of ["deviceLimit","validityDays","clientIpLimit"] as const){
    const value=body[key];if(value===undefined)continue;
    const min=key==="deviceLimit"?1:0,max=key==="deviceLimit"?1024:key==="validityDays"?36500:65535;
    if(typeof value!=="number"||!Number.isInteger(value)||value<min||value>max)throw new Error("Invalid "+key);out[key]=value;
  }
  if(body.bandwidthLimitGb!==undefined){const n=body.bandwidthLimitGb;if(typeof n!=="number"||!Number.isFinite(n)||n<0||n>1000000)throw new Error("Invalid bandwidth");out.bandwidthLimitGb=n;}
  if(!isCreate&&body.restartValidity!==undefined){if(typeof body.restartValidity!=="boolean")throw new Error("Invalid restart");out.restartValidity=body.restartValidity;}
  if(isCreate&&out.deviceLimit===undefined)out.deviceLimit=1;
  return out;
}
