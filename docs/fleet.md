# PN-CAM VPS relays

Keep your current customer links, Go API and Cloudflare Container. A managed Worker can send new relay sessions to several privately authenticated Ubuntu servers. Adding servers requires no Worker redeploy once the fleet is configured. The control page is **Admin → Servers** at `/admin/infrastructure`. It uses your existing administrator login.

## First deployment

Use a separate Worker, test D1 and staging domain for the first installation. Do not use a production payment key or a production customer UUID in tests. Keep an export or recovery point for the database and retain the prior deployable Worker version.

### Existing Git Bash checkout with local settings

Use a fresh deployment folder. This leaves your current branch, working files, D1 settings and secrets intact. On a fresh install start with the repository configuration and set your own managed gateway, D1 binding and HTTPS origin instead of running the copy helper.

```bash
cd /d/Pn-worker
git fetch origin main
git worktree add --detach ../Pn-worker-fleet origin/main
cd ../Pn-worker-fleet
node scripts/prepare-fleet.mjs ../Pn-worker/cloudflare.config.ts
npm ci
export PN_FLEET=1
npm run typecheck
npm test
```

The helper reads a previous **managed** typed configuration and only edits the clean worktree copy. Review the resulting Worker name, D1 ID, domain, secret bindings, gateway and payment mode before any deployment. Keep this customized file local. The repository defaults to a disabled gateway. A build needs Docker running.

### Database and secrets

For an existing managed database with egress tracking, apply the additive migration below. On an empty database, use `schema.sql`. Avoid rerunning unrelated historic migrations. Use the database that is bound to this specific Worker.

```bash
DB=pn-worker-portal
npx wrangler d1 execute "$DB" --remote --command="SELECT name FROM sqlite_master WHERE name IN ('vpn_access','vpn_settlement','vpn_traffic_hourly')"
# Proceed after verifying all three entries on the intended database.
npx wrangler d1 execute "$DB" --remote --file=upgrade-fleet.sql
npx wrangler d1 execute "$DB" --remote --command="SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'pn_%'"
```

The new tables are `pn_nodes`, `pn_policy`, `pn_capacity`, `pn_events` and `pn_requests`. Use the deployment secrets file you already maintain outside the repo. Generate a dedicated 32-byte random hex `FLEET_KEY` once. This example appends one without printing it. It skips an existing valid key and refuses an ambiguous value.

```bash
SECRETS=../Pn-worker/.dev.vars.deploy
node --input-type=module - "$SECRETS" <<'JS'
import {readFileSync,appendFileSync} from "node:fs"
import {randomBytes} from "node:crypto"
const file=process.argv[2], text=readFileSync(file,"utf8")
const matches=text.split(/\r?\n/).filter(x=>/^\s*(export\s+)?FLEET_KEY\s*=/.test(x))
if(!matches.length) appendFileSync(file,"\nFLEET_KEY="+randomBytes(32).toString("hex")+"\n")
else if(matches.length!==1 || !/^FLEET_KEY=[a-f0-9]{64}$/i.test(matches[0])) throw Error("Check FLEET_KEY manually")
JS
export PN_FLEET=1
npm run build
npx cf deploy --secrets-file "$SECRETS"
curl -fsS https://worker.kh-host.site/ready
```

Use your staging name and origin when staging. `/ready` checks the managed database path. Check the signed VPS probe separately. Protect this key like a password. Changing it invalidates every node credential. Save it in the same secure deployment profile and set the same flags on future builds and deploys.

| Build flag | Worker settings | Effect |
| --- | --- | --- |
| `PN_FLEET=1` | `FLEET_KEY` | Enables the management API. Initial routing mode is Original. |
| `PN_FLEET_DNS=1` | `FLEET_DNS_ZONE`, `FLEET_DNS_SUFFIX`, `FLEET_DNS_TOKEN` | Optional creation of a DNS-only record. Use the zone ID, a dedicated suffix such as nodes.example.org and a token with DNS edit scoped to that zone. |
| `PN_BATCHING=1` | `ACCOUNT_BATCHING=true` | Optional per-account Durable Object admission and release batches. Test separately. |
| `PN_FLEET_PROVIDER=1` | `FLEET_PROVISION_URL`, `FLEET_PROVISION_KEY` | Optional operator-owned integration. Requires DNS bindings and separate explicit spending authorization. Leave unset for manual registration. |

No vendor account, VPS order or paid autoscaling is needed to use this code. Keep the existing [Telegram notification settings](business.md) and pair an administrator chat if you want private fleet alerts. Telegram customer login alone does not pair an administrator.

## Add the first server

1. Use a dedicated Ubuntu 24.04 host with synchronized time, Docker Compose v2 or the Ubuntu Docker packages, `curl`, `tar` and Python 3. Reserve enough disk and memory to compile the pinned Rust dependency. Only the Caddy listener needs public TCP 80 and 443. Keep SSH restricted. Never expose 8080 or 9080. Choose a provider that permits your traffic.
2. Create a DNS-only record such as `sg1.example.org` for the VPS. Confirm it resolves to the host. Alternatively enable automatic DNS at enrollment. That creates one new record from the observed public address. A server behind a NAT or using a different outbound IP may need manual DNS. Existing records are never overwritten. Remove stale DNS manually after retirement.
3. Open **Servers → Add VPS**. Enter your own price in USD, outbound GB, port speed in Mbps, UTC counter reset day, location and relative weight. Server capacity protects the node. The public-IP limit for each VPN account is unchanged. Increasing capacity beyond the installed maximum requires a drained host update with explicit capacity sync.
4. Copy the install command into the VPS terminal. Paste the separate one-use code when prompted. It expires in 15 minutes and is invalidated at registration. The first build can take several minutes after registration. Never send the code in chat, command arguments or screenshots. If it expires, choose **New code**. One host can run one managed relay.
5. Refresh, choose **Probe**, then **Activate**. Allow one more heartbeat, normally about 20 seconds. A healthy server can receive a signed connection only from the Worker. Original routing sends no customer traffic to the pool. Check DNS, port 443, the clock, Docker logs and the Caddy certificate if probing fails.
6. Confirm provider usage and select a policy. For low initial exposure choose **VPS first**, a 5% rollout, then test on staging. Increase to 25%, 50% and 100% only after successful calls, acceptable setup times and correct accounting. Set 100% on isolated staging when testing a single account, because an account can fall outside the 5% sample. Add a second independent VPS for failover before relying on a strict cutoff.

### Reinstall after revoking a relay

When the old registration has already been revoked, a new record has a different
node ID. A regular install refuses to replace it. Check that the old relay has
been revoked and that the new pending record has the same hostname and portal.
The replacement command requires both node IDs, the original portal URL and a
fresh one-time code. Run this version of the installer on the original host.

```bash
sudo bash node/install.sh --replace-revoked OLD_ID NEW_ID https://portal.example.org
```

Enter the new code only at the hidden prompt. The installer checks the local
identity before contacting the portal and verifies the new registration's ID,
hostname and portal before changing services. It keeps the previous files under
`/opt/pn-relay/retired-OLD_ID` and reuses the installed version. The old credentials
remain revoked. Verify a fresh heartbeat and HTTPS probe, then activate the new
record. Do not revoke a healthy relay just to change its capacity.

## How routing works

The public endpoint and client UUID stay unchanged. Authentication, account status, public-IP checks, usage reservations, destination validation and XUDP address handling remain in the Worker. Supported Worker DNS keeps its normal path. Unmatched TCP still attempts a direct Worker connection first. The table applies to normal TCP fallback, UDP and XUDP. See the game and checkout preferences below for exceptions.

| Mode | New relay connections |
| --- | --- |
| Original routing | Uses the original Container route. Fleet cutoffs and VPS selection are inactive. |
| Container first | Uses the Container until pressure, failed upgrade or a transfer cutoff, then tries eligible VPSs. |
| Balance across both | Spreads connections over the Container and the top VPS candidates. |
| VPS first | Prioritizes eligible VPSs and keeps a healthy, under-budget Container as a backup. |
| VPS only | Ordinary relayed sessions require a VPS. Direct Worker traffic continues. The payment exception below still applies. The rollout percentage is ignored. |

The rollout percentage selects accounts by stable hash for normal routing. A failed or unavailable Container can use an eligible backup outside the sample. Servers are ranked by stable account affinity, estimated network distance, observed handshake latency, CPU, memory, live sessions, bandwidth, transfer remaining, configured weight and cost per GB. Newly activated nodes ramp up over two minutes. The Worker attempts at most two VPSs plus the permitted Container. It retries only before sending a VLESS header or customer payload. There is no migration of a live call. If its host fails, the application must reconnect.

A server signs a heartbeat approximately every 20 seconds. The Worker checks a signed HTTPS probe every five minutes and keeps routing snapshots for up to ten seconds per isolate. After an upgrade failure, each Worker isolate pauses new attempts to that backend. Concurrent failures count once. The delay starts at two seconds and backs off with jitter up to 32 seconds. After the pause, one connection tests recovery while others can use eligible alternatives. A successful trial clears the penalty. A cancelled trial frees the reservation. If no backend is available, the Worker can send WebSocket close code 1013 and a suggested retry delay. The VPN app controls actual reconnect timing. Heartbeats older than 60 seconds or absent or failed probes remove a node from eligibility. The local agent stops accepting new work if the control grant expires. Drain and revocation affect new connections. Stop the host for an immediate emergency disconnect.

Container load signals use cgroup v2 when available and include session counts. Missing cgroup access leaves upgrade failure and timeouts as the fallback signal. The Worker never executes operator-supplied shell commands. Keep Docker and the managed host patched.

## Games and payments

On an existing fleet installation, deploy the updated Worker with the same feature flags, secrets and D1 binding. The preferences use the existing policy JSON. No fleet migration, new client links or node reinstall is required.

Open **Admin → Infrastructure → Games & payments**. Original routing pauses game preferences. The payment switch applies in every mode on a fleet deployment. The changes apply to new connections after the policy cache refreshes, usually within ten seconds.

- **Use only the Container for KHPAY and ABA PayWay** defaults to on. Existing explicit opt-outs are preserved. In every mode, including **VPS only**, recognized TCP and UDP to `khpay.site`, `payway.com.kh` and their subdomains go to the primary private Cloudflare Container. The portal uses the same instance for KHPAY API requests. A failed upgrade never retries through a VPS. The normal fleet policy still applies to other hosts.
- **Game detection** starts off. **Automatic** uses the 20 listed game hostname presets and your additions. **Manual** uses only your additions. Use **Add game address** for a game hostname (including all subdomains) or an exact public IPv4 or IPv6 address. Save up to 32 unique entries. Avoid shared IPs, publisher-wide domains and CDNs that could also carry unrelated traffic.
- **Preferred game relay** can be Automatic, Container first or a specific active VPS. Automatic ranks eligible VPSs by observed setup latency, region, load and the normal fleet weights. It remembers a successful game VPS locally for up to ten minutes per account, subject to health and budget checks. Selection is best effort across Worker instances. A preferred server can fall back before traffic starts.
- The existing **Rollout** percentage applies to game detection. VPS only applies it to everyone. Matched TCP and UDP go through a relay, including UDP on port 443. Normal destination, account, quota and XUDP restrictions still apply. The Worker renews quiet game leases before expiry for up to two minutes of inactivity. A closed connection, denied renewal or failed relay still requires a reconnect.

### Payment startup and recovery

1. Build and deploy the **Worker and its updated Container image together**. The agent needs `/usr/bin/curl` in the Cloudflare image. Existing VPS agents are unchanged. Verify that the payment switch is on and the current transfer reading is below the cutoff. Test in staging with **Admin → Settings → KHPAY → Test QR API**. The dry run must be confirmed by the provider.
2. A customer checkout, reseller IP order, renewal, wallet top-up or resume waits for a real private WebSocket upgrade and a local agent readiness check. Users see a waiting dialog. There is no warm-up on dashboard views or wallet-only actions. Concurrent checks share startup inside the Durable Object. A successful readiness check lasts up to 30 seconds. The Worker still checks whether the Container is running and whether it is under pressure. A restart, failed listener upgrade or agent transport failure invalidates readiness. Each purchase retains its own order reference. The portal opens a hosted checkout only after the server validates its URL.
3. If startup fails or the fleet transfer reading is stale or over budget, new orders stop before QR generation. Check the transfer reading, Container pressure, latest image and relay probe. An existing QR may still have been paid. Check its status before paying again. Signed webhook verification, pending-order checks, cancellation and reconciliation still use the Container, even after the new-session transfer cutoff. Original routing has no fleet transfer cutoff.
4. The fixed HTTPS agent runs inside the trusted primary Cloudflare relay. It receives the merchant key through process standard input for each call. No payment listener is opened, no key is stored in the image and no key is sent to the VPS fleet. Treat the private relay image and its execution access as part of the payment trust boundary. API requests can wake the Container and incur usage outside the VPN byte estimate.
5. The portal cannot move an existing socket or control a banking app, direct device traffic or unrelated shared domains. Use a client that forwards destination names. DNS hints for IP-only clients are short-lived and best effort. The same Container does not guarantee a fixed public IP. A provider challenge still requires KHPAY support. Check the sanitized stage, transport, status and upstream Ray ID. Never share an API key or QR link.

Scheduled verification processes up to ten customer orders and ten reseller orders, with at most two checks in flight per sweep. If a provider check fails, the order stays pending and its last attempt time moves forward. Once a failed check is more than ten minutes past QR expiry, the next scheduled attempt waits at least ten minutes. This grows to 30 minutes after one hour and one hour after four hours. The existing 24-hour reconciliation window still applies. The owner and signed webhooks can still trigger immediate verification. Only verified payments grant access or reseller credit.

To roll back this feature, clear the payment switch and save. After the policy cache refreshes, new payment API requests use the original Worker path and new VPN connections follow ordinary routing. Payment generation is never automatically replayed.

### Game testing

**Test with a small rollout first.** Reconnect the VPN and restart the game. Compare several matches on the same device, network and game region. Check disconnects, in-game ping and relay usage. A server's upgrade latency cannot predict end-to-end game latency. To revert, switch Game detection to Off and save. To restore normal checkout routing too, clear the payment preference.

Matching uses the destination supplied by the VPN client. If Worker DNS handles a supported query, a direct public A or AAAA answer may also supply an account-specific hint on the same Worker instance for up to 30 seconds, bounded by DNS lifetime. This does not change DNS answers. Encrypted client DNS, CNAME chains, cached addresses and IP-only game servers can evade detection. A game website match alone does not identify every match server. Use an exact dedicated server IP if known.

## Usage, costs and alerts

The initial budget is an editable operating assumption of 500 decimal GB. At 90% the cutoff is 450 GB. Set a reserve for usage already billed elsewhere, other applications, overhead and reporting delay. At the cutoff or with stale readings, new relay traffic requires an eligible VPS. Without one, those sessions fail closed. Existing sessions continue. Original routing restores Container usage and disables this safeguard.

The estimate counts settled application bytes in both directions from the specified UTC reset day. Sampling every five minutes and in-flight reservations mean it **cannot guarantee a bill cap**. Use provider dashboards for authoritative totals. The fleet settings govern routing. Set the existing Network usage alert variables to the same period and budget for consistent reminders.

VPS cards separate host outbound bytes from VPN payload by node. The host collector reads common public network interfaces, including unrelated host traffic, starting at the first observed counter. It requires a dedicated host. Unusual interfaces, reboots, bonded interfaces or traffic before enrollment can skew totals. Set the allowance to the remaining safe amount and adjust it on reset. The monthly sales comparison uses verified sales and currently listed server prices. The Business report uses actual costs that you enter separately.

The forecast extrapolates measured peak Mbps after two days of samples. It never orders servers based only on a prediction. A load of at least 70% of aggregate usable bandwidth for three consecutive samples produces a capacity event. Offline, busy, transfer and pool events appear in the dashboard. Existing paired admin Telegram delivery deduplicates alerts. No customer IP or UUID is included in fleet events.

## Test and rollback

```bash
npm ci
npm run typecheck
npm test
node --test node/test.mjs scripts/check-fleet-config.mjs scripts/subscriptions-sqlite.mjs scripts/check-call-local.mjs scripts/check-telegram-local.mjs
node --experimental-transform-types scripts/gateway-sqlite.mjs
node --experimental-transform-types scripts/fleet-ledger.mjs
node scripts/fleet-load.mjs 1000
# On a dedicated test runner with adequate memory and file descriptors
node scripts/fleet-load.mjs 20000
# Requires Chrome or a Playwright Chromium installation
node scripts/check-fleet.mjs
# On a disposable Linux Docker runner
bash scripts/check-node.sh
```

The socket benchmark uses local echo peers and a short burst of four 192-byte binary messages per connection. The ledger benchmark uses real SQLite triggers and one synthetic session per account, with a 30-second lease deadline. Slow machines can miss that deadline. Neither measures a real internet VPN or the capacity of a single VPS. Admission batching coalesces same-account, same-IP bursts for up to 4 ms, in groups of up to 48 per SQL statement. It adds a Durable Object hop. Account checks, quotas, renewal and final settlement still rely on the same authoritative D1. Monitor D1 queueing, lease cleanup and cost before increasing traffic. More relay capacity alone does not remove that database bottleneck.

After deployment use a dedicated funded test account. The existing live probes target worker.kh-host.site and consume real traffic. Check the hostname before running against staging.

```bash
read -rsp "Test account UUID: " TEST_UUID
echo
export TEST_UUID
node scripts/check-gateway.mjs
node scripts/check-call.mjs
node scripts/check-call.mjs --xudp
unset TEST_UUID
```

DNS on the Worker alone does not verify a VPS. Confirm a call increases the expected node's settled traffic. Compare fresh connections from mobile data and Wi-Fi. Check direct TCP, UDP, XUDP, an ordinary HTTPS page, a call longer than a minute and a call while draining. Test with a second host offline on staging. Compare errors and `[VPN Timing]` admission, DNS, connect and total setup samples by colo. Setup timings are wall time. Do not infer CPU percentiles from unlabeled metrics.

- For immediate routing rollback select **Original routing**. Allow the routing cache to expire. Leave the additive tables in place. Deploy the earlier Worker version if necessary.
- For maintenance choose **Drain** and wait for the agent to report zero sessions. To allow administrator-requested pinned updates on a specific VPS run `sudo touch /opt/pn-relay/automatic`. Remove that file to opt out. **Update** requests the release pinned in the Worker. The timer checks about every 15 minutes. Startup failure attempts a rollback. Verify the installed revision and signed probe before reactivation.
- To roll back on a drained host with a previous release, disable automatic updates first and run `sudo bash /opt/pn-relay/current/src/node/install.sh --rollback`. The installer retains old release folders and Docker images. Protect the folders and remove obsolete credentials after confirming recovery.
- **Revoke** invalidates future enrollment and heartbeats. It does not cancel a vendor subscription, delete the server or remove DNS records.

## Optional provider interface

Leave provider flags and credentials unset until you choose a vendor. No provider-specific adapter is included. Manual VPS setup works independently.

A future operator-owned HTTPS adapter receives a JSON POST containing an idempotent request ID, maximum monthly cents, minimum Mbps and transfer, region, enrollment expiry, command and one-use code. Verify `X-PN-Signature` as the hex HMAC-SHA256 of `X-PN-Time + "." + rawBody` with a dedicated secret of at least 32 characters. Check freshness, reject replays and enforce the price ceiling before any order. Keep the one-use code out of logs and arguments. Return the same request ID, `accepted: true` and integer `monthlyCents` no greater than the ceiling.

Purchases require explicit admin enablement, a server cap, a maximum monthly cost per node and an overall budget. The Worker requests at most one new node per 24 hours. Accepted orders continue to reserve cost. A timeout or ambiguous reply pauses automated orders for operator review. Verify cancellation at the provider, revoke the node and wait for enrollment expiry before releasing a reservation. The Worker cannot enforce prices or cancellation at a third-party provider. Provider-created nodes require two successful checks before automatic activation.

## TCP performance and optional direct profiles

For an existing fleet, run the following once from your configured deployment checkout. Keep the current production gateway, billing and relay bindings. This update needs no new Worker secret. The card settings migration is also safe for existing reseller cards.

```bash
export PN_FLEET=1
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-direct.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-tcp-handoffs.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-tcp-retries.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-tcp-pending.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-node-capacity.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-reseller-cards.sql
npm run typecheck
npm run build
npx cf deploy --secrets-file ../Pn-worker/.dev.vars.deploy
```

Use the same optional build flags and secret file as your existing deployment. Run the migrations first in staging. Check the D1 backup before live rollout. A new install using the latest schema already includes these tables.

### Automatic TCP routing with the current VPN profile

Open **Infrastructure → Routing settings**. Choose your trusted VPSs and set **VPS TCP (%) · existing links**. Save and allow a heartbeat for the change to take effect. No client needs a new URL, UUID, QR code or path. While automatic routing is on, the customer portal and reseller cards offer only the regular link. Previously imported aliases keep their separate rollout rules.

| VPS TCP setting | New regular connections |
| --- | --- |
| 100 | Try a trusted VPS first whenever available |
| 70 | Randomly select about 70% for VPS setup and leave about 30% on the Worker |
| 0 | Use the original Worker path and stop automatic handoffs |

The initial percentage samples new WebSockets before their destination or account is known. It cannot guarantee a share of bytes or unique users. The dashboard shows measured settled TCP separately. Adaptive reads affect Worker buffering. The relay rollout governs games and ordinary relay traffic.

Only approve servers you control. A chosen node sees the regular UUID in the first VLESS frame, even for connections that ultimately use the gateway. A regular-only exception prevents direct TCP grants after account identification. A rotated or replacement node needs fresh approval. Automatic routing starts disabled until an operator selects trusted enrollments.

The Worker verifies the signed upgrade before returning a native WebSocket and issues a single-use, 20-second handoff. Agent 57a96ffd echoes the opaque reference in its signed peer field using a private IPv6 representation. The Worker checks the socket challenge and consumes the reference for the exact node generation, restoring the original Cloudflare client IP before admission. Expired records cannot be used and scheduled cleanup removes abandoned records. The temporary table contains no VPN UUID. Each successful handoff adds a D1 insert and delete.

Public TCP hosts and validated public IPs qualify after normal account, quota, destination and routing checks. Recognized games, payments, UDP, DNS and mux stay under gateway policy. Requests with Origin or WebSocket subprotocol headers stay on the original path. If no trusted node is healthy, the initial upgrade fails or D1 cannot create a handoff, the ordinary Worker handles the connection. A refused VPS dial can return to the Worker before any application bytes are sent. Established sockets cannot migrate.

Deploy the migration and Worker everywhere before enabling the percentage. To pause, set it to 0 and save. Allow active connections to finish before rolling back code. Run `node scripts/check-hybrid.mjs --auto` to check regular UUIDs, public IPs, byte accounting and both fallback cases locally.

### Retry protection and request counts

A successful native handoff normally creates two incoming Worker requests. The first accepts the public WebSocket. The VPS opens a second authenticated control WebSocket for policy, admission and metering. Compare both request paths when reviewing CPU and errors.

Apply `upgrade-tcp-retries.sql` and `upgrade-tcp-pending.sql` before deploying this change on an existing fleet. The routing cache checks the current meter address for accounts with at least 16 fully refunded leases with deadlines more than five seconds in the future. With a 30-second lease these were opened within the last 25 seconds. While that signal persists, new ordinary connections from that address use Worker setup without an extra VPS callback. Customers behind the same NAT may temporarily share this routing preference. Admission and billing remain per account. The configured VPS percentage resumes automatically after the burst and cache refresh.

Only an admitted account with the matching retry signal receives destination backoff. After three TCP connect timeouts within 30 seconds, repeated attempts to that same destination pause for up to five seconds plus jitter, then get a WebSocket 1013 retry hint. After ten seconds a single attempt may test recovery. A successful dial clears the state. The record expires after 30 seconds and scheduled cleanup removes it. An HMAC separates accounts, client addresses, hostnames, ports and validated DNS answer sets. Neither the retry table nor the logs contain those fields. DNS, recognized games, payments and UDP keep their normal routing. Monitor actual timeout errors and the separate `[VPN Retry]` warnings.

At 96 recent empty leases the matching account and network also get a temporary limit on pending TCP opens. Ports 80 and 443 share 32 pending slots, with a separate 16 slots for other ordinary TCP ports. Established connections, games, DNS, payments and UDP do not use these slots. The gateway retries a full pool once after roughly a second. If still full, it applies a short delay before returning 1013 with a retry hint and settling zero bytes. A permit is released at dial completion or expires after 12 seconds. Monitor `[VPN Retry] pending TCP limit` during an incident. The protection clears when the short window passes.

### Customer connections and setup diagnostics

In **Reseller → Customers**, Online means at least one unexpired VPN reservation is open. Multiple sockets from one address count as one IP. An idle app may have no socket, and an interrupted session can stay visible until its last reservation expires (up to 30 seconds). The separate access label shows whether the plan is usable. Visible lists refresh connection counts every 30 seconds and show the last successful update if a refresh fails. The refresh endpoint returns only the signed-in seller’s customer handles and IP counts. An administrator can inspect a selected seller.

Four short, fully settled, zero-byte automatic TCP attempts from the same address within eight seconds on one Worker isolate temporarily favor ordinary Worker setup there. The hint lasts ten seconds, never rejects traffic and requires no new database operations. A successful data transfer on a concurrent automatic TCP session clears it. Shared networks can share this route preference. Other isolates continue using their own observations and the existing routing cache.

Use Workers Logs to compare the following observations.

- `[VPN Session]` records duration in milliseconds, confirmed upload and download totals across grants, transport, final stage, fallback and end reason. Use `sample=true` for the random 1% sample. Additional rate-limited events highlight empty sessions, handbacks and incomplete settlements. A missing final receipt is marked `finished=false`. The current VPS agent reports a final receipt without a client close reason, so `vps_receipt` only confirms settlement.
- `[Fleet] HTTPS probe` measures the signed monitoring request, including its HTTP round trip. It runs independently of the customer path.
- `[VPN Handoff] ready` samples signed VPS WebSocket setup and the separate D1 ticket write. It includes slow setups more often. `[VPN Handoff] fallback` records unsuccessful upgrades before any application bytes are sent. These timings exclude the subsequent destination dial. Automatic routing uses local smoothed upgrade times once all eligible nodes have at least three samples from this edge location, with the latest less than two minutes old. Otherwise the usual routing estimates apply. A new enrollment starts with fresh measurements.

Two abnormal VPS closes (1006) within 15 seconds, each within one second of opening and before any UDP reply on port 443, favor the other eligible VPS for the next ordinary UDP 443 connections for up to 15 seconds. This decision applies per account, Worker isolate, location and policy revision. It preserves the Container order and excludes game and payment profiles. Traffic is never replayed. Look for `[VPN Relay] UDP 443 alternate`.

The direct control socket waits up to six seconds after a lease expires for the agent’s final receipt. During that grace period the data grant remains expired. Late renewals and handbacks are rejected. A missing receipt leaves the reservation charged and produces `missing_receipt` or `receipt_timeout`.

### Adaptive Worker reads

Open **Infrastructure → Routing settings → TCP performance & hybrid profiles**. Adaptive Worker TCP defaults to 5% of accounts. Existing percentages are preserved. Set it to 0 to return to standard reads on new connections. The sample is stable per account and independent of both relay routing and direct VPS profiles. If a configured fleet cannot load its policy, its TCP reader falls back to standard reads.

Without a fleet, the same 5% default applies. To change it, add `TCP_READER_PERCENT: bindings.text("25")` to the Worker env in your managed configuration and redeploy. Use an integer from 0 through 100. An invalid value disables the adaptive reader. `ADAPTIVE_TCP_ENABLED` controls handshake timing separately.

Each selected download starts with an 8 KiB buffer. Four consecutive large reads double the capacity up to 64 KiB. Eight small reads halve it. The reader immediately returns whatever is available, including a single byte. An isolate reserves at most 16 MiB for these buffers. Each connection reuses its own views after the previous write completes. Unsupported streams and overflow use the ordinary reader.

For ordinary TCP the gateway also combines small messages already queued behind a write, up to 16 KiB. This happens with either reader and adds no flush timer. UDP, XUDP, DNS on port 53, and matched game and payment profiles skip this additional packing. To revert changes shared by both readers, roll back to the previous Worker version.

With the migration, an unbatched final release settles usage and clears the last IP with one submitted SQL statement. The database still runs the accounting triggers. Account batching and lease deadlines are unchanged. Repeated gateway errors with the same signature are sampled per isolate over ten seconds. The next matching log includes a suppressed count. Use platform outcomes and connection tests to judge reliability.

Run `node scripts/check-tcp-reader.mjs` on Node 24 after installing dependencies. It measures bulk WebSocket messages received in workerd. A TCP peer waits for a one-byte echo, sends 8 MiB followed by a three-byte tail, and closes. Both readers must deliver every byte in order and settle both directions exactly once.

For a live comparison, check the `reader` field in sampled `[VPN Timing]` logs for Worker TCP. It identifies `standard`, `adaptive`, or `fallback` when the selected stream or memory budget required the default reader. Compare similar traffic by location and Worker version. Check CPU per GiB, CPU P99, connection failures, setup latency, quota totals and calls before widening the rollout. WebSocket message counts measure forwarding work. CPU savings require a production measurement.

### Offer an optional second profile

1. Keep **Legacy hybrid profiles** at 0 with **Selected accounts only** unchecked while upgrading. Choose a dedicated, operator-controlled DNS-only VPS. Use **Drain**, wait for zero sessions, then follow the pinned **Update** procedure above. The new one-shot transport service installs the locked WebSocket dependency from npm on the VPS. Confirm the signed probe and heartbeat, then activate the server. Older agents continue providing ordinary relay service.
2. Enable fleet routing and select a test account or set **Legacy hybrid profiles** to 5%. Wait for the next heartbeat and dashboard refresh. A healthy updated server is required. Automatic selection considers regional proximity, measured latency, available capacity, transfer headroom, weights and recent failures. Selection happens when a profile is requested. No paid servers are ordered.
3. An eligible user can open **Optional hybrid VPS profile** in the customer portal or on their reseller card and import the QR or link as a second profile. Keep the existing profile for recovery. Updated nodes issue a hybrid profile using the configured Worker host. Older direct profiles still point to one VPS. Keep the regular profile for recovery.
4. Test a download to a domain, small requests, calls, games, payment routing, quota exhaustion and switching networks. Compare settled VPS bytes and Worker CPU. The direct socket still requires Worker authorization for every connection, which can add setup latency and D1 reads. The potential savings are greatest on sustained downloads. Pause hybrid if small requests or calls regress.

The agent accepts standard binary VLESS WebSocket frames on `/direct` and signed Worker upgrades on `/hybrid`. Caddy overwrites the peer IP from the TCP connection. Keep the host DNS-only and do not expose port 9080. The agent needs authenticated WebSocket access to the portal node control endpoint. Browser challenges on that endpoint prevent admission. The Worker checks a signed upgrade and a fresh challenge before accepting a node-specific alias. The normal UUID stays with the Worker. Each node is trusted to report the client IP and metered byte counts honestly. Only use nodes you operate.

The Worker checks the shared account, expiry, live IP limits, byte budget, destination policy and DNS before granting a pinned TCP destination. Ordinary hostname TCP payloads can stay on the VPS. Literal addresses, UDP, XUDP, DNS, recognized games and recognized payment hosts retain the managed routing path. Encrypted traffic with no hostname cannot always be classified. The agent stops on control loss or lease exhaustion. An unreported final lease keeps the reserved bytes charged and its slot ages out at the lease deadline. A broken connection is never replayed.

### Assign legacy hybrid access

Open **Admin → Infrastructure → Routing settings → TCP performance & hybrid profiles**. Check the number of healthy hybrid servers. The dashboard shows the configured percentage even when no server is ready. A new profile requires an updated server and a fresh heartbeat after the routing change.

| Goal | Settings |
| --- | --- |
| Offer hybrid to a share of accounts | Clear **Selected accounts only**, then enter any whole percentage from 1 to 100 in **Legacy hybrid profiles**. For example, 65 selects about 65% of accounts. The same accounts stay included as you increase the percentage. |
| Pilot with named accounts | Check **Selected accounts only**, enter a regular VPN UUID, choose **Include in hybrid** and click **Save routing**. Repeat for each customer. Only explicitly included accounts qualify. This clears the percentage to 0. |
| Make an exception | In percentage mode above 0%, **Include in hybrid** adds a customer outside the sample. **Regular only** excludes that customer even at 100%. |
| Undo one assignment | Paste the UUID and choose **Follow rollout**, or choose the matching fingerprint in **Saved exceptions**. Save routing. |
| Pause all new hybrid connections | Clear **Selected accounts only**, enter 0% and save. Saved exceptions remain available when you resume. Original routing also pauses hybrid. |

The dashboard shows a short fingerprint for each exception. The routing policy stores up to 100 hashed identifiers, with no customer UUIDs in the saved rules. Standard accounts need no exception. Edits apply to new connections after the routing cache refreshes. Exclusions apply to previously issued aliases on reconnect, including Worker fallback. All normal account checks still apply.

**VPS TCP offload this hour** shows TCP bytes settled directly on nodes divided by all settled TCP bytes since the top of the hour. It includes legacy direct TCP in the numerator and relay fallback only in the denominator. Unsettled leases may appear later. It does not measure CPU savings.

The legacy percentage controls profile eligibility. Traffic share depends on which customers import the second profile, how much data they send and which connections can be offloaded. Adaptive TCP, relay rollout, and Cloudflare Worker deployment percentages are independent. To verify both modes locally, run `node scripts/check-hybrid.mjs` and `node scripts/check-hybrid.mjs --manual`.

Pausing hybrid disables new direct sessions after policy propagation. Existing streams can finish. Drain before maintenance. Rotating a node changes its generation and requires a fresh direct profile. Leave additive tables in place for rollback.

## Legacy hybrid WebSocket forwarding

The regular `/ws` address stays available. The extra profile uses a node-specific alias and
`/hybrid/<node-id>` on the Worker domain. The path contains no customer credentials.
Only the pinned agent release supports this route. The Worker signs the connection
and verifies the node's response before returning the unaccepted WebSocket. The
runtime can then forward frames without a JavaScript handler on the public connection.
The node still checks with the Worker on a separate, authenticated control socket.
The Worker admits the account, checks DNS and destination policy, grants a bounded
lease, and settles usage. Eligible TCP payload goes through the node. The control
socket carries the original gateway traffic for calls, DNS, games, payments and IP
destinations. Direct offload requires a hostname in the client's request.

If a node is draining, unavailable or rejects the initial upgrade, the Worker
can serve the same alias itself. A refused dial before the first byte can also
return to the Worker on the same lease. There is no mid-stream replay. Revocation,
rotation, disabled rollout and a denied account still block access. Active streams
can disconnect during a failure. The regular profile is the recovery option.

On existing fleets, apply `upgrade-node-capacity.sql` before deploying this Worker.
Updated agents report signed installed capacity. Routing uses the smaller of that
limit and the configured capacity. Legacy reports leave the installed value unknown.
Dashboard edits up to the installed maximum apply to new sessions on the next
heartbeat. Raising that maximum requires a host capacity sync. A normal version
update preserves the installed limit.

### Sync an existing host

Use the latest reviewed `node/install.sh` on the host, even if its installed
agent is older. Download it from the specific Git commit you reviewed. The
copy bundled with release `57a96ffd` predates the two commands below.

1. While the node is still active, run `sudo bash node/install.sh --check-limit`.
   An unapproved response is normal for an active node. An HTTP error is not.
   For a 403, check the Ray ID and time in Cloudflare Security Events. If the
   Worker rejected the proof, check host time and node enrollment. Keep keys private.
2. In Infrastructure, save the intended capacity and select **Update** for
   that server. Wait for zero sessions, a current heartbeat and more than 75
   seconds since the last edit. Leave the server draining.
3. For example, run `sudo bash node/install.sh --sync-limit 2000` for a dashboard
   value of 2,000. The argument must match the signed approval. This keeps the
   current version and reuses its local Rust image when available. If the Worker
   requests a different version, follow the pinned version upgrade procedure.
4. Confirm the new installed limit on the next heartbeat. Use **Probe**, then
   **Activate**. Check the live session count before changing any other node.

Sync checks the signed approval again before switching services. The previous
release stays available for rollback. The original `--update RELEASE --sync-limit`
syntax is also supported. Run `python3 scripts/check-capacity.py` for isolated
installer tests without a live VPS or Cloudflare account.
Probe and reactivate only after the heartbeat shows the intended release and limit.

Run `node scripts/check-hybrid.mjs` on Node 24 for a local transfer, a failed
upgrade and a refused node dial. It uses a loopback peer and local D1, checks
every payload byte and verifies the meter, lease settlement and path totals. The
reported control bytes exclude network framing and the public WebSocket. Measure
production CPU and setup latency separately before increasing the opt-in percentage.
