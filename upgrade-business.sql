-- Run after the trial, reseller, reseller request and egress upgrades.
-- All monetary values are integer USD cents. Reporting dates use Cambodia time.
CREATE TABLE IF NOT EXISTS business_costs (
 month TEXT PRIMARY KEY, cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 1000000000),
 updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS business_plan_paid ON portal_checkouts(paid_at) WHERE state='paid' AND environment='live';
CREATE INDEX IF NOT EXISTS business_slots_paid ON reseller_orders(paid_at) WHERE paid_at IS NOT NULL;
CREATE VIEW IF NOT EXISTS business_sales AS
 SELECT 'plan' AS kind,id,telegram_sub AS owner,amount_cents AS cents,paid_at,plan_id AS item,0 AS slots
 FROM portal_checkouts WHERE environment='live' AND state='paid' AND paid_at IS NOT NULL
 UNION ALL
 SELECT 'slots',id,owner,quantity*unit_cents,paid_at,'slots',quantity+CAST(quantity/10 AS INTEGER)
 FROM reseller_orders WHERE paid_at IS NOT NULL;

-- Count actual payload once at settlement, never the upfront reservation.
CREATE TABLE IF NOT EXISTS business_reseller_daily (
 day TEXT NOT NULL, owner TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>=0),
 PRIMARY KEY(day,owner)
) WITHOUT ROWID;
CREATE TRIGGER IF NOT EXISTS business_reseller_settled AFTER UPDATE OF spent ON vpn_leases
WHEN OLD.spent IS NULL AND NEW.spent>0 BEGIN
 INSERT INTO business_reseller_daily(day,owner,bytes)
 SELECT date('now','+7 hours'),owner,NEW.spent FROM reseller_customers WHERE uuid=NEW.uuid
 ON CONFLICT(day,owner) DO UPDATE SET bytes=bytes+excluded.bytes;
END;

-- No message bodies, bot credentials or raw pairing codes are persisted.
CREATE TABLE IF NOT EXISTS telegram_pairing (
 chat TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS telegram_links (
 owner TEXT PRIMARY KEY, chat TEXT NOT NULL, linked_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS telegram_one_member ON telegram_links(chat) WHERE owner<>'admin';
CREATE TABLE IF NOT EXISTS telegram_delivery (
 owner TEXT NOT NULL, event TEXT NOT NULL, attempts INTEGER NOT NULL, retry_at INTEGER NOT NULL,
 sent_at INTEGER, created_at INTEGER NOT NULL, PRIMARY KEY(owner,event)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS telegram_history ON telegram_delivery(created_at);
CREATE INDEX IF NOT EXISTS telegram_renewals ON portal_managed(expires_at) WHERE blocked=0;
CREATE INDEX IF NOT EXISTS telegram_starts ON portal_trial_terms(started_at) WHERE epoch>0;
CREATE INDEX IF NOT EXISTS telegram_new_members ON portal_members(created_at);
