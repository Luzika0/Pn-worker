#!/usr/bin/env bash
# Dedicated Ubuntu VPS. Only root can install or authorize a release.
set -euo pipefail
umask 077
export LC_ALL=C
base=/opt/pn-relay
[[ $EUID == 0 ]] || { echo "Run with sudo." >&2; exit 1; }
mkdir -p "$base/releases"
exec 9>"$base/update.lock"
flock -n 9 || { echo "Another installer is running." >&2; exit 1; }
cd "$base"
work=$(mktemp -d "$base/releases/release.XXXXXXXX")
trap 'if [[ -n "${work:-}" ]]; then rm -rf -- "$work"; fi' EXIT
compose() {
  docker compose -p pn-relay --env-file "$1/node.env" -f "$1/src/node/compose.yaml" "${@:2}"
}
activate() {
  local dest=$1
  compose "$dest" up -d --no-build || return 1
  for ((i=0;i<45;i++)); do
    if compose "$dest" exec -T agent node -e '
      const net=require("node:net");
      const t=setTimeout(()=>process.exit(1),2000);
      let n=0;
      for(const p of [8080,9080]){
        const c=net.connect(p,p===8080?"vpn":"127.0.0.1",()=>{c.end();if(++n===2)clearTimeout(t)});
        c.on("error",()=>process.exit(1));
      }' >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}
point() {
  ln -sfn "$1" "$base/$2.new"
  mv -Tf "$base/$2.new" "$base/$2"
}
# Sync mode prints only the signed limit. Check mode also works while the
# node is active, without downloading code or starting Docker.
approved_limit() {
  python3 - "$1" "$2" <<'PY'
import json,urllib.request,urllib.error,time,hmac,hashlib,sys,re
from pathlib import Path
c=json.loads(Path("current/node.json").read_text())
if not (re.fullmatch(r'https://[a-z0-9.-]+',c['origin']) and re.fullmatch('[a-f0-9]{24}',c['id'])
        and re.fullmatch('[a-f0-9]{64}',c['key'])):
    raise SystemExit("Invalid local relay configuration.")
class LocalOrigin(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
stamp=str(int(time.time()*1000))
def mac(text):
    return hmac.new(c['key'].encode(),text.encode(),hashlib.sha256).hexdigest()
request=urllib.request.Request(c['origin']+'/api/portal/nodes/'+c['id']+'/release',
    headers={'User-Agent':'PN-Relay-Updater/1.0','Accept':'application/json','Cache-Control':'no-store',
             'X-PN-Time':stamp,'X-PN-Auth':mac('update:'+c['id']+':'+stamp)})
try:
    with urllib.request.build_opener(LocalOrigin()).open(request,timeout=12) as r:
        response=json.loads(r.read(4096))
except urllib.error.HTTPError as e:
    ray=e.headers.get('CF-Ray','')
    suffix=' (Ray '+ray+')' if re.fullmatch(r'[a-fA-F0-9]{12,32}(-[A-Za-z]{3})?',ray) else ''
    try:
        body=json.loads(e.read(4096))
    except (ValueError,UnicodeError):
        body=None
    if isinstance(body,dict) and body.get('error')=='Invalid proof':
        detail='Worker rejected node authentication. Check host time and enrollment.'
    elif isinstance(body,dict) and body.get('error')=='Use the configured portal domain':
        detail='Check the configured portal origin.'
    elif e.code==403:
        detail='Check the request in Cloudflare Security Events.'
    else:
        detail='Check the portal endpoint.'
    raise SystemExit('Release check HTTP '+str(e.code)+suffix+'. '+detail)
except (OSError,ValueError):
    raise SystemExit("Release check failed. Check portal connectivity and the JSON response.")
if not isinstance(response,dict) or 'release' not in response:
    raise SystemExit("Invalid release response.")
if response['release'] is None:
    if sys.argv[1]=='check':
        print("Release endpoint reachable. No update approved yet. Installed limit",c['limit'])
        sys.exit(0)
    raise SystemExit("Select Update, wait for zero sessions and a fresh heartbeat at least 75 seconds after the last edit, then retry.")
target=response['release']
limit=response.get('limit')
proof=response.get('capacityProof')
if (not isinstance(target,str) or not re.fullmatch('[a-f0-9]{40}',target)
    or type(limit)!=int or not 32<=limit<=10000 or not isinstance(proof,str)
    or not re.fullmatch('[a-f0-9]{64}',proof)
    or not hmac.compare_digest(mac('capacity:'+stamp+':'+target+':'+str(limit)),proof)):
    raise SystemExit('Invalid signed capacity approval.')
if sys.argv[1]=='check':
    print('Installed limit',c['limit'],'· Approved limit',limit,'· Release',target[:8])
elif target!=sys.argv[1] or (sys.argv[2] and str(limit)!=sys.argv[2]):
    raise SystemExit('Approved release or limit changed. Check Infrastructure before retrying.')
else:
    print(limit)
PY
}
old=$(readlink -f current || true)
sync_limit=0
expected_limit=
replace_id=
old_host=
case ${1:-} in
  --check-limit)
    [[ $# == 1 && -f current/node.json ]] || exit 1
    approved_limit check ""
    exit 0 ;;
  --sync-limit)
    [[ $# == 2 && -f current/node.env && $2 =~ ^[0-9]{2,5}$ ]] || { echo "Usage: --sync-limit EXPECTED_LIMIT" >&2; exit 1; }
    release=$(sed -n 's/^RELEASE=//p' current/node.env)
    expected_limit=$2
    sync_limit=1
    set -- --update "$release" --sync-limit ;;
  --rollback)
    [[ -f previous/node.env && -f current/node.env ]] || exit 1
    target=$(readlink -f previous)
    if ! activate "$target"; then activate "$old"; exit 1; fi
    point "$target" current
    point "$old" previous
    exit 0 ;;
  --update)
    [[ -f current/node.env ]] || exit 1
    release=$2
    if [[ "${3:-}" == --sync-limit && $# == 3 ]]; then
      sync_limit=1
    elif [[ $# != 2 ]]; then
      echo "Usage: --update RELEASE [--sync-limit]" >&2
      exit 1
    elif grep -qx "RELEASE=$release" current/node.env; then exit 0; fi ;;
  *)
    if [[ ${1:-} == --replace-revoked ]]; then
      # Explicit operator action after the OLD registration was revoked.
      # A code for a different node must never replace an arbitrary host.
      [[ $# == 4 && -f current/node.env && -f current/node.json ]] || {
        echo "Usage on an existing relay: --replace-revoked OLD_ID NEW_ID PORTAL" >&2; exit 1; }
      replace_id=$2; id=$3; origin=$4
      [[ "$replace_id" =~ ^[a-f0-9]{24}$ && "$id" =~ ^[a-f0-9]{24}$ &&
         "$replace_id" != "$id" && "$origin" =~ ^https://[a-z0-9.-]+$ ]] || exit 1
      release=$(sed -n 's/^RELEASE=//p' current/node.env)
      old_host=$(sed -n 's/^DOMAIN=//p' current/node.env)
      if ! grep -Fqx "NODE=$replace_id" current/node.env; then
        echo "Old node ID mismatch. Check the VPS before retrying." >&2; exit 1
      fi
      python3 - "$replace_id" "$origin" "$old_host" "$release" <<'PYOLD'
import json,sys,re
from pathlib import Path
c=json.loads(Path('current/node.json').read_text())
if ([c.get(k) for k in ('id','origin','host','version')]!=sys.argv[1:] or
    not re.fullmatch('[a-z0-9.-]+',sys.argv[3]) or not re.fullmatch('[0-9a-f]{40}',sys.argv[4])):
    raise SystemExit('Existing enrollment does not match the requested relay. No changes made.')
print('Replacing a revoked registration on',c['host'],'with the same software version.')
PYOLD
    else
      origin=${1:-}; id=${2:-}; release=${3:-}
      [[ "$origin" =~ ^https://[A-Za-z0-9.-]+$ && "$id" =~ ^[a-f0-9]{24}$ ]] || exit 1
      if [[ -f current/node.env ]] && ! grep -qx "NODE=$id" current/node.env; then
        echo "This host already belongs to a different relay." >&2; exit 1
      fi
    fi
    read -rsp "One-time registration code: " token || [[ -n "${token:-}" ]]
    echo
    [[ "$token" =~ ^[a-f0-9]{64}$ ]] || exit 1 ;;
esac
[[ "$release" =~ ^[0-9a-f]{40}$ ]] || exit 1
approved=
if ((sync_limit)); then
  approved=$(approved_limit "$release" "$expected_limit")
  echo "Approved installed capacity: $approved"
fi
if ! command -v docker >/dev/null; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2
  systemctl enable --now docker
fi
docker compose version >/dev/null
reuse=0
if [[ "$sync_limit" == 1 || -n "$replace_id" ]] && grep -qx "RELEASE=$release" current/node.env &&
   [[ -f current/src/node/compose.yaml ]] && docker image inspect "pncam-rust:$release" >/dev/null 2>&1; then
  # Same-version capacity change or re-enrollment. Keep the current source and Rust image
  # and stage separate config files so the previous release stays intact.
  cp -a current/src "$work/src"
  reuse=1
else
  mkdir "$work/src"
  curl --proto '=https' --proto-redir '=https' -fsSL --max-time 120 "https://codeload.github.com/Luzika0/Pn-worker/tar.gz/$release" |
    tar -xz --strip-components=1 --no-same-owner -C "$work/src"
  chmod 644 "$work/src/node/agent.mjs" "$work/src/node/Caddyfile" "$work/src/container_src/trojan-rs.toml.template"
  chmod 644 "$work/src/node/direct.mjs" "$work/src/src/network/relay.ts" "$work/src/src/security/destination.ts"
fi
if [[ $1 == --update ]]; then
  cp current/node.json "$work/config.json"
  cp current/vless "$work/vless"
  chmod 600 "$work/config.json"
else
  printf '{"token":"%s"}' "$token" | curl --proto '=https' -fsS --max-time 30 \
    -H 'Content-Type: application/json' --data-binary @- \
    "$origin/api/portal/nodes/$id/join" > "$work/config.json"
  unset token
fi
python3 - "$work" "$release" "$approved" "$old_host" "${id:-}" "${origin:-}" <<'PY'
from pathlib import Path
import sys,json,re
p=Path(sys.argv[1])
c=json.loads((p/'config.json').read_text())
if sys.argv[4] and ([c.get(k) for k in ('host','id','origin')]!=sys.argv[4:] or 'service' not in c):
    raise SystemExit('Enrollment response does not match this hostname, new ID and portal. Services unchanged.')
if sys.argv[3]:
    limit=int(sys.argv[3])
    if not 32<=limit<=10000: raise SystemExit("Invalid capacity.")
    c['limit']=limit
c['version']=sys.argv[2]
if not re.fullmatch('[0-9a-f]{24}',c['id']) or not re.fullmatch('[0-9a-f]{64}',c['key']): raise ValueError()
if not re.fullmatch('[a-z0-9.-]+',c['host']) or not re.fullmatch(r'https://[a-z0-9.-]+',c['origin']): raise ValueError()
if not 32<=int(c['limit'])<=10000: raise ValueError()
if 'service' in c:
    raw=c.pop('service')
    if not re.fullmatch('[a-f0-9]{32}',raw): raise ValueError()
    import uuid
    (p/'vless').write_text(str(uuid.UUID(hex=raw)))
(p/'node.json').write_text(json.dumps(c))
(p/'config.json').unlink()
(p/'node.env').write_text("RELEASE={version}\nDOMAIN={host}\nLIMIT={limit}\nNODE={id}\nSTATE=".format(**c)+str(p)+"\n")
PY
chown 65532:65532 "$work/node.json" "$work/vless"
chmod 400 "$work/node.json" "$work/vless"
compose "$work" config -q
# Keep the previous image running throughout compilation.
if ((!reuse)); then
  compose "$work" build vpn
  compose "$work" pull agent https counters
fi
if ((sync_limit)); then
  # A long build can outlive drain or a dashboard edit. Never switch
  # services if the operator changed the target, limit or state.
  confirmed=$(approved_limit "$release" "$approved")
  [[ "$confirmed" == "$approved" ]] || exit 1
fi
if ! activate "$work"; then
  if [[ -f "$old/node.env" ]]; then
    echo "Health check failed. Restoring previous release." >&2
    activate "$old"
  else
    compose "$work" down
  fi
  exit 1
fi
if [[ -f "$old/node.env" ]]; then point "$old" previous; fi
if [[ -n "$replace_id" ]]; then
  # Keep a separate reference even after a later upgrade rotates previous.
  point "$old" "retired-$replace_id"
fi
point "$work" current
work=
if [[ -d /run/systemd/system ]]; then
  cat > /etc/systemd/system/pn-relay-update.service <<'UNIT'
[Unit]
Description=Install approved PN-CAM node update when drained
[Service]
Type=oneshot
ExecStart=/bin/bash /opt/pn-relay/current/src/node/update.sh
UNIT
  cat > /etc/systemd/system/pn-relay-update.timer <<'UNIT'
[Unit]
Description=Check for approved PN-CAM node updates
[Timer]
OnBootSec=5min
OnUnitActiveSec=15min
RandomizedDelaySec=120
[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now pn-relay-update.timer
fi
echo "Installed. Check the signed HTTPS probe in Infrastructure before activating."
