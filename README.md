# Pn-worker — PN-CAM hybrid VPN and member portal

**Development / staging only.** The public VLESS paths /ws and /vless intentionally return 503 on WebSocket upgrade until shared backend admission and trusted Container forwarding are verified. No deployment or change to the existing Container or Go API is included.

## Current features
- VLESS parser, signed admission lease contract, protocol-aware dispatch (TCP Worker / UDP Container) and bounded relay core.
- New PN-CAM web control panel at /admin with one secret-configured administrator; member page at /portal, Telegram OAuth/OIDC authorization code + PKCE, signed ID token verification and HttpOnly sessions.
- Separate D1 portal database. Admin can list existing Container VPN accounts and create/edit/enable/disable/delete using its existing admin API once a separate Container origin and administrator credential are configured. Admin links a Telegram identity to exactly one existing account. Members can view only their linked account's plan, expiry and status and their own orders. The single VLESS link is withheld until hybrid gateway readiness is verified.
- PayWay KHQR sandbox checkout, fixed USD prices, server-side transaction verification and duplicate-safe verification state. Sandbox payments never activate or renew live VPN access.

## Plans
14 days $0.89; 1 month (30 days) $1.49; 3 months (90 days) $3.99.
VLESS client address 104.18.36.89, port 443, TLS SNI and WS Host worker.kh-host.site, path /ws. This address is a client-facing Cloudflare IP, not an outbound TCP target. Reachability must be tested on the deployed hostname.

## Setup
```sh
npm ci
npm run typecheck
npm run test
npm run build
```

See [portal configuration and rollout](docs/portal.md), [admission integration](docs/admission.md). Production gateway, live payment and automatic paid fulfillment are intentionally gated.
