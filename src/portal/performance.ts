// On-demand admin reads only. No changes to admission, settlement or the VPN pump.
export async function performanceReport(db:D1Database,batched=false,now=Math.floor(Date.now()/1000)){
  const snapshot=await db.prepare("SELECT end,body FROM pn_performance_report WHERE id=1")
    .first<{end:number;body:string}>().catch((e:unknown)=>{
      if(/no such table: (?:main\.)?pn_performance_report/i.test(String(e)))return null;
      throw e;
    });
  const end=snapshot?.end??Math.floor(now/3600)*3600;
  const [accounts,traffic,nodes,quality]=await db.batch([
    // Renewal grants have a successor. A failed/abandoned grant has no spend.
    // Use the lease deadline window retained by the existing cleanup job.
    db.prepare(`WITH activity AS (
      SELECT uuid, sum(CASE WHEN spent IS NULL AND deadline>?1 THEN 1 ELSE 0 END) active,
        sum(CASE WHEN spent IS NOT NULL AND deadline<=?1 THEN spent ELSE 0 END) bytes,
        sum(CASE WHEN spent IS NOT NULL AND deadline<=?1 AND successor IS NULL THEN 1 ELSE 0 END) closes,
        sum(CASE WHEN spent IS NOT NULL AND deadline<=?1 AND successor IS NOT NULL THEN 1 ELSE 0 END) renewals
      FROM vpn_leases WHERE deadline>?1-300 GROUP BY uuid)
      SELECT coalesce(v.name,m.display_name,r.name,'Unavailable') name,
        CASE WHEN r.uuid IS NOT NULL THEN 'Reseller' WHEN p.uuid IS NOT NULL THEN 'Member' ELSE 'Manual' END kind,
        a.active,a.bytes,a.closes,a.renewals
      FROM activity a
      LEFT JOIN vpn_manual v ON v.uuid=a.uuid AND v.deleted_at IS NULL
      LEFT JOIN portal_managed p ON p.uuid=a.uuid
      LEFT JOIN portal_members m ON m.telegram_sub=p.telegram_sub
      LEFT JOIN reseller_customers r ON r.uuid=a.uuid AND r.deleted_at IS NULL
      WHERE a.active+a.closes+a.renewals>0`).bind(now),
    db.prepare(`SELECT hour, sum(uploaded+downloaded) bytes,
      sum(CASE WHEN route IN ('tcp','doh') THEN uploaded+downloaded ELSE 0 END) worker,
      sum(CASE WHEN route LIKE 'vps:%' THEN uploaded+downloaded ELSE 0 END) vps
      FROM vpn_traffic_hourly WHERE hour>=? AND hour<? GROUP BY hour ORDER BY hour`).bind(end-86400,end),
    db.prepare(`SELECT name,region,cpu,ram,sessions,speed,beat_ms,
      (state='active' AND ready=1 AND beat_ms>=(?1-60)*1000) fresh
      FROM pn_nodes WHERE state!='revoked' AND joined IS NOT NULL ORDER BY name LIMIT 100`).bind(now),
    db.prepare(`SELECT sum(early) early,sum(dns_early) dns,sum(switches) switches,sum(failed) failures
      FROM pn_relay_quality WHERE minute BETWEEN ? AND ?`).bind(Math.floor(now/60)*60-840,now)
  ]);
  type Row={name:string;kind:string;active:number;bytes:number;closes:number;renewals:number};
  const rows=accounts.results as Row[];
  let active=0,closes=0,renewals=0;
  for(const r of rows){active+=r.active;closes+=r.closes;renewals+=r.renewals}
  const top=(key:"bytes"|"closes"|"active")=>rows.filter(x=>x[key]>0).sort((a,b)=>b[key]-a[key]).slice(0,10);
  const hours=traffic.results as {hour:number;bytes:number;worker:number;vps:number}[];
  const bytes=hours.reduce((sum,h)=>sum+h.bytes,0);
  const history=snapshot?JSON.parse(snapshot.body):null;
  return {now,end,history,active,closes,renewals,top:{bytes:top("bytes"),closes:top("closes"),active:top("active")},
    // Two core statements + three per renewal for the unbatched ledger.
    statements:!batched&&closes?2+3*renewals/closes:null,
    hours,bytes,cpuPerGB:history&&bytes&&hours.length===24?history.vpnCpuMs/(bytes/1e9):null,
    nodes:nodes.results,quality:quality.results[0]}
}
