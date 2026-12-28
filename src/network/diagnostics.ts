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
