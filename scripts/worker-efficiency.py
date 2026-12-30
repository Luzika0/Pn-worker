"""Read-only PN Worker version comparison. No raw logs or identifiers of customers."""
import argparse
import datetime as dt
import json
import subprocess
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--profile", required=True)
parser.add_argument("--seconds", type=int, default=1800)
parser.add_argument("--end", type=int, default=int(time.time()) - 90)
args = parser.parse_args()
if not 30 <= args.seconds <= 86400:
    parser.error("choose 30 to 86400 seconds")


def utc(epoch):
    return dt.datetime.fromtimestamp(epoch, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


start, end = utc(args.end - args.seconds), utc(args.end)
query = """SELECT scriptVersion, status, count() AS n, sum(subrequests) AS subs,
  sum(cpuTimeUs) AS cpu, sum(gcTimeUs) AS gc, approx_max(memoryUsageBytes) AS mem,
  sum(responseBodyBytes) AS bytes FROM events.workersInvocations
  WHERE scriptName='pn-worker' GROUP BY scriptVersion,status LIMIT 500 FORMAT JSON"""
output = subprocess.run(["cf", "sql", "query", query, "--profile", args.profile,
                         "--time-since", start, "--time-until", end],
                        capture_output=True, text=True, timeout=100)
if output.returncode:
    raise SystemExit("Analytics unavailable. Check cf SQL permissions and dataset schema.")
data = json.loads(output.stdout)["data"]
if not data or len(data) >= 500:
    raise SystemExit("No data or truncated response. Check comparison window.")
print(start, end, "All Worker invocations, adaptive sampling. Compare equal exposure only.")
for version in sorted({r["scriptVersion"] for r in data}):
    rows = [r for r in data if r["scriptVersion"] == version]

    def total(field):
        return sum(int(r[field]) for r in rows)

    count = total("n")
    size = total("bytes")
    print(json.dumps(dict(version=version, invocations=count, rate=round(count/args.seconds, 3),
        meanCpuMs=round(total("cpu")/count/1000, 3), meanGcMs=round(total("gc")/count/1000, 3),
        subrequests=total("subs"), subrequestsPerInvocation=round(total("subs")/count, 4),
        maxEndMiBApprox=round(max(int(r["mem"]) for r in rows)/2**20, 2),
        responseGB=round(size/1e9, 4),
        cpuSecondsPerResponseGB=round(total("cpu")*1000/size, 2) if size else None,
        outcomes={r["status"]:int(r["n"]) for r in rows})))
print("Response bytes exclude uploads and are not settled VPN payload. Memory is measured at invocation end.")
