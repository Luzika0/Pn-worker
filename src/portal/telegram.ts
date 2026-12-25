import { base64, unb64url } from "./crypto";
const ISSUER="https://oauth.telegram.org";
export interface TelegramIdentity { sub:string; name:string }
interface Claims { sub?:unknown; name?:unknown; iss?:unknown; aud?:unknown; exp?:unknown; iat?:unknown; nbf?:unknown; azp?:unknown }
interface JwtKey extends JsonWebKey { kid?:string; alg?:string; use?:string }
const parse = (part:string):unknown => JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(unb64url(part)));
export async function verifyTelegramIdToken(token:string,clientId:string,keys:JwtKey[],now=Math.floor(Date.now()/1000)):Promise<TelegramIdentity>{
  if(token.length>16384) throw new Error("invalid token");
  const parts=token.split(".");
  if(parts.length!==3) throw new Error("invalid token");
  const h=parse(parts[0]) as {alg?:string;kid?:string};
  const c=parse(parts[1]) as Claims;
  if(h?.alg!=="RS256" || typeof h.kid!=="string") throw new Error("unsupported signature");
  const jwk=keys.find(k=>k.kid===h.kid && k.kty==="RSA" && (!k.alg||k.alg==="RS256") && (!k.use||k.use==="sig"));
  if(!jwk) throw new Error("signing key not found");
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  const sig=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,unb64url(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
  if(!sig) throw new Error("invalid signature");
  const aud=typeof c.aud==="string"? c.aud===clientId : Array.isArray(c.aud)&&c.aud.includes(clientId)&&(c.aud.length===1||c.azp===clientId);
  if(c.iss!==ISSUER||!aud||(c.azp!==undefined&&c.azp!==clientId)||typeof c.exp!=="number"||c.exp<=now||typeof c.iat!=="number"||c.iat>now+30||c.iat<now-600||(c.nbf!==undefined&&(typeof c.nbf!=="number"||c.nbf>now+30))||typeof c.sub!=="string"||!/^[0-9]{1,32}$/.test(c.sub)) throw new Error("invalid claims");
  return {sub:c.sub,name:typeof c.name==="string"?c.name.slice(0,80):"Telegram member"};
}
export function telegramAuthUrl(clientId:string,redirect:string,state:string,challenge:string):string{
  const url=new URL(ISSUER+"/auth");
  url.search=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:"code",scope:"openid profile",state,code_challenge:challenge,code_challenge_method:"S256"}).toString().replaceAll("+","%20");
  return url.toString();
}
export async function exchangeTelegram(code:string,verifier:string,clientId:string,secret:string,redirect:string,request:typeof fetch=(input,init)=>fetch(input,init)):Promise<TelegramIdentity>{
  // Never follow redirects with the authorization code or client credentials.
  // Only fixed stage labels and HTTP status codes are safe to log.
  let stage="token",status=0;
  try{
    const body=new URLSearchParams({
      grant_type:"authorization_code",code,redirect_uri:redirect,client_id:clientId,code_verifier:verifier
    }).toString();
    const r=await request(ISSUER+"/token",{
      method:"POST",headers:{
        Accept:"application/json","Content-Type":"application/x-www-form-urlencoded",
        Authorization:"Basic "+base64(new TextEncoder().encode(clientId+":"+secret))
      },body,redirect:"manual",signal:AbortSignal.timeout(8000)
    });
    status=r.status;
    if(status>=300&&status<400) throw new Error("Telegram token exchange failed");
    stage="token_read";
    const raw=await r.text();
    stage=!raw.trim()?"token_empty":raw.trimStart().startsWith("<")?"token_html":"token_invalid_json";
    const payload=JSON.parse(raw) as {error?:unknown;id_token?:unknown;access_token?:unknown}|null;
    if(payload?.error!==undefined || !r.ok){
      switch(payload?.error){
        case "invalid_client": stage="token_invalid_client";break;
        case "invalid_grant": stage="token_invalid_grant";break;
        case "invalid_request": stage="token_invalid_request";break;
        case "invalid_scope": stage="token_invalid_scope";break;
        default: stage="token_rejected";
      }
      throw new Error("Telegram token exchange failed");
    }
    if(typeof payload?.id_token!=="string"||!payload.id_token.trim()){
      stage=typeof payload?.access_token==="string"?"token_access_only":"token_missing_id";
      throw new Error("missing ID token");
    }
    stage="keys";status=0;
    const k=await request(ISSUER+"/.well-known/jwks.json",{redirect:"manual",signal:AbortSignal.timeout(8000)});
    status=k.status;
    if(!k.ok) throw new Error("Telegram keys unavailable");
    const jwks=await k.json() as {keys?:JwtKey[]};
    if(!Array.isArray(jwks.keys)||jwks.keys.length>20) throw new Error("invalid Telegram keys");
    stage="verify";status=0;
    return await verifyTelegramIdToken(payload.id_token,clientId,jwks.keys);
  }catch(error){
    console.error("[Telegram Login]",stage,status||"-");
    throw error;
  }
}

