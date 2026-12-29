import qr from "qrcode-generator";
import {settings as serverSettings,vpnHosts} from "../portal/accounts";
import {canonicalIp} from "../security/destination";
import {vlessLink,UUID} from "../portal/plans";
import {sameSecret,randomHex} from "../portal/crypto";
import {isTicket} from "./hybrid";
import {trustedTcp,check,hybridEnabled,type Policy,configured,hostname,mac,nodeKey,release,directCapable,time,unavailable,type FleetEnv,type Snapshot} from "./model";
import {hybridEligible,rank,routingTable} from "./routing";
import type {Lease} from "../security/admission";
import type {Ledger} from "../network/ledger";
import type {ByteChannel} from "../network/relay";

export type DirectSession={gatewayOnly?:boolean;node:string;generation:number;ip:string;auth:string;key:string;policy:Policy;revision:number};

export async function selectDirect(s:Snapshot,uuid:string,colo:string){
  if(!await hybridEligible(s.policy,uuid))return;
  // Use the same latency, capacity, transfer, health and stable affinity as
  // ordinary traffic, excluding older agents before the shortlist is taken.
  const announced=s.updated?(s.updated+1)*1000:0;
  return rank({...s,nodes:s.nodes.filter(n=>n.version===release&&n.beat_ms>=announced)},uuid,colo,time())
    .find(n=>n!==null)
}
export async function directOffer(db:D1Database,env:FleetEnv,uuid:string){
  if(!configured(env))return false;
  try{
    const s=await routingTable(db);
    return !s.policy.vpsTcpPercent&&!!await selectDirect(s,uuid,"")
  }catch{return false}
}
export async function issueDirect(db:D1Database,env:FleetEnv,uuid:string,colo:string,cardLabel?:string){
  check(configured(env)&&UUID.test(uuid),"Direct access unavailable",403);
  const s=await routingTable(db),n=await selectDirect(s,uuid,colo);
  check(n,"No healthy direct server. Use your regular profile.",503);
  const host=hostname(n.host,env);
  // Scope the random alias to a single node generation. A second request
  // reuses that alias, including two concurrent profile downloads.
  const args=[uuid,n.id,n.generation] as const;
  let alias=await db.prepare("SELECT alias FROM pn_direct_profiles WHERE uuid=? AND node=? AND generation=?")
    .bind(...args).first<string>("alias");
  if(!alias)alias=await db.prepare(`INSERT INTO pn_direct_profiles(uuid,node,generation,alias,created)
    VALUES(?,?,?,?,unixepoch()) ON CONFLICT(uuid,node) DO UPDATE SET generation=excluded.generation,
    alias=CASE WHEN generation=excluded.generation THEN alias ELSE excluded.alias END,created=excluded.created
    RETURNING alias`).bind(...args,crypto.randomUUID()).first<string>("alias");
  check(alias,"Profile unavailable",503);
  const hybrid=n.version===release&&!!env.PORTAL_ORIGIN;
  const dest=hybrid?await serverSettings(db,vpnHosts(env.PORTAL_ORIGIN!,env.VPN_CUSTOM_DOMAINS)):{host,address:host};
  const path=hybrid?"/hybrid/"+n.id:"/direct",label=hybrid?"Hybrid":"Direct";
  const link=vlessLink(alias,dest.host,dest.address).split("#")[0].replace("path=%2Fws","path="+encodeURIComponent(path))+
    "#"+encodeURIComponent(cardLabel?cardLabel+" · "+label:"PN-CAM · "+label+" · "+n.name);
  const code=qr(0,"M");code.addData(link);code.make();
  return {link,image:code.createDataURL(4,16),server:cardLabel?n.region:n.name,region:n.region};
}

// Authenticate both the upgrade and a fresh challenge on this exact socket.
// A recorded HTTP request alone cannot create a usable direct session.
export async function authorizeDirect(req:Request,db:D1Database,env:FleetEnv,id:string):Promise<DirectSession|null>{
  const auth=req.headers.get("X-PN-Auth")??"",stamp=req.headers.get("X-PN-Time")??"";
  const ip=canonicalIp(req.headers.get("X-PN-Peer")??"");
  if(!configured(env)||req.method!=="GET"||req.headers.get("Upgrade")?.toLowerCase()!=="websocket"||
    req.headers.has("Origin")||!ip||!/^[0-9]{13}$/.test(stamp)||Math.abs(+stamp-Date.now())>30000||!/^[a-f0-9]{64}$/.test(auth))return null;
  const s=await routingTable(db),n=s.nodes.find(n=>n.id===id);
  if(!n||!directCapable(n.version))return null;
  const ticket=isTicket(ip),reason=unavailable(n,s.policy,time());
  if(ticket?!trustedTcp(s.policy,n):!hybridEnabled(s.policy))return null;
  // A load spike after a signed upgrade must not strand an in-flight
  // connection. Keep the proof and one-use ticket, but withhold TCP grants.
  if(reason&&!(ticket&&reason==="busy"))return null;
  const key=await nodeKey(env,n);
  if(!await sameSecret(auth,await mac(key,["direct",id,stamp,ip].join(":"))))return null;
  return {node:id,generation:n.generation,auth,key,ip,policy:s.policy,revision:s.revision,...(reason?{gatewayOnly:true}:{})}
}
export async function proveDirect(ws:WebSocket,client:ByteChannel,d:DirectSession){
  const nonce=randomHex(24);ws.send(nonce);
  const proof=await client.read();
  if(proof?.byteLength!==64||!await sameSecret(new TextDecoder().decode(proof),await mac(d.key,"prove:"+d.auth+":"+nonce)))throw Error("blocked")
}
export async function directAccount(db:D1Database,alias:string,d:DirectSession){
  const uuid=await db.prepare(`SELECT p.uuid FROM pn_direct_profiles p JOIN pn_nodes n ON n.id=p.node AND n.generation=p.generation
    WHERE p.alias=? AND p.node=? AND p.generation=? AND n.state='active' AND n.ready=1 AND n.beat_ms>=(unixepoch()-60)*1000`)
    .bind(alias,d.node,d.generation).first<string>("uuid");
  if(!uuid||!await hybridEligible(d.policy,uuid))throw Error("blocked");
  return uuid
}

// Data-plane bytes never enter this socket after the TCP grant. The node
// stops at the same hard deadline and byte budget as the standard relay.
export async function superviseDirect(ws:WebSocket,client:ByteChannel,initial:Lease,ledger:Pick<Ledger,"release"|"renew">,ip:string,port:number){
  let lease=initial;
  const grant=()=>({id:lease.id,generation:lease.generation,expiresAt:lease.expiresAt,byteBudget:lease.byteBudget});
  const decoder=new TextDecoder();
  ws.send(JSON.stringify({kind:"tcp",ip,port,lease:grant(),fallback:true}));
  for(;;){
    // Match the agent's six-second report window. Only a final receipt on
    // the authenticated control socket can settle after expiry. Never extend the
    // data grant or allow a late renewal or fallback.
    let timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;void client.close(1011)},Math.max(0,lease.expiresAt*1000-Date.now()+6000));
    let b;
    try{b=await client.read()}finally{clearTimeout(timer)}
    // On missing or ambiguous receipts keep the reservation charged. Never
    // refund unreported bytes or replay a renewal that may have committed.
    if(timedOut)throw Error("receipt_timeout");
    if(!b)throw Error("missing_receipt");
    if(b.length>256)throw Error("invalid renewal");
    const r=JSON.parse(decoder.decode(b));
    // One handback before data or renewal. Never accept a replacement
    // address, port or grant from the agent. Keep the original reservation.
    if(r?.kind==="fallback"&&lease===initial&&r.id===initial.id&&r.up===0&&r.down===0&&
       lease.expiresAt>time()+5)return "fallback" as const;
    if(!r||r.id!==lease.id||!Number.isSafeInteger(r.up)||!Number.isSafeInteger(r.down)||r.up<0||r.down<0||
      r.up+r.down>lease.byteBudget||!["renew","end"].includes(r.kind))throw Error("invalid renewal");
    const usage={uploadedBytes:r.up,downloadedBytes:r.down};
    if(r.kind==="end"){
      await ledger.release(lease,usage);
      ws.send('{"kind":"settled"}');
      return
    }
    if(lease.expiresAt<=time()||lease.expiresAt-time()>5&&lease.byteBudget-r.up-r.down>=262144)throw Error("invalid renewal");
    lease=await ledger.renew(lease,usage);
    ws.send(JSON.stringify({kind:"grant",lease:grant()}))
  }
}
