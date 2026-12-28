import "./check-payment-agent.mjs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {mergeBindings} from "./prepare-fleet.mjs";

const template=readFileSync("cloudflare.config.ts","utf8");
const custom=template.replace(/const flags=[\s\S]+?(?=export default defineConfig)/,"")
  .replace("...fleetBindings,","").replace('AccountShard:exports.durableObject({storage:"sqlite"}),',"")
  .replace('GATEWAY_MODE:bindings.text("disabled")','GATEWAY_MODE: bindings.text("managed")')
  .replace('name:"pn-worker-portal"','name:"pn-worker-portal",id:"fixture"')
  .replace('"0.25"','"0.125"').replaceAll("\n","\r\n");
test("preserves deployment-specific settings and adds bindings exactly once",()=>{
  const result=mergeBindings(custom,template);
  assert.match(result,/AccountShard:exports/);
  assert.match(result,/\.\.\.fleetBindings,/);
  assert.match(result,/id:"fixture"/);
  assert.match(result,/"0\.125"/);
  assert.equal(result,mergeBindings(result,template))
});
test("does not guess on conflicts or disabled deployments",()=>{
  for(const s of [template,custom+"\n<<<<<<< Updated upstream",custom.replace("env: {","other: {")])
    assert.throws(()=>mergeBindings(s,template))
});
