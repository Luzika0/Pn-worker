import qr from "qrcode-generator";
import {HttpError,settings} from "./accounts";
import {randomHex} from "./crypto";
import {UUID,vlessLink} from "./plans";
import {billingReady} from "./reseller-billing";
import {directOffer,issueDirect} from "../fleet/direct";
import type {FleetEnv} from "../fleet/model";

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

const missingSettings=(e:unknown)=>e instanceof Error&&/no such table: (?:main\.)?reseller_card_settings\b/i.test(e.message+" "+String(e.cause));
type Branding={cardName:string;revision:number};
export async function cardSettings(db:D1Database,owner:string){
  try{
    const saved=await db.prepare("SELECT card_name AS cardName,revision FROM reseller_card_settings WHERE owner=?")
      .bind(owner).first<Branding>();
    return saved??{cardName:"",revision:0}
  }catch(e){
    if(!missingSettings(e))throw e;
    return {cardName:"",revision:0,unavailable:true}
  }
}
export async function saveCardSettings(db:D1Database,owner:string,b:Record<string,unknown>){
  if(typeof b.cardName!=="string"||typeof b.revision!=="number"||!Number.isSafeInteger(b.revision)||b.revision<0||
    Object.keys(b).some(k=>k!=="cardName"&&k!=="revision"))throw new HttpError(400,"Invalid card settings.");
  const cardName=b.cardName.normalize("NFC").trim().replace(/ +/g," ");
  if(Array.from(cardName).length>48||/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029<>]/u.test(b.cardName)||
      (cardName&&!/[\p{L}\p{N}]/u.test(cardName)))throw new HttpError(400,"Use a name up to 48 characters, or leave it empty.");
  try{
    const saved=await db.prepare("INSERT INTO reseller_card_settings(owner,card_name,revision) "+
      "SELECT owner,?1,1 FROM portal_resellers WHERE owner=?2 AND enabled=1 AND "+
      "(?3=0 OR EXISTS(SELECT 1 FROM reseller_card_settings WHERE owner=?2 AND revision=?3)) "+
      "ON CONFLICT(owner) DO UPDATE SET card_name=excluded.card_name,revision=revision+1 WHERE revision=?3 "+
      "RETURNING card_name AS cardName,revision").bind(cardName,owner,b.revision).first<Branding>();
    if(!saved)throw new HttpError(409,"Card settings changed. Close and reopen the settings before saving.");
    return saved
  }catch(e){
    if(missingSettings(e))throw new HttpError(503,"Ask your administrator to update customer cards.");
    throw e
  }
}
function label(customer:{name:string;cardName?:string|null}){
  return (customer.cardName||"VPN")+" · "+customer.name
}
export async function customerConfig(db:D1Database,hosts:string[],customer:{uuid:string;name:string;cardName?:string|null}){
  const {host,address}=await settings(db,hosts);
  const link=vlessLink(customer.uuid,host,address).split("#")[0]+"#"+encodeURIComponent(label(customer));
  const code=qr(0,"M");code.addData(link);code.make();
  return {link,image:code.createDataURL(4,16)};
}

type Snapshot={uuid:string;name:string;cardName:string|null;blocked:number;expires_at:number|null;ip_limit:number;
  funded:number;live:number;used:number;quota_bytes:number;now:number};

export async function readCustomerCard(db:D1Database,hosts:string[],b:Record<string,unknown>,env?:FleetEnv,colo=""){
  const {handle,token}=b;
  if(typeof handle!=="string"||!UUID.test(handle)||!validKey(token))throw missing();
  // Reject untrusted handles cheaply before evaluating the monthly funding view.
  const card=await db.prepare("SELECT 1 FROM reseller_cards WHERE handle=? AND token=?").bind(handle,token).first();
  if(!card)throw missing();
  const monthly=await billingReady(db);
  // Repeat the key check in the same snapshot as the access checks.
  const snapshot=(custom:boolean)=>db.prepare(`SELECT c.uuid,c.name,c.blocked,c.expires_at,c.ip_limit,c.quota_bytes,unixepoch() AS now,
    ${custom?"(SELECT card_name FROM reseller_card_settings WHERE owner=c.owner)":"NULL"} AS cardName,
    ${monthly?"c.funded":"c.ip_limit"} AS funded,coalesce(q.used,0) AS used,
    (SELECT count(DISTINCT ip) FROM vpn_leases WHERE uuid=c.uuid AND spent IS NULL
      AND deadline>unixepoch() AND ip<>'') AS live
    FROM reseller_cards k JOIN ${monthly?"reseller_funding":"reseller_customers"} c ON c.handle=k.handle
    JOIN portal_resellers s ON s.owner=c.owner LEFT JOIN vpn_meter q ON q.uuid=c.uuid AND q.epoch=1
    WHERE k.handle=? AND k.token=? AND c.deleted_at IS NULL AND s.enabled=1`).bind(handle,token).first<Snapshot>();
  // Old installations keep serving neutral cards during the rollout.
  const c=await snapshot(true).catch(e=>{if(missingSettings(e))return snapshot(false);throw e});
  if(!c)throw missing();
  const remaining=c.quota_bytes?Math.max(0,c.quota_bytes-c.used):null;
  const status=c.expires_at!==null&&c.expires_at<=c.now?"expired":c.blocked?"paused":
    c.funded<1?"unfunded":remaining===0?"exhausted":"active";
  const usable=status==="active"?c.funded:0;
  // Loading the balance alone never generates a QR or returns a VPN credential.
  const directAvailable=!!(usable&&env&&await directOffer(db,env,c.uuid));
  const profile=b.connect===true&&usable>0?(b.direct===true?
    directAvailable&&env?await issueDirect(db,env,c.uuid,colo,label(c)):undefined:await customerConfig(db,hosts,c)):undefined;
  return {name:c.name,cardName:c.cardName||"",status,directAvailable,asOf:c.now,expiresAt:c.expires_at,usedBytes:c.used,limitBytes:c.quota_bytes||null,
    remainingBytes:remaining,assignedIps:c.ip_limit,fundedIps:c.funded,activeIps:c.live,
    usableIps:usable,availableIps:Math.max(0,usable-c.live),profile};
}
