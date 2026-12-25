import { HttpError } from "./accounts";
import { TRIAL } from "./subscriptions";

export interface TrialOffer {
  revision:number;
  days:number;
  bytes:number;
  cooldownDays:number;
  published:boolean;
  headline:string;
  headlineKm:string;
}
export const defaultOffer:TrialOffer={
  revision:0,days:TRIAL.days,bytes:TRIAL.bytes,cooldownDays:TRIAL.cooldownDays,
  published:true,headline:"",headlineKm:""
};

export async function getOffer(db:D1Database):Promise<TrialOffer>{
  const row=await db.prepare(`SELECT revision,days,quota_bytes bytes,cooldown_days cooldownDays,
    published,headline,headline_km headlineKm FROM portal_trial_current`).first<TrialOffer>();
  if(!row)throw new HttpError(503,"Trial settings unavailable");
  return {...row,published:!!row.published};
}

// Keep the public pages available during migration. Never send a hidden
// offer's copy or settings to an unauthenticated visitor.
export async function publicOffer(db?:D1Database):Promise<TrialOffer|null>{
  if(!db?.prepare)return defaultOffer;
  try{
    const offer=await getOffer(db);
    return offer.published?offer:null;
  }catch(e){
    if(e instanceof Error&&/no such table: (?:main\.)?portal_trial_current\b/i.test(e.message))return defaultOffer;
    return null;
  }
}
export function escapeCopy(value:string){
  return value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#39;");
}

function count(x:unknown,min:number,label:string){
  if(typeof x!=="number"||!Number.isSafeInteger(x)||x<min||x>3650)
    throw new HttpError(400,label+" must be a whole number between "+min+" and 3650.");
  return x;
}
function headline(x:unknown){
  if(x===undefined)return "";
  if(typeof x!=="string"||x.trim().length>80||/[\u0000-\u001f]/.test(x))
    throw new HttpError(400,"Enter a single line up to 80 characters.");
  return x.trim();
}
export async function saveOffer(db:D1Database,b:Record<string,unknown>){
  const days=count(b.days,1,"Duration"),cooldown=count(b.cooldownDays,0,"Wait time");
  const gb=b.dataGb;
  if(typeof gb!=="number"||gb<0.1||gb>1000000||!Number.isInteger(gb*10))
    throw new HttpError(400,"Enter 0.1 to 1,000,000 GB in steps of 0.1.");
  if(typeof b.published!=="boolean"||typeof b.revision!=="number"||!Number.isSafeInteger(b.revision)||b.revision<0)
    throw new HttpError(400,"Missing publication status or version.");
  const row=await db.prepare(`INSERT INTO portal_trial_settings
    (id,revision,days,quota_bytes,cooldown_days,published,headline,headline_km)
    SELECT 1,revision+1,?,?,?,?,?,? FROM portal_trial_current WHERE revision=?
    ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,days=excluded.days,
      quota_bytes=excluded.quota_bytes,cooldown_days=excluded.cooldown_days,published=excluded.published,
      headline=excluded.headline,headline_km=excluded.headline_km
    RETURNING revision,days,quota_bytes bytes,cooldown_days cooldownDays,published,headline,headline_km headlineKm`)
    .bind(days,Math.round(gb*1e9),cooldown,b.published?1:0,headline(b.headline),headline(b.headlineKm),b.revision)
    .first<TrialOffer>();
  if(!row)throw new HttpError(409,"The offer changed. Reload the editor and try again.");
  return {...row,published:!!row.published};
}
