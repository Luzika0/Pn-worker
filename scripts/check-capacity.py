"""Run the host installer on a disposable copy with local Docker and HTTP fixtures."""
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

installer = Path("node/install.sh").read_text()
version = "a" * 40
secret = "b" * 64
config = dict(id="c" * 24, key=secret, version=version, host="node.example.org",
              origin="https://portal.invalid", limit=512)

# Only the fixture's Python process uses this local HTTP handler.
fixture = r"""
import os, json, hmac, hashlib, io, urllib.request, urllib.error
from pathlib import Path
from email.message import Message
def local_open(req, timeout):
    assert req.full_url == 'https://portal.invalid/api/portal/nodes/'+'c'*24+'/release'
    assert req.get_header('User-agent') == 'PN-Relay-Updater/1.0'
    assert req.get_header('Accept') == 'application/json'
    stamp = req.get_header('X-pn-time')
    def mac(data):
        return hmac.new(b'b'*64, data.encode(), hashlib.sha256).hexdigest()
    assert req.get_header('X-pn-auth') == mac('update:'+'c'*24+':'+stamp)
    steps = Path('steps')
    stage, _, rest = steps.read_text().partition(',')
    steps.write_text(rest)
    if stage in ['denied','clock']:
        headers = Message()
        headers['CF-Ray'] = 'abcdef0123456789-SIN'
        data = b'{"error":"Invalid proof"}' if stage=='clock' else b'blocked <private>'
        raise urllib.error.HTTPError(req.full_url,403,'Forbidden',headers,io.BytesIO(data))
    if stage=='active':
        return io.BytesIO(b'{"release":null}')
    limit = 3000 if stage=='changed' else 2000
    release = 'a'*40
    proof = mac('capacity:'+stamp+':'+release+':'+str(limit))
    if stage=='forged': proof = '0'*64
    return io.BytesIO(json.dumps(dict(release=release,limit=limit,capacityProof=proof)).encode())
class Local:
    open=staticmethod(local_open)
urllib.request.build_opener=lambda *args: Local()
"""

def run(steps, args, expected, message, join=None):
    with TemporaryDirectory() as work:
        root = Path(work)
        old = root / "releases" / "old"
        (old/"src/node").mkdir(parents=True)
        (old/"src/node/compose.yaml").touch()
        (old/"vless").write_text("fixture-service")
        (old/"node.env").write_text("RELEASE="+version+"\nLIMIT=512\nNODE="+config["id"]+"\nDOMAIN="+config["host"]+"\n")
        (old/"node.json").write_text(json.dumps(config))
        (root/"current").symlink_to(old)
        (root/"steps").write_text(steps)
        (root/"sitecustomize.py").write_text(fixture)
        for tool in ["docker","curl","chown","systemctl","apt-get"]:
            stub = root/tool
            stub.write_text('#!/bin/sh\necho "$0 $*" >>calls\n'+
                            ('exit 0\n' if tool in ['docker','chown'] else 'exit 99\n'))
            stub.chmod(0o700)
        code="f"*64
        if join is not None:
            (root/"reply").write_text(json.dumps(join))
            (root/"curl").write_text("""#!/usr/bin/env python3
import json,sys
assert sys.argv[-1]=="https://portal.invalid/api/portal/nodes/"+"d"*24+"/join"
assert json.load(sys.stdin)=={"token":"f"*64}
assert "f"*64 not in str(sys.argv)
print(open("reply").read())
""")
        script=installer.replace('base=/opt/pn-relay','base="$PWD"').replace(
            '[[ $EUID == 0 ]]','true').replace('[[ -d /run/systemd/system ]]','false')
        result=subprocess.run(['bash','-c',script,'test',*args],cwd=root,text=True,
            env={**os.environ,"PATH":work+":"+os.environ["PATH"],"PYTHONPATH":work},
            input=code+"\n",capture_output=True, timeout=10)
        out=result.stdout+result.stderr
        assert (result.returncode==0)==expected and message in out, out
        assert secret not in out and code not in out and "<private>" not in out and "Traceback" not in out
        assert (root/"steps").read_text()==""
        assert json.loads((old/"node.json").read_text())==config
        calls=(root/"calls").read_text() if (root/"calls").exists() else ""
        assert "build vpn" not in calls and "pull agent" not in calls
        if expected and "--replace-revoked" in args:
            assert "up -d --no-build" in calls
            assert (root/"previous").resolve()==old
            assert (root/("retired-"+config["id"])).resolve()==old
            assert (old/"vless").read_text()=="fixture-service"
            new=json.loads((root/"current/node.json").read_text())
            assert new["id"]=="d"*24 and new["limit"]==5000 and "service" not in new
            assert (root/"current/vless").read_text().replace("-","")=="a"*32
        elif expected and "--sync-limit" in args:
            assert "up -d --no-build" in calls
            assert (root/"previous").resolve()==old
            assert json.loads((root/"current/node.json").read_text())=={**config,"limit":2000}
            assert "LIMIT=2000\n" in (root/"current/node.env").read_text()
        else:
            assert "up -d" not in calls and (root/"current").resolve()==old
        if "--check-limit" in args: assert calls==""

check=["--check-limit"]
sync=["--sync-limit","2000"]
run("active",check,True,"Release endpoint reachable")
run("ok",check,True,"Approved limit 2000")
run("denied",check,False,"Ray abcdef0123456789-SIN")
run("clock",check,False,"Worker rejected")
run("active",sync,False,"Select Update")
run("forged",sync,False,"Invalid signed capacity")
run("changed",sync,False,"limit changed")
run("ok,active",sync,False,"Select Update")
run("ok,changed",sync,False,"limit changed")
run("ok,ok",sync,True,"Installed.")
run("ok,ok",["--update",version,"--sync-limit"],True,"Installed.")
print("11 capacity installer checks passed")

replace=["--replace-revoked",config["id"],"d"*24,config["origin"]]
reply={**config,"id":"d"*24,"limit":5000,"service":"a"*32}
run("",[config["origin"],"d"*24,version],False,"different relay")
run("",[replace[0],"e"*24,*replace[2:]],False,"Old node ID mismatch")
run("",[*replace[:3],"https://other.invalid"],False,"Existing enrollment")
for field,value in [("host","other.invalid"),("id","a"*24),("origin","https://other.invalid")]:
    run("",replace,False,"Enrollment response does not match",{**reply,field:value})
run("",replace,True,"Installed.",reply)
print("7 relay re-enrollment checks passed")
