-- Additive upgrade. A checkout keeps its original list price and immutable discount.
CREATE TABLE IF NOT EXISTS portal_coupons (
 code TEXT PRIMARY KEY, plan TEXT NOT NULL CHECK(plan IN ('all','14d','1m','3m')),
 cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 398),
 max_uses INTEGER NOT NULL CHECK(max_uses BETWEEN 1 AND 100000),
 expires_at INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_coupon_orders (
 order_id TEXT PRIMARY KEY REFERENCES portal_checkouts(id) ON DELETE CASCADE,
 code TEXT NOT NULL REFERENCES portal_coupons(code), discount INTEGER NOT NULL CHECK(discount>0)
);
CREATE INDEX IF NOT EXISTS coupon_usage ON portal_coupon_orders(code);
CREATE VIEW IF NOT EXISTS portal_coupon_usage AS
 SELECT o.code,c.telegram_sub,c.state,o.discount
 FROM portal_coupon_orders o JOIN portal_checkouts c ON c.id=o.order_id JOIN portal_khpay k ON k.order_id=c.id
 WHERE c.state='paid' OR (k.closed IS NULL AND (k.transaction_id IS NOT NULL OR k.expires_at>unixepoch()));
CREATE TABLE IF NOT EXISTS portal_referral_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 inviter_days INTEGER NOT NULL CHECK(inviter_days BETWEEN 1 AND 90),
 friend_days INTEGER NOT NULL CHECK(friend_days BETWEEN 1 AND 90),
 revision INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_invitations (
 owner TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 code TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_referrals (
 friend TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 inviter TEXT NOT NULL REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 inviter_days INTEGER NOT NULL, friend_days INTEGER NOT NULL,
 accepted_at INTEGER NOT NULL, paid_order TEXT UNIQUE REFERENCES portal_checkouts(id) ON DELETE CASCADE,
 CHECK(friend<>inviter)
);
CREATE INDEX IF NOT EXISTS referral_owner ON portal_referrals(inviter,paid_order);
CREATE TABLE IF NOT EXISTS portal_day_rewards (
 owner TEXT NOT NULL REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 source_order TEXT NOT NULL REFERENCES portal_checkouts(id) ON DELETE CASCADE,
 days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 90), applied_at INTEGER,
 PRIMARY KEY(owner,source_order)
);
CREATE TRIGGER IF NOT EXISTS portal_pair_reward AFTER UPDATE OF paid_order ON portal_referrals
 WHEN OLD.paid_order IS NULL AND NEW.paid_order IS NOT NULL BEGIN
 INSERT INTO portal_day_rewards(owner,source_order,days)
 VALUES(NEW.inviter,NEW.paid_order,NEW.inviter_days),(NEW.friend,NEW.paid_order,NEW.friend_days);
END;
CREATE TRIGGER IF NOT EXISTS portal_extend_reward AFTER UPDATE OF applied_at ON portal_day_rewards
 WHEN OLD.applied_at IS NULL AND NEW.applied_at IS NOT NULL BEGIN
 UPDATE portal_managed SET expires_at=expires_at+NEW.days*86400,revision=revision+1,sync_attempt_at=0
 WHERE telegram_sub=NEW.owner AND blocked=0 AND plan_id<>'trial' AND expires_at>NEW.applied_at;
END;
CREATE VIEW IF NOT EXISTS portal_net_sales AS
 SELECT s.kind,s.id,s.owner,s.cents-coalesce(o.discount,0) AS cents,s.paid_at,s.item,s.slots
 FROM business_sales s LEFT JOIN portal_coupon_orders o ON s.kind='plan' AND o.order_id=s.id;
CREATE VIEW IF NOT EXISTS portal_priced AS
 SELECT c.id,c.telegram_sub,c.plan_id,c.environment,c.state,c.created_at,c.checked_at,c.paid_at,
   c.amount_cents AS list_cents,c.amount_cents-coalesce(o.discount,0) AS amount_cents,o.code AS coupon
 FROM portal_checkouts c LEFT JOIN portal_coupon_orders o ON o.order_id=c.id;
