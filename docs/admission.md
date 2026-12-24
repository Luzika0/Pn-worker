# PN-CAM Worker admission integration (proposed v1)

## Existing API and gateway findings

The existing VPS Go API (`deploy/vps/admin/api/customer_routes.go`, `service_auth.go`) provides a signed GET for a single account at `/internal/v1/customer/accounts/{uuid}`. Its response includes enabled/expiry/limit/usage fields, but does not reserve a concurrent connection or bandwidth. The customer HMAC secret also permits creation and mutation of accounts. Do not give it to Pn-worker.

The Go gateway (`deploy/vps/admin/gateway/main.go`, `admit`, `accountBytes`, `monitor`) owns VPN admission, first-use expiry, simultaneous connections, IP/device limits, bans and byte updates. A Worker must not grant access based merely on a successful GET or cached UUID.

## Proposed dedicated service API

This is a NEW contract, not an endpoint present in the current Go API. No existing infrastructure changes are included in this PR. For production, the gateway/control plane must use the same atomic admission and accounting mechanism for both Worker and Container paths. A separate read-only database copy cannot enforce shared concurrent limits. In particular, the current Go gateway startup deletes all rows in active_sessions; its quota counter is partly in memory and its monitor consumes disconnect requests. A shared lease implementation must distinguish session ownership, avoid clearing Worker sessions on restart, coordinate pending bandwidth and make revocation visible to both paths.

Configure a dedicated HTTPS origin and a separate secret of at least 32 bytes, stored as a Worker secret (not a repository variable, client credential, admin token, or customer-service secret). Each request uses:

- POST, JSON body; no redirects.
- X-PNCAM-Worker-Timestamp (Unix seconds; backend maximum skew 30 seconds).
- X-PNCAM-Worker-Nonce (48 lowercase hex characters; store atomically with TTL >= 60 seconds; reject replays).
- X-PNCAM-Worker-Content-SHA256 (lowercase hex of exact request-body bytes).
- X-PNCAM-Worker-Signature (HMAC-SHA256, unpadded base64url).

Canonical UTF-8 string, six lines, no trailing newline:

```
pn-worker-v1
POST
<exact request path>
<timestamp>
<nonce>
<body SHA-256>
```

Use constant-time signature comparison, bound the body, reject unsigned/query-string/unknown routes, and scope the dedicated key to lease operations only. No UUIDs or lease credentials in logs.

### Create lease: POST /internal/v1/worker/leases

Request: `{uuid, sessionId, clientIp, deviceFingerprint?}`. The Worker supplies the original Cloudflare visitor IP from trusted ingress metadata, never an IP selected by the VPN client. The backend validates the UUID, expiry, first-use policy, device bans, IP and concurrent-session limits, and atomically reserves bytes against quota. Device fingerprints are client-provided claims, not proof of hardware identity. Missing metadata must follow the same policy as the existing gateway.

Success response 200: `{id, sessionId, generation, expiresAt, byteBudget}`. IDs must match the documented URL-safe format (16–128 ASCII letters, digits, underscore or hyphen); expiry is integer Unix seconds, strictly future and at most 60 seconds ahead. Generation starts at 1. Byte budget is a positive safe integer and represents reserved aggregate payload bytes for that lease period. Deny missing/disabled/expired/over-limit accounts (403/404/409/429). Other non-2xx responses or invalid JSON fail closed.

### Renew: POST /internal/v1/worker/leases/{id}/renew

Body: `{sessionId, generation, uploadedBytes, downloadedBytes}` (usage since current reservation began). Commit exact usage, release unused reservation, recheck admission, reserve next byte budget atomically, and return the matching lease ID and session ID with generation incremented by exactly one and renewed expiry/budget. Implement idempotency for business operations using session ID, lease ID and generation, not a reused request nonce. Client does not automatically retry an ambiguous renewal.

### Release: POST /internal/v1/worker/leases/{id}/release

Same body; reconcile final period, release unused budget and session atomically; respond 204. Must be idempotent. Server expiry must reclaim abandoned session slots even if the Worker crashes; reconcile outstanding reservations conservatively so crashes cannot bypass quota.

## Rollout gates

- Implement scoped backend routes and shared atomic active-session/byte reservations in the Go control plane (separate approved change).
- Wire admissions into WebSocket session setup before dialing any destination; bound handshake, buffers and timeouts.
- Stop forwarding immediately on expiry, budget exhaustion, or failed renewal; close upstream and release on disconnect.
- Verify DNS restrictions and actual Cloudflare TCP behavior.
- Test real VLESS clients with TCP via Worker and UDP via existing Container. Do not automatically redirect a rejected UDP WebSocket to another server; use client routing.
- Do not attach the production hostname or turn on /vless until end-to-end policy parity is verified.

The current PR adds only the Worker-side signed lease API client and fake-service tests. It does not claim live Go admission support.
