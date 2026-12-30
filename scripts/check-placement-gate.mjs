import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparePlacement} from './placement-gate.mjs';
const baseline={workloadId:'staging-1',clientRegion:'KH',executionColo:'PNH',sessions:10000,durationSeconds:3600,payloadBytes:10000000,
  cpuP50Ms:3,cpuP95Ms:6,cpuP99Ms:141,cpuTotalMs:1000,setupP95Ms:40,setupP99Ms:100,failures:0,reconnects:0,containerPayloadBytes:1000000,peakMemoryMiB:80};
const candidate={...baseline,executionColo:'SIN',cpuP50Ms:2,cpuP95Ms:4,cpuP99Ms:8,cpuTotalMs:800,
  applicationChecks:Object.fromEntries(['bankingSandbox','telegram','voiceVideo','gaming','streaming','ipv4','ipv6','dns','longLived','reconnect','coldStart','quotaSettlement'].map(k=>[k,true]))};
test('matched, complete healthy trial may advance, but unknown RTT and cost stay unknown',()=>{
  const r=comparePlacement(baseline,candidate);
  assert.equal(r.decision,'eligible_for_next_stage');assert.equal(r.candidate.containerRttP95Ms,null);assert.equal(r.candidate.projectedMonthlyProviderCostUsd,null)
});
test('small samples or unmatched traffic are held, not treated as speedup',()=>{
  for(const patch of [{sessions:260},{payloadBytes:1000},{clientRegion:'SG'},{executionColo:'SG'},{cpuP99Ms:null}])
    assert.equal(comparePlacement(baseline,{...candidate,...patch}).decision,'hold');
});
test('stability and compatibility trump CPU and Container savings',()=>{
  for(const patch of [{failures:10},{peakMemoryMiB:120},{setupP95Ms:100},{reconnects:50},{applicationChecks:{...candidate.applicationChecks,voiceVideo:false}}])
    assert.equal(comparePlacement(baseline,{...candidate,...patch}).decision,'rollback_candidate');
});

import {rollbackPlan} from './placement-rollback.mjs';
const oldVersion='00000000-0000-4000-8000-000000000001',newVersion='00000000-0000-4000-8000-000000000002',canaryId='00000000-0000-4000-8000-000000000003';
const evidence={oldVersion,newVersion,canaryId,observedAt:1000,baseline:{...baseline,versionId:oldVersion},candidate:{...candidate,versionId:newVersion,deploymentId:canaryId,failures:15}};
const live={id:canaryId,versions:[{version_id:oldVersion,percentage:95},{version_id:newVersion,percentage:5}]};
test('rollback targets only the verified old version for a degraded monitored canary',()=>{
  assert.deepEqual(rollbackPlan(evidence,live,1001).versions,[{version_id:oldVersion,percentage:100}]);
  assert.equal(rollbackPlan({...evidence,candidate:{...evidence.candidate,failures:0}},live,1001).versions,null);
});
test('stale evidence or intervening configuration change prevents rollback',()=>{
  assert.throws(()=>rollbackPlan(evidence,live,1000+600001),/stale/);
  assert.throws(()=>rollbackPlan(evidence,{...live,id:oldVersion},1001),/changed/);
  assert.throws(()=>rollbackPlan({...evidence,candidate:{...candidate,versionId:oldVersion}},live,1001),/mismatched/);
});
