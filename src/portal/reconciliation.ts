// Only the scheduled sweep backs off. A verified webhook or the owner can
// always request an immediate check. Keep checked_at a real attempt time.
// Filter before LIMIT so failed transactions cannot monopolize the queue.
export function dueForCheck(kind:"customer"|"reseller"){
  const checked=kind==="customer"?"c.checked_at":"checked_at";
  const expires=kind==="customer"?"k.expires_at":"expires_at";
  return `${checked} <= unixepoch() - CASE
    WHEN ${checked} <= ${expires}+600 THEN 60
    WHEN ${checked} <= ${expires}+3600 THEN 600
    WHEN ${checked} <= ${expires}+14400 THEN 1800
    ELSE 3600 END`;
}

// Do not launch ten simultaneous curl processes on a small Container. Each
// runner takes the next order as soon as it finishes, even after a failure.
export async function sweep<T>(orders:T[],verify:(order:T)=>Promise<unknown>){
  let index=0,failed=0;
  async function run(){
    while(index<orders.length){
      const order=orders[index++];
      try{await verify(order)}catch{failed++}
    }
  }
  await Promise.all([run(),run()]);
  return failed;
}
