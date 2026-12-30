# PN-CAM V3 migration candidate

## Release status

The feature is off by default. This branch is for staging. Do not retire the fleet or enable production traffic before the gates below pass. Keep this runbook separate from customer-facing links.

## Routes and trust boundaries

The existing managed gateway admits a VLESS connection through its D1 lease before choosing a transport. Older traffic can use the signed fleet or a private Container. The candidate leaves /ws, /vless, domains, subscription builders, UUIDs, authentication, account state, reseller ownership and payment dispatch contracts in place. Existing main already rejects /hybrid/ and direct callbacks. Inventory old imported profiles against the live version before rollout.

V3 pins new eligible accounts using a stable rollout hash after authoritative admission. It reads a small versioned policy and the existing game and payment configuration without loading the node registry. Local policy TTL is four to five seconds. Only completed metadata is reusable. Security decisions stay with the ledger. No shared packet cache or new Worker hop.

- Ordinary public TCP uses Workers sockets after destination checks. The optional bulk reader waits for 128 KiB of cumulative downloads before switching reads. Small responses are forwarded immediately. The shared reservation starts empty, with a 16 MiB ceiling by default. Per-session BYOB views are reused after writes. A native reader remains available under pressure. Runtime memory, queues and WebSockets are separate.
- Supported VLESS DNS uses the original resolver's DoH endpoint. Ordinary single-question A and AAAA answers can share a short TTL cache. Negative caching requires SOA. Data with EDNS, private caching directives, extra records or unrecognized layouts stays out. Expired responses are never served. Waiters share completion only and can make their own request after 150 ms. Resolver failure returns to the pinned UDP route.
- UDP, XUDP, game and payment policies use authenticated private relay sessions. Unknown UDP/443 stays UDP. The allowlist option requires explicit compatible QUIC host configuration and a tested client retry behavior. Leave it off. The exceptional TCP switch accepts only an unsupported transport error, never an explicit provider denial. It does not replay payloads.
- Each Container shard has a bounded local failure cooldown and a single recovery probe. The listener shares readiness and opens an independent WebSocket for every caller. Resource changes take effect on a natural cold start. The runtime controls inactivity. Test quiet calls before lowering the timeout. Admin status RPCs inspect Durable Object state without starting the image.
- Once rollout reaches 100%, scheduled fleet monitoring and old node management stop. Existing infrastructure, source, credentials and historical financial records stay available for rollback. Legacy dashboard controls are accessible during migration at /admin/infrastructure?legacy=1.
- The default full migration uses the existing payment Container policy for checkout. Existing opt-outs remain in force. Never replay an ambiguous merchant request. Monitor outstanding payments separately during rollback.

## Configuration and schema

The repo uses the Cloudflare cf CLI and cloudflare.config.ts. A second Wrangler definition could diverge from the existing Durable Object exports, private Container binding and secrets. Keep one deployment configuration. The example config has a disabled gateway and cannot replace the operator's managed configuration.

| Build variable | Meaning |
| --- | --- |
| PN_SERVERLESS=1 | Include SERVERLESS_V3, SERVERLESS_IDLE and RELAY_INSTANCE_COUNT |
| PN_RELAY_SHARDS | 1 by default, up to 16 account-pinned instance names. Bucket zero keeps the payment instance. This is an operator-set upper bound. |
| PN_RELAY_IDLE_SECONDS | 300 through 21600, default 900. Keep the deployed timeout until quiet WebSockets are verified. |
| PN_FLEET=1 | Keep the existing secret binding for legacy routing during rollback. Preserve any other existing flags. |
| PN_BATCHING | Keep the previous value. Benchmark AccountShard independently. |

The template proposes 0.25 vCPU, 512 MiB, 2 GB disk, 512 connections. Preserve the installed resource envelope, image digest and connection limits in the first candidate. Validate the new profile separately. Never change production database IDs, merchant mode, origins, secret bindings or trigger definitions merely to enable V3.

Apply upgrade-serverless.sql once to the staging copy first. It only adds pn_serverless, a single versioned JSON row. Empty means 0% rollout. Reapplying is safe. The existing pn_policy, pn_performance_report, vpn_traffic_hourly, lease tables, views and triggers are prerequisites. Use upgrade-performance.sql if the performance table is missing. Rollback can leave the additional table untouched.

## Validation

Use Node 24, a sandbox database and a representative local browser. The local tests do not send customer traffic or charge payments.

```sh
npm ci
PN_SERVERLESS=1 PN_FLEET=1 npm run typecheck
npm test -- run
node --test node/test.mjs scripts/check-fleet-config.mjs scripts/check-call-local.mjs scripts/check-telegram-local.mjs scripts/subscriptions-sqlite.mjs
node --experimental-transform-types scripts/gateway-sqlite.mjs
node --experimental-transform-types scripts/serverless-load.mjs
node scripts/serverless-loop.mjs 1000
node scripts/serverless-shards.mjs 5
# Only after checking client memory, open file limits and the previous result
node scripts/serverless-shards.mjs 10
PN_TEST_ROUNDS=10 node scripts/check-tcp-reader.mjs
export BROWSER_PATH="$(command -v google-chrome)"
node scripts/check-admin.mjs --admin-only
node scripts/check-resellers.mjs
node scripts/check-fleet.mjs
node scripts/check-serverless.mjs
```

The reader benchmark prints mode, frames, largest frame bytes, wall ms and Linux child-process CPU ms when available. The CPU clock is coarse and includes local verification work. Repeat on the same host with matched traffic. The load script uses in-memory SQLite. The loop script has real local WebSockets and TCP echo sockets with synthetic accounting. It excludes the TLS edge, D1, authentication and Container networking. Start at 100, 500 and 1000. Sharded mode holds every process at a barrier. Stop if a shard times out or any byte check fails.

## Staged deployment

Before using commands, enter the managed deployment worktree with the operator's matching profile, Worker name and D1 ID. Preserve the installed deployment-specific config and merge only the three V3 bindings from this branch. A Docker-enabled builder or verified existing image reference is required. Keep all API responses containing configuration private. Record the current deployment and immutable rollback version. Confirm the fallback image and secrets still exist.

```sh
set -eu
: "${PROFILE:?}" "${WORKER:?}" "${DB_ID:?}"
cf workers deployments list --worker "$WORKER" --profile "$PROFILE"
cf d1 query "$DB_ID" --profile "$PROFILE" --sql "$(cat upgrade-serverless.sql)"
PN_SERVERLESS=1 PN_FLEET=1 PN_RELAY_SHARDS=1 PN_RELAY_IDLE_SECONDS=900 npm run build
cf workers versions create --profile "$PROFILE" --prebuilt --dry-run
```

After verifying the dry run, use the following commands in staging. Compare bundle hashes, exports, bindings, migration tags and image digest before selecting a version. Set OLD and NEW to the verified UUIDs. Never bypass deployment checks.

```sh
cf workers versions create --profile "$PROFILE" --prebuilt
: "${OLD:?}" "${NEW:?}"
cf workers deployments create --profile "$PROFILE" --worker "$WORKER" --strategy percentage --versions "[{\"version_id\":\"$OLD\",\"percentage\":99},{\"version_id\":\"$NEW\",\"percentage\":1}]"
cf workers deployments list --profile "$PROFILE" --worker "$WORKER"
python3 scripts/worker-efficiency.py --profile "$PROFILE" --seconds 1800
python3 scripts/performance-report.py --profile "$PROFILE"
```

Worker version weights and account rollout are independent. First check the candidate at 0% V3, then gradually promote that Worker with legacy routing still active. Use /admin/infrastructure only on a fully installed compatible build. Change eligible accounts through 1, 5, 10, 25, 50 and 100 percent. Compare like-for-like cohorts and regions, including concurrent sessions, destination class, session duration, upload and download bytes. Change one setting per experiment. The admin API validates stage ordering and revision. An operator must verify metrics at each step. Separate adaptive read percentage starts at zero. Test bulk reads with the 64 KiB cap first.

### Gates

1. Verify that live links, account suspension, quota, device and IP controls, reseller branding, renewals, Telegram and sandbox payments behave the same. Managed admission currently ignores the legacy connection_limit field. Confirm the intended semantics and authoritative device/HWID source before production. A raw TCP stream is not a device.
2. Validate native TCP failures, Container cold starts, active and idle calls, UDP and XUDP, IPv6, game rules, DoH failure and pressure with authorized destinations. Test the deployed Rust image and the payment agent. No forced image replacement during active sessions.
3. Require matched CPU, GC, memory, throughput, latency, settlement, reconnect and error checks. Investigate load shedding or accounting differences immediately. Target less than 0.1% errors and 30–60 ms CPU P99 where feasible. Inspect stream disconnects separately. An outlier can be a successful long transfer.
4. Confirm capacity at each level before moving above it. Do not assume 30k or 60k live sessions from a storage test. Check [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [Container limits](https://developers.cloudflare.com/containers/platform/limits/) against the actual contract. Six simultaneous outbound connections in establishment are scoped to an invocation. Isolates have a 128 MB memory limit. Sixteen 512-session shards would give at most 8192 evenly distributed relay slots before headroom, hot accounts and handshakes.
5. Publish a sanitized aggregate with the optional --publish-db "$DB_ID" argument to performance-report.py only after confirming its time window. Missing report fields remain unavailable. Isolate counters are local. The soft budget reports actual directional payload and projected month-end usage. Thresholds are 60, 80 and 90 percent. The scheduled monitor warns at critical usage. No automated packet drops, forced QUIC downgrades or budget-based disconnections. Investigate high UDP demand using protocol totals before approving costs. Provider billable egress may differ.
6. Validate old session drain, node eligibility and all business flows before scheduling any separate retirement of VPS components. Keep rollback live throughout observation.

### Rollback

Use the authenticated dashboard to decrease rollout to zero. Wait at least five seconds for local routing policy expiry, verify healthy legacy nodes and check fresh connections. Existing sockets keep their chosen route. If the new Worker itself is faulty, restore the prior Worker version with the verified secrets and image. A version change can disconnect WebSockets. Monitor reconnections and final accounting.

```sh
: "${OLD:?}" "${PROFILE:?}" "${WORKER:?}"
cf workers deployments create --profile "$PROFILE" --worker "$WORKER" --strategy percentage --versions "[{\"version_id\":\"$OLD\",\"percentage\":100}]"
cf workers deployments list --profile "$PROFILE" --worker "$WORKER"
python3 scripts/worker-efficiency.py --profile "$PROFILE" --seconds 1800
```

No destructive schema reversal is needed. Keep historical usage, invoice and customer records. If rolling forward later, verify that the stored percentage is zero before publishing V3 again.


## Follow-up validation and operational constraints

The managed gateway enforces distinct public IP slots. A test opens two streams behind one IP with the legacy connection_limit set to one, denies a second public IP at the configured limit, then blocks the account and verifies rejection of admission and renewal with accurate settlement. Both direct and batched reservation paths check D1. The managed VLESS ingress does not supply an authenticated device identifier. A proposed external admission client has a deviceFingerprint field but is not wired to that path. Do not infer physical devices from sockets, NAT, request headers or user agents.

The infrastructure screen separates active accounts, leases and account/IP slots. Its 30-day estimate uses UDP and XUDP payload from 24 complete recorded UTC hours across private and legacy routes. It excludes TCP, DoH, the current hour and provider billing overhead. An incomplete window shows no forecast. The existing billing-period card covers observed Container usage.

With two or more configured shards, the gateway may choose one alternate private shard on a pre-upgrade 503 or open circuit. It requires at least five seconds of remaining lease time. No alternate is attempted for checkout, invalid credentials, ambiguous failures, cancellation or an established stream. Roll back this behavior by retaining one instance. Policy preloading overlaps admission only for recently admitted accounts and does not grant a lease.

The revised test harness runs the locally installed workerd executable with a loopback-only outbound network and Node WebSocket clients. Each shard verifies distinct payloads before and after the common barrier, holds connections open for three seconds and reconciles every synthetic lease. Use the sharded harness for 10,000. A single loop process accepts at most 5,000. The 10-shard test passed locally. The earlier Miniflare harness timed out at 10,000. The harness change means this comparison cannot establish a production speedup. The aggregate process memory sample reached about 6.3 GiB for 10,000 local pairs including the clients. Distribute higher targets across additional authorized hosts with adequate headroom.

## Independent activation

In a managed deployment with a legacy fleet binding, zero for both V3 percentages preserves the existing reader policy and all legacy routing. The V3 bulk percentage uses its own stable hash. It can be enabled for ordinary TCP while VPS routing is retained. Enrollment replaces the older reader for that cohort only. Setting it back to zero returns non-V3 accounts to the pre-existing reader. V3 routed accounts without bulk enrollment use standard reads. DNS never upgrades to bulk mode. The default Container idle setting stays at 900 seconds for compatibility. Preserve production observability settings when uploading a version. Version traffic weights and account percentages must be checked independently.

Run `node scripts/serverless-shards.mjs 12` for the local 12,000-session target only with sufficient test-host memory. A pass applies to local data-plane echoes and synthetic settlements. Validate live admission, payment and real UDP separately before a routing change.

## Singapore placement experiment (independent of routing and readers)

`PN_PLACEMENT_EXPERIMENT` is unset by default. For a controlled candidate only, use `edge` (explicitly nearest-edge), `smart` (measured automatic placement), or `singapore` (targeted `aws:ap-southeast-1` placement). Preserve the operator's current managed configuration, including its placement, if not running this experiment. The targeted region is a proximity hint, not a fixed SIN data center. Cloudflare chooses Container locations separately; DO location hints are not reliable pinning. See [Workers placement](https://developers.cloudflare.com/workers/configuration/placement/) and [Container placement](https://developers.cloudflare.com/containers/concepts/placement/).

Do not combine placement with new routing, reader enrollment, instance size, or a database migration in one trial. In an authorized staging worktree, copy the opt-in placement declaration and Worker `placement` spread into the managed configuration after verifying the existing placement. Use the same workload, client region (particularly Cambodia), connection duration, bytes, application mix, and concurrency for baseline and candidate. Test cold and warm runs. Capture `cf-placement` on test HTTP responses and execution colo from the Cloudflare Metrics tab (`coloCode`); never treat the request colo, D1 served-by colo or the elapsed connection setup as Container location or RTT. Container placement and RTT remain unknown until measured using an authorized non-customer probe. No new VPS, routing rule, or Container location pin is introduced.

Compare CPU P50/P95/P99, CPU per MiB, connection setup P95/P99, established-stream failures, reconnection rate, memory and settlement; require adequate sample sizes in each matched cohort. Bank/payment routes, UDP/XUDP, and any already-open session stay on their current policy. Keep the 500 GB budget soft. A lower CPU percentile without matching traffic or a successful local socket test is not an acceptance gate. Retain the verified prior version and restore it if the release gates fail; do not publish if current metrics or rollback version are unavailable.

The low-risk bulk-reader fix counts the bytes before its optional switch across lease renewals. Per-lease quota accounting stays unchanged. The dashboard now shows all three per-location CPU percentiles and request counts and labels sampled setup time separately from RTT.

Two optional pre-connection compatibility experiments are off by default: `PN_IPV6_RETRY=1` enables one on-demand AAAA lookup for a hostname with a single IPv4 answer when its initial handshake times out, refuses or loses the connection. `PN_PRECONNECT_FALLBACK=1` separately permits a private Container handoff on the same bounded pre-connect failure class (only for eligible V3 ordinary TCP, no DNS port, and enough remaining lease time). Both preserve provider restrictions, DNS public-address validation, stable payment routing and the existing no-replay contract. They must be staged independently, with dial latency and fallback reasons monitored. They do not move healthy established connections.

`node scripts/placement-gate.mjs baseline.json candidate.json` is a fail-closed release-evidence check for matched aggregate staging observations. It does not upload or switch production versions; integrate its `eligible_for_next_stage`/`rollback_candidate` decision into the authorized canary controller after confirming real metric ingestion and rollback access. See `scripts/check-placement-gate.mjs` for the complete observation schema and tests. Counts are completed sessions, unique sessions with a failed connection or reconnect, all version-attributed connection attempts (including failed WebSocket upgrades), failed attempts, and directional settled payload measured in identical windows. Supply an identical safetyWindowId for the control and candidate and integer attempts/failedAttempts. Missing attempt data prevents promotion. An urgent stop is evaluated independently of the matched promotion floor: in an aligned workload/window, a confirmed candidate-specific smoke failure (passing control, failing candidate, and confirmedApplicationFailures flag), or at least 5 failed attempts among at least 100 attempts in each cohort with candidate rate at least 1%, 0.5 percentage points above control and three times control, immediately warrants rollback. This avoids waiting for 3,000 completions during a failing 5% canary; shared outages or incomparable windows do not establish candidate-specific harm. Setup durations are wall time, not RTT. Optional actual Container location, measured RTT and provider-based monthly cost are left unknown when absent. The 500 GB and CPU percentile targets remain secondary to compatibility and stability; no unmeasured region or cost is synthesized.

`node scripts/placement-rollback.mjs evidence.json PROFILE pn-worker` checks current live deployment and plans rollback without writing. `--apply` is reserved for an authorized canary controller: evidence must include the exact old/new Worker version UUIDs (`oldVersion`, `newVersion`), `canaryId`, `observedAt` epoch milliseconds, baseline and candidate observations with their `versionId` fields, and candidate `deploymentId`. Fresh matched degradation or independent early-stop evidence and the exact same active two-version canary are mandatory. It restores the old version at 100% without bypassing deployment checks, requests deferred Durable Object code updates, and verifies the result. No live deployment or automated monitor has been tested in a disconnected workspace; use only after a real staging exercise and ensure no parallel deployment controller is active.

The infrastructure dashboard reports recent warm Container cgroup CPU (relative to configured vCPU), memory and listener socket counts from the existing pressure sampler, with timestamps. A first CPU sample and stale/unavailable values stay unknown; refreshing the dashboard does not issue a new Container exec or initiate a cold start. Actual network RTT and Container location are not inferred from these counters.

The separate `node --experimental-transform-types scripts/serverless-member-load.mjs` local accounting test keeps 250 registered synthetic members while increasing leases to 1,000, 3,000 and 5,000, verifies the trial IP limit and exact final settlements. It complements the real loopback socket harness; neither is a production concurrency claim.

## Idle relay cleanup

A private TCP, UDP or XUDP relay without initial payload gets 12 seconds from the start of forwarding to carry application bytes. The two-byte VLESS response alone does not count as activity. A real upload or download keeps the normal lease policy. Payment profiles retain their existing deadlines. UDP port 53 sessions close after about 10 seconds of inactivity in both directions, including DNS served by the Worker. The earlier hard admission deadline always wins. A reported disconnect cancels both pumps and settles the last reservation.

These checks reuse the lease timer. They send no probes, cannot disable client-side keepalives and cannot distinguish an unreachable client from a silent one immediately. Keep the shared Container inactivity setting independent of session cleanup. Test reconnects, setup failures, DNS retries, quiet game lobbies and active calls against a matching control before promotion. Check the idle_timeout end reason in sampled diagnostics when available. Roll back to the prior Worker version if reconnects or interruptions increase. No schema or client URL change is required.

## Recovery and diagnostics

After authentication and destination validation, a connection in a TCP timeout cooldown can consume one recent private relay hint for the same account, client network, hostname, port, DNS answer set and V3 revision. A hint needs a clean, settled fallback with more than the two VLESS acknowledgement bytes received. Hints expire in ten seconds and the isolate retains at most 256 keyed digests. The new connection needs its own lease and pending permit. An unsuccessful or missing permit cannot start a recovery relay. Normal reconnect delays apply when the hint is absent. Disable preconnect fallback to turn this path off. A provider denial is terminal, including during legacy handback.

Only explicitly unavailable private listeners qualify for one alternate instance before the first upstream frame. An exhausted warm transient upgrade returns 503, while rejection and other startup errors stay terminal. This requires a distinct configured shard. No instance is provisioned by this change. Payments remain pinned and accepted requests are never replayed.

The admin infrastructure page shows isolate-local counters. WebSocket attempts count upgrade requests on /ws and /vless. Accepted counts 101 responses constructed by the Worker, and admissions count initial authorized leases. A different isolate, an eviction or a deployment resets the comparison. These values omit failures before Worker entry and cannot replace client-measured upgrade and disconnect data for a release decision. No client identifiers, IPs, hostnames or payloads appear in these counters.
