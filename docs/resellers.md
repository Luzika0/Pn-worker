# PN-CAM reseller setup

## Staging first

Use an isolated D1 database for testing. The Worker uses the existing managed gateway, admin login, Telegram sessions and KHPAY merchant account. Resellers collect payments from their own customers manually. They receive no merchant key, admin login or payment callback privileges.

For a new database use `schema.sql`. For an existing 0.4.2 installation with the accounts, member, trial and KHPAY migrations already installed, back up the database and apply `upgrade-resellers.sql` after the older access migrations. It adds reseller tables and rebuilds the shared access view. Reapplying an older migration that rebuilds this view can remove reseller access. Always apply the monthly billing upgrade last. Keep the existing managed configuration and secrets. No new secret is needed.

```bash
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-resellers.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-requests.sql
# Complete the Business, reseller tools and offers upgrades before monthly billing.
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-monthly.sql
npx wrangler d1 execute "$STAGING_DB" --remote --command="SELECT count(*) AS sellers FROM reseller_balance"
```

Set the staging Worker name, portal origin, D1 binding, container name and Telegram callback to independent staging resources before deploying. Do not use production merchant credentials for testing. The automated suite simulates KHPAY and never charges a card.

For an up-to-date existing portal, back up D1, apply only `upgrade-reseller-monthly.sql` and deploy the new Worker. This migration can run twice. Older paid orders retain lifetime capacity. Pending orders keep their original terms. Until migration, the new Worker disables new purchases. Once monthly checkouts begin, keep a billing-aware payment verifier running so a rollback cannot mark payments complete without creating their terms.

## Handling requests

- Any signed-in Telegram member can select **Request reseller access** in the **Become a reseller** card at `/portal`. An application is free and independent of the user's VPN plan or extra-IP request.
- The **Resellers** navigation badge in `/admin` counts pending applications. Choose **Review** to open `/admin/resellers?view=requests`. Review the name and Telegram ID, then **Approve** or **Decline**. The oldest request appears first.
- After approval the member refreshes `/portal` and chooses **Open reseller dashboard**. New sellers have zero slots until they purchase them. A declined member may apply again. A suspended reseller needs an admin to restore access.
- Choose **Resellers** to manage enrolled sellers, or **All members** to enable an existing member directly. **Edit price** opens the price form.

## Operating the program

1. A future reseller signs in at `/portal` using Telegram. From `/admin`, open **Resellers**, choose **All members**, find the member and choose **Enable**. An enabled member can refresh their portal and open **Reseller dashboard** at `/reseller`.
2. Admin sets a global USD price per IP per calendar month. It starts at $0.15. A purchase grants one extra slot per complete group of 10 paid IPs in that order. For example, 10 costs $1.50 for 11 slots and 20 costs $3.00 for 22. Two orders of five do not earn a bonus. New prices apply to future purchases and renewals. Pending QR orders retain their quoted price.
3. The reseller chooses a quantity and opens the hosted ABA QR page. Use the existing `/api/portal/khpay/webhook` for signed payment notifications. Only server verification of the registered transaction, approved status, USD and matching price credits slots. The return page, payment history check and scheduled reconciliation recover missed callbacks. One paid order always counts once.
4. Use **Add customer** to issue one UUID and private VLESS link with QR. One account with three public IPs uses three slots. These are concurrent public IP limits, not dedicated server addresses or physical device counts. Data is measured in decimal GB including reservations. Set 0 for unlimited data. Leave the local expiration field blank for no expiry. A rename, date extension or quota change preserves the UUID and previous usage.
5. Each new purchase has a separate monthly expiry. Pausing a customer or reaching their bandwidth cap keeps the assigned slots. Deleting or expiring an account releases its slots once existing leases drain, normally within 30 seconds. Renewing an expired customer needs sufficient capacity again. Admin suspension disables the dashboard and VPN renewals for that seller without deleting purchases. Admin can inspect and manage the seller's customers and see their latest 25 purchases under **Manage**.

## Monthly billing

| Purchase in Cambodia | Price | Active slots | First renewal |
| --- | ---: | ---: | --- |
| 1 January 2027, 10 IPs | $1.50 | 11 | 1 February 2027 |
| 5 January 2027, 15 IPs | $2.25 | 16 | 5 February 2027 |

The dates follow the original local time in Phnom Penh. January 31 renews on February 28 in 2027 and then March 31. Each paid period can have only one successor. An early renewal starts at the paid-through date. Late manual payment starts a fresh month when verified without charging for the gap.

1. Open **Monthly renewals** at `/reseller`. Three days before expiry, choose how many paid IPs to keep and use **Renew with QR** or **Use credit**. A partial renewal replaces the next month's quantity. Buy extra capacity as a separate purchase. Each renewal earns one bonus per ten paid IPs.
2. To automate a purchase, add prepaid USD credit with QR, then enable auto-renew for that purchase. A credit deposit alone does not grant IPs. The five-minute schedule checks the earliest due purchases first within five minutes either side of expiry. It spends up to the selected quantity and only at or below the approved unit price. Higher prices require fresh consent. Stop auto-renew to prevent future debits. This never debits a bank account directly.
3. With $0.75 left at $0.15 per IP, auto-renew keeps five slots and no bonus. If the first package lapses completely, the second still covers 16 slots. With neither funded, all monthly capacity locks. New capacity restores the oldest customer assignments first. The last covered customer may receive fewer IPs than configured. UUIDs, usage, account expiry, pauses and suspensions stay intact.
4. In **My account → Telegram alerts**, pair the notification bot for a three-day reminder and expiry notices. Dashboard warnings and gateway enforcement also work without Telegram. The gateway checks funding on admission and lease renewal, independent of scheduled delivery.
5. Each paid QR is cash revenue once. Spending credit is recorded separately. An open renewal QR defers automatic spending for that purchase. If a delayed QR payment arrives after another payment already covered the same period, it remains as credit. A missed schedule outside the five-minute window requires manual renewal.

## Checks

```bash
npm run typecheck
npm test
node scripts/check-resellers.mjs
```

The UI test uses Playwright Chromium. Set BROWSER_PATH to a local Chromium binary if needed. Test a small real payment only with the owner's authorization. Verify the payment history, remaining slots, VLESS access and the owner's regular plan before promoting a release.
