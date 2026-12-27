import qr from "qrcode-generator";
import { UUID, VPN_ADDRESS, vlessLink } from "./plans";

export class HttpError extends Error { constructor(public status:number,message:string){super(message);} }
function result(data:unknown,status=200){
  return Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
}
const hostPattern=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export function vpnHosts(base:string,extra=""){
  return [...new Set([new URL(base).hostname,...extra.split(",").map(v=>v.trim().toLowerCase()).filter(v=>hostPattern.test(v))])];
}
export async function settings(db:D1Database,hosts:string[]){
  const row=await db.prepare("SELECT address,host FROM vpn_settings WHERE id=1").first<{address:string;host:string}>();
  return {address:row?.address??VPN_ADDRESS,host:row&&hosts.includes(row.host)?row.host:hosts[0],hosts};
}
function num(value:unknown,min:number,max:number){
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)throw new HttpError(400,"Value outside the allowed range");
  return value;
}
function quota(value:unknown){
  if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>1000000||!Number.isInteger(value*10))throw new HttpError(400,"Enter GB in steps of 0.1");
  return Math.round(value*1e9);
}
function name(value:unknown){
  if(typeof value!=="string"||!value.trim()||value.trim().length>64)throw new HttpError(400,"Enter an account name up to 64 characters");
  return value.trim();
}
export async function accountRoute(db:D1Database,path:string,method:string,hosts:string[],body:()=>Promise<Record<string,unknown>>){
  const resource=path.slice("/api/portal/admin/".length);
  if(resource==="settings"){
    if(method==="GET")return result(await settings(db,hosts));
    if(method==="PUT"){
      const {address,host}=await body();
      if(typeof address!=="string"||!(hostPattern.test(address)||(/^(?:\d{1,3}\.){3}\d{1,3}$/.test(address)&&address.split(".").every(n=>Number(n)<=255&&String(Number(n))===n)))||
        typeof host!=="string"||!hosts.includes(host))throw new HttpError(400,"Check the VPN address and domain");
      await db.prepare("INSERT OR REPLACE INTO vpn_settings(id,address,host) VALUES(1,?,?)").bind(address,host).run();
      return result({address,host,hosts});
    }
  }
  if(resource==="accounts"&&method==="GET"){
    const accounts=await db.prepare(`SELECT a.uuid,a.revision,a.blocked,a.ip_limit,a.quota_bytes,
      CASE WHEN a.expires_at<253402300799 AND (v.uuid IS NULL OR v.first_used IS NOT NULL) THEN a.expires_at END expires_at,
      v.first_used,v.validity_days,coalesce(v.name,m.display_name) name,p.plan_id,p.telegram_sub,
      coalesce(q.used,0) used
      FROM vpn_access a LEFT JOIN vpn_manual v ON v.uuid=a.uuid
      LEFT JOIN portal_managed p ON p.uuid=a.uuid LEFT JOIN portal_members m ON m.telegram_sub=p.telegram_sub
      LEFT JOIN vpn_meter q ON q.uuid=a.uuid AND q.epoch=a.quota_epoch
      WHERE v.uuid IS NOT NULL OR p.uuid IS NOT NULL
      ORDER BY coalesce(v.created_at,m.created_at) DESC,a.uuid`).all();
    return result({accounts:accounts.results});
  }
  if(resource==="accounts"&&method==="POST"){
    const b=await body();
    const id=typeof b.uuid==="string"?b.uuid.toLowerCase():crypto.randomUUID();
    if(!UUID.test(id)||id==="00000000-0000-0000-0000-000000000000")throw new HttpError(400,"Invalid UUID");
    // Legacy schemas require a positive connection_limit. Admission ignores it.
    const row=await db.prepare(`INSERT OR IGNORE INTO vpn_manual(uuid,name,created_at,connection_limit,ip_limit,validity_days,quota_bytes)
      SELECT ?,?,unixepoch(),?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM portal_managed WHERE uuid=?)
      AND NOT EXISTS(SELECT 1 FROM portal_members WHERE vpn_uuid=?) RETURNING uuid`)
      .bind(id,name(b.name),65535,num(b.clientIpLimit??3,0,65535),num(b.validityDays??0,0,36500),quota(b.bandwidthLimitGb??0),id,id).first();
    if(!row)throw new HttpError(409,"UUID already used. Generate a new UUID.");
    return result(row,201);
  }
  const match=resource.match(/^accounts\/([a-f0-9-]+)(?:\/(config|disconnect|reset-ips))?$/);
  if(!match||!UUID.test(match[1]))return;
  const [,id,action]=match;
  if(action==="config"&&method==="GET"){
    const account=await db.prepare(`SELECT coalesce(p.plan_id,m.plan_id) AS plan_id,m.display_name
      FROM vpn_access a LEFT JOIN portal_managed p ON p.uuid=a.uuid
      LEFT JOIN portal_members m ON m.telegram_sub=p.telegram_sub OR (p.uuid IS NULL AND m.vpn_uuid=a.uuid) WHERE a.uuid=?`)
      .bind(id).first<{plan_id:string|null;display_name:string|null}>();
    if(!account)throw new HttpError(404,"Unknown account");
    const {host,address}=await settings(db,hosts);
    const link=vlessLink(id,host,address,account.plan_id,account.display_name);
    const code=qr(0,"M");
    code.addData(link);code.make();
    return result({link,image:code.createDataURL(4,16)});
  }
  if((action==="disconnect"||action==="reset-ips")&&method==="POST"){
    // Invalidate renewal. Keep the reservation until the old channel settles or times out.
    await db.batch([
      db.prepare("UPDATE vpn_manual SET revision=revision+1 WHERE uuid=? AND deleted_at IS NULL").bind(id),
      db.prepare("UPDATE portal_managed SET revision=revision+1 WHERE uuid=?").bind(id),
      db.prepare("UPDATE vpn_meter SET ip='' WHERE uuid=? AND NOT EXISTS(SELECT 1 FROM vpn_leases WHERE uuid=? AND spent IS NULL AND deadline>unixepoch())").bind(id,id)
    ]);
    return result({ok:true});
  }
  if(action)return;
  if(method==="DELETE"){
    const [deleted]=await db.batch([
      db.prepare("UPDATE vpn_manual SET blocked=1,deleted_at=unixepoch(),name='',revision=revision+1 WHERE uuid=? AND deleted_at IS NULL RETURNING uuid").bind(id),
      db.prepare("UPDATE portal_members SET vpn_uuid=NULL,plan_id=NULL WHERE vpn_uuid=? AND EXISTS(SELECT 1 FROM vpn_manual WHERE uuid=? AND deleted_at IS NOT NULL)").bind(id,id)
    ]);
    if(!deleted.results.length)throw new HttpError(409,"Only manual accounts can be deleted");
    return result({ok:true});
  }
  if(method==="PATCH"){
    const b=await body();
    if(b.clientIpLimit!==undefined&&Object.keys(b).length===1){
      const limit=num(b.clientIpLimit,0,65535);
      const managed=await db.prepare("SELECT plan_id FROM portal_managed WHERE uuid=?").bind(id).first<{plan_id:string}>();
      if(managed){
        if(managed.plan_id==="trial")throw new HttpError(409,"Trials allow one public IP.");
        if(limit<1)throw new HttpError(400,"Paid subscriptions require a positive IP limit.");
        // Recheck the plan in the write. The override follows the Telegram
        // member across renewals and never changes trial usage or expiry.
        const [saved]=await db.batch([
          db.prepare(`INSERT INTO portal_member_controls(telegram_sub,paid_ip_limit)
            SELECT telegram_sub,? FROM portal_managed WHERE uuid=? AND plan_id!='trial'
            ON CONFLICT(telegram_sub) DO UPDATE SET paid_ip_limit=excluded.paid_ip_limit,
              request_kind=NULL,requested_at=NULL,declined=0 RETURNING telegram_sub`).bind(limit,id),
          db.prepare(`UPDATE portal_managed SET revision=revision+1,sync_attempt_at=0
            WHERE uuid=? AND plan_id!='trial'`).bind(id)
        ]);
        if(!saved.results.length)throw new HttpError(409,"Plan changed. Refresh the account.");
        return result({uuid:id,clientIpLimit:limit});
      }
    }
    const set:string[]=[],values:(string|number)[]=[];
    function put(k:string,v:string|number){set.push(k+"=?");values.push(v)}
    if(b.name!==undefined)put("name",name(b.name));
    if(b.clientIpLimit!==undefined)put("ip_limit",num(b.clientIpLimit,0,65535));
    if(b.bandwidthLimitGb!==undefined)put("quota_bytes",quota(b.bandwidthLimitGb));
    if(b.validityDays!==undefined){
      put("validity_days",num(b.validityDays,0,36500));
      if(b.restartValidity===true)set.push("first_used=NULL");
    }
    if(typeof b.enabled==="boolean")put("blocked",b.enabled?0:1);
    if(!set.length)throw new HttpError(400,"No account changes");
    const row=await db.prepare("UPDATE vpn_manual SET "+set.join(",")+",revision=revision+1 WHERE uuid=? AND deleted_at IS NULL RETURNING uuid").bind(...values,id).first();
    if(!row)throw new HttpError(409,"Manage subscription status through Telegram members");
    return result(row);
  }
}
