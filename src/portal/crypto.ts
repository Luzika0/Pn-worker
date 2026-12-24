const enc = new TextEncoder();
export const hex = (b: Uint8Array): string => Array.from(b, x => x.toString(16).padStart(2,"0")).join("");
export const randomHex = (length = 32): string => hex(crypto.getRandomValues(new Uint8Array(length)));
export const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
export const b64url = (bytes: Uint8Array): string => base64(bytes).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
export function unb64url(value:string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid encoding");
  const raw = atob(value.replace(/-/g,"+").replace(/_/g,"/"));
  return Uint8Array.from(raw, c=>c.charCodeAt(0));
}
export async function sha256(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value))));
}
export async function pkce(value:string):Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value))));
}
export async function hmac512(key: string, input: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), {name:"HMAC",hash:"SHA-512"}, false, ["sign"]);
  return base64(new Uint8Array(await crypto.subtle.sign("HMAC",k,enc.encode(input))));
}
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const aa = await sha256(a), bb=await sha256(b);
  let diff=0;
  for(let i=0;i<aa.length;i++) diff |= aa.charCodeAt(i)^bb.charCodeAt(i);
  return diff===0;
}
export function cookieValue(request: Request, name:string):string {
  for(const part of (request.headers.get("Cookie")??"").split(";")) {
    const at=part.indexOf("=");
    if(at>=0 && part.slice(0,at).trim()===name) return part.slice(at+1).trim();
  }
  return "";
}
export function secureCookie(name:string,value:string,maxAge:number):string {
  return name+"="+value+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+maxAge;
}
