#!/usr/bin/env bash
# The host owner explicitly opts in. Never execute an arbitrary URL, shell
# string or image name from an API response. Only fetch a pinned repo commit.
set -euo pipefail
cd /opt/pn-relay
[[ -f automatic && -f current/node.json ]] || exit 0
target=$(python3 - <<'PY'
import json,urllib.request,hashlib,hmac,time,re
c=json.load(open('current/node.json'))
stamp=str(int(time.time()*1000))
mac=hmac.new(c['key'].encode(),('update:'+c['id']+':'+stamp).encode(),hashlib.sha256).hexdigest()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
req=urllib.request.Request(c['origin']+'/api/portal/nodes/'+c['id']+'/release',headers={'User-Agent':'PN-Relay-Updater/1.0','Accept':'application/json','Cache-Control':'no-store',
             'X-PN-Time':stamp,'X-PN-Auth':mac})
with urllib.request.build_opener(NoRedirect()).open(req,timeout=12) as r:
    a=json.load(r)
v=a.get('release')
if v and v!=c['version'] and re.fullmatch('[a-f0-9]{40}',v):
    expected=hmac.new(c['key'].encode(),('release:'+stamp+':'+v).encode(),hashlib.sha256).hexdigest()
    if hmac.compare_digest(expected,a['proof']): print(v)
PY
)
[[ -n "$target" ]] || exit 0
[[ ! -e "failed-$target" ]] || exit 0
bash current/src/node/install.sh --update "$target" || { touch "failed-$target"; exit 1; }
