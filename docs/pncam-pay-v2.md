# PN-CAM Pay V2 · Merchant links and verification

Branch `feature/pncam-pay-v2` builds on the V1 branch at `ea62ccc`. The V1 [architecture, enrollment, pricing, API and webhook guide](pncam-pay.md) still applies with the changes below. Production, the existing KHPay checkout, the relay image and all VPN resource settings are unchanged. There is no browser integration with ABA.

## Merchant page investigation

On 31 December 2026 a read-only browser inspection of the supplied public payment page showed a named recipient, English and Khmer language controls, a required numeric amount input labeled USD and a disabled Continue button while blank. There was no currency selector on this screen. The merchant name and public link are intentionally omitted from this public repository.

No amount was submitted. No QR session was requested, and no payment was made. The initial page exposed no payment reference, order-specific receipt, expiry or verified status. It does not establish what a later screen would return. A link accepted by the UI does not demonstrate permission to run a browser agent or authenticate a particular transfer.

| Source | What it establishes |
|---|---|
| [ABA hosted payment links](https://www.payway.com.kh/payment-link/) | A merchant can share checkout pages. ABA separately offers an API for automated links and notifications. |
| [ABA link creation](https://developer.payway.com.kh/create-payment-link-14530837e0) and [link detail](https://developer.payway.com.kh/payment-link/get-payment-link-details) | The documented interfaces use merchant credentials including merchant ID and merchant authentication. Link metadata alone does not establish payment. |
| [ABA QR API overview](https://developer.payway.com.kh/aba-qr-api/overview) | The official QR path uses Generate QR and independent transaction checks after notifications. |
| [KHPay API reference](https://khpay.site/api-documentation) | Their service documents generation, provider-specific transaction IDs, checks and webhooks. This gives no permission to automate a bank site and establishes no internal implementation. |

No public authorization for programmatically filling, submitting or scraping this merchant's page was established. Obtain ABA's written scope, sanctioned test origin, allowed frequency and reliable transaction-to-order mapping before reconsidering automation. Confirm whether the merchant-specific status response returns the merchant ID. Do not bypass access controls or collect banking cookies. The independent QR adapter uses the existing ABA API contract, not the separate merchant-portal link management API.

## Checkout and operator setup

1. Sign in at `/admin`, open `/admin/pay` and choose Merchants. Select **link**, give the recipient an accurate name, paste the original HTTPS PayWay link and set the permitted USD limits in cents. Select a default or adjust priority. No developer key is required for this flow.
2. **Validate format** checks the canonical host and single path component locally. No server-side request or redirect is made to a merchant-supplied destination. **Inspect in ABA** opens the destination directly in the administrator's browser. Check the recipient, amount entry and currency. Record the observation. Observations expire after 24 hours. A negative observation temporarily removes the link from new checkout choices. Disable the merchant for a lasting stop. Browser navigation beyond the initial bank URL is controlled by ABA. Never treat it as an authenticated callback.
3. The merchant dashboard distinguishes link reachability reported by staff, custom amount, QR generation, reference, verification, activation and authorization. An observation cannot change an order or approve release. Each provider target is immutable. Configure a separate **manual** merchant for a bank-issued static KHQR or an **aba** merchant for credentialed QR payments.
4. Open `/pay` or `/pay?reseller=1`. Review the server quote, choose a method, and use **Continue with PayWay**. Copy the exact amount, open the hosted page and check the payee and currency. Return to submit a screenshot or reopen the order from history. A 30-minute local checkout window does not invalidate a bank link. The dashboard and signed manual-review event notify the operator.
5. Verify the actual matching credit in bank records and enter its unique reference before approval. Screenshot submission alone never releases access. The existing private R2 handling, 30-day cleanup and independent lifecycle rule remain necessary. Manual approval and audited administrator assignments are explicit release actions. The reseller product adds IP capacity for the current Cambodia calendar month, including existing bonuses. It does not add cash credit.
6. For official ABA testing, create a separate **aba** merchant in the sandbox with the sandbox merchant ID. Store its signing key in Worker Secrets only. **Test connection** checks a random reference. **Test $1 sandbox QR** is restricted to sandbox USD merchants allowing that amount. **Check sandbox payment** rechecks the same probe with the provider under the existing backoff. It cannot validate another merchant's order. Never use a real banking app or real funds to pay a test QR. Synthetic tests and sandbox approvals do not grant VPN access.

## Verification and release

- Browser automation and payment Container fallback are absent. No environment flag enables them. Hosted links and static QR always require manual checks. The original legacy KHPay route remains independent. The optional KHPay adapter inside V2 holds verified payments for review.
- The official path treats ABA notifications only as hints. Server-side checking requires an exact transaction, a matching echoed merchant ID, final approved status, expected currency and totals with no refund. A missing merchant echo means review only. No paid event or grant is issued from ambiguous evidence. A returned shorter valid expiry takes precedence. The implementation never extends a QR past its requested lifetime.
- Automatic grant defaults off. Only a live, enabled, approved ABA configuration whose internal merchant row ID is explicitly allowed can qualify. The same release gate is checked on the deferred path. A confirmed late, cancelled or held payment requires an audited admin retry. Merely changing configuration does not release a held payment. Existing V1 open payments must be reconciled before any future upgrade.
- For a lost QR response, the original order remains authoritative. Investigate with the bank. Never issue a replacement using an alternate merchant to resolve an uncertain outcome. If a capability check fails, preserve logs and use manual review for future orders. No browser process, bank session, payment debugging port, proxy rotation or private bank endpoint is used.

## Configuration and migration

The following are build-time options for the current Cloudflare configuration. Always supply them in the same shell as the build. Sandbox forces automatic release off and clears approved IDs.

```sh
export PN_PAY=sandbox
export PN_STAGE_ORIGIN=https://stage.example.com
export PN_PAY_MANUAL=true
export PN_PAY_KHPAY=false
export PN_PAY_AUTO_FULFILL=false
export PN_PAY_VERIFIED_MERCHANTS=''
export PN_PAY_DESTINATIONS=''
```

Replace the example origin with the isolated staging origin. Set the exact public HTTPS webhook allowlist only for trusted operator destinations. The merchant name, link, currencies and limits live in D1, outside source control. The flags map to `PAY_MODE`, `PAY_MANUAL_ENABLED`, `PAY_KHPAY_FALLBACK`, `PAY_AUTO_FULFILL`, `PAY_VERIFIED_MERCHANTS` and `PAY_DESTINATIONS`. Approved merchant IDs would be comma-separated internal row IDs, never API secrets. No approvals are configured by default.

Use the V1 staging secret list. For link-only staging set `PAY_ABA_KEYS` to `{"sandbox":{}}`. Official tests require `{"sandbox":{"MERCHANT_ID":"SANDBOX_SIGNING_KEY"}}`. Configure `PAY_WRAP_KEY` as an independent random 32-byte base64 key. Dashboard-generated API keys are hashed. Signing secrets are encrypted in D1. No global developer API key, global webhook key, browser credential or internal payment secret is needed.

Only after provisioning the isolated resources described in the [setup guide](pncam-pay.md), apply the files in order. For an existing V1 database, export a backup and apply only the V2 migration. V2 adds observations and indexes without changing VPN rows.

```sh
git switch feature/pncam-pay-v2
npm ci
npx wrangler d1 execute pn-pay-stage --remote --file=schema.sql
npx wrangler d1 execute pn-pay-stage --remote --file=upgrade-pncam-pay.sql
npx wrangler d1 execute pn-pay-stage --remote --file=upgrade-pncam-pay-v2.sql
npm run typecheck
BROWSER_PATH="$(command -v google-chrome)" npm run test:pay
npx cf deploy --dry-run
npm run test:pay:worker
npm run test -- --run
```

Check that the dry run targets `pn-worker-pay-stage`, `pn-pay-stage`, and private `pn-pay-stage-receipts` with no Container and no production gateway. Keep the 30-day R2 lifecycle rule for `receipts/`. The optional staging deployment command after connecting the staging account is below. No remote deployment has been run.

```sh
test "$PN_PAY" = sandbox && test -n "$PN_STAGE_ORIGIN" && npx cf deploy --secrets-file .dev.vars.pay-stage
```

## API additions

- `GET /api/portal/pay/methods` returns configured USD checkout method IDs in merchant priority order. Quote and checkout still validate eligibility, amount limits, customer ownership and reseller enrollment.
- `POST /api/portal/pay/checkout` and `POST /api/pay/v1/payments` accept `method` of `link`, `manual` or `auto`. A selected method never silently switches to another one. Use the same idempotency key on a retry. External bearer keys cannot allocate VPN access. An external example is `{"method":"link","order_id":"PNCAM-001","currency":"USD","amount":"7.45","merchant_id":"default"}`.
- The returned `payment_id` aliases `id`. A link order returns `verification_method=bank_review`, `amount_to_enter`, `payment_url` and `expires_scope=local_order`. Its transaction ID and QR are empty. Never infer payment from an HTTP 200. API history, checkout refresh, cancel, evidence, admin approvals and signed webhook contracts follow the V1 guide.
- `POST /api/portal/admin/pay/merchants/{id}/test` accepts `{"kind":"connection"}`, `{"kind":"observation","reachable":true,"amount_entry":true,"currency":"USD"}`, `{"kind":"qr"}` with an Idempotency-Key or `{"kind":"verify","order_id":"PROBE_ID"}`. The latter two are restricted to official sandbox testing. The admin merchant list returns individual capability labels in `checks`. The metrics response separates browser and Container activity from unavailable production CPU measurements.

## Browser feasibility and resource evidence

**Decision** — do not install a browser in the shared relay. The repository specifies 0.25 vCPU, 512 MiB memory, 2,000 MB disk and 512 connections by default. These are configuration values. Actual active usage could not be queried because the Cloudflare CLI was signed out. The final image is Alpine 3.22 with the Rust relay and curl. It has no Node, Playwright or Chromium runtime. [Playwright's container guide](https://playwright.dev/docs/docker) provides no supported drop-in Alpine setup. A different browser build or image would require separate compatibility, isolation and VPN load testing.

Five independent offline Chromium launches on Debian 13 used a synthetic HTML amount field and a nonpayment fixture. No merchant site was scripted. The first launch was 196 ms, the next four took 29–49 ms. A fresh process does not imply a cold OS cache. Time through rendering the local fixture was 215–542 ms. The six sampled child processes used 172–174 MiB proportional set size, 372–376 MiB summed RSS and 210–620 ms cumulative CPU per sample. RSS double-counts shared pages. PSS represents roughly 34% of the configured relay memory and is not a peak. These are not measurements from the relay or ABA. Reproduce on Linux with `BROWSER_PATH=/path/to/chromium node scripts/pay-browser-bench.mjs`.

The local workerd test used 45 payment requests with seven expected denials. In one run the emulator used 760 ms aggregate process CPU including D1/R2 emulation, with HTTP elapsed P50/P95/P99 of 4/22/46 ms. One static QR operation took 24 ms. No incremental payment browser sessions or Container calls occurred. Production Worker CPU, browser QR generation latency, live VPN RTT and failure rates remain unmeasured.

A separate alternating baseline/load sequence exercised the existing Ledger against the same local D1 with 30 admissions per group. Baseline P50/P95 were 20.27/40.75 ms. With concurrent checkout method and transaction reads they were 20.64/38.59 ms. Both had zero failures. All leases closed and byte totals matched. These are simulated admission times with no tunnel or upstream network. The small sample does not establish production performance.

## Tests, review and rollback

The local suite passed 29 payment tests with mocked providers, including Chromium at 360 and 1280 pixels, and the isolated Worker test. It covered link status, blocked destinations, mismatched bank data, missing merchant ID, late confirmation, approval, automatic-release gates, dashboard probes, expiry, retries, repeat grants, signed events, deletion and legacy account rules. Existing node/configuration and subscription tests passed (34 combined). All 291 Worker regression tests and the gateway and fleet simulations also passed. No banking sandbox, payment browser crash recovery, shared Container load or live bank transaction has been validated. The last two browser-specific checks are inapplicable until an authorized runtime exists.

To roll back, disable new merchant orders, reconcile outstanding transfers and retain the outbox and evidence lifecycle. Restore the prior isolated Worker deployment using Cloudflare version history while keeping the portal schema, audit records and bucket. V1 lacks the V2 release gate. Do not expose live credentials or unresolved orders to an earlier version that could release them. No production migration, merge or rollback is authorized by this guide.
