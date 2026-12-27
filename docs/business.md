# Business reports and Telegram alerts

Use **Admin → Business** to choose a Cambodia calendar month, enter total expenses in USD and review verified revenue, estimated profit and reseller traffic. Use **Reseller traffic** to search by name or member ID. A reseller sees their own current-month traffic on **Reseller dashboard**.

## Upgrade an existing portal

Start from a working managed deployment with the trial, reseller and reseller request migrations applied. The egress and business upgrade files are additive and safe to repeat. Keep the production D1 ID, portal origin, managed gateway mode, payment settings and secrets in your local deployment configuration.

```bash
cd /d/Pn-worker
git pull --ff-only origin main
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-egress.sql
npx wrangler d1 execute pn-worker-portal --remote --file=upgrade-business.sql
```

New installations use the complete `schema.sql`. Telegram alerts are optional. To enable them with the same deployment, configure the bot below before deploying. For reports alone, keep the existing bindings and deploy as usual with Docker running.

```bash
npx cf deploy --secrets-file .dev.vars.deploy
```

## Enable Telegram alerts

1. Use a bot that is free to receive updates. Use a dedicated bot if another integration polls for updates or uses a webhook. The Telegram login client secret and a bot token are different credentials.
2. In the `worker.env` section of your local `cloudflare.config.ts`, add these three entries. Replace the example username if you use another bot.

```ts
TELEGRAM_BOT_USERNAME: bindings.text("pncanbypanhabot"),
TELEGRAM_BOT_TOKEN: bindings.secret(),
TELEGRAM_WEBHOOK_SECRET: bindings.secret(),
```

3. Add `TELEGRAM_BOT_TOKEN` from BotFather and `TELEGRAM_WEBHOOK_SECRET` to your existing private `.dev.vars.deploy` file. Use a new random value for the webhook secret. Generate one locally with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Keep both secrets out of Git, screenshots and chat.
4. Deploy the updated Worker. Run these commands in Git Bash with the same username and origin. The first check verifies the bot identity and the deployed endpoint. The second registers the webhook. The script refuses to replace a different webhook URL. It preserves pending updates.

```bash
npx cf deploy --secrets-file .dev.vars.deploy
export PORTAL_ORIGIN=https://worker.kh-host.site
export TELEGRAM_BOT_USERNAME=pncanbypanhabot
node --env-file=.dev.vars.deploy scripts/telegram-alerts.mjs
node --env-file=.dev.vars.deploy scripts/telegram-alerts.mjs --apply
```

5. Open **Admin → Business → Telegram alerts**. Choose **Open Telegram**, press **Start** in a private chat and paste the 16-character code into that dashboard within 10 minutes. Click **Enable alerts**. Use only a code from your own chat. Customers and resellers can subscribe separately in **My VPN → Telegram alerts**. Use a fresh code for each dashboard. Each chat supports one member account plus the admin. Turn off alerts in that dashboard or send `/stop` to remove every subscription in the chat.

### Delivery and privacy

- The five-minute scheduled task sends English summaries of eligible events. Admin messages cover registrations, verified sales, open IP and reseller requests and container usage warnings. Members receive payment, trial and reseller decision updates. Resellers receive slot receipts and a daily summary when customers expire within 24 hours.
- Managed paid plans receive reminders in the last 72 and 24 hours. Trials receive the last-day reminder. Both get an expiry notice within 24 hours after expiry. Renewing, blocking or changing expiry removes the old reminder from consideration. Manual VPN links have no automatic member reminders. Alerts never renew plans or charge customers.
- Only opted-in private chats receive messages. No VPN credentials, raw IP addresses, names or order IDs appear in the message. Pairing codes are stored as hashes. Delivery records expire after about 14 days. The task processes up to 20 events per run, combines events per chat and retries failed deliveries up to five attempts while still relevant. A Telegram block removes the link. A network interruption after Telegram accepts a message can cause a duplicate.
- Use `node --test scripts/check-telegram-local.mjs` and `npm test` for local tests with mocked Telegram delivery. Keep real bot credentials out of the test environment.

### What the numbers mean

- Revenue uses confirmed live VPN plan and IP-slot payments by payment time in Cambodia. Pending orders, sandbox transactions, free trials and bonus slots contribute no additional revenue. Historical paid sales are included. The dashboard does not import actual Cloudflare costs, processor fees or refunds. Enter your total expenses for each month, including any adjustments. Estimated profit stays blank until you enter costs.
- Reseller traffic starts at migration. It counts settled upload plus download payload bytes once, on the settlement day, including activity from customers later deleted. Open reservations and unreported sessions are excluded. This is a customer traffic metric. Use Cloudflare billing for billable egress. Slot allocations always reflect current usage.
