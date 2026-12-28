// Only the private Cloudflare Durable Object can start this process. No web
// listener, shell, user-selected origin, files, credential in argv or redirects.
export interface AgentRequest {
  path:string;
  requestId:string;
  body?:string;
  idempotency?:string;
  dryRun:boolean;
}
export interface AgentResult { status:number; body:string; ray:string; mitigated:string }
const executable="/usr/bin/curl";
const limit=262144;

export async function checkAgent(container:Container){
  const child=await container.exec([executable,"-q","--version"],{
    signal:AbortSignal.timeout(3000),stdout:"ignore",stderr:"ignore"
  });
  if(await child.exitCode!==0)throw Error("Payment agent unavailable");
}

export async function agentRequest(container:Container,credential:string,input:AgentRequest):Promise<AgentResult>{
  const {path,requestId,body,idempotency,dryRun}=input;
  const generate=path==="/qr/generate";
  const read=path==="/me"||/^\/qr\/check\/txn_[a-zA-Z0-9_-]{1,120}$/.test(path);
  const expire=/^\/qr\/expire\/txn_[a-zA-Z0-9_-]{1,120}$/.test(path);
  if(!/^[a-zA-Z0-9._~+\/=-]{1,512}$/.test(credential)||!/^([a-f0-9]-?){32}$/.test(requestId)||
     (!generate&&!read&&!expire)||(dryRun&&!generate)||
     (generate&&!dryRun?!/^(rs_)?[a-f0-9]{20}$/.test(idempotency??""):idempotency!==undefined)||
     (read?body!==undefined:typeof body!=="string"||body.length>8192||/[\x00-\x1f]/.test(body))||
     (expire&&body!=="{}"))throw Error("Invalid payment request");

  // curl's config grammar accepts double-quoted values with escaped quotes
  // and backslashes. Body is already compact JSON, never a filename.
  const lines=[
    'url = "https://khpay.site/api/v1'+path+'"',
    'header = "Authorization: Bearer '+credential+'"',
    'header = "X-Request-ID: '+requestId+'"',
    'header = "Accept: application/json"',
    'header = "Content-Type: application/json"',
  ];
  if(dryRun)lines.push('header = "X-Dry-Run: true"');
  if(idempotency)lines.push('header = "Idempotency-Key: pncam-'+idempotency+'"');
  if(body!==undefined)lines.push("data-raw = "+JSON.stringify(body));
  const child=await container.exec([executable,"-q","--silent","--proto","=https","--noproxy","*",
    "--connect-timeout","4","--max-time","8","--max-filesize",String(limit),
    "--write-out","\n%{response_code}\n%header{cf-ray}\n%header{cf-mitigated}","--config","-"],{
      stdin:new Response(lines.join("\n")+"\n").body!,stderr:"ignore",signal:AbortSignal.timeout(9000)
    });
  const result=await child.output();
  if(result.exitCode!==0||result.stdout.byteLength>limit+1024)throw Error("Payment transport failed");
  const raw=new TextDecoder().decode(result.stdout);
  const trailer=/\n([2-5]\d\d)\n([^\r\n]*)\n([^\r\n]*)$/.exec(raw);
  if(!trailer)throw Error("Invalid payment transport response");
  return {status:Number(trailer[1]),body:raw.slice(0,trailer.index),ray:trailer[2],mitigated:trailer[3]};
}
