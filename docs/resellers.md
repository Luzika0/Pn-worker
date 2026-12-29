# PN-CAM reseller setup

## Staging first

Use an isolated D1 database for testing. The Worker uses the existing managed gateway, admin login, Telegram sessions and KHPAY merchant account. Resellers collect payments from their own customers manually. They receive no merchant key, admin login or payment callback privileges.

For a new database use `schema.sql`. For an existing 0.4.2 installation with the accounts, member, trial and KHPAY migrations already installed, back up the database and apply `upgrade-resellers.sql` after the older access migrations. It adds reseller tables and rebuilds the shared access view. Reapplying an older migration that rebuilds this view can remove reseller access. Apply the reseller price migration after calendar billing. Keep the existing managed configuration and secrets. No new secret is needed.

```bash
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-resellers.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-requests.sql
# Complete the Business, reseller tools and offers upgrades before monthly billing.
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-monthly.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-calendar.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-prices.sql
npx wrangler d1 execute "$STAGING_DB" --remote --file=upgrade-reseller-cards.sql
npx wrangler d1 execute "$STAGING_DB" --remote --command="SELECT count(*) AS sellers FROM reseller_balance"
```

Set the staging Worker name, portal origin, D1 binding, container name and Telegram callback to independent staging resources before deploying. Do not use production merchant credentials for testing. The automated suite simulates KHPAY and never charges a card.

If calendar billing is already installed, back up D1, apply `upgrade-reseller-prices.sql` if needed, then apply `upgrade-reseller-cards.sql` and deploy the new Worker. The price migration is safe to repeat. Existing sellers inherit the current default until you assign a custom price. If you still have per-purchase billing, install `upgrade-reseller-calendar.sql` before `upgrade-reseller-prices.sql`. Do not reapply the older access or monthly migrations afterwards. Check the existing five-minute scheduled trigger. A fresh database needs only `schema.sql`.

When upgrading from per-purchase billing, lifetime purchases retain their original terms. Existing monthly packages move forward to the first of the month at or after their final paid expiry. A package paid through January 27 stays valid until February 1. Existing prepaid USD becomes the wallet balance. Previous per-purchase permissions do not authorize charges for the whole account. Resellers who want automatic payments must enable them again.

## Share a customer card

On an existing installation with calendar billing and reseller prices, rerun `upgrade-reseller-cards.sql` even if you previously added cards. It creates the private card keys, a cleanup trigger and the separate reseller name settings. Repeating it preserves customer UUIDs, card URLs, usage and billing.

### Set your own card name

Go to **Reseller → Customers → Customer card settings**. Preview a name up to 48 characters and choose **Save card name**. To return to a plain card, choose **Clear name** and save. Only the signed-in reseller can edit this setting for their own business. The customer page uses no platform logo or favicon.

Existing cards show the updated name on refresh. Standard and direct links and QR codes use it for new imports. Customers can reimport to change labels in their app. The service hostname, customer name and login details stay the same. The browser tab uses a neutral title before the private card loads.

### Send a private link

1. In **Reseller → Customers**, choose **Add customer** or open **Card & QR** on an existing account. The admin can do this in the selected reseller’s dashboard too.
2. Choose **Copy customer link** and send it privately. The URL uses the configured portal origin followed by `/card/<customer-handle>#<private-key>`. Copy the complete link including the fragment. A preview or the path alone has no access.
3. The customer opens it without a Telegram login. The card shows remaining data, used or reserved data, the expiry time in Cambodia, assigned and funded capacity, and distinct live public IP counts. **Refresh** gets a new snapshot. One device can have many sessions on one public IP.
4. Choose **Show QR code & VPN link**. Scan the QR in a VPN app on a second device, open a supported app directly, or copy the VLESS link. Expired, paused, unfunded and exhausted accounts cannot retrieve a profile. A disabled seller or deleted account makes the page unavailable.
5. **Replace link** invalidates the old page key for future reads. It preserves the VPN UUID and activity history. If the VPN credential itself was copied by someone else, pause the account and issue a replacement profile.

Anyone holding the complete link can retrieve an active profile. Keep card links out of public posts and analytics. The shell sends the fragment key only in a same-origin POST body, without cookies. Do not log that body. The card does not expose IP addresses, Telegram identifiers, reseller finances or other accounts.

## Handling requests

- Any signed-in Telegram member can select **Request reseller access** in the **Become a reseller** card at `/portal`. An application is free and independent of the user's VPN plan or extra-IP request.
- The **Resellers** navigation badge in `/admin` counts pending applications. Choose **Review** to open `/admin/resellers?view=requests`. Review the name and Telegram ID, then **Approve** or **Decline**. The oldest request appears first.
- After approval the member refreshes `/portal` and chooses **Open reseller dashboard**. New sellers have zero slots until they purchase them. A declined member may apply again. A suspended reseller needs an admin to restore access.
- Choose **Resellers** to manage enrolled sellers, or **All members** to enable an existing member directly. **Edit default** controls the standard price.

## Find a reseller

Open **Admin → Resellers**. Search for a name or Telegram ID, then narrow the list with **Filters** on a phone. Search applies to the whole selected tab, including later pages. Changing tabs keeps the search and resets the other filters.

- **Resellers** lets you combine status, default or custom price, and IP capacity. Choose **IP shortage** to find sellers who have assigned more slots than they have funded.
- **Low wallet** shows active sellers who need more credit for next month. Choose **Largest shortfall** to see the biggest gaps first. This uses the same calculation as the wallet reminder and skips pending top-ups and pending payments for that bill.
- **All members** includes declined applicants and members who have never enrolled. **Requests** keeps the oldest applications first.

Choose **Manage** to review a seller. **All resellers** returns to the same search and page. **Clear filters** restores the whole tab. Search runs locally on the loaded list. Choose **Refresh** to load recent changes.

## Reseller prices

In **Admin → Resellers**, search by reseller name or Telegram ID. The list shows each effective monthly rate and whether it is custom or inherited.

1. Choose **Price** beside the reseller, or **Manage → Edit reseller price**. Verify the Telegram ID, enter USD per paid IP from $0.01 to $1,000.00 and check the total for ten plus one bonus.
2. Choose **Save price**. A $0.13 rate charges that reseller $1.30 for 10 paid IPs and 1 bonus. Another reseller on a $0.15 default pays $1.50 for the same quantity. Saving a custom price equal to the default still pins it.
3. Choose **Use default** to follow later default changes again. **Edit default** affects only resellers without a custom rate.

A new rate applies to the next IP purchase or renewal by QR or wallet. Amounts deposited, paid time, already issued QR quotes and historic receipts stay unchanged. Auto-renew pauses above a reseller's approved price until they approve the higher price. If you see a price conflict, refresh and review the new quote. Only the administrator can change prices.

## Dashboard tasks

The dashboard shows available IPs, wallet balance, this month's traffic and the next unpaid bill. It opens **Renew** during the payment window, **Buy IPs** for a new seller without capacity, or **Customers** otherwise. A selected task can be bookmarked. The admin view has no spending controls.

| Task | What to do |
| --- | --- |
| Pay this month’s bill | **Renew** shows the due date, paid quantity, rate, bonus and remaining charge. Top up the exact shortfall or choose a smaller quantity before confirming. |
| Add capacity | **Buy IPs** previews the new balance and first renewal date. |
| Check next month | The dashboard compares your wallet with the unpaid part of next month’s bill, even if an older bill is still open. **Top up** fills in the difference. |
| Deposit money | **Wallet** previews the new balance and how much you would still need. Confirm the amount before generating a QR. Resume or check a pending QR here. |
| Track traffic | **Usage** shows the last 7 or 30 days, or this month in Cambodia. Daily totals include settled transfers for this reseller. A customer's account total may include open reservations and spans its quota period. |
| Manage accounts | In **Customers**, combine a name with a status and assigned IP range. Find accounts expiring within 24 hours, those nearing quota or customers with no expiry. Changing the search, filter or sort clears any bulk selection. |

## Operating the program

1. A future reseller signs in at `/portal` using Telegram. From `/admin`, open **Resellers**, choose **All members**, find the member and choose **Enable**. An enabled member can refresh their portal and open **Reseller dashboard** at `/reseller`.
2. Admin sets a default USD price per IP per calendar month and can override it per reseller. The initial default is $0.15. A purchase grants one extra slot per complete group of 10 paid IPs in that order. For example, 10 costs $1.50 for 11 slots and 20 costs $3.00 for 22. Two orders of five do not earn a bonus. New prices apply to future purchases and renewals. Pending QR orders retain their quoted price.
3. The reseller chooses a quantity and opens the hosted ABA QR page. Use the existing `/api/portal/khpay/webhook` for signed payment notifications. Only server verification of the registered transaction, approved status, USD and matching price credits slots. The return page, payment history check and scheduled reconciliation recover missed callbacks. One paid order always counts once.
4. Use **Add customer** to issue one UUID and open the private customer card. **VPN link & QR** shows the VLESS profile. One account with three public IPs uses three slots. These are concurrent public IP limits, not dedicated server addresses or physical device counts. Data is measured in decimal GB including reservations. Set 0 for unlimited data. Leave the local expiration field blank for no expiry. A rename, date extension or quota change preserves the UUID and previous usage.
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
- **Wallet → Top up wallet with QR** adds USD credit. The wallet carries unused funds forward. At $0.13 per IP, an existing $0.13 deposit can buy one more IP. Enter 1 and choose **Buy with wallet**. An account with 11 slots now has 12. If one is assigned, 11 are available.
- **QR payments** records verified external payments. **Wallet spending** shows debits separately. Spending the same money never creates additional cash revenue.

### QR checkout on a VPN

The reseller page displays a QR directly when KHPAY supplies supported QR data. Check the merchant and amount in your banking app before authorizing. Return to the open page for a status check or press **Check payment**. Closing the dialog clears the image. **QR payments** lists orders you can check later. Use the hosted page when needed. If you already approved payment, check the original order before creating another.

A failure before the QR appears can be a merchant API error or a browser request failure. Look for `[KHPAY] API failure` with its stage and HTTP status. A hosted page failing only on a VPS can also involve the browser's outgoing network. See [Games and payments](fleet.md#games-and-payments) for the routing preference. No payment secrets, QR images or private links are needed for troubleshooting.

### Reading a migrated account

Compare the **Renew** tab's funded dates with the outstanding invoices. Older purchases retain their paid coverage through the transition to calendar billing. A slot count includes bonuses. Only paid IPs need renewal. A wallet deposit becomes capacity only when spent on IPs.

For example, a migrated 10 + 1 purchase originally ending January 27 stays funded until February 1. A separate IP bought in December with wallet funds brings usable capacity to 12. At $0.13 per IP, only $0.13 is due January 1. The other 10 paid IPs cost $1.30 on February 1. If you renew the extra IP in January, it also rolls into February for $1.43 total at the same rate. Paying the same legacy term again in January would double-charge the reseller.

### Renew and restore service

1. Three days before the 1st, choose the quantity to renew with **Renew with QR** or **Renew with wallet**. The bill counts paid IPs only. Each ten paid IPs on that month's renewal earn a bonus, including payments split across multiple transactions. A partial payment leaves the rest available for manual renewal during that month. A payment after the grace period restores those slots through the next 1st.
2. Choose **Renew → Enable auto-renew** to authorize monthly wallet payments for the entire account, including future purchases. The five-minute schedule starts checking on the 1st and retries through the 2nd. With $3.74 for a $3.75 bill, the system spends nothing. Top up the difference during grace for a retry or choose a smaller quantity manually. Once any partial payment is made the remaining balance for that bill must be paid manually. A price increase beyond the authorized amount requires approval. The wallet never pulls money directly from a bank.
3. An open renewal QR defers automatic spending. If the bill changes and a delayed payment can no longer be applied, the money stays in the wallet. Confirm the result in payment history.
4. Unpaid slots lock on the 3rd at 00:00. Oldest customer assignments retain capacity first. The last covered customer can receive fewer IPs than configured. UUIDs, usage, customer expiry dates, pauses and suspensions stay intact. New purchases during grace count independently. Only renewed quantities and new purchases roll into the following bill.
5. In **My account → Telegram alerts**, pair the bot for reminders three days before renewal, on the due date and at lockout. If your wallet is short, you can also get a reminder seven days and one day before renewal. A pending wallet deposit or a pending QR for that bill pauses these reminders. The dashboard and gateway enforce billing dates even when alerts are off.

For example, 10 paid IPs and 1 bonus at $0.13 per paid IP cost $1.30 to renew. With $0.80 in your wallet, choose **Top up $0.50** to fill in the missing amount. With auto-renew off, use **Renew** to pay separately. If you buy more IPs with wallet credit, check the preview first. It includes both the money you are about to spend and the increase to next month’s bill.

## Checks

```bash
npm run typecheck
npm test
node scripts/check-resellers.mjs
```

The UI test uses Playwright Chromium. Set BROWSER_PATH to a local Chromium binary if needed. Test a small real payment only with the owner's authorization. Verify the payment history, remaining slots, VLESS access and the owner's regular plan before promoting a release.
