-- Run after the reseller and Business migrations. Safe to repeat.
-- Only checkouts created by the monthly Worker have an intent.
-- Pre-upgrade orders keep their original lifetime terms, including pending QRs.
CREATE TABLE IF NOT EXISTS reseller_intents (
 order_id TEXT PRIMARY KEY REFERENCES reseller_orders(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('new','renew','credit')),
 previous_id TEXT, CHECK((kind='renew')=(previous_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS reseller_pending_term ON reseller_intents(previous_id);
CREATE TABLE IF NOT EXISTS reseller_periods (
 id TEXT PRIMARY KEY, root_id TEXT NOT NULL REFERENCES reseller_orders(id) ON DELETE CASCADE,
 previous_id TEXT UNIQUE, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK(ends_at>starts_at),
 anchor_day INTEGER NOT NULL CHECK(anchor_day BETWEEN 1 AND 31),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 unit_cents INTEGER NOT NULL CHECK(unit_cents BETWEEN 1 AND 100000),
 method TEXT NOT NULL CHECK(method IN ('new','renew','credit','auto')),
 charged_at INTEGER NOT NULL, CHECK((method='new')=(previous_id IS NULL)),
 CHECK(previous_id IS NOT NULL OR root_id=id)
);
CREATE INDEX IF NOT EXISTS reseller_term_root ON reseller_periods(root_id,ends_at);
CREATE INDEX IF NOT EXISTS reseller_due ON reseller_periods(ends_at);
CREATE TABLE IF NOT EXISTS reseller_autopay (
 root_id TEXT PRIMARY KEY REFERENCES reseller_orders(id) ON DELETE CASCADE,
 max_cents INTEGER NOT NULL CHECK(max_cents BETWEEN 1 AND 100000)
);
-- Renewal QR payments add credit and consume it in the same transaction.
-- If another payment already renewed that period, the money remains available.
CREATE VIEW IF NOT EXISTS reseller_wallet AS
 SELECT s.owner,s.enabled,
 coalesce((SELECT sum(o.quantity*o.unit_cents) FROM reseller_orders o JOIN reseller_intents i ON i.order_id=o.id
  WHERE o.owner=s.owner AND o.paid_at IS NOT NULL AND i.kind IN ('credit','renew')),0) -
 coalesce((SELECT sum(p.quantity*p.unit_cents) FROM reseller_orders o JOIN reseller_periods p ON p.root_id=o.id
  WHERE o.owner=s.owner AND p.previous_id IS NOT NULL),0) AS credit_cents
 FROM portal_resellers s;
CREATE VIEW IF NOT EXISTS reseller_terms AS
 SELECT p.*,o.owner,a.max_cents FROM reseller_periods p JOIN reseller_orders o ON o.id=p.root_id
 LEFT JOIN reseller_autopay a ON a.root_id=p.root_id
 WHERE NOT EXISTS(SELECT 1 FROM reseller_periods n WHERE n.previous_id=p.id);
CREATE VIEW IF NOT EXISTS reseller_capacity AS
 SELECT s.owner,s.enabled,
 coalesce((SELECT sum(o.quantity+o.quantity/10) FROM reseller_orders o
   WHERE o.owner=s.owner AND o.paid_at IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM reseller_intents i WHERE i.order_id=o.id)),0) AS lifetime,
 coalesce((SELECT sum(p.quantity+p.quantity/10) FROM reseller_orders o JOIN reseller_periods p ON p.root_id=o.id
   WHERE o.owner=s.owner AND p.starts_at<=unixepoch() AND p.ends_at>unixepoch()),0) AS monthly
 FROM portal_resellers s;
-- Count paused allocations and let existing leases drain after removal.
CREATE INDEX IF NOT EXISTS reseller_priority ON reseller_customers(owner,created_at);
CREATE VIEW IF NOT EXISTS reseller_demand AS
 SELECT c.owner,c.uuid,c.created_at,c.rowid AS seq,c.ip_limit FROM reseller_customers c
 WHERE (c.deleted_at IS NULL AND (c.expires_at IS NULL OR c.expires_at>unixepoch()))
 OR ((c.deleted_at>unixepoch()-31 OR (c.deleted_at IS NULL AND c.expires_at BETWEEN unixepoch()-31 AND unixepoch()))
    AND EXISTS(SELECT 1 FROM vpn_leases l WHERE l.uuid=c.uuid AND l.spent IS NULL AND l.deadline>unixepoch()));
DROP VIEW IF EXISTS reseller_balance;
CREATE VIEW IF NOT EXISTS reseller_balance AS
 SELECT s.owner,s.enabled,s.lifetime+s.monthly AS purchased,
 coalesce((SELECT sum(d.ip_limit) FROM reseller_demand d WHERE d.owner=s.owner),0) AS allocated
 FROM reseller_capacity s;
-- Oldest assignments retain capacity first. Keep the original limits for restoration.
CREATE VIEW IF NOT EXISTS reseller_assignments AS
 SELECT c.*,s.enabled,s.lifetime,s.monthly,coalesce((
   SELECT sum(d.ip_limit) FROM reseller_demand d WHERE d.owner=c.owner
    AND (d.created_at,d.seq)<(c.created_at,c.rowid)),0) AS prior_slots
 FROM reseller_customers c JOIN reseller_capacity s ON s.owner=c.owner WHERE c.deleted_at IS NULL;
CREATE VIEW IF NOT EXISTS reseller_funding AS
 SELECT a.*,min(a.ip_limit,max(0,a.lifetime+a.monthly-a.prior_slots)) AS funded
 FROM reseller_assignments a;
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
 SELECT c.uuid,c.revision,CASE WHEN c.enabled=1 AND c.funded>0 THEN c.blocked ELSE 1 END,
   min(coalesce(c.expires_at,253402300799),coalesce((
     SELECT min(p.ends_at) FROM reseller_orders o JOIN reseller_periods p ON p.root_id=o.id
     WHERE o.owner=c.owner AND p.ends_at BETWEEN unixepoch()+1 AND unixepoch()+30
       AND c.prior_slots+c.funded>c.lifetime+coalesce((
         SELECT sum(f.quantity+f.quantity/10) FROM reseller_orders r JOIN reseller_periods f ON f.root_id=r.id
         WHERE r.owner=c.owner AND f.starts_at<=p.ends_at AND f.ends_at>p.ends_at),0)
   ),253402300799)),1,64,max(1,c.funded),c.quota_bytes
 FROM reseller_funding c;
DROP VIEW IF EXISTS business_sales;
CREATE VIEW IF NOT EXISTS business_sales AS
 SELECT 'plan' AS kind,id,telegram_sub AS owner,amount_cents AS cents,paid_at,plan_id AS item,0 AS slots
 FROM portal_checkouts WHERE environment='live' AND state='paid' AND paid_at IS NOT NULL
 UNION ALL
 SELECT 'slots',o.id,o.owner,o.quantity*o.unit_cents,o.paid_at,
   CASE WHEN i.kind IN ('renew','credit') AND p.id IS NULL THEN 'credit' ELSE 'slots' END,
   CASE WHEN i.kind IN ('renew','credit') AND p.id IS NULL THEN 0 ELSE o.quantity+o.quantity/10 END
 FROM reseller_orders o LEFT JOIN reseller_intents i ON i.order_id=o.id
 LEFT JOIN reseller_periods p ON p.id=o.id WHERE o.paid_at IS NOT NULL;
