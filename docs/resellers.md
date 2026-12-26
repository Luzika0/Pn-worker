# PN-CAM reseller setup

## Staging first

Use an isolated D1 database for testing. The Worker uses the existing managed gateway, admin login, Telegram sessions and KHPAY merchant account. Resellers collect payments from their own customers manually. They receive no merchant key, admin login or payment callback privileges.

For a new database use `schema.sql`. For an existing 0.4.2 installation with the accounts, member, trial and KHPAY migrations already installed, back up the database and apply `upgrade-resellers.sql` **last**. It adds reseller tables and rebuilds the shared access view. Reapplying an older migration that rebuilds this view can remove reseller access. Reapply the reseller migration last if necessary. Keep the existing managed configuration and secrets. No new secret is needed.

```bash
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-resellers.sql
npx wrangler d1 execute "$STAGING_DB" --remote --command="SELECT count(*) AS sellers FROM reseller_balance"
```

Set the staging Worker name, portal origin, D1 binding, container name and Telegram callback to independent staging resources before deploying. Do not use production merchant credentials for testing. The automated suite simulates KHPAY and never charges a card.

## Operating the program

1. A future reseller signs in at `/portal` using Telegram. From `/admin`, open **Resellers**, find the member and choose **Enable**. An enabled member can refresh their portal and open **Reseller dashboard** at `/reseller`.
2. Admin sets a global USD price per IP. It starts at $0.15. A purchase grants one extra slot per complete group of 10 paid IPs in that order. For example, 10 costs $1.50 for 11 slots and 20 costs $3.00 for 22. Two orders of five do not earn a bonus. New prices apply only to future orders.
3. The reseller chooses a quantity and opens the hosted ABA QR page. Use the existing `/api/portal/khpay/webhook` for signed payment notifications. Only server verification of the registered transaction, approved status, USD and matching price credits slots. The return page, payment history check and scheduled reconciliation recover missed callbacks. One paid order always counts once.
4. Use **Add customer** to issue one UUID and private VLESS link with QR. One account with three public IPs uses three slots. These are concurrent public IP limits, not dedicated server addresses or physical device counts. Data is measured in decimal GB including reservations. Set 0 for unlimited data. Leave the local expiration field blank for no expiry. A rename, date extension or quota change preserves the UUID and previous usage.
5. Purchased capacity never expires. Pausing a customer or reaching their bandwidth cap keeps the assigned slots. Deleting or expiring an account releases its slots once existing leases drain, normally within 30 seconds. Renewing an expired customer needs sufficient capacity again. Admin suspension disables the dashboard and VPN renewals for that seller without deleting purchases. Admin can inspect and manage the seller's customers and see their latest 25 purchases under **Manage**.

## Checks

```bash
npm run typecheck
npm test
node scripts/check-resellers.mjs
```

The UI test uses Playwright Chromium. Set BROWSER_PATH to a local Chromium binary if needed. Test a small real payment only with the owner's authorization. Verify the payment history, remaining slots, VLESS access and the owner's regular plan before promoting a release.
