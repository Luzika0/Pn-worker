"""Aggregate the last 24 completed UTC hours of pn-worker telemetry. No raw events are saved."""
import argparse
import json
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--profile", required=True)
parser.add_argument("--publish-db", type=UUID, help="Portal D1 ID. Omit for a read-only report.")
args = parser.parse_args()
end = int(time.time()) // 3600 * 3600
start = end - 86400
cpu = "$workers.cpuTimeMs"
trigger = "$metadata.trigger"
location = "$workers.event.request.cf.colo"
message = "$metadata.message"


def cf(*command):
    r = subprocess.run(["cf", *command, "--profile", args.profile], capture_output=True, text=True, timeout=100)
    if r.returncode:
        raise SystemExit("Cloudflare operation failed. Check permissions and schema. No raw events printed.")
    return json.loads(r.stdout)


def calculate(spec):
    name, group, filters, metrics = spec
    terms = [{"type": "string", "key": "$workers.scriptName", "operation": "eq", "value": "pn-worker"}]
    for field, value in filters:
        kind = "boolean" if isinstance(value, bool) else "string" if isinstance(value, str) else "number"
        op = "gte" if field == cpu else "includes" if field == message else "eq"
        terms.append({"type": kind, "key": field, "operation": op, "value": value})
    calculations = [{"operator": "count", "alias": "count"}]
    for alias, op, field in metrics:
        calculations.append({"operator": op, "alias": alias, "key": field, "keyType": "number"})
    params = {"datasets": ["cloudflare-workers"], "filters": terms, "calculations": calculations,
              "groupBys": [{"type": "string", "value": group}], "limit": 100}
    body = {"view": "calculations", "ignoreSeries": True, "chartType": "aggregate", "preview": True,
            "timeframe": {"from": start * 1000, "to": end * 1000}, "queryId": "vpn-performance-" + name,
            "parameters": params}
    result = cf("o11y", "telemetry", "query", "--body", json.dumps(body))
    rows = {}
    for item in result["calculations"]:
        for record in item["aggregates"]:
            if record.get("value") is not None:
                rows.setdefault(record["groupKey"], {})[item["alias"]] = round(record["value"], 2)
    return name, rows


cost = [("cpuMs", "sum", cpu), ("median", "median", cpu), ("p95", "p95", cpu), ("p99", "p99", cpu)]
sample = [(message, "[VPN Session]"), ("sample", True), ("finished", True)]
jobs = [
    ("cpu", trigger, [(cpu, 0)], cost),
    ("colos", location, [(cpu, 0), (trigger, "GET /ws")], cost),
    ("outcomes", "$workers.outcome", [(trigger, "GET /ws"), (cpu, 0)], []),
    ("timing", "colo", [(message, "[VPN Timing] sample")],
     [(k, "median", k) for k in ("admissionMs", "dnsMs", "connectMs", "totalMs")]),
    ("sessions", "transport", sample, [("duration", "sum", "durationMs")]),
    ("empty", "transport", sample + [("empty", True)], []),
    ("reasons", "reason", sample + [("empty", True)], []),
    ("timeouts", trigger, [(message, "tcp-connect timeout")], []),
    ("wsErrors", trigger, [(message, "websocket_error")], []),
]
with ThreadPoolExecutor(max_workers=3) as pool:
    data = dict(pool.map(calculate, jobs))
# Do not serialize arbitrary path, account, error, or request fields.
ws = data["cpu"].get("GET /ws", {})
if not ws.get("count") or "cpuMs" not in ws:
    raise SystemExit("No /ws CPU data. Previous report kept.")
routes = {k: v for k, v in data["cpu"].items() if k in ("GET /ws", "GET /vless")
          or re.fullmatch(r"GET /(?:hybrid/[a-f0-9]{24}|api/portal/nodes/[a-f0-9]{24}/direct)", k)}
edge = sorted(({"name": k, **v, "timing": data["timing"].get(k)} for k, v in data["colos"].items()
               if re.fullmatch("[A-Z]{3}", k)), key=lambda r: -r["count"])[:6]
sessions = {k: {**v, "empty": data["empty"].get(k, {}).get("count", 0)}
            for k, v in data["sessions"].items()
            if k in {"tcp", "doh", "udp", "udp-443", "udp-dns", "xudp", "xudp-443", "tcp-fallback"}}
report = dict(start=start, end=end, ws=ws, edges=edge, sessions=sessions,
              vpnCpuMs=round(sum(r["cpuMs"] for r in routes.values()), 2),
              callbacks=sum(v["count"] for k, v in routes.items() if k.endswith("/direct")),
              reasons={k: data["reasons"].get(k, {}).get("count", 0)
                       for k in ("peer_closed", "timeout", "websocket_error", "vps_receipt")},
              timeouts=data["timeouts"].get("GET /ws", {}).get("count", 0),
              wsErrors=data["wsErrors"].get("GET /ws", {}).get("count", 0),
              outcomes={k: data["outcomes"].get(k, {}).get("count", 0)
                        for k in ["exception", "exceededCpu", "loadShed", "canceled", "responseStreamDisconnected"]})
encoded = json.dumps(report, separators=(",", ":"), allow_nan=False)
if args.publish_db:
    quoted = encoded.replace("'", "''")
    sql = f"""INSERT INTO pn_performance_report(id,end,body) VALUES(1,{end},'{quoted}')
              ON CONFLICT(id) DO UPDATE SET end=excluded.end,body=excluded.body
              WHERE excluded.end>=pn_performance_report.end RETURNING end"""
    response = cf("d1", "query", str(args.publish_db), "--sql", sql)
    if response[0]["results"] != [{"end": end}]:
        raise SystemExit("Report not updated. Check the existing timestamp.")
print(encoded)
