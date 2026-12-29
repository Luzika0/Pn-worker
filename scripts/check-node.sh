#!/usr/bin/env bash
# Disposable CI runner only. Real Docker services, local heartbeat fixture.
set -euo pipefail
cd "$(dirname "$0")/.."
export STATE=$(mktemp -d) LIMIT=256 DOMAIN=localhost RELEASE=fixture-$$
project="pn-test-$$"
compose() { docker compose -p "$project" -f node/compose.yaml -f "$STATE/override.yaml" "$@"; }
cleanup() {
  compose down --volumes --remove-orphans || true
  rm -rf -- "$STATE"
}
trap cleanup EXIT
printf '%s' '11111111-1111-4111-8111-111111111111' > "$STATE/vless"
node -e 'console.log(JSON.stringify({id:"a".repeat(24),key:"b".repeat(64),limit:256,version:"0".repeat(40),origin:"https://fixture.invalid"}))' > "$STATE/node.json"
cat > "$STATE/mock.mjs" <<'FIXTURE'
globalThis.fetch=async(url,init)=>{
  const sample=JSON.parse(init.body);
  if(!sample.ready||!Number.isFinite(sample.tx)||!url.endsWith("/heartbeat"))return new Response(null,{status:403});
  return Response.json({max:256,accept:true});
};
FIXTURE
chmod 644 "$STATE/"{vless,node.json,mock.mjs}
cat > "$STATE/override.yaml" <<'OVERRIDE'
services:
  agent:
    command: ["node","--import","/mock.mjs","/app/node/agent.mjs"]
    volumes: ["${STATE}/mock.mjs:/mock.mjs:ro"]
  https:
    ports: !override ["127.0.0.1::443"]
OVERRIDE
compose config -q
compose run --no-deps --rm https caddy validate --config /etc/caddy/Caddyfile
compose build vpn
compose up -d --no-build vpn agent https
export ENTRY=$(compose port https 443)
for attempt in {1..20}; do
  if compose cp https:/data/caddy/pki/authorities/local/root.crt "$STATE/ca.pem" 2>/dev/null; then break; fi
  sleep 1
done
node --input-type=module <<'TEST' || { compose logs --tail=12; exit 1; }
import {mac} from "./node/agent.mjs";
import {readFileSync} from "node:fs";
import WebSocket from "ws";
import {once} from "node:events";
import {randomBytes} from "node:crypto";
import assert from "node:assert/strict";
const id="a".repeat(24),key="b".repeat(64);
const ca=readFileSync(process.env.STATE+"/ca.pem");
const origin="wss://localhost:"+process.env.ENTRY.split(":").at(-1);
for(let i=0;i<50;i++){
  const ts=Math.floor(Date.now()/1000),nonce=randomBytes(16).toString("hex");
  const auth=ts+"."+nonce+"."+mac(key,["relay",id,ts,nonce].join(":"));
  const ws=new WebSocket(origin+"/relay",{ca,family:4,headers:{"X-PN-Auth":auth},handshakeTimeout:2000});
  let proof;
  ws.on("upgrade",r=>{proof=r.headers["x-pn-proof"]});
  try{await once(ws,"open")}catch(e){
    if(i===49)throw e;
    await new Promise(r=>setTimeout(r,1000));
    continue
  }
  assert.equal(proof,mac(key,"proof:"+auth));
  console.log("Signed local WSS upgrade reached Rust via Caddy and the VPS agent");
  ws.terminate();
  break
}
TEST
