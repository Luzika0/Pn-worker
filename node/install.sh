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
old=$(readlink -f current || true)
sync_limit=0
case ${1:-} in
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
    origin=${1:-}; id=${2:-}; release=${3:-}
    [[ "$origin" =~ ^https://[A-Za-z0-9.-]+$ && "$id" =~ ^[a-f0-9]{24}$ ]] || exit 1
    if [[ -f current/node.env ]] && ! grep -qx "NODE=$id" current/node.env; then
      echo "This host already belongs to a different relay." >&2; exit 1
    fi
    read -rsp "One-time registration code: " token || [[ -n "${token:-}" ]]
    echo
    [[ "$token" =~ ^[a-f0-9]{64}$ ]] || exit 1 ;;
esac
[[ "$release" =~ ^[0-9a-f]{40}$ ]] || exit 1
if ! command -v docker >/dev/null; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2
  systemctl enable --now docker
fi
docker compose version >/dev/null
mkdir "$work/src"
curl --proto '=https' --proto-redir '=https' -fsSL --max-time 120 "https://codeload.github.com/Luzika0/Pn-worker/tar.gz/$release" |
  tar -xz --strip-components=1 --no-same-owner -C "$work/src"
chmod 644 "$work/src/node/agent.mjs" "$work/src/node/Caddyfile" "$work/src/container_src/trojan-rs.toml.template"
chmod 644 "$work/src/node/direct.mjs" "$work/src/src/network/relay.ts" "$work/src/src/security/destination.ts"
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
python3 - "$work" "$release" "$sync_limit" <<'PY'
from pathlib import Path
import sys,json,re
p=Path(sys.argv[1])
c=json.loads((p/'config.json').read_text())
if sys.argv[3]=='1':
    # Manual host opt-in only. Require a fresh, signed, drained update
    # for this exact node and version. Never log secrets or rotate the ID.
    import urllib.request,time,hmac,hashlib
    class LocalOrigin(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args): return None
    stamp=str(int(time.time()*1000))
    def mac(text):
        return hmac.new(c['key'].encode(),text.encode(),hashlib.sha256).hexdigest()
    request=urllib.request.Request(c['origin']+'/api/portal/nodes/'+c['id']+'/release',
        headers={'X-PN-Time':stamp,'X-PN-Auth':mac('update:'+c['id']+':'+stamp)})
    with urllib.request.build_opener(LocalOrigin()).open(request,timeout=12) as r:
        response=json.load(r)
    limit=response.get('limit')
    if (response.get('release')!=sys.argv[2] or type(limit)!=int or not 32<=limit<=10000 or
        not hmac.compare_digest(mac('capacity:'+stamp+':'+sys.argv[2]+':'+str(limit)),response.get('capacityProof',''))):
        raise SystemExit('Select Update, wait for zero sessions and a fresh heartbeat, then retry.')
    print('Approved installed capacity:',c['limit'],'->',limit)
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
compose "$work" build vpn
compose "$work" pull agent https counters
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
