import {snapshotPolicy,time} from "../fleet/model";
import {HttpError} from "../portal/accounts";

export const initial={rollout:0,adaptive:0,poolMiB:16,maxKiB:64,dns:true,cache:true,budgetGB:500,
  allowListedQuic:false,exceptionalTcp:true};
export type Options=typeof initial;
// Routing and the delayed reader have independent cohorts. Preserve the
// existing fleet reader on untouched accounts, including at zero rollout.
export function readerModeFor(options:Options|undefined,routed:boolean,legacy:boolean,delayed:boolean,legacyBulk:boolean,port:number){
  const bulk=!!options&&delayed&&port!==53;
  if(routed||bulk)return {v3:true,adaptive:false,bulk};
  return {v3:false,adaptive:legacy,bulk:legacyBulk&&port!==53};
}
const stages=[0,1,5,10,25,50,100];
export function validate(raw:unknown):Options{
  const invalid=()=>new HttpError(400,"Invalid serverless settings");
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw invalid();
  const x=raw as Options;
  if(Object.keys(x).length!==Object.keys(initial).length||
     !Object.keys(initial).every(k=>Object.hasOwn(x,k)&&typeof x[k as keyof Options]===typeof initial[k as keyof Options])||
     !stages.includes(x.rollout)||!Number.isInteger(x.adaptive)||x.adaptive<0||x.adaptive>100||
     ![16,32,48,64].includes(x.poolMiB)||![64,128].includes(x.maxKiB)||
     !Number.isInteger(x.budgetGB)||x.budgetGB<1||x.budgetGB>1000000)throw invalid();
  return {...x};
}
type Row={version:number;config:string|null}&NonNullable<Parameters<typeof snapshotPolicy>[0]>;
function decode(row:Row){
  const options=row.config===null?{...initial}:validate(JSON.parse(row.config));
  const table=snapshotPolicy(row,[]);
  Object.assign(table.policy,{mode:"off",vpsTcpPercent:0,autoNodes:[],directRollout:0,
    tcpRollout:options.adaptive,automatic:false,gameTarget:"container"});
  return {options,version:row.version,table};
}
const local=new WeakMap<D1Database,{until:number;state:ReturnType<typeof decode>}>();
// Preload non-sensitive policy only for a recent, previously admitted account.
// This invocation alone awaits the read. A marker limits speculative work.
const warming=new WeakMap<D1Database,object>();
export function policyReady(db:D1Database){
  return (local.get(db)?.until??0)>Date.now();
}
export function warmConfig(db:D1Database){
  if(warming.has(db)||policyReady(db)||local.get(db)?.state.options.cache===false)return;
  const marker={};
  warming.set(db,marker);
  return config(db).then(()=>{},()=>{}).finally(()=>{
    if(warming.get(db)===marker)warming.delete(db);
  });
}
let hits=0,misses=0;
export function routingStats(){return {hits,misses}}
export async function config(db:D1Database,fresh=false){
  const now=Date.now(),item=local.get(db);
  if(!fresh&&item&&item.until>now){hits++;return item.state}
  misses++;
  const row=await db.prepare(`SELECT coalesce(s.revision,0) version,s.settings config,
    coalesce(p.settings,'{}') settings,coalesce(p.revision,0) revision,p.updated,
    0 observed,0 start,0 bytes FROM (SELECT 1 id) a LEFT JOIN pn_serverless s USING(id)
    LEFT JOIN pn_policy p USING(id)`).first<Row>();
  if(!row)throw Error("Missing routing configuration");
  const state=decode(row);
  const current=local.get(db);
  if(current&&(current.state.version>state.version||current.state.version===state.version&&current.state.table.revision>state.table.revision))return current.state;
  local.set(db,{until:state.options.cache?now+4000+Math.random()*1000:0,state});
  return state;
}
export async function save(db:D1Database,body:Record<string,unknown>){
  const options=validate(body.options);
  const old=await config(db,true);
  if(body.version!==old.version)throw new HttpError(409,"Refresh settings before saving");
  if(stages.indexOf(options.rollout)>stages.indexOf(old.options.rollout)+1)
    throw new HttpError(400,"Advance one verified stage at a time");
  const next=await db.prepare(`INSERT INTO pn_serverless(id,revision,settings,updated)
    VALUES(1,?1+1,?2,?3) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,
    settings=excluded.settings,updated=excluded.updated WHERE revision=?1 RETURNING revision`)
    .bind(old.version,JSON.stringify(options),time()).first();
  if(!next)throw new HttpError(409,"Concurrent settings change");
  local.delete(db);warming.delete(db);
  console.info("[Serverless] settings",{revision:old.version+1,rollout:options.rollout});
}
export function budget(bytes:number,limit:number,now:number,start:number,end:number){
  const ratio=bytes/limit;
  return {mode:ratio>=.9?"Critical":ratio>=.8?"Conservation":ratio>=.6?"Optimization":"Normal",
    remaining:Math.max(0,limit-bytes),forecast:now-start>=3600?Math.round(bytes*(end-start)/(now-start)):null};
}
// Isolate-local, keyed only by internal shard name. Never track client aborts.
export class RelayBusy extends Error{constructor(){super("Relay listener unavailable")}}
const breakers=new Map<string,{errors:number;until:number;probe:boolean;last:number}>();
export function openCircuits(){return [...breakers.values()].filter(x=>x.until>Date.now()||x.probe).length}
export async function guarded<T>(key:string,signal:AbortSignal,open:()=>Promise<T>){
  const prior=breakers.get(key);
  if(prior&&(prior.until>Date.now()||prior.probe))throw new RelayBusy();
  if(prior?.until)prior.probe=true;
  try{const result=await open();breakers.delete(key);return result}
  catch(e){
    if(prior)prior.probe=false;
    if(!signal.aborted&&e instanceof RelayBusy){
      const previous=breakers.get(key);
      const errors=previous&&Date.now()-previous.last<10000?previous.errors+1:1;
      breakers.set(key,{errors,last:Date.now(),until:errors>=3?Date.now()+1500:0,probe:false});
    }
    throw e;
  }
}
