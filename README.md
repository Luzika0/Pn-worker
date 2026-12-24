# Pn-worker

Cloudflare Worker TCP gateway prototype for PN-CAM VPN, with client-side UDP routing to the existing Container.

**Not production-ready.** The VLESS WebSocket route fails closed with HTTP 503. The existing Go API, gateway, Container and database are intentionally unchanged. Never copy production VPN UUIDs, SQLite, or customer/admin credentials into this public repository.

## Verify

```sh
npm ci
npm run typecheck
npm run test
npm run build
```

Health: /health returns 200. Readiness: /ready returns 503 until auth and relay are wired.

## Account integration

`src/security/admission.ts` implements a dedicated signed session-lease client with short expirations, reserved usage budgets, renewal and release. The protocol gate in `src/vless/admit.ts` validates a TCP request and submits its existing VLESS UUID before any connection is opened. The service is a **proposed** Go-side contract; its backend is not yet implemented. See [admission integration](docs/admission.md) for the existing Go API findings, request format, shared policy requirements and rollout gates.

Unit tests use a mock service; no production credentials are needed. Route TCP via Worker and UDP via Container only after the production admission and relay integration has passed live tests.
