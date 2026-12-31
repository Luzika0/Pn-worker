-- Apply after the current portal schema. No backfill, role changes or VPN view replacement.
CREATE TABLE IF NOT EXISTS pay_merchants(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, provider TEXT NOT NULL CHECK(provider IN ('aba','link','manual','khpay')),
 account TEXT NOT NULL, link TEXT NOT NULL, qr TEXT NOT NULL, currencies TEXT NOT NULL,
 enabled INTEGER NOT NULL, priority INTEGER NOT NULL, preferred INTEGER NOT NULL,
 min_minor INTEGER NOT NULL,max_minor INTEGER NOT NULL,
 health TEXT NOT NULL DEFAULT 'Not configured', last_error TEXT, last_ok INTEGER,
 qr_ok INTEGER, check_ok INTEGER, callback_seen INTEGER,
 failures INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
 requests INTEGER NOT NULL DEFAULT 0, elapsed INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS pay_default ON pay_merchants(preferred) WHERE preferred=1;
CREATE TABLE IF NOT EXISTS pay_inflight(
 id TEXT PRIMARY KEY, merchant TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pay_inflight_expiry ON pay_inflight(merchant,expires);
CREATE TABLE IF NOT EXISTS pay_pricing_rules(
 id TEXT PRIMARY KEY, product TEXT NOT NULL, owner TEXT NOT NULL, threshold INTEGER NOT NULL,
 unit INTEGER, discount INTEGER NOT NULL, until_at INTEGER NOT NULL, enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pay_api_keys(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, digest TEXT UNIQUE NOT NULL, scopes TEXT NOT NULL,
 created INTEGER NOT NULL, revoked INTEGER
);
CREATE TABLE IF NOT EXISTS pay_webhooks(
 id TEXT PRIMARY KEY, url TEXT UNIQUE NOT NULL, sealed TEXT NOT NULL, enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pay_audit_logs(
 seq INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
 reason TEXT NOT NULL, at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE IF NOT EXISTS pay_orders(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, client_order TEXT, idem TEXT NOT NULL, fingerprint TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('sandbox','live')), merchant TEXT REFERENCES pay_merchants(id),
 provider TEXT NOT NULL, product TEXT NOT NULL, description TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 10000), unit INTEGER NOT NULL, discount INTEGER NOT NULL,
 amount INTEGER NOT NULL CHECK(amount=unit*quantity-discount AND amount>=0), currency TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'created' CHECK(state IN ('created','pending','paid','failed','expired','cancelled','requires_review')),
 fulfillment TEXT NOT NULL DEFAULT 'not_fulfilled' CHECK(fulfillment IN ('not_fulfilled','processing','fulfilled','requires_review')),
 created INTEGER NOT NULL, expires INTEGER NOT NULL, paid INTEGER, completed INTEGER, next_check INTEGER NOT NULL DEFAULT 0,
 checks INTEGER NOT NULL DEFAULT 0, tx TEXT UNIQUE, image TEXT, href TEXT, payload TEXT,
 bank_ref TEXT UNIQUE, reviewer TEXT, reason TEXT, candidate TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
 UNIQUE(owner,idem), UNIQUE(owner,client_order), CHECK(state!='paid' OR (paid IS NOT NULL AND bank_ref IS NOT NULL)),
 CHECK(provider!='grant' OR (reviewer IS NOT NULL AND length(reason)>0 AND amount=0))
);
CREATE INDEX IF NOT EXISTS pay_due ON pay_orders(state,next_check);
CREATE INDEX IF NOT EXISTS pay_history ON pay_orders(owner,created);
CREATE UNIQUE INDEX IF NOT EXISTS pay_open ON pay_orders(owner,product)
 WHERE product!='api' AND provider!='grant' AND state IN ('created','pending','requires_review');
CREATE TABLE IF NOT EXISTS pay_manual_receipts(
 order_id TEXT PRIMARY KEY REFERENCES pay_orders(id), object_key TEXT NOT NULL UNIQUE, mime TEXT NOT NULL,
 reference TEXT NOT NULL, created INTEGER NOT NULL, deleted INTEGER
);
CREATE INDEX IF NOT EXISTS pay_cleanup ON pay_manual_receipts(deleted,created);
CREATE TABLE IF NOT EXISTS pay_ip_allocations(
 order_id TEXT PRIMARY KEY REFERENCES pay_orders(id), previous INTEGER NOT NULL, current INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pay_events(
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, order_id TEXT REFERENCES pay_orders(id),
 created INTEGER NOT NULL DEFAULT(unixepoch()), UNIQUE(order_id,kind)
);
CREATE TABLE IF NOT EXISTS pay_webhook_deliveries(
 event TEXT REFERENCES pay_events(id), hook TEXT REFERENCES pay_webhooks(id),
 tries INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0, status INTEGER, delivered INTEGER,
 PRIMARY KEY(event,hook)
);
CREATE INDEX IF NOT EXISTS pay_outbox ON pay_webhook_deliveries(delivered,due);
CREATE TABLE IF NOT EXISTS pay_samples(
 seq INTEGER PRIMARY KEY, at INTEGER NOT NULL DEFAULT(unixepoch()), operation TEXT NOT NULL,
 elapsed INTEGER NOT NULL, ok INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS pay_enqueue AFTER INSERT ON pay_events WHEN NEW.kind!='test.ping' BEGIN
 INSERT INTO pay_webhook_deliveries(event,hook) SELECT NEW.id,id FROM pay_webhooks WHERE enabled=1;
END;
CREATE TRIGGER IF NOT EXISTS pay_created AFTER INSERT ON pay_orders BEGIN
 INSERT INTO pay_events(id,kind,order_id) VALUES(lower(hex(randomblob(16))),'payment.created',NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS pay_state AFTER UPDATE OF state ON pay_orders
 WHEN NEW.state!=OLD.state AND NEW.state!='pending' BEGIN
 INSERT OR IGNORE INTO pay_events(id,kind,order_id) VALUES(lower(hex(randomblob(16))),
 CASE NEW.state WHEN 'requires_review' THEN 'payment.manual_review' ELSE 'payment.'||NEW.state END,NEW.id);
END;
-- Reserve legacy KHPay references across all three payment entry points.
CREATE TRIGGER IF NOT EXISTS pay_tx_before BEFORE UPDATE OF tx ON pay_orders
 WHEN NEW.tx IS NOT NULL AND (EXISTS(SELECT 1 FROM portal_khpay WHERE transaction_id=NEW.tx)
 OR EXISTS(SELECT 1 FROM reseller_orders WHERE transaction_id=NEW.tx)) BEGIN
 SELECT RAISE(ABORT,'Reserved transaction');
END;
CREATE TRIGGER IF NOT EXISTS pay_legacy_customer BEFORE UPDATE OF transaction_id ON portal_khpay
 WHEN EXISTS(SELECT 1 FROM pay_orders WHERE tx=NEW.transaction_id) BEGIN SELECT RAISE(ABORT,'Reserved transaction'); END;
CREATE TRIGGER IF NOT EXISTS pay_legacy_seller BEFORE UPDATE OF transaction_id ON reseller_orders
 WHEN EXISTS(SELECT 1 FROM pay_orders WHERE tx=NEW.transaction_id) BEGIN SELECT RAISE(ABORT,'Reserved transaction'); END;

-- Settle money first. A later guarded UPDATE fires this entire grant atomically.
-- A failed grant rolls back to the previous fulfillment state without losing payment.
CREATE TRIGGER IF NOT EXISTS pay_guard_plan BEFORE UPDATE OF fulfillment ON pay_orders
 WHEN NEW.fulfillment='processing' AND NEW.product IN ('14d','1m','3m')
 AND NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='portal_settle_live_checkout')
 BEGIN SELECT RAISE(ABORT,'Missing subscription trigger'); END;
CREATE TRIGGER IF NOT EXISTS pay_apply AFTER UPDATE OF fulfillment ON pay_orders
 WHEN NEW.fulfillment='processing' AND OLD.fulfillment IN ('not_fulfilled','requires_review') BEGIN
 SELECT CASE WHEN NEW.state!='paid' OR OLD.state!='paid' OR NEW.mode!='live'
   THEN RAISE(ABORT,'No verified live payment') END;
 SELECT CASE WHEN NEW.product IN ('14d','1m','3m','ips') AND (
   NOT EXISTS(SELECT 1 FROM portal_members WHERE telegram_sub=NEW.owner AND vpn_uuid IS NULL)
   OR EXISTS(SELECT 1 FROM portal_managed WHERE telegram_sub=NEW.owner AND blocked=1))
   THEN RAISE(ABORT,'Account changed') END;
 SELECT CASE WHEN NEW.product='ips' AND NOT EXISTS(
   SELECT 1 FROM portal_managed WHERE telegram_sub=NEW.owner AND expires_at>unixepoch() AND plan_id!='trial')
   THEN RAISE(ABORT,'Paid subscription required') END;
 SELECT CASE WHEN NEW.product='reseller' AND NOT EXISTS(
   SELECT 1 FROM portal_resellers WHERE owner=NEW.owner AND enabled=1)
   THEN RAISE(ABORT,'Reseller unavailable') END;
 SELECT CASE WHEN NEW.product NOT IN ('14d','1m','3m','ips','reseller','api')
   THEN RAISE(ABORT,'Unknown purchase') END;

 INSERT INTO portal_checkouts(id,callback_hash,telegram_sub,candidate_uuid,plan_id,amount_cents,environment,created_at)
 SELECT 'pay_'||NEW.id,'pncam',NEW.owner,NEW.candidate,NEW.product,NEW.amount,'live',NEW.created
 WHERE NEW.product IN ('14d','1m','3m');
 UPDATE portal_checkouts SET state='paid',paid_at=unixepoch()
 WHERE id='pay_'||NEW.id AND NEW.product IN ('14d','1m','3m') AND state='pending';

 INSERT INTO pay_ip_allocations SELECT NEW.id,ip_limit,ip_limit+NEW.quantity
 FROM vpn_access WHERE NEW.product='ips' AND uuid=(SELECT uuid FROM portal_managed WHERE telegram_sub=NEW.owner);
 INSERT INTO portal_member_controls(telegram_sub,paid_ip_limit)
 SELECT NEW.owner,current FROM pay_ip_allocations WHERE order_id=NEW.id AND NEW.product='ips'
 ON CONFLICT(telegram_sub) DO UPDATE SET paid_ip_limit=excluded.paid_ip_limit,request_kind=NULL,requested_at=NULL,declined=0;
 UPDATE portal_managed SET revision=revision+1,sync_attempt_at=0 WHERE telegram_sub=NEW.owner AND NEW.product='ips';

 INSERT INTO pay_ip_allocations SELECT NEW.id,purchased,purchased
 FROM reseller_balance WHERE owner=NEW.owner AND NEW.product='reseller';
 -- A free grant needs a root for calendar coverage, but must never add sales revenue.
 INSERT INTO reseller_orders(id,owner,quantity,unit_cents,created_at,expires_at,transaction_id,paid_at)
 SELECT 'pay_'||NEW.id,NEW.owner,NEW.quantity,max(1,NEW.unit-NEW.discount/NEW.quantity),NEW.created,NEW.expires,
 CASE WHEN NEW.provider!='grant' THEN 'pay_'||NEW.id END,CASE WHEN NEW.provider!='grant' THEN NEW.paid END WHERE NEW.product='reseller';
 INSERT INTO reseller_intents(order_id,kind) SELECT 'pay_'||NEW.id,'new' WHERE NEW.product='reseller';
 INSERT INTO reseller_periods(id,root_id,starts_at,ends_at,anchor_day,quantity,unit_cents,method,charged_at)
 SELECT id,id,unixepoch(),(SELECT following FROM reseller_clock),1,quantity,unit_cents,'new',unixepoch()
 FROM reseller_orders WHERE id='pay_'||NEW.id AND NEW.product='reseller';
 UPDATE pay_ip_allocations SET current=(SELECT purchased FROM reseller_balance WHERE owner=NEW.owner)
 WHERE order_id=NEW.id AND NEW.product='reseller';
 SELECT CASE WHEN NEW.product IN ('ips','reseller') AND NOT EXISTS(
   SELECT 1 FROM pay_ip_allocations WHERE order_id=NEW.id AND current>previous)
   THEN RAISE(ABORT,'Allocation failed') END;
 UPDATE pay_orders SET fulfillment='fulfilled',completed=unixepoch() WHERE id=NEW.id;
 INSERT INTO pay_events(id,kind,order_id) VALUES(lower(hex(randomblob(16))),'order.fulfilled',NEW.id);
END;
