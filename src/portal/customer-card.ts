import qr from "qrcode-generator";
import {HttpError,settings} from "./accounts";
import {randomHex} from "./crypto";
import {UUID,vlessLink} from "./plans";
import {billingReady} from "./reseller-billing";

const validKey=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const cardUrl=(base:string,handle:string,token:string)=>base+"/card/"+handle+"#"+token;
const missing=()=>new HttpError(404,"This customer card is unavailable.");

// Only the authenticated seller/admin can issue or recover a share link.
// The handle is a public identifier. The independent secret stays out of GETs.
export async function issueCard(db:D1Database,base:string,owner:string,handle:string){
  try{
    const read=db.prepare(`SELECT k.token FROM reseller_cards k JOIN reseller_customers c USING(handle)
      WHERE k.handle=? AND c.owner=? AND c.deleted_at IS NULL`).bind(handle,owner);
    let key=await read.first<string>("token");
    if(!key){
      // Concurrent opens must both see the winning key. Never implicitly rotate.
      const [,result]=await db.batch<{token:string}>([
        db.prepare(`INSERT OR IGNORE INTO reseller_cards(handle,token)
          SELECT handle,? FROM reseller_customers WHERE handle=? AND owner=? AND deleted_at IS NULL`)
          .bind(randomHex(),handle,owner),read
      ]);
      key=result.results[0]?.token;
    }
    return key?cardUrl(base,handle,key):null;
  }catch{
    // The customer was already created. A missing migration or temporary
    // share error must never prompt another purchase or a duplicate creation.
    console.warn("[Reseller] Customer card unavailable. Check upgrade-reseller-cards.sql and D1.");
    return null;
  }
}

export async function replaceCard(db:D1Database,base:string,owner:string,handle:string,previous:unknown){
  if(!validKey(previous))throw new HttpError(400,"Invalid card key.");
  const token=randomHex();
  const updated=await db.prepare(`UPDATE reseller_cards SET token=? WHERE handle=? AND token=?
    AND EXISTS(SELECT 1 FROM reseller_customers c JOIN portal_resellers s ON s.owner=c.owner
      WHERE c.handle=? AND c.owner=? AND c.deleted_at IS NULL AND s.enabled=1) RETURNING handle`)
    .bind(token,handle,previous,handle,owner).first();
  if(!updated)throw new HttpError(409,"Card changed or unavailable. Reopen this customer.");
  return cardUrl(base,handle,token);
}

export async function customerConfig(db:D1Database,hosts:string[],customer:{uuid:string;name:string}){
  const {host,address}=await settings(db,hosts);
  const link=vlessLink(customer.uuid,host,address).split("#")[0]+"#"+encodeURIComponent("PN-CAM · "+customer.name);
  const code=qr(0,"M");code.addData(link);code.make();
  return {link,image:code.createDataURL(4,16)};
}

type Snapshot={uuid:string;name:string;blocked:number;expires_at:number|null;ip_limit:number;
  funded:number;live:number;used:number;quota_bytes:number;now:number};

export async function readCustomerCard(db:D1Database,hosts:string[],b:Record<string,unknown>){
  const {handle,token}=b;
  if(typeof handle!=="string"||!UUID.test(handle)||!validKey(token))throw missing();
  // Reject untrusted handles cheaply before evaluating the monthly funding view.
  const card=await db.prepare("SELECT 1 FROM reseller_cards WHERE handle=? AND token=?").bind(handle,token).first();
  if(!card)throw missing();
  const monthly=await billingReady(db);
  // Repeat the key check in the same snapshot as the access checks.
  const c=await db.prepare(`SELECT c.uuid,c.name,c.blocked,c.expires_at,c.ip_limit,c.quota_bytes,unixepoch() AS now,
    ${monthly?"c.funded":"c.ip_limit"} AS funded,coalesce(q.used,0) AS used,
    (SELECT count(DISTINCT ip) FROM vpn_leases WHERE uuid=c.uuid AND spent IS NULL
      AND deadline>unixepoch() AND ip<>'') AS live
    FROM reseller_cards k JOIN ${monthly?"reseller_funding":"reseller_customers"} c ON c.handle=k.handle
    JOIN portal_resellers s ON s.owner=c.owner LEFT JOIN vpn_meter q ON q.uuid=c.uuid AND q.epoch=1
    WHERE k.handle=? AND k.token=? AND c.deleted_at IS NULL AND s.enabled=1`).bind(handle,token).first<Snapshot>();
  if(!c)throw missing();
  const remaining=c.quota_bytes?Math.max(0,c.quota_bytes-c.used):null;
  const status=c.expires_at!==null&&c.expires_at<=c.now?"expired":c.blocked?"paused":
    c.funded<1?"unfunded":remaining===0?"exhausted":"active";
  const usable=status==="active"?c.funded:0;
  // Loading the balance alone never generates a QR or returns a VPN credential.
  const profile=b.connect===true&&usable>0?await customerConfig(db,hosts,c):undefined;
  return {name:c.name,status,asOf:c.now,expiresAt:c.expires_at,usedBytes:c.used,limitBytes:c.quota_bytes||null,
    remainingBytes:remaining,assignedIps:c.ip_limit,fundedIps:c.funded,activeIps:c.live,
    usableIps:usable,availableIps:Math.max(0,usable-c.live),profile};
}
