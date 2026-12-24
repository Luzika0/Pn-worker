# Pn-worker

Cloudflare Worker TCP gateway prototype for PN-CAM VPN, with client-side UDP routing to the existing Container.

**Not production-ready.** The VLESS WebSocket route fails closed with HTTP 503 until the existing Go API has a trusted short-lived authorization mechanism. Do not copy VPN UUID lists or SQLite into this public repository.

## Verify

```sh
npm ci
npm run typecheck
npm run test
npm run build
```

Health: /health returns 200. Readiness: /ready returns 503 until auth is wired.

The existing Go API, Container, VPS, and SQLite require no changes. Route TCP via Worker and UDP via Container in the client after integration.

Next: inspect the Go API authorization contract, implement signed short-lived authentication, add traffic accounting and robust streaming limits, and run real client connectivity tests.
