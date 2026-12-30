// Compare matched aggregate staging observations. This code never deploys or
// collects account identifiers. Missing or incomparable evidence fails closed.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const apps=['bankingSandbox','telegram','voiceVideo','gaming','streaming','ipv4','ipv6','dns','longLived','reconnect','coldStart','quotaSettlement'];
const number=(v)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const within=(a,b,tolerance)=>Math.abs(a-b)<=Math.max(a,b)*tolerance;
export function comparePlacement(baseline,candidate){
  const reasons=[];
  const add=(condition,message)=>{if(!condition)reasons.push(message)};
  const fields=['sessions','durationSeconds','payloadBytes','cpuP50Ms','cpuP95Ms','cpuP99Ms','cpuTotalMs','setupP95Ms','setupP99Ms','failures','reconnects','containerPayloadBytes','peakMemoryMiB'];
  for(const [label,s] of [['baseline',baseline],['candidate',candidate]]){
    if(!s||typeof s!=='object')return {decision:'hold',reasons:[label+' observation missing']};
    for(const field of fields)add(number(s[field]),label+' missing/invalid '+field);
    add(typeof s.workloadId==='string'&&s.workloadId.length>0,label+' workload identifier missing');
    add(typeof s.clientRegion==='string'&&s.clientRegion.length>0,label+' client region missing');
    add(typeof s.executionColo==='string'&&/^[A-Z]{3}$/.test(s.executionColo),label+' execution colo unverified');
    add(Number.isInteger(s.sessions)&&s.sessions>=3000,label+' requires at least 3000 completed sessions');
    add(s.durationSeconds>0&&s.payloadBytes>0,label+' empty observation');
    add(Number.isInteger(s.failures)&&s.failures<=s.sessions,label+' invalid failure count');
    add(Number.isInteger(s.reconnects)&&s.reconnects<=s.sessions,label+' invalid reconnect count');
    add(s.cpuP50Ms<=s.cpuP95Ms&&s.cpuP95Ms<=s.cpuP99Ms,label+' CPU quantiles out of order');
    add(s.setupP95Ms<=s.setupP99Ms,label+' setup quantiles out of order');
    add(s.containerPayloadBytes<=s.payloadBytes,label+' Container payload exceeds total');
  }
  if(reasons.length)return {decision:'hold',reasons};
  add(baseline.workloadId===candidate.workloadId&&baseline.clientRegion===candidate.clientRegion,'unmatched workload or client geography');
  add(within(baseline.sessions,candidate.sessions,.1)&&within(baseline.durationSeconds,candidate.durationSeconds,.1)&&within(baseline.payloadBytes,candidate.payloadBytes,.1),'unmatched exposure (sessions, duration or transferred bytes)');
  if(reasons.length)return {decision:'hold',reasons};
  for(const app of apps)add(candidate.applicationChecks?.[app]===true,'missing or failed application gate: '+app);
  const failureRate=candidate.failures/candidate.sessions,baseFailure=baseline.failures/baseline.sessions;
  const reconnectRate=candidate.reconnects/candidate.sessions,baseReconnect=baseline.reconnects/baseline.sessions;
  add(failureRate<.001,'connection failure target not met');
  add(failureRate<=baseFailure+.0002,'connection failure rate regressed');
  add(reconnectRate<=baseReconnect+.001,'reconnection rate regressed');
  add(candidate.setupP95Ms<=baseline.setupP95Ms*1.1+5,'connection setup P95 regressed');
  add(candidate.setupP99Ms<=baseline.setupP99Ms*1.1+5,'connection setup P99 regressed');
  add(candidate.peakMemoryMiB<112,'candidate memory lacks isolate headroom');
  const cpuPerMiB=s=>s.cpuTotalMs*1048576/s.payloadBytes;
  add(cpuPerMiB(candidate)<=cpuPerMiB(baseline)*1.05,'CPU per MiB regressed');
  const summary=s=>({executionColo:s.executionColo,cpuP50Ms:s.cpuP50Ms,cpuP95Ms:s.cpuP95Ms,cpuP99Ms:s.cpuP99Ms,
    cpuMsPerMiB:cpuPerMiB(s),setupP95Ms:s.setupP95Ms,setupP99Ms:s.setupP99Ms,failureRate:s.failures/s.sessions,
    reconnectRate:s.reconnects/s.sessions,containerShare:s.containerPayloadBytes/s.payloadBytes,
    containerRttP95Ms:number(s.containerRttP95Ms)?s.containerRttP95Ms:null,
    containerLocation:typeof s.containerLocation==='string'&&/^[A-Z]{3}$/.test(s.containerLocation)?s.containerLocation:null,
    projectedMonthlyProviderCostUsd:number(s.projectedMonthlyProviderCostUsd)?s.projectedMonthlyProviderCostUsd:null});
  return {decision:reasons.length?'rollback_candidate':'eligible_for_next_stage',reasons,baseline:summary(baseline),candidate:summary(candidate),
    goals:{cpuP50:candidate.cpuP50Ms<=3,cpuP95:candidate.cpuP95Ms<=5,cpuP99:candidate.cpuP99Ms<=10,
      containerShare:candidate.containerPayloadBytes/candidate.payloadBytes<=.1,
      containerRtt:number(candidate.containerRttP95Ms)?candidate.containerRttP95Ms<=6:null}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==4)throw Error('Usage: node scripts/placement-gate.mjs baseline.json candidate.json');
  const result=comparePlacement(...process.argv.slice(2).map(p=>JSON.parse(readFileSync(p,'utf8'))));
  console.log(JSON.stringify(result,null,2));
  if(result.decision!=='eligible_for_next_stage')process.exitCode=1;
}
