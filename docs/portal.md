# Portal rollout and hybrid routing

## Option selected
Managed mode uses a single VLESS profile. The Worker authenticates the account against D1, routes TCP through Worker sockets and relays UDP over a private Container connection. Turn off client MUX. D1 holds the subscription state for managed accounts.

The existing Cloudflare Container Worker (cloudlfare-container/src/index.ts) owns its Durable Object account state and exposes /api/login, /api/accounts, /api/accounts/{uuid}, /api/logout. The VPS Go admin database is a separate deployment and must not be assumed to have the same accounts. Choose **one** authoritative VPN account backend. The optional current portal adapter is specifically for the referenced Cloudflare Container admin API. It uses a separate trusted server-side administrator credential only on fixed API paths and releases each upstream token; no browser receives it. Portal role checking occurs before these requests.

## Deployment gates
1. Apply the portal schema, keep the existing D1 binding and verify the managed gateway with an active test user. Check both TCP and UDP before accepting payments.
2. Test shared IP limits, concurrent connections, lease renewal and disconnects. Keep destination checks enabled.
3. Check Telegram sign-in, trial eligibility, account expiry and VPN access at the intended portal origin.
4. Follow the [KHPAY setup](../README.md#enable-khpay-for-aba-qr). The managed gateway reads entitlements from D1 without needing an external account provisioning service.

## Configure staging

- Create a new D1 database for the portal; never use the existing VPN database. Cloudflare CLI can create it: `npx cf d1 create --name pn-worker-portal`. Set the returned ID in `bindings.d1({id:"...",name:"pn-worker-portal"})` in cloudflare.config.ts; apply schema.sql to local/staging D1 using the CLI's D1 raw/query command or Cloudflare dashboard SQL console. Do not apply schema to an existing VPN database.
- Set PORTAL_ORIGIN to your actual HTTPS Worker custom domain. The default is https://worker.kh-host.site. Do not attach this custom domain until you control it and have tested it.
- Configure PORTAL_ADMIN_USERNAME and PORTAL_ADMIN_PASSWORD as Cloudflare secrets. Use one unique strong password (minimum 12 chars); the only admin is the env-backed identity, all Telegram logins have user role. For local testing use .dev.vars and the example. Never send secrets over chat or commit them.
- Telegram: in BotFather enable Web Login, register https://worker.kh-host.site and exact redirect URL https://worker.kh-host.site/api/portal/login/telegram/callback; store TELEGRAM_CLIENT_ID and TELEGRAM_CLIENT_SECRET in Cloudflare secrets. The implementation uses PKCE, one-time DB state + browser cookie and RS256 verification against Telegram JWKS.
- The separate Container admin API is optional for legacy accounts. Use its HTTPS origin for CONTAINER_ORIGIN and store CONTAINER_ADMIN_PASSWORD as a secret. Managed subscribers receive a UUID automatically as soon as they start an eligible published trial or complete a verified paid purchase.
- Leave KHPAY_MODE disabled for staging. Use simulated checkout tests and the read-only admin connection check. Keep KHPAY_API_KEY and KHPAY_WEBHOOK_SECRET server-side. Only enable live payments after confirming the merchant, callback URL and signing secret.

## Sources
- Cloudflare Worker TCP sockets: https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
- Telegram OAuth: https://core.telegram.org/bots/telegram-login
- KHPAY QR API and signed webhooks https://khpay.site/api-documentation
- D1 setup: https://developers.cloudflare.com/d1/get-started/
