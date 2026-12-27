# PN-CAM reseller setup

## Staging first

Use an isolated D1 database for testing. The Worker uses the existing managed gateway, admin login, Telegram sessions and KHPAY merchant account. Resellers collect payments from their own customers manually. They receive no merchant key, admin login or payment callback privileges.

For a new database use `schema.sql`. For an existing 0.4.2 installation with the accounts, member, trial and KHPAY migrations already installed, back up the database and apply `upgrade-resellers.sql` after the older access migrations. It adds reseller tables and rebuilds the shared access view. Reapplying an older migration that rebuilds this view can remove reseller access. Apply the calendar billing migration last. Keep the existing managed configuration and secrets. No new secret is needed.

```bash
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-resellers.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-requests.sql
# Complete the Business, reseller tools and offers upgrades before monthly billing.
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-monthly.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-calendar.sql
npx wrangler d1 execute "$STAGING_DB" --remote --command="SELECT count(*) AS sellers FROM reseller_balance"
```

Set the staging Worker name, portal origin, D1 binding, container name and Telegram callback to independent staging resources before deploying. Do not use production merchant credentials for testing. The automated suite simulates KHPAY and never charges a card.

If monthly billing is already installed, back up D1, let pending QR checkouts finish, apply only `upgrade-reseller-calendar.sql` and deploy the matching Worker immediately. This upgrade can run twice. Do not reapply the older access or monthly migrations afterwards. Check the existing five-minute scheduled trigger. A fresh database needs only `schema.sql`.

Lifetime purchases retain their original terms. Existing monthly packages move forward to the first of the month at or after their final paid expiry. A package paid through January 27 stays valid until February 1. Existing prepaid USD becomes the wallet balance. Previous per-purchase permissions do not authorize charges for the whole account. Resellers who want automatic payments must enable them again.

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
5. All new purchases renew on the first of the following month. Pausing a customer or reaching their bandwidth cap keeps the assigned slots. Deleting or expiring an account releases its slots once existing leases drain, normally within 30 seconds. Renewing an expired customer needs sufficient capacity again. Admin suspension disables the dashboard and VPN renewals for that seller without deleting purchases. Admin can inspect and manage the seller's customers and see their latest 25 purchases under **Manage**.

## Monthly billing

All times use Cambodia time (UTC+7). A new IP purchase costs the full listed price even on the last day of the month. It activates when payment is verified.

| Date | Action at $0.15 per paid IP | Usable slots |
| --- | --- | ---: |
| January 1 | Buy 10 for $1.50 and receive 1 bonus | 11 |
| January 20 | Buy 15 for $2.25 and receive 1 bonus | 27 |
| February 1 | One bill of $3.75 for 25 paid IPs, plus 2 bonus slots | 27 |
| February 2 | Choose to renew just 10 for $1.50 | 27 during grace |
| February 3 at 00:00 | The unpaid portion locks | 11 |
| February 5 | Renew the other 15 for $2.25 | 27 until March 1 |

### Buy IPs or add money

- **Buy more IPs** adds capacity. Enter a quantity, check the total and next renewal date, then choose **Pay with QR code** or **Buy with wallet**.
- **Wallet & renewal → Top up wallet with QR** adds USD credit. The wallet carries unused funds forward. At $0.13 per IP, an existing $0.13 deposit can buy one more IP. Enter 1 and choose **Buy with wallet**. An account with 11 slots now has 12. If one is assigned, 11 are available.
- **QR payments** records verified external payments. **Wallet spending** shows debits separately. Spending the same money never creates additional cash revenue.

### Renew and restore service

1. Three days before the 1st, choose the quantity to renew with **Renew with QR** or **Renew with wallet**. The bill counts paid IPs only. Each ten paid IPs on that month's renewal earn a bonus, including payments split across multiple transactions. A partial payment leaves the rest available for manual renewal during that month. A payment after the grace period restores those slots through the next 1st.
2. Choose **Enable auto-renew** to authorize monthly wallet payments for the entire account, including future purchases. The five-minute schedule starts checking on the 1st and retries through the 2nd. With $3.74 for a $3.75 bill, the system spends nothing. Top up the difference during grace for a retry or choose a smaller quantity manually. Once any partial payment is made the remaining balance for that bill must be paid manually. A price increase beyond the authorized amount requires approval. The wallet never pulls money directly from a bank.
3. An open renewal QR defers automatic spending. If the bill changes and a delayed payment can no longer be applied, the money stays in the wallet. Confirm the result in payment history.
4. Unpaid slots lock on the 3rd at 00:00. Oldest customer assignments retain capacity first. The last covered customer can receive fewer IPs than configured. UUIDs, usage, customer expiry dates, pauses and suspensions stay intact. New purchases during grace count independently. Only renewed quantities and new purchases roll into the following bill.
5. In **My account → Telegram alerts**, pair the bot for reminders three days before renewal, on the due date and at lockout. The dashboard and gateway enforce the billing dates even if notifications are disabled.

## Checks

```bash
npm run typecheck
npm test
node scripts/check-resellers.mjs
```

The UI test uses Playwright Chromium. Set BROWSER_PATH to a local Chromium binary if needed. Test a small real payment only with the owner's authorization. Verify the payment history, remaining slots, VLESS access and the owner's regular plan before promoting a release.
