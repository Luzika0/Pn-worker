# Pn-worker — PN-CAM hybrid VPN and member portal

The VPN gateway defaults to disabled. Set `GATEWAY_MODE` to `managed` after applying the D1 schema.

## Public homepage

Opening `/` in a browser takes visitors to `/#plan` to compare the trial and paid plans in English or Khmer before signing in. The browser replaces the current history entry without another HTTP request. Existing links to `/#plans` and `/#plann` also land on `/#plan`. Use `/#home` for the VPN overview, `/#setup` for instructions and `/#faq` for questions. The page uses the Worker’s own plan definitions and bundled artwork. The language preference is shared with the customer portal on the same origin. A paid plan selection is remembered in the current tab for up to ten minutes during Telegram login. Customers confirm their trial or payment separately in `/portal`.

A single azure background covers the public page. The home section has a static shield. The live network illustration is anchored beside the plan heading, so scrolling does not move it between sections or resize its canvas. The sign-in screen and account overview use the same shield and circuit paths. The animation is decorative. It uses no live connection data. The browser stops the animation when the scene is offscreen or the tab is hidden, honors reduced motion and saves the pause preference in local storage. The shared colors are azure `#F0FFFF` and orange `#FF9000`.

The public page and customer portal bundle their SVG artwork and variable fonts locally. Manrope and Noto Sans Khmer are distributed under the SIL Open Font License. Their licenses are in `src/portal/fonts/`.

Use `/health` for JSON health checks and `/ready` to check gateway readiness. A GET request to `/` with `Accept: application/json` also returns the health response.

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
- Manual accounts and Telegram subscriptions share the Worker’s D1 ledger. Manual accounts support a UUID, connection limit, active public IP limit, first-use validity, quota, suspension and deletion. Telegram subscriptions retain their own plan and payment rules. Previously linked external accounts are not imported automatically.
- PayWay KHQR checkout with separate sandbox/live endpoints, fixed USD prices, verified idempotent settlement, atomic entitlement grants and durable revision-based synchronization. Sandbox payments never activate or renew live VPN access. Live checkout and trial claims stay closed until real hybrid gateway and provisioning readiness.

## Gateway diagnostics

For the managed gateway use VLESS v0 over TLS WebSocket at `/ws`, with ordinary TCP or native VLESS UDP. Turn off Mux, XUDP and packet encoding modes that wrap multiple destinations. Standard domain, IPv4 and IPv6 destinations are supported. Public IPv6 still requires upstream IPv6 connectivity. The Worker checks both transports before reserving a slot, resolves names to validated addresses and uses AAAA only if A is empty. Private, local, reserved, ambiguous and port 25 destinations remain blocked.

- `[VPN Policy]` identifies a refused destination, invalid account, expired subscription or exhausted limit. A session can use many WebSockets. Managed subscriptions have 64 slots, and trials allow one distinct active public IP. A new connection waits 180 ms and retries once on a full slot or IP limit. Manual limits still come from the account. After a lost network connection, the last unreleased reservation expires within 30 seconds of issue or renewal.
- `[VPN Client]` identifies a partial, malformed or unsupported request. Empty disconnects are ignored. A mux warning means the client must send native VLESS instead. Keep ambiguous address types disabled.
- `[VPN Gateway]` reports transport, DNS, backpressure, database and other operational failures. Early Container closure and WebSocket errors are distinct from a normal close. The gateway never prints the incoming header or the original exception text.

After deploying with the production D1 binding, `GATEWAY_MODE=managed` and your existing secrets, check `/ready` and run these in Git Bash from the device allowed by the account. Use a dedicated active test UUID. The test consumes metered traffic.

```bash
read -rsp "Active test UUID: " TEST_UUID
echo
TEST_UUID="$TEST_UUID" node scripts/check-gateway.mjs
unset TEST_UUID
```

Expect both TCP HTTP and UDP DNS replies. To test trial handoff, connect the first device and confirm a second network is denied. Disconnect the first device and retry on the second. In another terminal use `npx wrangler tail pn-worker --format pretty`. Share only the category and reason, never full request URLs or account credentials.

## Relay environment settings

Set these as plain-text Worker variables in the Cloudflare dashboard under **Workers & Pages → pn-worker → Settings → Variables and Secrets**. The repository defaults are declared in `cloudflare.config.ts`.

| Variable | Default | Allowed value |
| --- | ---: | --- |
| `RELAY_VCPU` | `0.25` | `0.0625` to `8` |
| `RELAY_MEMORY_MIB` | `512` | `256` to `24576` MiB, whole numbers |
| `RELAY_DISK_MB` | `2000` | `2000` to `40960` MB, whole numbers |
| `RELAY_IDLE_TIMEOUT_SECONDS` | `900` | `60` to `86400` seconds, whole numbers |
| `RELAY_MAX_CONNECTIONS` | `512` | `1` to `10000`, whole numbers |
| `RELAY_MAX_TLS_HANDSHAKES` | `32` | `1` to the connection limit |
| `RELAY_MAX_CONNECTIONS_PER_IP` | `48` | `1` to the connection limit |
| `RELAY_SHUTDOWN_TIMEOUT_SECONDS` | `25` | `1` to `300` seconds, whole numbers |

A setting outside its allowed range falls back to the default. Resource maxima are also subject to your Cloudflare account limits. After you change variables and deploy the Worker, the relay adopts the new values on its next UDP request. Changing instance resources restarts the relay container and closes UDP sessions currently using it.

## Plans
Free trial: 3 days from claim, 30 GB combined traffic, one active public IP at a time. The IP claim clears after the last VPN connection from that IP disconnects or its short lease expires, so the next device or network can connect. Eligible again seven days after expiry (10 days after claim). Paid plans have unlimited data and no trial IP restriction. 14 days $0.89; 1 month (30 days) $1.49; 3 months (90 days) $3.99.
VLESS client address 104.18.36.89, port 443, TLS SNI and WS Host worker.kh-host.site, path /ws. This address is a client-facing Cloudflare IP, not an outbound TCP target. Reachability must be tested on the deployed hostname.

## Try ABA PayWay in a test environment

1. Obtain a sandbox merchant ID and API key from [PayWay Developer Suite](https://developer.payway.com.kh/overview). Keep the secrets out of Git and never mix sandbox and production keys.
2. In a test deployment set the text binding `PAYWAY_MODE` in `cloudflare.config.ts` to `bindings.text("sandbox")`. Supply `PAYWAY_MERCHANT_ID` and `PAYWAY_API_KEY` as Worker secrets along with the existing secrets. The repository default is `disabled`. Enabling sandbox changes the checkout for everyone on that deployment.
3. Sign in through Telegram, choose a plan and select **Test checkout**. Confirm the test transaction in the PayWay sandbox. Use **Check payment** in the portal if it remains pending. A verified sandbox order shows **Test payment** and does not grant or extend VPN access.

## Admin upgrade

Use `schema.sql` on a fresh portal database. Existing installations must apply the additive upgrade **before deploying the new Worker**, because all VPN admissions use the new view. From a signed-in Cloudflare CLI on the correct account:

```sh
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-accounts.sql
```

Keep the production D1 binding, managed mode and HTTPS `PORTAL_ORIGIN`. Install dependencies with `npm ci`, start Docker and run `npm run deploy`. Check `/ready` before using the new controls at `/admin`. Manual accounts work without an external Container admin API. The private relay still handles VPN traffic.

The SNI selector defaults to the portal host. Optionally configure `VPN_CUSTOM_DOMAINS` with comma-separated hostnames already routed to this Worker. This setting does not create DNS records. Saving the address or SNI changes newly generated links for all users. QR codes are generated by the Worker.

The live table refreshes every five seconds. A public IP counts once per account until its last session closes. Disconnect and Reset IPs invalidate renewals. Existing sessions can remain active for their current lease (up to 30 seconds), and clients may reconnect. Disable the account to prevent reconnection. Deleted UUIDs remain reserved to prevent reuse. Manual validity begins at first admission. A zero IP limit, validity or quota means unlimited for that field.

## Setup
```sh
npm ci
npm run typecheck
npm run test
node --test scripts/subscriptions-sqlite.mjs
npm run build
```

See [portal configuration and rollout](docs/portal.md), [admission integration](docs/admission.md). Production gateway, live payment and automatic account delivery are intentionally gated until the external authority and real transports are operational. See [automatic subscriptions](docs/subscriptions.md).
