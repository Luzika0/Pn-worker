import {gameCatalog} from "./profiles";
// Keep private registration material in a short-lived dialog only.
export const fleetClient=String.raw`
"use strict";
const $=id=>document.getElementById(id);
const el=(name,value,cls)=>{const e=document.createElement(name);if(value!=null)e.textContent=value;if(cls)e.className=cls;return e};
const btn=(text,fn,cls)=>{const b=el("button",text,cls);b.type="button";b.onclick=fn;return b};
const usd=n=>"$"+(n/100).toFixed(2);
const display=n=>new Intl.NumberFormat("en",{maximumFractionDigits:1}).format(n);
const gb=n=>display(n/1e9)+" GB";
const size=n=>n===0?"0 B":n<1000?n+" B":n<1e6?display(n/1e3)+" KB":n<1e9?display(n/1e6)+" MB":gb(n);
const date=t=>new Date(t*1000).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Phnom_Penh"});
const modes={"off":"Original routing","container":"Container first","balanced":"Balance across both","vps":"VPS first","vps-only":"VPS only"};
const modal=$("modal"),body=$("body");
let data,busy=false,page=0,hide,finance=null;
const notice=text=>{clearTimeout(hide);$("status").textContent=text;hide=setTimeout(()=>$("status").textContent="",4600)};
function dialog(title){
  $("heading").textContent=title;$("error").textContent="";body.replaceChildren();
  if(!modal.open)modal.showModal();modal.scrollTop=0
}
$("close").onclick=()=>modal.close();
modal.onclose=()=>{body.replaceChildren();$("error").textContent=""};
modal.oncancel=e=>{if(busy)e.preventDefault()};
async function api(input,path="fleet"){
  const res=await fetch("/api/portal/admin/"+path,{cache:"no-store",redirect:"error",
    ...(input?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)}:{})});
  if(res.status===401){location.replace("/admin");throw Error("Sign in as admin.")}
  const result=await res.json();
  if(!res.ok)throw Error(result.error||"Request failed. Refresh and try again.");
  return result
}
function lock(value){
  busy=value;
  $("refresh").disabled=value;$("close").disabled=value;
  for(const id of ["add","policy","profiles"])$(id).disabled=value||!data?.configured
}
async function refresh(){
  if(busy)return;
  lock(true);
  try{
    data=await api();
    if(!finance||finance.when<Date.now()-300000){
      try{finance={...await api(null,"business"),when:Date.now()}}catch{finance=null}
    }
    render()
  }catch(e){$("problem").textContent=e.message}
  finally{lock(false)}
}
async function save(input){
  if(busy)return;
  lock(true);
  const submit=body.querySelector('[type="submit"]');
  if(submit)submit.disabled=true;
  try{
    const result=await api(input);
    if(result.token)install(result);
    else{
      if(modal.open)modal.close();
      notice(input.action==="probe"?(result.ok?"HTTPS verified · "+result.rtt+" ms"+(result.httpMs?" · Network "+result.httpMs+" ms":""):"Probe failed. Check DNS, TLS and the agent."):"Saved")
    }
  }catch(e){
    if(modal.open)$("error").textContent=e.message;
    else $("problem").textContent=e.message;
    return
  }finally{if(submit)submit.disabled=false;lock(false)}
  await refresh()
}
function install(entry){
  dialog("Connect "+entry.host);
  const block=el("div",null,"stack");
  block.append(el("p","On a dedicated Ubuntu VPS, point this hostname to the server using DNS only, unless you chose automatic DNS. Open TCP 80 and 443."));
  function copy(title,value,secret){
    const label=el("label",title),box=el(secret?"input":"textarea");
    if(secret){box.type="password";box.id="code";box.autocomplete="off"}else box.rows=4;
    box.value=value;box.readOnly=true;label.append(box);
    const row=el("div",null,"row");
    row.append(btn(secret?"Copy code":"Copy command",async e=>{
      const b=e.currentTarget;
      try{await navigator.clipboard.writeText(value);b.textContent="Copied"}
      catch{if(secret)box.type="text";box.select();b.textContent="Select and copy manually"}
    },"primary"));
    if(secret)row.append(btn("Show / hide",()=>box.type=box.type==="password"?"text":"password"));
    block.append(label,row)
  }
  copy("1. Run this command on the VPS",entry.command,false);
  copy("2. Paste the code at the hidden prompt",entry.token,true);
  block.append(el("p","This code expires in 15 minutes and works once. Closing this dialog clears it. Generate a new code if needed.","notice"),
    el("p","3. Wait for installation, refresh this list, then probe and activate the server. Use Routing settings to start sending traffic."));
  body.append(block)
}
function confirmAction(title,hint,input){
  dialog(title);const form=el("form",null,"stack");
  const submit=el("button",title,input.action==="revoke"?"danger":"primary");submit.type="submit";
  form.append(el("p",hint),submit);
  form.onsubmit=e=>{e.preventDefault();save(input)};body.append(form)
}
const catalog=${JSON.stringify(gameCatalog)};
function profiles(){
  const p=data.policy,rev=data.revision,rules=[...(p.gameRules||[])];
  dialog("Games & payments");
  const form=el("form",null,"stack");form.id="games";
  form.append(el("p",p.mode==="off"?"Original routing is active. Game preferences are paused. The payment setting still applies.":"Only new connections change. Existing sessions stay on their current route.","notice"));
  function select(key,title,options,initial){
    const label=el("label",title),box=el("select");box.name=key;
    for(const [id,name] of options)box.add(new Option(name,id));
    box.value=initial;if(!box.value)box.selectedIndex=0;
    label.append(box);form.append(label);return box
  }
  const mode=select("games","Game detection",[
    ["off","Off"],["auto","Automatic · presets + my addresses"],["manual","Manual · my addresses only"]
  ],p.games||"off");
  const targets=[["auto","Automatic · prefer responsive VPSs"]];
  if(p.mode!=="vps-only")targets.push(["container","Container first"]);
  for(const n of data.nodes)if(n.state==="active"||n.id===p.gameTarget)targets.push([n.id,n.name+" · "+n.region+(n.reason?" ("+n.reason+")":"")]);
  const target=select("gameTarget","Preferred game relay",targets,p.gameTarget||"auto");
  const hint=el("p",null,"hint");
  mode.onchange=()=>{
    target.disabled=mode.value==="off";
    hint.textContent=target.disabled?"Saved addresses are inactive.":"Matches route TCP and UDP together for "+(p.mode==="vps-only"?"all accounts":p.canary+"% of accounts")+". Unavailable relays fall back within your limits."
  };mode.onchange();form.append(hint);
  const details=el("details",null,"rule"),catalogList=el("div",null,"catalog");
  details.append(el("summary",catalog.length+" game presets"),catalogList);
  for(const [title,...domains] of catalog){
    const row=el("div",title);row.append(el("small",domains.join(" · ")));catalogList.append(row)
  }
  form.append(details);
  const label=el("label","Game domain or public IP"),addr=el("input"),list=el("div",null,"ruleList");
  addr.maxLength=253;addr.placeholder="play.example.com";addr.autocomplete="off";addr.name="gameAddress";
  label.append(addr);
  function draw(){
    list.replaceChildren();
    for(const value of rules){
      const row=el("div",null,"line");
      const remove=btn("Remove",()=>{rules.splice(rules.indexOf(value),1);draw();addr.focus()});
      remove.setAttribute("aria-label","Remove "+value);row.append(el("b",value),remove);list.append(row)
    }
  }
  addr.oninput=()=>addr.setCustomValidity("");
  function add(){
    const value=addr.value.trim().toLowerCase().replace(/\.$/,"");
    let error="";
    if(!value||/[\/*?#@\s]/.test(value)||(!value.includes(".")&&!value.includes(":")))error="Enter a hostname or public IP only.";
    else if(rules.includes(value))error="Address already added.";
    else if(rules.length>=32)error="Remove an address before adding another.";
    addr.setCustomValidity(error);if(error){addr.reportValidity();return false}
    rules.push(value);addr.value="";draw();return true
  }
  addr.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();add()}};
  form.append(label,btn("Add game address",add),list,el("small","Domains include subdomains. Use an exact public IP for clients that send only IPs. Avoid shared CDN addresses. Up to 32 entries."));draw();
  const payment=el("input"),payLabel=el("label",null,"row");
  payment.type="checkbox";payment.name="paymentContainer";payment.checked=p.paymentContainer!==false;
  payLabel.append(payment,"Use only the Container for KHPAY and ABA PayWay");
  const submit=el("button","Save preferences","primary");submit.type="submit";
  form.append(payLabel,el("small","Includes the KHPAY API and recognized payment hosts, even in VPS only mode. New checkouts wait for a healthy Container and pause at the transfer cutoff. Turn off to restore standard routing."),submit);
  form.onsubmit=e=>{
    e.preventDefault();
    if(addr.value.trim()&&!add())return;
    if(mode.value==="manual"&&!rules.length){addr.setCustomValidity("Add a game address first.");addr.reportValidity();return}
    save({...p,action:"policy",revision:rev,games:mode.value,gameTarget:target.value,gameRules:rules,paymentContainer:payment.checked})
  };
  body.append(form);mode.focus()
}
const hybridReady=n=>n.version===data.release&&!n.reason&&n.beat_ms>=((data.updated||0)+1)*1000;
function hybridSettings(section,percent,manual,inputs){
  const panel=section.parentElement;
  const rules=data.hybridRules||{},entries=Object.entries(rules);
  const ready=data.nodes.filter(hybridReady).length;
  const presets=el("div",null,"row");
  const buttons=[0,25,50,75,100].map(value=>btn(value+"%",()=>{percent.value=value;percent.focus()}));
  presets.append(...buttons);
  const status=el("p",ready?ready+" hybrid "+(ready===1?"server is":"servers are")+" ready.":"No hybrid server is ready. Check the agent version, capacity and heartbeat. Customers can keep using the regular profile.",ready?"hint":"notice");
  const label=el("label","Customer VPN UUID (optional)"),uuid=el("input");
  uuid.type="password";uuid.autocomplete="off";uuid.name="hybridUuid";uuid.maxLength=36;
  uuid.placeholder="Regular profile UUID";label.append(uuid);
  const action=el("label","Customer assignment"),choice=el("select");choice.name="hybridChoice";
  for(const [value,text] of [["","No change"],["include","Include in hybrid"],["exclude","Regular only"],["auto","Follow rollout"]])
    choice.add(new Option(text,value));
  action.append(choice);
  const grid=el("div",null,"fields");grid.append(label,action);
  const match=el("small","Enter a UUID to check its current assignment.");
  const list=el("details",null,"rule"),reset=el("select"),remove=el("label","Return an account to automatic selection");
  reset.name="hybridReset";reset.add(new Option("No change",""));
  for(const [key,mode] of entries)reset.add(new Option("#"+key.slice(0,10)+(mode==="include"?" · Include":" · Regular only"),key));
  remove.append(reset);list.append(el("summary","Saved exceptions · "+entries.length+" / "+(data.maxHybridRules||100)),remove);
  list.hidden=!entries.length;
  manual.onchange=()=>{
    percent.disabled=manual.checked;
    for(const b of buttons)b.disabled=manual.checked;
    if(manual.checked)percent.value=0
  };manual.onchange();
  const validate=()=>{
    const value=uuid.value.trim();
    uuid.setCustomValidity(value&&!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)?
      "Enter a valid VPN UUID.":choice.value&&!value?"Enter the customer’s regular UUID.":"");
    choice.setCustomValidity(uuid.value.trim()&&!choice.value?"Select a customer assignment.":"");
    reset.disabled=!!(choice.value||uuid.value.trim());
    if(reset.disabled)reset.value=""
  };
  choice.onchange=validate;
  uuid.oninput=async()=>{
    validate();
    const value=uuid.value.trim().toLowerCase();
    if(!value){match.textContent="Enter a UUID to check its current assignment.";return}
    if(!uuid.validity.valid){match.textContent=uuid.validationMessage;return}
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
    const key=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
    if(value===uuid.value.trim().toLowerCase())
      match.textContent="#"+key.slice(0,10)+" · "+({include:"Included",exclude:"Regular only"}[rules[key]]||"Follows rollout")
  };
  inputs.hybridAssignment=()=>choice.value?{uuid:uuid.value.trim(),choice:choice.value}:reset.value?{key:reset.value,choice:"auto"}:undefined;
  panel.append(el("small","Legacy profile presets"),presets,el("p","These presets apply to optional profiles. Set VPS TCP above to route existing links automatically.","hint"),
    el("p","Include overrides the legacy percentage when active. Regular only keeps that account on gateway forwarding after sign-in. Changes apply on reconnect.","hint"),
    status,grid,match,list)
}
function editor(node,policy=false){
  dialog(policy?"Routing settings":node?"Edit "+node.name:"Add a VPS");
  const form=el("form",null,"stack"),fields=el("div",null,"fields");
  const revision=data.revision;
  const obj=policy?{autoNodes:[],vpsTcpPercent:0,tcpRollout:5,directRollout:0,...data.policy}:node?{...node,allowance:node.allowance/1e9}:{region:"SIN",weight:10,billing_day:1,max_sessions:512};
  let section=fields;
  const inputs={};
  function field(key,title,min,max,scale=1){
    const label=el("label",title),box=el("input");
    box.name=key;box.required=true;box.autocomplete="off";
    if(min!=null){box.type="number";box.min=min;box.max=max;box.step=scale===100?".01":"1";box.value=obj[key]==null?"":obj[key]/scale}
    else box.value=obj[key]||"";
    label.append(box);section.append(label);inputs[key]=()=>box.type==="number"?Math.round(box.valueAsNumber*scale):box.value.trim();
    return box
  }
  function toggle(key,title,on){
    const box=el("input"),label=el("label",null,"row");
    box.type="checkbox";box.name=key;box.checked=!!on;
    label.append(box,title);inputs[key]=()=>box.checked;section.append(label);return box
  }
  function advanced(title){
    const d=el("details",null,"rule");section=el("div",null,"fields");
    d.append(el("summary",title),section);form.append(d)
  }
  if(policy){
    const label=el("label","Relay order"),select=el("select");
    select.name="mode";
    for(const [key,title] of Object.entries(modes))select.add(new Option(title,key));
    select.value=obj.mode;inputs.mode=()=>select.value;label.append(select);
    form.append(label,el("p","VPS only requires an available VPS for ordinary relayed sessions. Direct Worker TCP and DNS stay enabled. The payment setting in Games & payments applies in every mode."),fields);
    const tcp=field("vpsTcpPercent","VPS TCP (%) · existing links",0,100);
    const split=el("p",null,"hint");
    const explain=()=>{split.textContent=select.value==="off"?"VPS routing paused":
      "VPS "+tcp.value+"% / Worker "+(100-tcp.valueAsNumber)+"% of eligible new connections. During a retry burst, the Worker temporarily handles setup to avoid extra requests."};
    tcp.oninput=explain;
    section.append(split);
    form.append(el("p","Trusted VPSs can see the regular VPN UUID during setup, before the Worker checks account rules. Choose only servers you control. New and reinstalled servers need approval.","hint"));
    const servers=el("div",null,"fields"),trusted=[];
    for(const n of data.nodes){
      const key=n.id+":"+n.generation,box=el("input"),label=el("label",null,"row");
      box.name="trustedTcp";box.type="checkbox";box.checked=obj.autoNodes.includes(key);
      box.disabled=!box.checked&&(n.state!=="active"||!!n.reason||n.version!==data.release);
      label.append(box,n.name+" · "+n.host);servers.append(label);trusted.push({key,box})
    }
    inputs.autoNodes=()=>trusted.filter(t=>t.box.checked).map(t=>t.key);
    form.append(servers);
    const canary=field("canary","Relay rollout (% of accounts)",1,100);
    field("timeout","Upgrade timeout (ms)",500,6000);
    field("containerGB","Container budget (GB)",1,1000000);
    field("marginGB","Other usage + reserve (GB)",0,1000000);
    field("day","Container reset day (UTC)",1,31);
    field("drain","Stop new sessions at (%)",10,100);
    form.append(el("p","The transfer threshold applies to each server and the Container. Usage is sampled. Existing sessions may continue. If the Container is unavailable or over budget, ordinary sessions can use eligible VPSs.","hint"));
    advanced("TCP performance & hybrid profiles");
    field("tcpRollout","Adaptive Worker TCP (%)",0,100);
    const percent=field("directRollout","Legacy hybrid profiles (%)",0,100);
    section.append(el("small","Adaptive reads adjust the Worker buffer. Legacy rollout keeps imported aliases working. Automatic VPS TCP hides extra links."));
    const manual=toggle("hybridManual","Selected accounts only",obj.hybridManual);
    hybridSettings(section,percent,manual,inputs);
    advanced("Server load limits");
    for(const [k,l] of [["cpu","CPU"],["ram","Memory"],["sessions","Session capacity"],["bandwidth","Network speed"]])field(k,l+" (%)",10,100);
    advanced("Automatic provisioning");
    const auto=toggle("automatic","Allow paid orders",obj.automatic);
    if(!data.provider){auto.disabled=true;auto.checked=false;section.append(el("small","No provider connected. Manual VPS registration is available."))}
    field("monthlyCents","Monthly budget (USD)",0,100000,100);
    field("nodeCents","Max per VPS (USD)",0,10000,100);
    field("maxNodes","Maximum servers",0,100);
    select.onchange=()=>{
      explain();
      canary.disabled=select.value==="vps-only"||select.value==="off";
      if(select.value==="off")auto.checked=false;
      auto.disabled=!data.provider||select.value==="off"
    };select.onchange()
  }else{
    form.append(el("p","Use one dedicated server per hostname. Enter the transfer and speed limits from your VPS provider."),fields);
    field("name","Server name").maxLength=48;
    const region=field("region","Location code");region.maxLength=3;region.placeholder="SIN";
    if(!node){
      const host=field("host","DNS-only hostname");host.placeholder="sg1.example.org";
      const dns=toggle("auto_dns","Create DNS record",false);
      dns.disabled=!data.dns;dns.onchange=()=>{host.disabled=dns.checked;host.required=!dns.checked}
    }
    field("cost","Monthly cost (USD)",0,10000,100);
    field("allowance","Outbound transfer (GB)",1,1000000);
    field("mbps","Network speed (Mbps)",1,100000);
    field("billing_day","Reset day (UTC)",1,31).disabled=!!node?.joined;
    field("weight","Routing weight",1,100);
    field("max_sessions","Server session capacity",32,10000);
    form.append(el("p","Higher weight sends more new sessions here. To raise the installed limit, drain the server and sync capacity on the host. This setting does not change customer IP limits.","hint"))
  }
  const submit=el("button",policy?"Save routing":node?"Save server":"Get install command","primary");
  submit.type="submit";form.append(submit);
  form.addEventListener("invalid",e=>{const details=e.target.closest("details");if(details)details.open=true},true);
  form.onsubmit=e=>{
    e.preventDefault();
    const input=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v()]));
    if(policy){
      if(input.automatic&&!confirm("Authorize new paid server orders up to "+usd(input.monthlyCents)+" per month?"))return;
      if(input.mode==="vps-only"&&obj.gameTarget==="container"&&obj.games!=="off"&&
         !confirm("VPS only switches the preferred game relay to Automatic. Continue?"))return;
      save({...obj,...input,gameTarget:input.mode==="vps-only"&&obj.gameTarget==="container"?"auto":obj.gameTarget,action:"policy",revision})
    }else{
      input.region=input.region.toUpperCase();if(input.host)input.host=input.host.toLowerCase();
      save({...input,action:node?"edit":"create",id:node?.id,revision:node?.revision})
    }
  };body.append(form);form.querySelector("input,select").focus()
}
function bar(value,total){
  const b=el("progress");b.max=Math.max(1,total);b.value=value;b.setAttribute("aria-label",display(value/total*100)+" percent");return b
}
function server(n){
  const box=el("article",null,"stack");
  const head=el("div"),title=el("h3",n.name);
  const state=n.reason||(data.policy.mode==="off"?"ready · routing off":"ready");
  title.append(el("span",state,"badge "+(n.reason?"warn":"")));
  head.append(title,el("small",n.region+" · "+n.host));
  if(n.joined)head.append(el("p",n.version!==data.release?"Hybrid requires an agent update":hybridReady(n)?"Ready for hybrid":"Hybrid waiting for a healthy heartbeat","hint"));
  const list=el("dl");
  for(const [k,v] of [["CPU",n.cpu==null?"—":n.cpu+"%"],["RAM",n.ram==null?"—":n.ram+"%"],
    ["Probe",n.rtt==null?"—":n.rtt+" ms"],["Live sessions",n.sessions+" / "+Math.min(n.max_sessions,n.installed_limit??n.max_sessions)],["Mbps",display(n.speed)+" / "+n.mbps],["Monthly",usd(n.cost)]]){
    const cell=el("div");cell.append(el("dt",k),el("dd",String(v)));list.append(cell)
  }
  const usage=el("div",null,"usage");
  usage.append(el("b",gb(n.used)+" of "+gb(n.allowance)),bar(n.used,n.allowance),
    el("small","Resets "+date(n.reset)+" · "+gb(n.settled)+" VPN payload this billing period"));
  usage.append(el("strong","TCP offload this hour · "+size(n.tcpOffloaded||0)));
  box.append(head,list,usage);
  if(n.rtt>=750)box.append(el("small","Slow HTTPS health check. This measures the monitoring route. Check VPN Handoff in Workers Logs for customer setup times.","hint"));
  if(n.installed_limit&&n.installed_limit<n.max_sessions)
    box.append(el("p","Installed limit "+n.installed_limit+". The dashboard allows "+n.max_sessions+". Drain and sync capacity on the host to raise the limit.","warn"));
  const more=el("details",null,"rule"),buttons=el("div",null,"controls");
  more.append(el("summary","Manage server"),
    el("p","Installed limit "+(n.installed_limit??"unknown")+" · Configured "+n.max_sessions,"hint"),
    el("p",(n.version?"Version "+n.version.slice(0,8)+" · ":"")+(n.beat_ms?"Last report "+date(n.beat_ms/1000):"Waiting for installation"),"hint"));
  const message={drain:"Stop new connections. Live sessions will finish normally.",rotate:"Invalidate the old key and issue a new one-time registration code. Run the installer again.",activate:"Make this server eligible under the current routing settings.",update:"Drain this server and request release "+data.release.slice(0,8)+". The host must allow automatic updates. Probe and activate after the version changes.",revoke:"Permanently remove this server from routing. Stop it on the host and cancel billing with the provider separately."};
  function action(label,key,cls){
    const input={id:n.id,revision:n.revision,action:key};
    return btn(label,()=>key==="probe"?save(input):confirmAction(label+" · "+n.name,message[key],input),cls)
  }
  const quick=el("div",null,"controls");
  if(n.joined){
    quick.append(action("Probe","probe"));
    if(n.state==="active")quick.append(action("Drain","drain"));
    else quick.append(action("Activate","activate","primary"));
    if(n.version!==data.release||n.installed_limit&&n.installed_limit<n.max_sessions)buttons.append(action("Update","update"))
  }
  if(n.state!=="active"&&!n.sessions)(n.joined?buttons:quick).append(action("New code","rotate"));
  quick.append(btn("Edit",()=>editor(n)));
  if(n.target)more.append(el("p","Requested release "+n.target.slice(0,8)+". Verify and reactivate manually."));
  buttons.append(action("Revoke","revoke","danger"));more.append(buttons);box.append(quick,more);
  return box
}
function servers(){
  if(!data)return;
  const q=$("search").value.trim().toLowerCase(),filter=$("filter").value;
  const list=data.nodes.filter(n=>(n.name+" "+n.region+" "+n.host).toLowerCase().includes(q)&&
    (!filter||filter===n.state||filter==="ok"&&!n.reason||filter==="issue"&&n.state==="active"&&n.reason));
  const pages=Math.max(1,Math.ceil(list.length/6));
  page=Math.min(page,pages-1);
  const open=new Set([...$("nodes").querySelectorAll("details[open]")].map(e=>e.closest("article").dataset.id));
  const cards=list.slice(page*6,page*6+6).map(n=>{
    const c=server(n);c.dataset.id=n.id;c.querySelector("details").open=open.has(n.id);return c
  });
  $("nodes").replaceChildren(...cards);
  if(!list.length)$("nodes").append(el("p",data.nodes.length?"No matching servers.":"Add a VPS, install the agent, then probe and activate it. Your current gateway keeps running."));
  const nav=$("nav");nav.replaceChildren(el("span",list.length+" servers · Page "+(page+1)+" of "+pages,"hint"));nav.hidden=pages<=1;
  const row=el("div",null,"row");
  for(const [label,j] of [["Previous",-1],["Next",1]]){
    const b=btn(label,()=>{page+=j;servers();$("search").scrollIntoView({block:"center"})});
    b.disabled=page+j<0||page+j>=pages;row.append(b)
  }
  nav.append(row);
  for(const b of $("nodes").querySelectorAll("button"))b.disabled=!data.configured
}
function render(){
  const {policy:p,capacity:c,forecast:f}=data,original=p.mode==="off",ready=data.nodes.filter(n=>!n.reason).length;
  $("problem").textContent=!data.configured?"Configure the FLEET_KEY Worker secret to enable server registration.":
    !original&&!ready&&(p.mode==="vps-only"||data.containerDrain)?"No relay is available. Restore a VPS or change routing.":
    !original&&data.containerDrain&&(p.mode!=="vps-only"||p.paymentContainer!==false)?"Container traffic is paused for new sessions. Check the transfer limit and time of the last reading.":"";
  $("profileSummary").textContent=(original?"Games paused":"Gaming · "+({auto:"Automatic",manual:"Manual"}[p.games]||"Off"))+"  /  Payments · "+
    (p.paymentContainer!==false?"Container only":"Standard routing");
  $("mode").textContent=modes[p.mode]+(!original&&p.mode!=="vps-only"?" · "+p.canary+"% rollout":"");
  const hybrid=p.hybridManual?"selected accounts only":(p.directRollout||0)+"%";
  const tcp=original?0:p.vpsTcpPercent||0;
  const capable=data.nodes.filter(n=>hybridReady(n)&&(p.autoNodes||[]).includes(n.id+":"+n.generation)).length;
  $("profileSummary").textContent+="  /  VPS TCP target · "+tcp+"% / Worker · "+(100-tcp)+"%"+
    (tcp?" · "+capable+" trusted ready":"  /  Legacy profiles · "+(original?"paused":hybrid))+"  /  Adaptive reads · "+(p.tcpRollout??5)+"%";
  if(data.tcpHour){
    const {offloaded,total}=data.tcpHour;
    const details=total?display(offloaded*100/total)+"% · "+size(offloaded)+" of "+size(total)+" settled TCP":"Waiting for settled traffic";
    $("profileSummary").append(el("br"),el("strong","VPS TCP offload this hour · "+details))
  }
  $("updated").textContent="Updated "+date(data.now)+" · GMT+7";
  const stats=$("stats");stats.replaceChildren();
  function metric(name,value,caption,progress){
    const m=el("div",null,"metric");m.append(el("span",name),el("strong",value));if(progress)m.append(progress);
    m.append(el("small",caption));stats.append(m)
  }
  const limit=p.containerGB*p.drain/100;
  metric("Container payload",data.observed?gb(data.bytes):"—",original?"Fleet cutoff inactive":"Cutoff "+display(limit)+" GB · "+p.marginGB+" GB reserved",bar(data.bytes/1e9+p.marginGB,p.containerGB));
  metric("VPS availability",ready+" / "+data.nodes.length,c.sessions+" live relay sessions");
  metric("VPS traffic",display(c.load)+" Mbps",display(c.headroom)+" Mbps to 70% load");
  metric("VPS costs",usd(c.spend),"Listed monthly cost");
  servers();
  const alerts=$("alerts");alerts.replaceChildren();
  if(!data.alerts.length)alerts.append(el("p","No recent alerts."));
  for(const a of data.alerts){
    const item=el("div",a.message);item.append(el("time",date(a.at)));alerts.append(item)
  }
  const trend=$("trend"),bars=$("bars");
  trend.replaceChildren(el("b","24-hour peak "+display(f.peak)+" Mbps · Forecast "+display(f.projected)+" Mbps"),
    el("p",c.usable&&f.projected>=.7*c.usable?"Plan additional capacity or check busy servers.":"Peak forecasts use recent hourly samples. Collect at least two days to see a trend."),
    el("small","Projected outbound traffic across VPS billing cycles · "+gb(c.projected)));
  bars.replaceChildren();
  const hours=data.hours.slice(-24);
  if(hours.length){
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 480 90");svg.setAttribute("preserveAspectRatio","none");
    svg.setAttribute("aria-label","Last 24 recorded hourly bandwidth peaks in Mbps");
    const max=Math.max(1,...hours.map(h=>h.mbps));
    hours.forEach((h,i)=>{
      const r=document.createElementNS(svg.namespaceURI,"rect"),height=Math.max(2,88*h.mbps/max);
      for(const [k,v] of Object.entries({x:20*(24-hours.length+i),y:90-height,width:16,height,rx:3,fill:h.mbps>=.7*c.usable&&c.usable?"#ff9000":"#087f75"}))r.setAttribute(k,String(v));
      const t=document.createElementNS(svg.namespaceURI,"title");t.textContent=date(h.hour)+" · "+display(h.mbps)+" Mbps";r.append(t);svg.append(r)
    });bars.append(svg)
  }else bars.append(el("small","Waiting for the first capacity sample."));
  $("automation").textContent=p.automatic?"Paid orders enabled":"Automatic orders off";
  $("costs").replaceChildren(el("p",finance?finance.month+" · "+usd(finance.revenue)+" verified sales less "+usd(c.spend)+" listed VPS cost = "+usd(finance.revenue-c.spend)+" before other expenses.":"VPS estimate excludes Cloudflare and other provider charges."),
    el("small","This estimate does not change your Business report. Record actual expenses there."));
  const orders=$("orders");orders.replaceChildren();
  for(const order of data.orders){
    const line=el("div",null,"line");
    line.append(el("span",order.id+" · "+usd(order.cost)+" · "+order.status),
      btn("Confirm cancellation",()=>confirmAction("Release reservation","Only confirm after cancellation at the provider and revocation of the server.",{action:"retire",id:order.id,cancelled:true})));
    orders.append(line)
  }
}
$("profiles").onclick=profiles;
$("policy").onclick=()=>editor(null,true);
$("add").onclick=()=>editor(null);
$("refresh").onclick=refresh;
$("search").oninput=$("filter").onchange=()=>{page=0;servers()};
setInterval(()=>{if(!document.hidden&&!modal.open&&$("live").checked&&!$("nodes").contains(document.activeElement))refresh()},30000);
refresh();
`;
