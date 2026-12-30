// Per-isolate metadata only. A hit can warm policy or suppress a redundant
// diagnostic after a denied INSERT. It can never grant or extend a lease.
type Hint={revision:number;until:number};
const unit=512,limit=4*1024*1024/unit;
export class AdmissionHints{
  private entries=new Map<string,Hint>();
  private negatives=new Map<string,number>();
  hits=0;misses=0;avoided=0;changed=0;
  stats(){return {hits:this.hits,misses:this.misses,avoided:this.avoided,changed:this.changed,
    estimatedBytes:(this.entries.size+this.negatives.size)*unit}}
  recent(id:string,now=Date.now()){
    const e=this.entries.get(id);
    if(e){
      this.entries.delete(id);
      if(e.until>now){this.entries.set(id,e);this.hits++;return true}
    }
    this.misses++;return false;
  }
  accepted(id:string,revision:number,now=Date.now()){
    this.negatives.delete(id);
    if(id.length>64||!Number.isSafeInteger(revision))return;
    const last=this.entries.get(id);
    if(last&&last.revision!==revision)this.changed++;
    this.entries.delete(id);
    if(this.entries.size>=limit-256)this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(id,{revision,until:now+27000+Math.random()*3000});
  }
  unknown(id:string,now=Date.now()){
    this.entries.delete(id);
    if(id.length>64)return;
    if(this.negatives.size>=256)this.negatives.delete(this.negatives.keys().next().value!);
    this.negatives.set(id,now+4000+Math.random()*1000);
  }
  skipDiagnostic(id:string,now=Date.now()){
    this.entries.delete(id);
    if((this.negatives.get(id)??0)>now){this.avoided++;return true}
    this.negatives.delete(id);return false;
  }
}
const hints=new WeakMap<D1Database,AdmissionHints>();
export function metadata(db:D1Database){
  let state=hints.get(db);
  if(!state)hints.set(db,state=new AdmissionHints());
  return state;
}
