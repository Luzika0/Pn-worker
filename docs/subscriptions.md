# Automatic subscriptions and trial lifecycle

Telegram's verified subject identifies a customer. The first trial activation or verified paid purchase creates a random UUID automatically. The customer keeps the same UUID on renewal.

| Plan | Price (USD) | Duration | Traffic | Client IP |
|---|---:|---:|---:|---:|
| Free trial (defaults) | 0 | 3 days | 30,000,000,000 bytes (combined upload + download) | 1 active public IP |
| 14 days | 0.89 | 14 days | Unlimited | 3 active public IPs by default |
| 1 month | 1.49 | 1 calendar month | Unlimited | 3 active public IPs by default |
| 3 months | 3.99 | 90 days | Unlimited | 3 active public IPs by default |

Eligible customers sign in with Telegram and tap **Start free trial** in the portal. Their trial starts immediately and the response includes their VPN link. Signing in alone does not use any trial time. The wait for another trial runs from expiry, even if the customer exhausted their data earlier. The default is seven full days. Active accounts, suspensions and manual links prevent a trial. A paid purchase during a trial activates the paid plan immediately. Renewal adds time from the later of payment time and the current paid expiry.

### Customer renewals

A calendar month keeps the Cambodia local time and clamps the day to the last valid day in the following month. For example, a 14-day purchase on 25 December 2026 at 19:12 expires on 8 January 2027 at 19:12. Adding a month before expiry extends it to 8 February 2027 at 19:12. That is 45 days from the original purchase. A 31 January expiry extends to 28 February, or 29 February in a leap year.

- **My VPN** counts remaining days rounded up. In the final 24 hours it displays hours and minutes. **Extend plan** shows each new expiry before checkout, excluding possible referral rewards.
- Connect **Telegram alerts** to receive reminders in the last 72 and 24 hours of the paid plan. The dashboard also warns about the final three days. Renewal moves the reminders to the updated expiry.
- Newly imported customer VPN profiles use the Telegram display name and the label **Paid** or **Free trial**. The label stays static inside a VPN app. Check the portal for time left. Existing imports keep working with their original UUID. Reimport only to update the displayed label.

For existing KHPAY portals, apply `upgrade-customer-month.sql` before deploying this release. It preserves existing expiry dates and pending 30-day quotes. Newly created one-month orders use calendar billing. The migration is safe to repeat.

The dashboard counts distinct public addresses with unexpired, unsettled leases. The gateway uses the same rule for TCP and UDP. Devices sharing one address use one slot. The 64-stream safety limit is independent of this count. An administrator can change the paid IP allowance. This override persists through renewal and is ignored during a trial.

## Trial promotions

In **Admin → Free trial**, set the duration (1–3650 whole days), combined upload and download limit (0.1–1,000,000 decimal GB in 0.1 GB increments) and wait after expiry (0–3650 whole days). A day is 24 hours. The one-public-IP limit stays fixed. No trial renews automatically.

The optional English and Khmer headlines appear with the offer on the plans page. Unpublishing stops new customer activations. Direct admin grants use the saved terms even when hidden. Active trials keep their original quota, expiry and next eligible date.

`POST /api/portal/trial` uses the signed-in customer's Telegram identity. D1 checks the current offer's visibility and revision, the account state and the cooldown in the same write that records the terms for the new quota period. A changed offer or a duplicate activation returns HTTP 409 and the portal refreshes the account. Old pending and declined trial requests are ignored. Customers can start the currently published offer and the grant clears the legacy request. Extra IPs still require admin review.

## Database

Apply `schema.sql` for a new portal. Existing installations using `portal_checkouts` should apply `upgrade-khpay.sql` if missing and then `upgrade-members.sql` if missing. Finally apply `upgrade-trials.sql` before deploying. It replaces the member migration’s `vpn_access` view, so apply it last. The KHPAY upgrade adds `portal_khpay` to map each order to a unique KHPAY transaction, QR expiry and closure state. Historical PayWay records remain read-only. Resolve any outstanding direct PayWay payments separately.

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
- Enforce the active public IP allowance for each plan, a single shared upload/download quota across TCP and UDP sessions, and reservation-based byte accounting. Reset byte accounting and registered trial IP exactly once when the quota epoch changes. Paid plan bandwidthLimitBytes=0 and clientIpLimit=0 are unlimited by design. DeviceLimit is a concurrent stream safety ceiling.
- Atomically persist the latest revision and acknowledge {uuid, revision, applied:true} only once this exact snapshot is durably effective. On any networking failure, the portal retries; reject stale deliveries even if they arrive after a newer revision (e.g. suspension). Ensure the existing account status API returns current expiry and usage.
- Keep both legacy and managed namespaces separate and restrict admin mutation of managed subscriptions to the portal. An administrator can suspend/resume a managed member; the state is revision-synchronized, so an unreachable authority may delay enforcement. Admin must investigate delivery failures.

For managed mode the Worker uses the shared D1 database directly. The optional external authority contract above applies to separate deployments. This change leaves the Go API and Container service intact.

Run node --test scripts/subscriptions-sqlite.mjs for real SQLite state transition tests, then npm run typecheck, npm run test and npm run build. Test exact usage exhaustion and original client IP across real concurrent TCP + UDP streams before turning on production service.
