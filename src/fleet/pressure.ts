// All inputs to exec are constant. Never pass request data to the shell.
// Missing cgroup counters leave upgrade latency/timeouts as the failover signal.
export const inspectCommand="cd /sys/fs/cgroup || exit 1; "+
  "awk '$1==\"usage_usec\"{print $2}' cpu.stat; cat memory.current; "+
  "awk '$2 ~ /:1F90$/ && $4==\"01\"{n++} END{print n+0}' /proc/net/tcp /proc/net/tcp6";

export type Counters={at:number;cpuUs:number;ram:number;connections:number};
export function parseCounters(text:string,at:number):Counters|null{
  const fields=text.trim().split(/\s+/);
  if(fields.length!==3||fields.some(x=>!/^\d+$/.test(x)||!Number.isSafeInteger(Number(x))))return null;
  const [cpuUs,ram,connections]=fields.map(Number);
  return {at,cpuUs,ram,connections}
}
export function pressure(value:Counters,prev:Counters|undefined,vcpu:number,mem:number,max:number){
  const cpu=prev&&value.at>prev.at&&value.cpuUs>=prev.cpuUs?
    (value.cpuUs-prev.cpuUs)/((value.at-prev.at)*1000*vcpu):0;
  return [cpu,value.ram/(mem*1048576),value.connections/max].map(n=>Math.min(100,Math.round(100*n)))
}

// Return only fresh, already-collected measurements. A status refresh must
// not start the Container, run exec, or extend its idle lifetime.
export function runtimeMetrics(running:boolean,value:Counters|undefined,load:number[],cpuMeasured:boolean,now:number){
  if(!running||!value||now<value.at||now-value.at>=45000)return null;
  return {sampledAt:value.at,cpuPercent:cpuMeasured?load[0]:null,memoryMiB:value.ram/1048576,
    memoryPercent:load[1],listenerSockets:value.connections};
}
