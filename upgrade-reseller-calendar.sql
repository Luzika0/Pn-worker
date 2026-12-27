-- Apply after upgrade-reseller-monthly.sql. Safe to repeat.
-- Active legacy purchases keep at least their paid-through time. Only
-- the final term moves forward to the first midnight in Cambodia.
CREATE TABLE IF NOT EXISTS reseller_cutover AS SELECT unixepoch() AS installed;
CREATE TABLE IF NOT EXISTS reseller_wallet_rules (
 owner TEXT PRIMARY KEY REFERENCES portal_resellers(owner) ON DELETE CASCADE,
 max_cents INTEGER NOT NULL CHECK(max_cents BETWEEN 1 AND 100000)
);
CREATE TABLE IF NOT EXISTS reseller_debits (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES portal_resellers(owner) ON DELETE CASCADE,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 unit_cents INTEGER NOT NULL CHECK(unit_cents BETWEEN 1 AND 100000),
 method TEXT NOT NULL CHECK(method IN ('buy','renew','qr','auto')),
 starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK(ends_at>starts_at), charged_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reseller_wallet_period ON reseller_debits(owner,ends_at,method);
CREATE INDEX IF NOT EXISTS reseller_recent_debits ON reseller_debits(charged_at);
CREATE VIEW IF NOT EXISTS reseller_clock AS
 SELECT unixepoch() AS observed,
   unixepoch('now','+7 hours','start of month','-7 hours') AS first_day,
   unixepoch('now','+7 hours','start of month','+1 month','-7 hours') AS following;
DROP VIEW IF EXISTS reseller_wallet;
CREATE VIEW IF NOT EXISTS reseller_wallet AS
 SELECT s.owner,s.enabled,
 coalesce((SELECT sum(o.quantity*o.unit_cents) FROM reseller_orders o JOIN reseller_intents i ON i.order_id=o.id
  WHERE o.owner=s.owner AND o.paid_at IS NOT NULL AND i.kind IN ('credit','renew')),0) -
 coalesce((SELECT sum(p.quantity*p.unit_cents) FROM reseller_orders o JOIN reseller_periods p ON p.root_id=o.id
  WHERE o.owner=s.owner AND p.previous_id IS NOT NULL),0) -
 coalesce((SELECT sum(d.quantity*d.unit_cents) FROM reseller_debits d WHERE d.owner=s.owner),0) AS credit_cents
 FROM portal_resellers s;
CREATE VIEW IF NOT EXISTS reseller_coverage AS
 SELECT o.owner,p.starts_at,p.quantity,p.quantity+p.quantity/10 AS slots,
   CASE WHEN p.ends_at<=(SELECT installed FROM reseller_cutover)
          OR EXISTS(SELECT 1 FROM reseller_periods n WHERE n.previous_id=p.id) THEN p.ends_at
        ELSE unixepoch(p.ends_at-1,'unixepoch','+7 hours','start of month','+1 month','-7 hours') END AS ends_at
 FROM reseller_orders o JOIN reseller_periods p ON p.root_id=o.id;
-- The old month and its replacement must never be added together in grace.
-- New purchases are independent of unpaid IPs carried from last month.
CREATE VIEW IF NOT EXISTS reseller_cycle AS
 SELECT s.owner,s.enabled,k.observed,k.first_day,k.following,
 coalesce((SELECT sum(o.quantity+o.quantity/10) FROM reseller_orders o
   WHERE o.owner=s.owner AND o.paid_at IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM reseller_intents i WHERE i.order_id=o.id)),0) AS lifetime,
 coalesce((SELECT sum(p.slots) FROM reseller_coverage p WHERE p.owner=s.owner
   AND p.ends_at=k.first_day),0) +
 coalesce((SELECT sum(d.quantity+d.quantity/10) FROM reseller_debits d WHERE d.owner=s.owner
   AND d.ends_at=k.first_day AND d.method='buy'),0) +
 coalesce((SELECT sum(d.quantity)+sum(d.quantity)/10 FROM reseller_debits d WHERE d.owner=s.owner
   AND d.ends_at=k.first_day AND d.method<>'buy'),0) AS carried,
 coalesce((SELECT sum(p.slots) FROM reseller_coverage p WHERE p.owner=s.owner
   AND p.starts_at<=k.observed AND p.ends_at>k.observed),0) +
 coalesce((SELECT sum(d.quantity+d.quantity/10) FROM reseller_debits d WHERE d.owner=s.owner
   AND d.ends_at=k.following AND d.method='buy'),0) AS additions,
 coalesce((SELECT sum(d.quantity)+sum(d.quantity)/10 FROM reseller_debits d WHERE d.owner=s.owner
   AND d.ends_at=k.following AND d.method<>'buy'),0) AS renewed
 FROM portal_resellers s CROSS JOIN reseller_clock k;
DROP VIEW IF EXISTS reseller_capacity;
CREATE VIEW IF NOT EXISTS reseller_capacity AS
 SELECT owner,enabled,lifetime,first_day,observed,additions+renewed AS confirmed,
   additions+max(renewed,CASE WHEN observed<first_day+172800 THEN carried ELSE 0 END) AS monthly
 FROM reseller_cycle;
-- A seller has one combined invoice per calendar month. A partial payment
-- reduces the outstanding quantity and does not erase the rest of the bill.
CREATE VIEW IF NOT EXISTS reseller_invoices AS
 SELECT s.owner,k.observed,dates.due_at,
   coalesce((SELECT sum(p.quantity) FROM reseller_coverage p
     WHERE p.owner=s.owner AND p.ends_at=dates.due_at),0) +
   coalesce((SELECT sum(d.quantity) FROM reseller_debits d WHERE d.owner=s.owner AND d.ends_at=dates.due_at),0) AS quantity,
   coalesce((SELECT sum(d.quantity) FROM reseller_debits d
     WHERE d.owner=s.owner AND d.starts_at=dates.due_at AND d.method<>'buy'),0) AS paid
 FROM portal_resellers s CROSS JOIN reseller_clock k CROSS JOIN (
   SELECT first_day AS due_at FROM reseller_clock UNION ALL SELECT following FROM reseller_clock
   UNION ALL SELECT unixepoch(following,'unixepoch','+7 hours','+1 month','-7 hours') FROM reseller_clock
   UNION ALL SELECT unixepoch(following,'unixepoch','+7 hours','+2 months','-7 hours') FROM reseller_clock
 ) dates;
DROP VIEW IF EXISTS reseller_assignments;
CREATE VIEW IF NOT EXISTS reseller_assignments AS
 SELECT c.*,s.enabled,s.lifetime,s.monthly,s.confirmed,s.first_day,s.observed,coalesce((
   SELECT sum(d.ip_limit) FROM reseller_demand d WHERE d.owner=c.owner
    AND (d.created_at,d.seq)<(c.created_at,c.rowid)),0) AS prior_slots
 FROM reseller_customers c JOIN reseller_capacity s ON s.owner=c.owner WHERE c.deleted_at IS NULL;
DROP VIEW IF EXISTS reseller_funding;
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
   min(coalesce(c.expires_at,253402300799),CASE WHEN c.observed<c.first_day+172800
     AND c.prior_slots+c.funded>c.lifetime+c.confirmed THEN c.first_day+172800 ELSE 253402300799 END),
   1,64,max(1,c.funded),c.quota_bytes
 FROM reseller_funding c;
DROP VIEW IF EXISTS business_sales;
CREATE VIEW IF NOT EXISTS business_sales AS
 SELECT 'plan' AS kind,id,telegram_sub AS owner,amount_cents AS cents,paid_at,plan_id AS item,0 AS slots
 FROM portal_checkouts WHERE environment='live' AND state='paid' AND paid_at IS NOT NULL
 UNION ALL
 SELECT 'slots',o.id,o.owner,o.quantity*o.unit_cents,o.paid_at,
   CASE WHEN i.kind IN ('renew','credit') AND p.id IS NULL AND d.id IS NULL THEN 'credit' WHEN d.method='qr' THEN 'renewal' ELSE 'slots' END,
   CASE WHEN i.kind IN ('renew','credit') AND p.id IS NULL AND d.id IS NULL THEN 0 WHEN d.method='qr' THEN o.quantity ELSE o.quantity+o.quantity/10 END
 FROM reseller_orders o LEFT JOIN reseller_intents i ON i.order_id=o.id
 LEFT JOIN reseller_periods p ON p.id=o.id LEFT JOIN reseller_debits d ON d.id=o.id WHERE o.paid_at IS NOT NULL;
