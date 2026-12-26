# PN-CAM optional network settings

This branch includes [resellers](resellers.md). Start on staging with a separate Worker and D1 database. For an existing 0.4.2 database, take a backup and apply both upgrades before serving traffic. Use the full schema instead for an empty database.

```bash
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-resellers.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-ledger.sql
npx wrangler d1 execute "$STAGING_DB" --remote --command="SELECT name FROM sqlite_master WHERE name IN ('vpn_reserve','vpn_refund','vpn_access','reseller_balance')"
```

Verify all four names. The second script replaces the reservation trigger. Do not admit traffic mid-migration. The trigger now refreshes the legacy display IP during the existing reservation, eliminating one SQL statement per new admission. Concurrency enforcement still uses live leases. Database round trips on the successful admission path are unchanged.

Add the following optional bindings under worker.env in your staging cloudflare.config.ts. Your merchant settings, D1 ID, container resources and production configuration stay separate.

```ts
FASTEST_IP_ENABLED: bindings.text("true"),
ADAPTIVE_TCP_ENABLED: bindings.text("true"),
RELAY_INSTANCE_COUNT: bindings.text("1"),
```

- Omitted settings default to the original address order, 250 ms TCP stagger and a single on-demand relay. The first two switches are independent.
- With preference enabled, a Worker isolate tries the last TCP handshake winner first for that hostname and port. Only previously validated addresses from the same cached answer qualify. History expires with the DNS answer, at most 30 seconds. The winner is an observation, not a benchmark of all possible routes.
- Adaptive timing starts a second TCP handshake after twice the last winning handshake time, bounded between 100 and 250 ms. A failed first attempt still starts the second immediately. Only the winning socket carries payload.
- A relay count of 2 through 16 maps each account consistently to one of that many on-demand Durable Objects. Invalid values revert to one. Account limits and container capacity must support the selected count. Extra instances can increase cost. Changing the count can move future sessions. It does not migrate open calls. The admin probe checks only the original relay.
- WebSocket writes react to draining buffers and wake on disconnect. Queue sizes and the two-second timeout are unchanged. UDP and XUDP framing are unchanged.

## Verification

Run the tests and a normal Docker-enabled build before deploying. Check the same devices, networks and app destinations before and after changing one option at a time. Compare connection timings, CPU time, D1 queries and relay errors. Use multiple test accounts for relay distribution. Keep test UUIDs private.

```bash
npm run typecheck
npm test
node --test scripts/check-call-local.mjs scripts/subscriptions-sqlite.mjs
node --experimental-transform-types scripts/gateway-sqlite.mjs
npm run build
```

To revert the optional routing settings, remove the three bindings or use false, false and 1 respectively. To roll back the WebSocket and ledger code as well, deploy the reseller-only branch. The updated reservation trigger also works with that version. Preserve the reseller tables and payment records.
