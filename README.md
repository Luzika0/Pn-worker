# Pn-worker — PN-CAM hybrid VPN and member portal

**Development / staging only.** The public VLESS paths /ws and /vless intentionally return 503 on WebSocket upgrade until shared backend admission and trusted Container forwarding are verified. No deployment or change to the existing Container or Go API is included.

## Current features
- VLESS parser, signed admission lease contract, protocol-aware dispatch (TCP Worker / UDP Container) and bounded relay core.
- New PN-CAM web control panel at /admin with one secret-configured administrator; member page at /portal, Telegram OAuth/OIDC authorization code + PKCE, signed ID token verification and HttpOnly sessions.
- Separate D1 portal database. Admin can list existing Container VPN accounts and create/edit/enable/disable/delete using its existing admin API once a separate Container origin and administrator credential are configured. New customers claim trials or purchase plans and the system automatically allocates a stable UUID; manual linkage remains only for legacy accounts. Members can view only their linked account's plan, expiry and status and their own orders. The single VLESS link is withheld until hybrid gateway readiness is verified.
- PayWay KHQR checkout with separate sandbox/live endpoints, fixed USD prices, verified idempotent settlement, atomic entitlement grants and durable revision-based synchronization. Sandbox payments never activate or renew live VPN access. Live checkout and trial claims stay closed until real hybrid gateway and provisioning readiness.

## Plans
Free trial: 3 days from claim, 30 GB combined traffic, one active public IP at a time. The IP claim clears after the last VPN connection from that IP disconnects or its short lease expires, so the next device or network can connect. Eligible again seven days after expiry (10 days after claim). Paid plans have unlimited data and no trial IP restriction. 14 days $0.89; 1 month (30 days) $1.49; 3 months (90 days) $3.99.
VLESS client address 104.18.36.89, port 443, TLS SNI and WS Host worker.kh-host.site, path /ws. This address is a client-facing Cloudflare IP, not an outbound TCP target. Reachability must be tested on the deployed hostname.

## Setup
```sh
npm ci
npm run typecheck
npm run test
node --test scripts/subscriptions-sqlite.mjs
npm run build
```

See [portal configuration and rollout](docs/portal.md), [admission integration](docs/admission.md). Production gateway, live payment and automatic account delivery are intentionally gated until the external authority and real transports are operational. See [automatic subscriptions](docs/subscriptions.md).

