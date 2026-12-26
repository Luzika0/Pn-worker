-- Apply after upgrade-trials.sql and upgrade-khpay.sql. Reapplying preserves orders and accounts.
-- A reseller is an existing Telegram user. Only an administrator can enroll one.
CREATE TABLE IF NOT EXISTS portal_resellers (
 owner TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reseller_pricing (
 id INTEGER PRIMARY KEY CHECK(id=1), cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000),
 revision INTEGER NOT NULL CHECK(revision>0)
);
CREATE TABLE IF NOT EXISTS reseller_orders (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES portal_resellers(owner),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 unit_cents INTEGER NOT NULL CHECK(unit_cents BETWEEN 1 AND 100000),
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 transaction_id TEXT UNIQUE, paid_at INTEGER, checked_at INTEGER NOT NULL DEFAULT 0,
 closed TEXT CHECK(closed IN ('failed','cancelled','expired')),
 CHECK(paid_at IS NULL OR transaction_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS reseller_orders_by_owner ON reseller_orders(owner,paid_at,created_at);
CREATE INDEX IF NOT EXISTS reseller_pending ON reseller_orders(paid_at,closed,checked_at);
CREATE TABLE IF NOT EXISTS reseller_customers (
 uuid TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, owner TEXT NOT NULL REFERENCES portal_resellers(owner),
 name TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER,
 ip_limit INTEGER NOT NULL CHECK(ip_limit BETWEEN 1 AND 65535),
 quota_bytes INTEGER NOT NULL CHECK(quota_bytes>=0),
 revision INTEGER NOT NULL DEFAULT 1, blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0,1)),
 deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS reseller_members ON reseller_customers(owner,deleted_at,expires_at);
CREATE TRIGGER IF NOT EXISTS reseller_tx_reserved BEFORE UPDATE OF transaction_id ON portal_khpay
WHEN NEW.transaction_id IS NOT NULL AND EXISTS(SELECT 1 FROM reseller_orders WHERE transaction_id=NEW.transaction_id) BEGIN
 SELECT RAISE(ABORT,'Payment already registered');
END;
CREATE TRIGGER IF NOT EXISTS reseller_uuid_reserved BEFORE INSERT ON vpn_manual
WHEN EXISTS(SELECT 1 FROM reseller_customers WHERE uuid=NEW.uuid) BEGIN
 SELECT RAISE(ABORT,'UUID already used');
END;
-- Settled orders ARE the balance ledger. A replay cannot grant a second credit.
-- A disabled customer keeps its allocation. A deleted customer's existing
-- reservations drain before the corresponding capacity can be reused.
CREATE VIEW IF NOT EXISTS reseller_balance AS
 SELECT s.owner,s.enabled,
 coalesce((SELECT sum(o.quantity+CAST(o.quantity/10 AS INTEGER)) FROM reseller_orders o
   WHERE o.owner=s.owner AND o.paid_at IS NOT NULL),0) AS purchased,
 coalesce((SELECT sum(CASE WHEN c.deleted_at IS NULL AND (c.expires_at IS NULL OR c.expires_at>unixepoch())
   THEN c.ip_limit ELSE 0 END) FROM reseller_customers c WHERE c.owner=s.owner
   AND c.deleted_at IS NULL),0) +
 coalesce((SELECT sum(d.ip_limit) FROM reseller_customers d WHERE d.owner=s.owner AND (d.deleted_at>unixepoch()-31 OR (d.deleted_at IS NULL AND d.expires_at BETWEEN unixepoch()-31 AND unixepoch())) AND EXISTS(SELECT 1 FROM vpn_leases l WHERE l.uuid=d.uuid
   AND l.spent IS NULL AND l.deadline>unixepoch())),0) AS allocated
 FROM portal_resellers s;
DROP VIEW IF EXISTS vpn_access;
CREATE VIEW IF NOT EXISTS vpn_access AS
 SELECT m.uuid,m.revision,m.blocked,m.expires_at,m.quota_epoch,64 AS connection_limit,
   CASE WHEN m.plan_id='trial' THEN 1 ELSE coalesce(c.paid_ip_limit,3) END AS ip_limit,
   CASE WHEN m.plan_id='trial' THEN coalesce(t.quota_bytes,30000000000) ELSE 0 END AS quota_bytes
 FROM portal_managed m LEFT JOIN portal_member_controls c ON c.telegram_sub=m.telegram_sub
 LEFT JOIN portal_trial_terms t ON t.telegram_sub=m.telegram_sub AND t.epoch=m.quota_epoch
 UNION ALL
 SELECT uuid,revision,blocked,
   CASE WHEN validity_days=0 THEN 253402300799 ELSE coalesce(first_used,unixepoch())+validity_days*86400 END,
   1,connection_limit,ip_limit,quota_bytes
 FROM vpn_manual WHERE deleted_at IS NULL
 UNION ALL
 SELECT c.uuid,c.revision,CASE WHEN s.enabled=1 THEN c.blocked ELSE 1 END,
   coalesce(c.expires_at,253402300799),1,64,c.ip_limit,c.quota_bytes
 FROM reseller_customers c JOIN portal_resellers s ON s.owner=c.owner
 WHERE c.deleted_at IS NULL;
