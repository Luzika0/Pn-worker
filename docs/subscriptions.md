# Automatic subscriptions and trial lifecycle

Telegram's verified stable subject is the account identity. Each new customer receives one random UUID when a trial is claimed or a verified live payment is settled; renewals reuse the UUID. No manual administrator assignment. The trial starts at claim time, not first VPN use.

| Plan | Price (USD) | Duration | Traffic | Client IP |
|---|---:|---:|---:|---:|
| Free trial | 0 | 3 days | 30,000,000,000 bytes (combined upload + download) | 1 registered IP |
| 14 days | 0.89 | 14 days | Unlimited | No trial IP restriction |
| 1 month | 1.49 | 30 days | Unlimited | No trial IP restriction |
| 3 months | 3.99 | 90 days | Unlimited | No trial IP restriction |

A new trial can be **claimed** seven full days after previous trial expiry, not after initial claim. Exhausting the data cap early does not shorten that cooldown. An active paid plan or a suspension blocks new trials. A paid purchase during a trial starts paid validity immediately; renewal extends from the later of payment time and current *paid* expiry. Existing legacy/manual accounts are not converted automatically. A paid entitlement keeps the single UUID but removes the trial quota and IP limit. Both account types have a 64 concurrent stream ceiling as a safety bound; this is not a device count. Trial IP registration must be reset only on a new trial quota epoch. One Telegram identity is not proof of one human; additional fraud controls can be added later.

## Database

Apply `schema.sql` for a new portal. Existing installations using `portal_checkouts` should apply `upgrade-khpay.sql` before deploying. It adds `portal_khpay` to map each order to a unique KHPAY transaction, QR expiry and closure state. Historical PayWay records remain read-only. Resolve any outstanding direct PayWay payments separately.

## Payment verification and recovery

- The Worker sets the USD amount from the plan ID and sends a random order reference as `metadata.order_id`. A repeat purchase attempt reuses the same open QR for that member and plan.
- The callback at `/api/portal/khpay/webhook` authenticates the raw request with HMAC-SHA256. It accepts the flat `X-KHPAY-Signature` hex form and the registered `X-Webhook-Signature` form with a `sha256=` prefix. The handler matches the order, transaction, amount and currency.
- The callback, authenticated customer return and manual payment check use KHPAY's `GET /qr/check/{transaction_id}`. Only approved, matching USD payments qualify. A redirect query or a scan cannot activate a plan.
- A single conditional transition from pending to paid triggers the D1 entitlement update. A duplicate callback or simultaneous customer check cannot extend it twice. The customer keeps their UUID.
- Every five minutes the scheduled handler retries up to ten recent unsettled transactions created within the past day. A pending result more than ten minutes beyond QR expiry closes the local QR. Late signed paid events still trigger verification. Review unresolved payments and refunds with the merchant before granting any adjustments.

## Authority integration contract (not yet implemented on the existing backend)

Configure PROVISION_ORIGIN for a separate HTTPS VPN authority service and PROVISION_TOKEN as a scoped Cloudflare secret (at least 32 characters); never provide the portal's raw admin credentials to browsers. Worker sends PUT /internal/v1/entitlements/{uuid}, with Bearer token and JSON:

    {uuid, planId, expiresAt, enabled, revision, quotaEpoch,
     bandwidthLimitBytes, clientIpLimit, deviceLimit}

The endpoint must implement:
- Authenticate with constant-time comparison (prefer private service binding or mTLS in production). Only this provisioning service may mutate the managed namespace.
- Atomically insert/update account by UUID. Reject collisions with legacy accounts, reject older revisions, and treat an identical revision/payload as an idempotent replay. Do not advance expiry, quota epoch or counters on delivery retries.
- Persist absolute UTC expiry from the payload, including if the account has never connected; reject expired or disabled accounts on every admission and disconnect existing sessions at expiry. A delayed delivery must never restart the clock. Resume must not revive an expired plan.
- Enforce one registered original client IP per free trial, a single shared upload/download quota across TCP and UDP sessions, and reservation-based byte accounting. Reset byte accounting and registered trial IP exactly once when the quota epoch changes. Paid plan bandwidthLimitBytes=0 and clientIpLimit=0 are unlimited by design. DeviceLimit is a concurrent stream safety ceiling.
- Atomically persist the latest revision and acknowledge {uuid, revision, applied:true} only once this exact snapshot is durably effective. On any networking failure, the portal retries; reject stale deliveries even if they arrive after a newer revision (e.g. suspension). Ensure the existing account status API returns current expiry and usage.
- Keep both legacy and managed namespaces separate and restrict admin mutation of managed subscriptions to the portal. An administrator can suspend/resume a managed member; the state is revision-synchronized, so an unreachable authority may delay enforcement. Admin must investigate delivery failures.

For managed mode the Worker uses the shared D1 database directly. The optional external authority contract above applies to separate deployments. This change leaves the Go API and Container service intact.

Run node --test scripts/subscriptions-sqlite.mjs for real SQLite state transition tests, then npm run typecheck, npm run test and npm run build. Test exact usage exhaustion and original client IP across real concurrent TCP + UDP streams before turning on production service.
