"""Read-only five-minute Workers Analytics breakdown. No account, URL, IP or request data is printed."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import json
import math
import re
import subprocess
import time


def utc(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def summarize(rows):
    def total(field):
        return sum(int(r[field])*int(r["sampleInterval"]) for r in rows)
    n = total("one")
    dist = sorted((int(r["cpuTimeUs"]),int(r["sampleInterval"])) for r in rows)

    def percentile(p):
        left = math.ceil(n*p)
        for value, weight in dist:
            left -= weight
            if left <= 0:
                return round(value/1000, 3)

    outcomes = Counter()
    for r in rows:
        outcomes[r["status"]] += int(r["sampleInterval"])
    cpu, wall, size = map(total, ["cpuTimeUs","wallTimeUs","responseBodyBytes"])
    return dict(observations=len(rows), estimated=n, outcomes=dict(outcomes),
                meanMs=round(cpu/n/1000,3), p50=percentile(.50), p95=percentile(.95), p99=percentile(.99),
                gcPercent=round(100*total("gcTimeUs")/cpu,2) if cpu else None,
                cpuSecPerResponseGB=round(cpu*1000/size,3) if size else None,
                cpuMsPerWallSec=round(cpu*1000/wall,3) if wall else None,
                subrequests=total("subrequests"), responseBytes=size)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile",required=True)
    parser.add_argument("--colo",default="PNH")
    parser.add_argument("--end",type=int,default=int(time.time())-180,help="exclusive Unix second")
    args=parser.parse_args()
    if not re.fullmatch("[A-Z]{3}",args.colo):
        parser.error("expected a three-letter airport code")
    start,end=utc(args.end-300),utc(args.end-1)
    query="""SELECT timestamp,scriptVersion,status,cpuTimeUs,wallTimeUs,gcTimeUs,responseBodyBytes,
      subrequests,sampleInterval FROM events.workersInvocations WHERE scriptName='pn-worker'
      AND coloCode='%s' ORDER BY timestamp LIMIT 9000 FORMAT JSON""" % args.colo
    p=subprocess.run(["cf","sql","query",query,"--profile",args.profile,"--time-since",start,
                      "--time-until",end],capture_output=True,text=True,timeout=100)
    if p.returncode:
        raise SystemExit("Workers Analytics unavailable. Check the profile and SQL access.")
    rows=json.loads(p.stdout)["data"]
    if not rows or len(rows)>=9000:
        raise SystemExit("No data or truncated window. Refusing to report an error rate.")
    for row in rows:
        row["one"]=1
    print(start,end,args.colo,"Adaptive sampling, all routes. Wall time includes waiting. Response bytes exclude uploads.")
    for version in sorted({r["scriptVersion"] for r in rows}):
        group=[r for r in rows if r["scriptVersion"]==version]
        print(version,json.dumps(summarize(group)))
        for r in sorted(group,key=lambda r:-int(r["cpuTimeUs"]))[:5]:
            print(r["timestamp"],r["status"],int(r["cpuTimeUs"])/1000,"ms CPU",
                  int(r["wallTimeUs"])/1e6,"s wall",r["responseBodyBytes"],"response bytes")


if __name__=="__main__":
    main()
