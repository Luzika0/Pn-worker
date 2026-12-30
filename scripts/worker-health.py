"""Read-only CPU and reliability summary from Cloudflare Workers Observability."""
import argparse
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--profile", required=True)
parser.add_argument("--worker", default="pn-worker")
parser.add_argument("--version")
parser.add_argument("--seconds", type=int, default=900)
parser.add_argument("--end", type=int, default=int(time.time()) - 30)
args = parser.parse_args()
if not 30 <= args.seconds <= 86400 or args.end > time.time():
    parser.error("Use a completed window of 30 through 86400 seconds")
start = args.end - args.seconds


def query(item):
    name, key, value = item
    cpu = "$workers.cpuTimeMs"
    filters = [{"type": "string", "key": "$workers.scriptName", "operation": "eq", "value": args.worker}]
    if args.version:
        filters.append({"type": "string", "key": "$workers.scriptVersion.id", "operation": "eq", "value": args.version})
    calculations = [{"operator": "count", "alias": "count"}]
    if name == "cpu":
        filters.append({"type": "number", "key": cpu, "operation": "gte", "value": 0})
        calculations.extend({"operator": op, "alias": op, "key": cpu, "keyType": "number"}
                            for op in ("median", "sum", "p99"))
    else:
        filters.append({"type": "string", "key": key, "operation": "includes" if key == "$metadata.message" else "eq", "value": value})
    params = {"datasets": ["cloudflare-workers"], "filters": filters, "calculations": calculations,
              "groupBys": [{"type": "string", "value": "$metadata.trigger"}], "limit": 100}
    body = {"view": "calculations", "preview": True, "ignoreSeries": True, "chartType": "aggregate",
            "timeframe": {"from": start * 1000, "to": args.end * 1000}, "queryId": "worker-health-" + name, "parameters": params}
    command = ["cf", "o11y", "telemetry", "query", "--profile", args.profile, "--body", json.dumps(body)]
    result = subprocess.run(command, capture_output=True, text=True, timeout=90)
    if result.returncode:
        raise SystemExit("Cloudflare query failed for " + name + ". Check the profile and Observability access.")
    # Never print raw paths, request logs or user identifiers.
    data = json.loads(result.stdout)["calculations"]
    return name, {row["alias"]: {x["groupKey"]: x["value"] for x in row["aggregates"]} for row in data}


queries = [("cpu", None, None), ("exceptions", "$workers.outcome", "exception"),
           ("cpu_exceeded", "$workers.outcome", "exceededCpu"), ("ws_error_logs", "$metadata.message", "websocket_error"),
           ("tcp_timeout_logs", "$metadata.message", "[VPN Gateway] tcp-connect timeout")]
with ThreadPoolExecutor(max_workers=3) as pool:
    results = dict(pool.map(query, queries))
report = {"start": start, "end": args.end, "routes": {}}
for path in ("GET /ws", "GET /vless"):
    cpu = results["cpu"]
    n = cpu["count"].get(path, 0)
    row = {"cpu_samples": n}
    if n:
        row.update(mean_ms=round(cpu["sum"][path] / n, 2), median_ms=cpu["median"][path], p99_ms=cpu["p99"][path])
    # Empty log queries are not evidence of zero runtime failures.
    row["coverage"] = "observed" if n else "no_invocation_samples"
    row.update({k: data["count"].get(path, 0 if n else None) for k, data in results.items() if k != "cpu"})
    report["routes"][path] = row
print(json.dumps(report))
