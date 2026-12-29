# Pn-worker — PN-CAM hybrid VPN and member portal

The VPN gateway defaults to disabled. Set `GATEWAY_MODE` to `managed` after applying the D1 schema.

## VPS relays

[Set up the optional VPS pool](docs/fleet.md) for UDP, XUDP and TCP fallback. **Admin → Servers** manages enrollment, routing, cost estimates, health, draining and updates. Routing stays on the existing path until you enable a policy. [The rollout guide](docs/fleet.md#first-deployment) includes instructions for a customized Windows checkout.

## Public homepage

Opening `/` in a browser takes visitors to `/#plan` to compare the trial and paid plans in English or Khmer before signing in. The browser replaces the current history entry without another HTTP request. Existing links to `/#plans` and `/#plann` also land on `/#plan`. Use `/#home` for the VPN overview, `/#setup` for instructions and `/#faq` for questions. The page uses the Worker’s own plan definitions and bundled artwork. The language preference is shared with the customer portal on the same origin. A paid plan selection is remembered in the current tab for up to ten minutes during Telegram login. Customers start a free trial or confirm a payment in `/portal`.

A single azure background covers the public page. The home section has a static shield. The live network illustration is anchored beside the plan heading, so scrolling does not move it between sections or resize its canvas. The sign-in screen and account overview use the same shield and circuit paths. The animation is decorative. It uses no live connection data. The browser stops the animation when the scene is offscreen or the tab is hidden, honors reduced motion and saves the pause preference in local storage. The shared colors are azure `#F0FFFF` and orange `#FF9000`.

The public page and customer portal bundle their SVG artwork and variable fonts locally. Manrope and Noto Sans Khmer are distributed under the SIL Open Font License. Their licenses are in `src/portal/fonts/`.

Use `/health` for JSON health checks and `/ready` to check gateway readiness. A GET request to `/` with `Accept: application/json` also returns the health response.

### Connect a VPN app

In **My VPN → Connect your device**, choose an installed app. The portal suggests v2rayNG on Android, Happ on iPhone and iPad, and v2rayN on desktop. A manual selection wins and saves only the app ID on this browser. The English and Khmer setup steps, download links and import actions follow that selection.

| App | Setup |
| --- | --- |
| Happ | Open in Happ, or use the iPhone video below. |
| V2Box | Open in V2Box or choose Configs → + → Import config from Clipboard. |
| V2Box Pro | Copy the link into Configs on iOS or use a QR code. |
| Shadowrocket | Copy the link and allow paste when prompted, or scan the QR from another screen. |
| v2rayNG | Open in v2rayNG or use the Android clipboard import. |
| v2rayN | Copy and paste into the desktop window with Ctrl + V or ⌘ + V. Set PN-CAM as active and enable system proxy or TUN as needed. |
| NetMod | Import the VLESS link in the V2Ray section, or use the Android QR scanner. |

Only a tap on an app handoff button constructs an app URL. [V2Box](https://v2box.app/developers/url-schemes) uses an encoded single configuration. [v2rayNG](https://github.com/2dust/v2rayNG/blob/master/V2rayNG/app/src/main/java/com/v2ray/ang/vm/UrlSchemeViewModel.kt) accepts a Base64url profile through its configuration importer. Both use `install-config`. Copy and QR always use the original VLESS link. Keep these credentials private. Download links contain no customer data.

Run `node scripts/check-admin.mjs` with Playwright Chromium installed to exercise the picker and inspect simulated handoffs. On real devices, confirm the installed client imports the profile, selects PN-CAM and connects. Older apps and embedded browsers may require copy or QR.

### Happ setup for iPhone

After signing in at `/portal`, choose **Watch the Happ setup guide** for a 44-second walkthrough in English and Khmer. The App Store link opens Happ – Proxy Utility. The guide uses example screens with private identifiers removed. The MP4 lives at `public/tutorial/pn-cam-happ-v1.mp4`. Vite includes it as a same-origin static asset and the browser requests it only when the customer opens the player. No external video service, D1 change or new binding is required.

Select **Happ** to see **Open in Happ** with an active configuration. The browser sends the full VLESS link directly to the installed app using the `happ://add/` scheme on a tap. Avoid logging or sharing this URL. Browser and app support varies. If the profile does not appear, use **Copy link** and then **+ → Import from clipboard** in Happ. To import from a second screen, choose **QR code** on the dashboard and **+ → QR-Code** in Happ.

Select the PN-CAM server, tap the power button and allow the iOS VPN configuration if prompted. Notifications are optional. Confirm that the connection timer starts. Test the app handoff and paste permissions on an iPhone after deployment. Run `node scripts/check-admin.mjs` for local browser checks with a synthetic account.

### Mobile layout checks

Run the optional browser checks after `npm ci`. The script renders the local pages with their response headers, simulates a signed-out session and intercepts requests. It needs no Docker, Cloudflare credentials or live Telegram account.

```sh
npx playwright install chromium webkit firefox
npm run test:mobile
npm run test:mobile -- webkit
npm run test:mobile -- firefox
```

The checks exercise English and Khmer layouts, portrait and landscape rotation, section links, menu taps and the animation controls. Set `BROWSER_PATH` to use a local executable for the selected browser.

## Current features
- VLESS parser, signed admission lease contract, protocol-aware dispatch (TCP Worker / UDP Container) and bounded relay core.
- New PN-CAM web control panel at /admin with one secret-configured administrator; member page at /portal, Telegram OAuth/OIDC authorization code + PKCE, signed ID token verification and HttpOnly sessions.
- Manual accounts and Telegram subscriptions share the Worker’s D1 ledger. Manual accounts support a UUID, active public IP limit, first-use validity, quota, suspension and deletion. Telegram subscriptions retain their own plan and payment rules. Previously linked external accounts are not imported automatically.
- KHPAY hosted ABA QR checkout with fixed USD prices, signed webhooks, independent payment checks and automatic D1 activation. The administrator can check KHPAY connectivity before enabling payments.

## Business dashboard and Telegram alerts

Open **Admin → Business** for verified sales, monthly expenses, estimated profit and reseller traffic. Members and resellers can opt in to Telegram receipts and expiry reminders in their customer portal. See [D1 upgrade and Telegram setup](docs/business.md) before deploying.

## Reseller renewals, discounts and referrals

For an existing portal, back up D1 and finish the [Business upgrade](docs/business.md) first. Run only the missing migrations in the order below. If first-of-the-month billing is already installed, apply only `upgrade-reseller-prices.sql` and deploy. Install the price migration after the calendar migration. New installations use `schema.sql`.

```bash
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-reseller-tools.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-offers.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-reseller-monthly.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-reseller-calendar.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-reseller-prices.sql
npx cf deploy --secrets-file .dev.vars.deploy
```

- **Reseller prices** are set in [Admin → Resellers](/docs/resellers.md#reseller-prices). Use **Edit default** for the default rate, **Price** beside a reseller for an individual rate and **Use default** to remove the override. The default starts at $0.15 per paid IP per month.
- **[Monthly reseller billing](docs/resellers.md)** combines renewals on the 1st in Cambodia. Unpaid IPs lock at midnight at the start of the 3rd. Buy new IPs directly or use a wallet deposit. Resellers can renew any quantity manually or enable full-payment-only auto-renewal. Existing credit and paid time carry over. Check next month's wallet coverage on the dashboard and top up the exact shortfall. Connect Telegram in My account for a three-day reminder and extra warnings seven days and one day before renewal if your balance is low.
- **Reseller dashboard** puts available slots, wallet balance, traffic and the next bill above five task buttons. Use **Renew** to pay a bill, **Buy IPs** to add slots, **Wallet** to deposit money or review payments and **Usage** to review daily traffic. In **Customers** you can filter and sort customers, renew up to 50 selected accounts together and review the latest 50 changes since migration. Active subscriptions extend from expiry. Expired accounts restart from today and need available IP slots. If a record changed, capacity is insufficient or a previous session is still draining on an expired account, refresh and try again. The batch preserves data usage.
- **Admin → Business → Discount codes** lets you publish a fixed USD discount on one plan or all paid plans, with a usage cap and final valid date in Cambodia. Each member can use a code once. A pending QR reserves a use until payment or closure. Pausing a code stops new checkouts. The discounted total must be positive. Check the minimum accepted by your merchant account. Verified sales, payment history and receipts use the discounted amount.
- **Admin → Business → Refer a friend** starts off. Set both rewards independently (1–90 days, initially 3 each) and enable new referrals. Active paying members can share a link from the customer portal. A friend opens it, signs in through Telegram in the same tab, and accepts before their first verified live VPN plan payment. The link is remembered in that tab for one hour. The first verified payment, including a discounted one, credits both members once. Trials and reseller slot purchases do not qualify. Earned days for expired inviters wait for their next paid plan. Pausing or changing the program preserves accepted invitations and their terms.

Keep the Worker version that understands discounted orders running until outstanding QRs are settled. An older checkout verifier expects the full list price.

## Gateway diagnostics

For the managed gateway use VLESS v0 over TLS WebSocket at `/ws`, with ordinary TCP, native VLESS UDP or single-session XUDP. Keep general Mux disabled. [Xray](https://github.com/XTLS/Xray-core/blob/main/proxy/vless/outbound/outbound.go) can use XUDP automatically on call ports even when a DNS request on port 53 uses native UDP. Standard domain, IPv4 and IPv6 destinations are supported. Public IPv6 still requires upstream IPv6 connectivity. The Worker checks both transports before reserving a slot, resolves names to validated addresses and uses AAAA only if A is empty. Private, local, reserved, ambiguous and port 25 destinations remain blocked.

- `[VPN Policy]` identifies a refused destination, invalid account, expired subscription or exhausted limit. A session can use many WebSockets. Managed VPN admission no longer caps streams per account. The dashboard counts distinct active public IPs, one for a trial and three by default for a paid plan. When all public IP slots are occupied the gateway retries twice, after 160–239 ms and another 400–479 ms. The same D1 checks run each time. Manual accounts and reseller customers use their configured IP limits. After a lost network connection, the last unreleased reservation expires within 30 seconds of issue or renewal.
- `[VPN Client]` identifies a partial, malformed or unsupported request. Empty disconnects are ignored. A mux warning means the client sent an unsupported frame. Only single-session XUDP (session zero, UDP New then Keep) is accepted inside command 3. The Worker validates changed destinations and pins up to 16 public host and port pairs per session. TCP Mux and additional session IDs are rejected.
- `[VPN Disconnect] client 1006` means the client socket ended without a proper closing handshake. Check `stage` and `clientData` to distinguish empty handshakes from interrupted sessions. A 1006 alone cannot identify which network component caused the disconnect.
- `[VPN Gateway]` reports relay, resolver, backpressure, database and other operational failures. Socket diagnostics include the Worker location, transport, backend, side, close code and elapsed time. For an upstream socket, `relayPayload` indicates whether more than the two-byte service acknowledgement arrived. Never send private links or full request headers when reporting a problem.
- Two early upstream TCP closes with code 1006 within 15 seconds temporarily move that relay behind eligible alternatives for new TCP sessions from the same account and location. This requires fleet routing and the account to be in rollout. The preference lasts 15 seconds in the same Worker isolate. It leaves payment routing, explicitly pinned games and established sessions alone. The Worker never replays sent bytes.
- `[VPN DNS]` distinguishes a nonexistent name (`dns_nxdomain`) from a name with neither A nor AAAA records (`dns_no_address`). Only negative replies with a valid SOA are reused, for up to five seconds, bounded by DNS and HTTP freshness. No caching of resolver errors, private results or truncated responses.

Each Worker isolate logs the first event in a 10-second window for each repeated socket, relay availability, DNS, policy, protocol or slow setup diagnostic. The next logged event with the same labels includes the previous window’s `suppressed` count. The cache holds up to 512 signatures and disappears when the isolate exits. Use request metrics for totals. Payment failures and database errors remain unsampled by this filter.

For a Cloudflare location warning, compare the same version and time range in **Metrics → Errors by outcome** and **Workers Logs**. Filter by colo and path. Separate HTTP 5xx responses (including the `upgrade unavailable` diagnostic) from exceptions, `loadShed` and `exceededCpu`. CPU P99 measures CPU work per invocation. Use the setup timing logs to investigate slow connects separately. Top console message counts are not an invocation failure rate.

Run `node scripts/bench-relay.mjs` from the project root with Node 24 to compare relay CPU on the same machine across versions. It checks byte totals and settlement on synthetic streams and measures XUDP Keep parsing separately. It excludes actual sockets, D1 and Worker runtime overhead. In production, compare CPU per request, CPU P99 and relayed bytes for equivalent traffic. Routine direct TCP fallback messages are sampled at 1%. Accounting still covers all metered traffic.

Run `node scripts/check-tcp-reader.mjs` to count WebSocket messages for a local TCP download with both readers and verify delivery through the relay. See [adaptive TCP settings and rollback](docs/fleet.md#keep-the-current-vpn-profile) for fleet and standalone Workers. Increasing the WebSocket upgrade timeout changes how long a connection attempt can take. It leaves forwarding work per message unchanged.

After deploying with the production D1 binding, `GATEWAY_MODE=managed` and your existing secrets, check `/ready` and run these in Git Bash from the device allowed by the account. Use a dedicated active test UUID. The test consumes metered traffic.

```bash
read -rsp "Active test UUID: " TEST_UUID
echo
TEST_UUID="$TEST_UUID" node scripts/check-gateway.mjs
unset TEST_UUID
```

Expect both TCP HTTP and UDP DNS replies. To test trial handoff, connect the first device and confirm a second network is denied. Disconnect the first device and retry on the second. In another terminal use `npx wrangler tail pn-worker --format pretty`. Share only the category and reason, never full request URLs or account credentials.

### When only some apps are slow

Check `/health` for the deployed version and `/ready` for database access. A healthy Worker can still fail to open new VPN sessions. If readiness returns HTTP 503, check the reason and run this read-only command against the same production database. It returns only a constant, with no rows if there are no accounts.

```bash
npx wrangler d1 execute pn-worker-portal --remote --command="SELECT 1 AS ok FROM vpn_access a LEFT JOIN vpn_meter q ON q.uuid=a.uuid AND q.epoch=a.quota_epoch LEFT JOIN vpn_leases l ON l.uuid=a.uuid AND l.spent IS NULL AND l.deadline>unixepoch() LIMIT 1;"
```

- `database_schema` means the query detected a missing or incompatible table, column or view. Compare the installed schema with the upgrade files before applying any changes.
- For `database_busy`, look for slow queries and peaks in D1 load. For `database_limit`, check usage and storage. Check the binding for `database_binding`, and check for transient service errors for `database_unavailable`. Other errors return `database_error`. See [D1 error guidance](https://developers.cloudflare.com/d1/observability/debug-d1/). Never bypass admission or replay a failed reservation.
- `scripts/check-gateway.mjs` reports sequential intervals for opening the WebSocket, receiving the VLESS header, and receiving a valid HTTP or DNS response. The last interval can be zero when the header and reply arrive together. Compare the first run with another on the same network.
- Run `npx wrangler tail pn-worker --format pretty` while opening the affected app. Successful gateway setups taking at least one second log `[VPN Timing] slow_setup` with admission (including slot retries), DNS and connection times. For container routes the connection time measures the private handoff. The remote server may respond later. `[PnRelay] starting` records a start attempt and `runtime_config_changed` precedes a planned restart.

Each Worker isolate may reuse up to 512 validated public IPv4 DNS answers for at most 30 seconds, respecting shorter TTLs. When two validated IPs exist, the second TCP attempt starts after 250 ms or immediately after an earlier failure. If both fail and a Worker egress restriction was reported, a third validated address gets up to 750 ms before TCP fallback. Only the winning socket receives data. The gateway never caches account or quota decisions.

### Container traffic and alerts

For an existing portal, apply the additive migration once before deploying. It can be applied again safely. New installations include this migration in `schema.sql`. Keep the deployment's existing D1 ID, secrets and `GATEWAY_MODE=managed`.

```bash
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-egress.sql
npx cf deploy --secrets-file .dev.vars.deploy
```

Open **Admin → Settings → Network usage** and expand **Traffic by route**. Refresh after traffic settles. The new counters start at deployment and have no historical backfill. The estimate sums upload and download bytes on container routes. Worker TCP and Worker DNS are separate. The same D1 settlement that refunds quota increments the hourly counter once, including on lease renewal. Only totals per route are kept for about 70 days. Missing monitoring tables on a staged rollout leave admission and normal settlement available.

Cloudflare measures billable egress separately. Compare the estimates with the Containers billing panel. They exclude connection and transport overhead and lost settlements, may include attempted writes, and classify XUDP by the first destination port. A lease switching from DoH to UDP counts toward the relay. The 443 category includes non-web applications. A budget alert never blocks a customer.

Defaults below apply when these optional Worker text variables are absent. To override, add the relevant entries under `worker.env` in `cloudflare.config.ts`, for example `EGRESS_BILLING_DAY: bindings.text("15"),`. Set the day to match the account's actual billing cycle.

| Setting | Default | Meaning |
| --- | --- | --- |
| `EGRESS_MONITOR_ENABLED` | `true` | Set to `false` to disable reporting and hourly counter updates. Customer quotas still apply. |
| `EGRESS_MONTHLY_BUDGET_GB` | `500` | Estimated monthly container budget, decimal GB. |
| `EGRESS_BILLING_DAY` | `1` | Start day in UTC, 1–31, clamped to month end. |
| `EGRESS_WARNING_PERCENT` | `80` | Monthly warning percentage, with an additional alert at 100%. |
| `EGRESS_HOURLY_ALERT_GB` | `2` | Flag unusually high total container usage in a UTC clock hour. |
| `WORKER_DNS_ENABLED` | `true` | Set to `false` to restore UDP relay for all client DNS. |
| `QUIC_POLICY` | `allow` | Optional `prefer-tcp` for tested hostnames only. |
| `QUIC_TCP_HOSTS` | empty | Comma-separated exact hostnames with known TCP support. No wildcards. |

The existing five-minute job writes a deduplicated `[VPN Egress]` warning for each threshold. The admin page checks monthly usage and the current and previous hour when loaded or refreshed. Alerts appear in the dashboard and Worker logs only.

Native UDP port 53 queries to the standard Cloudflare and Google public resolver IPs use their corresponding HTTPS endpoints. A failed or unsupported query switches that session back to the original resolver over UDP. Custom resolvers, other ports and XUDP keep their existing relay. The DNS probe in `scripts/check-gateway.mjs` can therefore pass without starting the container. Use both call probes below to verify the actual relay.

For a controlled TCP preference test, set `QUIC_POLICY` to `prefer-tcp` and add a tested web hostname to `QUIC_TCP_HOSTS`. For that exact name only, a complete QUIC v1/v2 Initial in the initial native UDP/443 payload is refused so a compatible HTTP client can retry using TCP. This cannot convert an existing UDP stream or guarantee an app retries. IP literals, incomplete initial packets and XUDP continue over UDP. Keep call services off this list. Compare total relay usage and app startup times before expanding. Revert to `allow` if an app stalls.

Legacy `connection_limit` database fields are retained for compatibility and ignored by managed admission. Public IP limits count distinct live IPs. Multiple devices behind one NAT can share a slot. Expiry, data quotas, administrative blocks, relay-wide capacity and queue protections remain active.

### Checking calls

After deployment, verify that `/health` reports version 0.4.2 and `/ready` reports managed mode. Readiness checks D1. The private relay starts on demand. The internal GET to `https://relay.invalid/udp` is a Durable Object handoff for UDP and TCP fallback. It does not require a DNS entry. Use the outcome and nearby log messages to diagnose it.

On one network with the VPN app disconnected, run the following from Git Bash using a dedicated active test profile. Do not post a UUID or VLESS link in logs. The probe uses metered traffic and one live IP slot.

```bash
read -rsp "Test UUID: " TEST_UUID
echo
TEST_UUID="$TEST_UUID" node scripts/check-call.mjs
TEST_UUID="$TEST_UUID" node scripts/check-call.mjs --xudp
unset TEST_UUID
```

The first check uses native UDP. The second uses the Xray single-session XUDP format. Each sends 36 STUN Binding requests to [Cloudflare's public STUN server](https://developers.cloudflare.com/realtime/turn/) on UDP port 3478 through one VLESS session. It reports matching replies, median and p95 round-trip times. The session crosses a 30-second lease boundary. Compare repeated runs on Wi-Fi and mobile data separately, letting the old connection close first. Even 36/36 can hide poor media latency. Run a real Telegram or Messenger call for at least a minute with UDP enabled and general Mux off. Check logs during the same time window. If native UDP passes and XUDP fails, check the deployed Worker version and any client protocol or relay errors for that attempt.

- `listener_timeout` means cold readiness failed. Check the container startup logs and effective runtime settings. `warm_upgrade_failed` means a previously ready listener failed its bounded upgrade retries. Inspect relay load and private TCP peer limits.
- `receive_limit` indicates the 1 MiB byte queue filled. Small WebSocket messages are packed together under load, preserving length-prefixed UDP. `write_backpressure` means the send buffer stayed congested for two seconds. The two directions can write independently.
- `ip_mismatch` means the account is already using its allowed public IPs. Opening more streams on an admitted public IP does not consume additional IP slots. Disconnect old sessions and check active IPs in the admin dashboard. Private or reserved destinations remain blocked.
- The relay uses one UDP destination per native VLESS stream. This setup cannot guarantee peer-to-peer connectivity or eliminate delays caused by loss on the underlying WebSocket connection.

For offline checks, run `node --test scripts/check-call-local.mjs` and `npm test -- test/call-transport.spec.ts test/udp-call.spec.ts test/xudp.spec.ts`. The latter uses local D1 and an in-memory echo peer.

## Relay environment settings

Set these as plain-text Worker variables in the Cloudflare dashboard under **Workers & Pages → pn-worker → Settings → Variables and Secrets**. The repository defaults are declared in `cloudflare.config.ts`.

| Variable | Default | Allowed value |
| --- | ---: | --- |
| `RELAY_VCPU` | `0.25` | `0.0625` to `8` |
| `RELAY_MEMORY_MIB` | `512` | `256` to `24576` MiB, whole numbers |
| `RELAY_DISK_MB` | `2000` | `2000` to `40960` MB, whole numbers |
| `RELAY_IDLE_TIMEOUT_SECONDS` | `900` | `60` to `21600` seconds, whole numbers |
| `RELAY_MAX_CONNECTIONS` | `512` | `1` to `10000`, whole numbers |
| `RELAY_MAX_TLS_HANDSHAKES` | `32` | `1` to the connection limit |
| `RELAY_MAX_CONNECTIONS_PER_IP` | `auto` | Legacy compatibility only. The managed relay always uses its global capacity for its private peer. |
| `RELAY_SHUTDOWN_TIMEOUT_SECONDS` | `25` | `1` to `300` seconds, whole numbers |

The Rust listener counts incoming TCP peers. Many users can share a private peer, so the old value of 48 could restrict the whole relay. Numeric private-peer caps are ignored. Leave this at `auto`. The Worker still enforces D1 limits on customer public IPs.

A setting outside its allowed range falls back to the default. Resource maxima are also subject to your Cloudflare account limits. After you change variables and deploy the Worker, the relay adopts the new values on its next relay request. A change in effective runtime configuration, including switching from 48 to `auto`, restarts the relay and interrupts existing container sessions. Deploy during a quiet period.

## Plans
Eligible customers tap **Start free trial** in their Telegram-linked account and get the VPN link immediately. By default it lasts 3 days, includes 30 GB of combined traffic and allows one active public IP. The default wait before another trial is 7 days after expiry. Payment activates the purchased plan immediately after verification. Each paid plan includes unlimited data and three active public IPs by default. Prices are $0.89 for 14 days, $1.49 for one calendar month and $3.99 for 90 days.

For an existing portal, back up D1 and apply the [customer renewal migration](upgrade-customer-month.sql) before deploying. Fresh installations use `schema.sql`.

```bash
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-customer-month.sql
npx cf deploy --secrets-file .dev.vars.deploy
```

**My VPN → Extend plan** shows the new expiry before payment. A paid extension starts from the current paid expiry, or payment verification if the plan has expired. The countdown updates in the portal. Pair Telegram alerts for paid reminders three days and one day before expiry. See [customer subscriptions](docs/subscriptions.md) for examples.

VLESS client address 104.18.36.89, port 443, TLS SNI and WS Host worker.kh-host.site, path /ws. This address is a client-facing Cloudflare IP, not an outbound TCP target. Reachability must be tested on the deployed hostname.

## Enable KHPAY for ABA QR

Keep `KHPAY_MODE` set to `disabled` during setup. Settle outstanding direct PayWay purchases before switching. The portal retains historical records, but only new KHPAY orders can be checked through KHPAY.

1. In [KHPAY](https://khpay.site/api-documentation), set up your ABA PayWay link. Revoke any exposed API key and generate a fresh one.
2. Register `https://worker.kh-host.site/api/portal/khpay/webhook` for `payment.paid` and `payment.expired`. Save the signing secret from registration. Use the actual HTTPS portal origin if different.
3. Keep the existing portal database binding, Telegram and admin secrets. In `cloudflare.config.ts` keep `PORTAL_ORIGIN` on your public domain and `GATEWAY_MODE` set to `managed` for an operational VPN. Set the two Worker secrets `KHPAY_API_KEY` (raw key without the Bearer prefix) and `KHPAY_WEBHOOK_SECRET` (signing secret). For CLI deployment, add them to the gitignored `.dev.vars.deploy` alongside all other required secrets. See [.dev.vars.example](.dev.vars.example) for names. Never commit that deployment file.
4. Start Docker Desktop and run the following from the repository root for an existing installation. For a new portal use `schema.sql` instead of the upgrade file.

```bash
npm ci
npm run typecheck
npm test
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-khpay.sql
npx cf deploy --secrets-file .dev.vars.deploy
```

5. Sign in at `/admin` and open **Settings → KHPAY**. **Test QR API** sends an authenticated `X-Dry-Run: true` request to `POST /qr/generate` and requires explicit dry-run confirmation. It creates no local order and cannot confirm live ABA availability or webhook delivery. **Test connection** separately reads `GET /me` to check account status, link setup, signing secret presence and database migration. Customer and reseller orders call the QR endpoint directly. Check Telegram login, the VPN and `/ready` before enabling sales.
6. To accept real payments, set `KHPAY_MODE: bindings.text("live")` in `cloudflare.config.ts` and repeat the deploy command. Switch it back to `disabled` to pause new purchases. Keep the secrets in place to allow verification of previously issued QRs.

On a fleet deployment, [payment routing and startup](docs/fleet.md#payment-startup-and-recovery) use the private Cloudflare Container by default, even with **VPS only**. Build the new Container image with the Worker. Keep **Admin → Infrastructure → Games & payments → Use only the Container for KHPAY and ABA PayWay** enabled. Run the admin QR dry run before accepting orders. There is no new migration or VPS install.

If the provider returns a Cloudflare challenge, look for `[KHPAY] API failure` in Worker logs. Share the timestamp with timezone, stage, HTTP status, dry-run flag, request ID and optional upstream Ray ID with KHPAY support. A challenge on `me` only affects the account diagnostic. A challenge on `qr/generate` prevents QR creation. If `qr/check` fails, check the existing order before paying again. Keep keys, payment links, QR images and authorization headers private.

Use `npm test -- test/khpay.spec.ts` to exercise checkout locally with simulated KHPAY responses and a local D1 database. The Worker has no sandbox checkout. **The three plan amounts can create real transactions**, even under KHPAY's special-amount test scheme.

Customers open the hosted checkout in Safari or Chrome, then scan the QR in ABA Mobile within the displayed lifetime (normally 180 seconds). The signed webhook and the customer's return both trigger server-side verification. A pending customer can select **Check payment** or cancel the open QR in recent payments. See [settlement and recovery](docs/subscriptions.md).

## Admin upgrade

Use `schema.sql` for a new database. If you already installed the trial editor, deploy this update without a new D1 migration. For installations with the member dashboard but no trial editor, apply `upgrade-trials.sql` before deploying. On an older installation, first apply any missing `upgrade-accounts.sql`, `upgrade-khpay.sql` and `upgrade-members.sql` in that order. Run `upgrade-trials.sql` last because it updates `vpn_access` to enforce custom data limits. Existing UUIDs, expiry dates, traffic totals, paid IP limits and extra IP requests are preserved.

```sh
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-trials.sql
```

Keep the production D1 binding, managed mode and HTTPS `PORTAL_ORIGIN`. Install dependencies with `npm ci`, start Docker and run `npx cf deploy --secrets-file .dev.vars.deploy`. Check `/ready` before using the new controls at `/admin`. Manual accounts work without an external Container admin API. The private relay still handles VPN traffic.

The SNI selector defaults to the portal host. Optionally configure `VPN_CUSTOM_DOMAINS` with comma-separated hostnames already routed to this Worker. This setting does not create DNS records. Saving the address or SNI changes newly generated links for all users. QR codes are generated by the Worker.

### Publish a free trial

1. Open `/admin` and choose **Free trial**. Edit **Duration (days)**, **Data limit (GB)** and **Days to wait after expiry**. Set the wait to 0 for immediate eligibility at expiry. Customers choose when to start their next trial.
2. Optionally add an English or Khmer promotion headline. Preview the terms in either language. Check **Publish on the website and let customers start the trial** and click **Save and publish**. Refresh `/#plan` to verify. Future edits need no deployment.
3. To stop new customer activations, clear the checkbox and click **Save as hidden**. You can still grant the saved offer to an eligible member. Active trials keep their original terms. Customers who had a pending trial request can start the current published offer from their portal.

### Manage customers

- In **Accounts** or **Members**, search by name, Telegram ID, UUID or active IP. Filter by plan or status, sort the results, change page size or jump to a specific page. **Manage** opens the details without losing your place.
- In **Members**, choose an eligible Telegram member and select **Manage → Grant trial**. This is optional. Customers can start a published trial themselves. A manual link, active plan, suspension or cooldown prevents a new trial.
- Paid customers can select **Ask admin for more IPs** in their portal. Under **IP requests**, review the request and enter a higher limit, or decline it. To edit a paid limit directly, select **Accounts → Manage → Public IP limit → Save IP limit**. Use 1–65535. Overrides survive renewals. The trial limit is always one.
- An IP slot represents one active public address. Phones sharing Wi-Fi usually share a slot. A single phone on two different networks may occupy two slots. This feature does not identify physical devices.

While the directory is visible, the dashboard alternates a live IP refresh and a full directory refresh every 15 seconds. The full refresh includes active IPs, account details and requests. Background refreshes skip a tick if one is already in progress. A public IP counts once per account until its last session closes. Disconnect and Reset IPs invalidate renewals. Existing sessions can remain active for their current lease (up to 30 seconds), and clients may reconnect. Disable the account to prevent reconnection. Deleted UUIDs remain reserved to prevent reuse. Manual validity begins at first admission. For manual accounts only, a zero IP limit, validity or quota means unlimited for that field.

You can run the 200-account browser check locally with `node scripts/check-admin.mjs` after installing Chromium for Playwright. It uses synthetic members and intercepts requests locally. Set `BROWSER_PATH` to use an existing Chromium executable.

## Setup
```sh
npm ci
npm run typecheck
npm run test
node --test scripts/subscriptions-sqlite.mjs
npm run build
```

See [portal configuration and rollout](docs/portal.md), [admission integration](docs/admission.md). See [automatic subscriptions](docs/subscriptions.md).
