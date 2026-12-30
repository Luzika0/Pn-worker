// Per isolate, without a flush timer or a storage write. Callers supply only
// bounded operational labels, never exception text, URLs or account details.
const windows=new Map<string,{until:number;skipped:number}>();
export function sampleDiagnostic(key:string,now=Date.now()){
  const previous=windows.get(key);
  if(previous&&now<previous.until){
    previous.skipped++;
    return;
  }
  if(previous)windows.delete(key);
  else if(windows.size>=512)windows.delete(windows.keys().next().value!);
  windows.set(key,{until:now+10000,skipped:0});
  return previous?.skipped??0;
}

// Fixed labels and scalar totals only. No per-packet operations or writes.
const counts={
  upgradeAttempts:0,upgradeAccepted:0,admitted:0,
  tcpFallback:0,timeoutRecovery:0,retryDelayed:0,pendingLimited:0,
  relayBusy:0,alternateOpened:0,udpOpened:0,dnsFailure:0,
  idleClosed:0,clientLost:0,backpressure:0,connectTimeout:0
};
export function countEvent(name:keyof typeof counts){counts[name]++}
export function diagnosticTotals(){return {...counts}}
