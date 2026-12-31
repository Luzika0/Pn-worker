# PN-CAM Pay V1

> On the V2 branch use [PN-CAM Pay V2](pncam-pay-v2.md) for the required extra migration, merchant capability tests, automatic fulfillment controls and current setup. This document is the V1 reference.

Feature branch `feature/pncam-pay` starts at `532f6c4dbb1c74b28d75c908fe9e6c194decf887`. Opt-in implementation for isolated testing. No deployment, live checkout, live database access, bank-side verification or production approval took place.

## What an ABA link provides

| Capability | Pasted link alone | Integrated merchant |
|---|---|---|
| Identify merchant | Store operator label and URL. No authenticated identity | ABA merchant ID plus merchant-specific key |
| Test connection | Validate HTTPS host and path locally | Signed status probe on a random reference. A matching unknown transaction only indicates limited access |
| Choose amount | Use the amount options on the hosted page. Never rewrite the URL | Generate QR with server-quoted amount and currency |
| Obtain a QR | Customer opens ABA's page or scans a separately configured static KHQR | Confirmed Generate QR response with original QR image and payload |
| Unique transaction | Local order only | Random 20-hex-character transaction ID per order |
| Expiration | 30-minute local window. ABA controls the link | Request 10-minute QR lifetime |
| Status | Administrator checks the bank | Authenticated Check Transaction request |
| Confirm payment | Explicit review against bank record | Exact approved status, matching ID, merchant binding, currency, amounts and zero refund |

Sources reviewed on 31 December 2026 include [ABA Payment Links](https://www.payway.com.kh/payment-link/), [ABA QR overview](https://developer.payway.com.kh/aba-qr-api/overview), [API access requirements](https://developer.payway.com.kh/api-endpoints), [KHPay API](https://khpay.site/api-documentation) and [KHPay onboarding](https://khpay.site/). The public QR overview describes the payment flow. Field ordering and response fixtures were cross-checked against the community [QR](https://github.com/Joselay/aba-payway-docs/blob/main/14-qr-api.md) and [status](https://github.com/Joselay/aba-payway-docs/blob/main/02-check-transaction.md) references. Reconfirm these with ABA's current merchant-specific specification and sandbox before activation. No private payment-page interfaces, browser cookies or automated bank login are used.

## Architecture

```mermaid
flowchart TD
  Portal["Authenticated checkout"] --> Pay["Worker payment API"]
  Apps["Scoped API clients"] --> Pay
  Admin["Admin review"] --> Pay
  Pay --> DB["D1 orders and outbox"]
  Pay --> Store["Private R2 receipts"]
  Pay --> QR["ABA API or optional KHPay"]
  QR --> Hint["Callback hint"]
  Hint --> Check["Independent status check"]
  Check --> DB
  DB --> Grant["Guarded fulfillment"]
  Grant --> Accounts["Existing portal and reseller tables"]
  DB --> Delivery["Signed webhook delivery"]
```

The Worker uses Web Crypto and HTTPS. No payment operation needs the VPN Container, an internal payment endpoint, a new relay or a VPS. No new path calls the fleet payment agent. Legacy checkout continues to use its existing routing policy. No tunnel, TCP, UDP, bandwidth or session handlers changed. If ABA requires fixed outbound IP addresses that the deployment cannot supply, keep automatic ABA disabled until ABA approves the egress arrangement. There is no automatic Container workaround.

### Data and entitlement rules

- Apply `upgrade-pncam-pay.sql` after the current portal schema. The migration adds tables, indexes and triggers. It preserves the existing account, pricing and checkout tables. The immutable payment ID ties a single transaction, fulfillment state, audit entries and optional IP delta together.
- A quote uses the repository plan catalog or the current reseller rate, including the existing per-owner override. Customer IP sales need an explicit pricing rule. Account-specific rules take precedence over general ones, then the largest eligible threshold, then the newest entry. The discount is cents per IP. An end timestamp makes a time-limited promotion. A rule with an explicit unit replaces the inherited price. Invalid or nonpositive totals stop checkout. No automatic exchange, floating-point total, plan repricing or coupon stacking.
- A normal approved live payment commits first. A separate guarded update enters processing and runs the entire entitlement write in one SQL trigger. On failure the verified payment survives. After three unsuccessful attempts, staff must investigate. Sandbox rows never grant service.
- Plans reuse the portal settlement trigger, candidate UUID and calendar renewal rules. IP additions update the existing paid member override and revision. They preserve expiry, quota and UUID. Trials, suspended accounts and linked external VPNs cannot buy extra IPs.
- Reseller top-ups buy monthly capacity including the existing bonus of one IP per ten purchased and Cambodia month boundary. They do not deposit cash into the reseller wallet. Free admin assignments also follow the monthly bonus. Their coverage root has no payment or transaction in the reseller sales ledger. Customer extra IP revenue appears in Pay metrics. Existing business reports remain limited to their original sale types.
- Pending orders expire locally. Late confirmed payments and payments after cancellation are held for explicit fulfillment review. Cancellation hides the QR but cannot revoke a bank transfer. Never encourage a second payment until the first outcome is understood.
- A missing or ambiguous QR response goes to review. Reusing the same idempotency key returns the original order. The Worker never automatically resubmits generation. For a lost KHPay response with no provider ID, resolve it at the merchant dashboard. Admin rejection requires a reason. Never reject an ambiguous payment until absence of funds is established.
- The scheduled five-minute job checks up to 12 due orders, two at once, with at most 24 status attempts during 24 hours. Review older unresolved orders directly with the bank. The customer view makes at most five adaptive refreshes per view. Server cooldowns apply across page reloads. ABA calls time out after 7.5 seconds with four concurrent upstream calls per merchant. The circuit uses bounded exponential backoff and jitter with ABA Retry-After support. Legacy KHPay retains its existing error normalizer.

## Staging setup

Keep production unchanged. Use an isolated Cloudflare account or isolated resources, HTTPS staging origin, dedicated test users and **sandbox credentials only**. Never copy the production database or banking secrets to staging.

1. Use Node 24 and `npm ci`. The repository's pinned Cloudflare CLI builds the Worker. For provisioning, use an authenticated Wrangler installation or Cloudflare dashboard. Create D1 and private R2 once. No public bucket domain, r2.dev URL or anonymous access. Add an R2 lifecycle rule for prefix `receipts/` to expire objects after 30 days, including orphaned uploads. The scheduled cleanup also deletes referenced objects and retains the audit rows. API access to images stops at 30 days even if cleanup is delayed.
2. Export the build flags in the same shell. Replace the example with the actual staging origin. Set `PN_PAY_DESTINATIONS` to a comma-separated list of operator-controlled public HTTPS URLs, or leave empty to block delivery. Review DNS, control of the host and any proxying before allowing a URL. Never approve private DNS, tunnels to private networks, open proxies or customer-controlled names. Exact URL matching, port and address checks and disabled redirects are enforced. DNS control remains an operator trust boundary.
3. For a new staging database run the following commands. With an existing staging portal verify the D1 name, export a backup and apply only the Pay migration after verifying prerequisites. Never run these commands against the production database.

```sh
git switch feature/pncam-pay
npm ci
export PN_PAY=sandbox
export PN_STAGE_ORIGIN=https://stage.example.com
export PN_PAY_DESTINATIONS=''
npx wrangler d1 create pn-pay-stage
npx wrangler r2 bucket create pn-pay-stage-receipts
npx wrangler d1 execute pn-pay-stage --remote --file=schema.sql
npx wrangler d1 execute pn-pay-stage --remote --file=upgrade-pncam-pay.sql
npx cf deploy --dry-run
```

4. Verify the output names `pn-worker-pay-stage`, `pn-pay-stage` and `pn-pay-stage-receipts`, disabled gateway, disabled KHPay and no Container. Configure the staging domain and Telegram redirect at that origin. Supply existing portal secrets using isolated credentials for `PORTAL_ADMIN_USERNAME`, `PORTAL_ADMIN_PASSWORD`, `TELEGRAM_CLIENT_ID` and `TELEGRAM_CLIENT_SECRET`. The inherited config also declares `PROVISION_TOKEN`, `CONTAINER_ADMIN_PASSWORD`, `KHPAY_API_KEY` and `KHPAY_WEBHOOK_SECRET`. Use inert staging-only values for disabled services if required by the CLI. Keep provision and Container origins empty.
5. Add the following Pay secrets to an ignored, access-restricted `.dev.vars.pay-stage` along with those staging values. Use one environment per file. Generate a unique random 32-byte base64 wrapping key with `openssl rand -base64 32`. Keep it recoverable. Changing it requires rotating existing webhook secrets. For manual-only use an empty sandbox map. No banking passwords, OTPs, cookies or private credentials in source or chat.

```dotenv
PAY_ABA_KEYS='{"sandbox":{"ABA_MERCHANT_ID":"ABA_SANDBOX_API_KEY"}}'
PAY_WRAP_KEY='BASE64_32_BYTE_KEY'
```

6. The following is the staging-only deployment command for a connected account. No remote deployment was run in this implementation session.

```sh
test "$PN_PAY" = sandbox && test -n "$PN_STAGE_ORIGIN" && npx cf deploy --secrets-file .dev.vars.pay-stage
```

7. Ask ABA for e-commerce/QR merchant enrollment, sandbox Merchant ID and signing key, Generate QR and Check Transaction permissions, approved currencies, limits, domain or IP allowlisting, callback registration and the current callback specification. Configure `/api/portal/pay/callback/aba` on the HTTPS staging host. Verify signing order, image template, permitted transaction IDs, expiry, merchant identity binding, approval, refusal, callback retries, currency, refunds and status fields with ABA. The handler treats all ABA callbacks as untrusted hints. No callback body or browser result can settle a payment. The status request uses the original merchant's key. Any echoed merchant ID must match. Where none is echoed, verify that ABA restricts status lookups to that merchant before permitting live use.
8. A future live rollout needs separate written approval, independently verified live credentials under the `live` map, managed gateway configuration, an approved private bucket, migration and rollback rehearsal. The repository defaults the gateway to disabled. Preserve actual managed deployment settings, existing relay sizes, D1 identity and routes. Never deploy the example template over the running Worker.

## Administrator and customer guide

- Sign in to the existing admin portal and open **PN-CAM Pay** at `/admin/pay`. In Merchants select `aba` and enter the configured merchant ID, or use `manual` with the exact bank-issued static KHQR text, or `link` with a canonical PayWay URL. Use a variable-amount static code or an exact compatible limit. Check the payee and currency by hand. Use `khpay` only for the optional legacy account and its default merchant. Existing KHPay pages and routes remain available under their original configuration.
- Set priority, optional default, enablement, currency and min/max in minor units. The default is tried first among eligible merchants for the selected method. A merchant's payment target is immutable. Create a new entry to change it. Disabling stops new orders while allowing outstanding verification. Test is read-only with respect to payments. Last QR, check and callback hint times are independent. A callback hint is not a verified capability.
- Under Pricing, configure customer IP cents and optional reseller tiers. Assign manual slots by Telegram subject with a mandatory reason. Review the resulting balance, including the reseller monthly bonus.
- Sign in as a user and open `/pay` or `/pay?reseller=1`. Choose a plan or IP quantity, review the quote, choose the automatic QR or manual method, then review history and print receipts. For manual payment submit a private PNG or JPEG up to 3 MiB and optional reference. The operator sees the review count and can subscribe to `payment.manual_review`.
- In Transactions open the evidence and independently verify the actual account credit, amount, currency and one unique bank transfer reference. Enter the **bank's** reference and review reason. Never rely on a screenshot alone. Normalize references consistently across merchants and reconcile external bank IDs against existing provider payments, since a bank can expose multiple identifiers for the same transfer. Reject with a reason or retry only after resolving an entitlement issue. Sandbox manual approval records a simulated payment without entitlement.
- Overview reports Pay-only revenue in minor units by currency, Monday-based week and Cambodia dates. API sales are included in the total separately from customer and reseller subtotals. Average is truncated to a minor unit. HTTP and provider latency are elapsed milliseconds. The confirmation fraction counts paid results per check and includes pending probes in its denominator. Worker CPU remains unavailable until measured through Cloudflare telemetry. No payment-specific relay path is installed.

## API

All bodies except evidence uploads use JSON. API key and order examples are placeholders. Generate a named key under Developers, copy it once and send `Authorization: Bearer pn_…` from a backend only. Permissions are comma-separated `read,create,cancel,test`. Rotation preserves the key ID and history. Revocation blocks further use. Each key can read only its own orders. Portal endpoints require existing role-specific session cookies and same-origin writes.

| Method and path | Purpose |
|---|---|
| POST /api/pay/v1/payments | Create external payment. Supply an Idempotency-Key (6–96 safe characters) or use order_id as the key |
| GET /api/pay/v1/payments/{id} | Read the stored order |
| POST /api/pay/v1/payments/{id}/refresh | Request a bounded independent check with read permission |
| POST /api/pay/v1/payments/{id}/cancel | Cancel locally |
| GET /api/pay/v1/transactions | Newest 80 records. Pass ?before=cursor for the next batch |
| POST /api/pay/v1/webhooks/test | Queue a ping to an existing enabled hook by hook ID |
| POST /api/portal/pay/quote, /checkout | Server price and checkout. Send product, quantity, manual, expected_minor and an Idempotency-Key at checkout |
| GET /api/portal/pay/orders/{id} | Owner only. POST refresh or cancel on the corresponding suffix |
| POST /api/portal/pay/orders/{id}/receipt | Raw PNG/JPEG bytes with matching Content-Type and optional X-Bank-Reference |
| GET /api/portal/pay/transactions | Customer or reseller history |
| GET /api/portal/admin/pay/metrics, /transactions, /settings | Revenue, audit, configuration metadata and delivery state |
| GET or POST /api/portal/admin/pay/merchants | List or add. PATCH /merchants/{id} and POST /merchants/{id}/test |
| POST /api/portal/admin/pay/pricing, /assign | Add or disable price rules, grant IPs with reason and Idempotency-Key |
| GET /api/portal/admin/pay/orders/{id}/receipt | Private, audited evidence read |
| POST /api/portal/admin/pay/orders/{id}/approve, /reject, /retry | Review using reason, and for approval confirm, reference, amount_minor, currency, merchant_id |
| POST /api/portal/admin/pay/keys, /webhooks, /webhooks/test, /webhooks/retry | Manage developers and notifications |

External payment example with `Idempotency-Key: integration-order-001`

```json
{"amount":"7.45","currency":"USD","order_id":"PNCAM-ORDER-001","merchant_id":"default","description":"Service order"}
```

An illustrative response with the image and payload omitted for brevity

```json
{"id":"a1234567890123456789","order_id":"PNCAM-ORDER-001","transaction_id":"a1234567890123456789","amount":"7.45","amount_minor":745,"currency":"USD","status":"pending","fulfillment":"not_fulfilled","expires_at":1800000600,"mode":"sandbox"}
```

Use the returned `id` in subsequent URLs. External order IDs are unique per key. API orders never grant VPN access. Only portal-authenticated purchases and role-checked assignments can grant IPs. Portal products are `14d`, `1m`, `3m`, `ips`, `reseller`. Portal prices are USD. Direct API supports USD or whole KHR when enabled. History amounts are integers. Timestamps are Unix seconds. Pending responses may include `qr_code`, `qr_image` or `payment_url`. HTTP 202 indicates creation or review still pending. A missing QR must never be interpreted as success. Treat 409 as a conflict, 429 as a cooldown and 503 as unavailable. After a network failure repeat only the exact original idempotent request or read history.

## Outbound webhooks

Use Developers to add a preapproved HTTPS destination. Copy its signing secret once. Adding the same URL rotates the secret. These are operator-wide order events. Destinations must be trusted for **all merchants**. Do not use a customer's endpoint. The outbox includes `test.ping`, `payment.created`, `payment.paid`, `payment.failed`, `payment.expired`, `payment.cancelled`, `payment.manual_review` and `order.fulfilled`. Check event kind, mode and payment status before crediting anything. Test events never authorize fulfillment.

The JSON envelope contains `id` (stable event ID), `event`, `created` and `data`. Sign UTF-8 bytes of the decimal Unix timestamp, a literal dot and the exact original JSON body with HMAC-SHA256 using the literal signing secret. Send lowercase hex in `X-PNCAM-Signature: t=TIMESTAMP,v1=HEX`. Verify with Web Crypto before parsing, allow at most 300 seconds of skew, and reserve the event ID atomically with consumer work. See `verifyEvent` in `src/pay/developer.ts`. Return 2xx after durable receipt. Deliveries may repeat or arrive out of order. The scheduled job sends up to eight per run, times out after 3.5 seconds each, refuses redirects, respects retry delays and stops after six attempts. Review delivery history before replaying exhausted events.

ABA callbacks use an independent provider status check. KHPay uses the existing raw-body verifier and a separate independent check. Timestamped KHPay headers outside that legacy verifier's documented format remain unsupported. PN-CAM signatures are never accepted as ABA or KHPay proof.

## Verification and rollback

```sh
npm run typecheck
BROWSER_PATH="$(command -v google-chrome)" npm run test:pay
PN_PAY=sandbox PN_STAGE_ORIGIN=https://stage.example.com npx cf deploy --dry-run
npm run test:pay:worker
npm run test -- --run
node --test scripts/subscriptions-sqlite.mjs
node --experimental-transform-types scripts/gateway-sqlite.mjs
node --experimental-transform-types scripts/fleet-ledger.mjs
node --test node/test.mjs scripts/check-fleet-config.mjs scripts/check-call-local.mjs scripts/check-telegram-local.mjs
```

Local evidence on this branch

- 21 payment tests including mobile and desktop Chromium with mocked providers. All passed. Two applications of the migration, real local Workers session/role checks, D1, R2, provider mismatch cases, duplicate and concurrent grants, webhook replay, retry and receipt retention were exercised. The local Worker fixture temporarily sets live semantics on disposable local data and forbids outbound fetch.
- The final local Miniflare sample had 40 recorded HTTP requests including deliberate authorization, conflict and rate failures. Handler elapsed time was 4 ms P50, 18 ms P95 and 30 ms P99. One manual generation took 16 ms. No payment Container requests were made. These are local timings, not Cloudflare CPU, traffic or production latency measurements.
- Typecheck, isolated staging dry run, 291 existing Worker tests, 10 subscription tests, 24 node/configuration tests, gateway and ledger simulations passed. The staging dry run reported 305.67 KiB compressed. The default full Container build and Docker relay smoke test require Docker, unavailable in this environment. No direct ABA sandbox or live tests, remote D1 inspection, production CPU, egress or real VPN impact measurements were possible.
- Security review covered scoped keys, hashed keys, authenticated encryption of hook secrets, replay control, account/merchant binding, schema constraints, exact payment checks, cooldowns, admin audit, ownership and CSRF. Remaining gates include bank contract validation, destination DNS review, R2 lifecycle checks, live telemetry and independent financial security review. Image validation checks format markers and size. It is not malware scanning. Keep private bucket access restricted.

For rollback, first disable merchants for new orders, retain credentials and let outstanding checks, evidence reviews and webhook retries finish. Export D1 and record open IDs before reverting. Roll the isolated staging Worker back to its previously verified version or remove only its test route. If Pay is later approved in production, restore the exact prior managed Worker version using the deployment history with existing bindings. Do not redeploy the repository defaults. Leave additive tables, audit history and paid grants intact. Maintain the R2 lifecycle rule and reconcile any late receipts against bank records before re-enabling. Never reset the portal database, reverse paid grants automatically or stop the VPN Container.

### File map

| Files | Change |
|---|---|
| cloudflare.config.ts, package.json | Opt-in resources, isolated staging, test commands |
| src/index.ts, src/portal/http.ts | Routes, session integration, scheduled tasks |
| src/portal/admin.ts, src/portal/ui.ts, src/portal/reseller-page.ts | Feature-gated navigation |
| src/portal/khpay.ts, src/portal/resellers.ts | Optional adapter and grant history handling |
| src/pay/core.ts, providers.ts, orders.ts | Validation, payment providers, pricing and lifecycle |
| src/pay/http.ts, admin.ts, developer.ts, evidence.ts, page.ts | API, operator controls, webhooks, private evidence and UI |
| upgrade-pncam-pay.sql | Additive D1 migration and fulfillment triggers |
| scripts/pay.mjs, scripts/pay-worker.mjs | Mocked integration, Chromium and local Workers tests |
| docs/pncam-pay.md | Architecture, setup, API and operations |
