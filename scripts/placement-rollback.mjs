// Single-run, explicit, version-bound canary rollback. Supply fresh aggregate
// evidence from the monitored deployment. Default is a read-only plan.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {comparePlacement} from './placement-gate.mjs';
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function rollbackPlan(evidence,live,now=Date.now()){
  const {oldVersion,newVersion,canaryId,observedAt,baseline,candidate}=evidence;
  if(![oldVersion,newVersion,canaryId].every(uuid)||oldVersion===newVersion||
     baseline?.versionId!==oldVersion||candidate?.versionId!==newVersion||candidate?.deploymentId!==canaryId)
    throw Error('Missing or mismatched immutable version/deployment evidence');
  if(!Number.isFinite(observedAt)||observedAt>now||now-observedAt>10*60*1000)throw Error('Observation is stale');
  if(live?.id!==canaryId||!Array.isArray(live.versions)||live.versions.length!==2||
     live.versions.some(v=>![oldVersion,newVersion].includes(v.version_id)||!Number.isFinite(v.percentage)||v.percentage<=0)||
     new Set(live.versions.map(v=>v.version_id)).size!==2||live.versions.reduce((n,v)=>n+v.percentage,0)!==100)
    throw Error('Live deployment changed; do not overwrite it');
  const result=comparePlacement(baseline,candidate);
  return {decision:result.decision,reasons:result.reasons,versions:result.decision==='rollback_candidate'?[{version_id:oldVersion,percentage:100}]:null};
}
function current(result){
  if(!Array.isArray(result?.deployments)||!result.deployments.length)throw Error('Unexpected deployment list; no write attempted');
  return result.deployments[0];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [file,profile,worker,...flags]=process.argv.slice(2);
  if(!file||!profile||worker!=='pn-worker'||flags.some(x=>x!=='--apply')||flags.length>1)
    throw Error('Usage: node scripts/placement-rollback.mjs evidence.json PROFILE pn-worker [--apply]');
  const evidence=JSON.parse(readFileSync(file,'utf8'));
  const cf=(...args)=>JSON.parse(execFileSync('cf',[...args,'--profile',profile,'--worker',worker],{encoding:'utf8',timeout:90000,stdio:['ignore','pipe','ignore']}));
  const live=()=>current(cf('workers','deployments','list'));
  const plan=rollbackPlan(evidence,live());
  console.log(JSON.stringify(plan,null,2));
  if(flags.length&&plan.versions){
    // Recheck immediately before writing. Never use force, bypass checks or
    // change D1, secrets, routes, images, or a different operator deployment.
    rollbackPlan(evidence,live());
    cf('workers','deployments','create','--strategy','percentage','--versions',JSON.stringify(plan.versions),'--durable-objects-code-update-mode','deferred');
    const after=live();
    if(after.versions?.length!==1||after.versions[0].version_id!==evidence.oldVersion||after.versions[0].percentage!==100)
      throw Error('Rollback not verified. Do not retry automatically.');
    console.log('Verified prior Worker version at 100%.');
  }
}
