// Run in a clean, detached deployment worktree. Preserve the operator's own
// D1, origins, payment settings and Container size without printing any values.
import {readFileSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";

export function mergeBindings(original,template){
  if(/^([<=>])\1{6}/m.test(original))throw Error("Resolve conflict markers in the previous config first.");
  if(!/\bdefineConfig\s*\(/.test(original)||!original.includes("PORTAL_DB")||!original.includes("PnRelay"))
    throw Error("Expected an existing PN-CAM Worker configuration.");
  const replaceOnce=(re,insert)=>{
    if(original.match(re)?.length!==1)throw Error("Unexpected Worker layout. Copy the fleet bindings manually.");
    original=original.replace(re,match=>match+insert)
  };
  if(!original.includes("AccountShard:")&&!/\bAccountShard\s*:/.test(original)){
    replaceOnce(/\bexports\s*:\s*\{(?=\s*PnRelay\s*:)/g,'AccountShard:exports.durableObject({storage:"sqlite"}),')
  }
  if(!original.includes("...fleetBindings")){
    if(/\b(?:flags|fleetBindings|FLEET_KEY|ACCOUNT_BATCHING)\b/.test(original))throw Error("Custom routing bindings found. Merge manually.");
    const bindings=template.match(/const flags=[\s\S]+?(?=export default defineConfig)/)?.[0];
    if(!bindings||!original.includes("export default defineConfig"))throw Error("Unexpected typed configuration.");
    original=original.replace("export default defineConfig",()=>bindings+"export default defineConfig");
    replaceOnce(/\benv\s*:\s*\{/g,"\n      ...fleetBindings,")
  }
  if(!/\bGATEWAY_MODE\s*:\s*bindings\.text\(\s*["']managed["']\s*\)/.test(original))
    throw Error("The previous configuration does not specify managed mode. Check it manually before deploying.");
  return original
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const path="cloudflare.config.ts";
  if(process.argv.length!==3)throw Error("Usage: node scripts/prepare-fleet.mjs ../Pn-worker/cloudflare.config.ts");
  const original=readFileSync(process.argv[2],"utf8"),template=readFileSync(path,"utf8");
  const head=execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"});
  if(head.replaceAll("\r\n","\n")!==template.replaceAll("\r\n","\n"))throw Error("Local configuration already edited. Use a clean deployment worktree.");
  const merged=mergeBindings(original,template);
  writeFileSync(path,merged);
  console.log("Copied your managed Worker settings into this deployment worktree with fleet support. Keep the customized file local.")
}
