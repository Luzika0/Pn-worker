-- Independent portal database. Never place this schema in the existing VPN database.
CREATE TABLE IF NOT EXISTS portal_members (
  telegram_sub TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  vpn_uuid TEXT UNIQUE,
  plan_id TEXT CHECK(plan_id IS NULL OR plan_id IN ('14d','1m','3m')),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_sessions (
  token_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('admin','user')),
  subject TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_sessions_expiry ON portal_sessions(expires_at);
CREATE TABLE IF NOT EXISTS portal_login_limits (
  key TEXT PRIMARY KEY,
  bucket INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_oidc (
  state_hash TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_orders (
  id TEXT PRIMARY KEY,
  callback_hash TEXT NOT NULL,
  telegram_sub TEXT NOT NULL REFERENCES portal_members(telegram_sub),
  plan_id TEXT NOT NULL CHECK(plan_id IN ('14d','1m','3m')),
  amount_cents INTEGER NOT NULL CHECK(amount_cents IN(89,149,399)),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK(currency='USD'),
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN('pending','paid_sandbox')),
  environment TEXT NOT NULL DEFAULT 'sandbox' CHECK(environment='sandbox'),
  created_at INTEGER NOT NULL,
  checked_at INTEGER NOT NULL DEFAULT 0,
  paid_at INTEGER
);
CREATE INDEX IF NOT EXISTS portal_orders_member ON portal_orders(telegram_sub,created_at);


-- Additive migration: keep the earlier sandbox-only portal_orders table intact.
-- New checkout rows are environment-bound and contain a candidate UUID.
CREATE TABLE IF NOT EXISTS portal_checkouts (
  id TEXT PRIMARY KEY,
  callback_hash TEXT NOT NULL,
  telegram_sub TEXT NOT NULL REFERENCES portal_members(telegram_sub),
  candidate_uuid TEXT NOT NULL UNIQUE,
  plan_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid_sandbox','paid')),
  created_at INTEGER NOT NULL,
  checked_at INTEGER NOT NULL DEFAULT 0,
  paid_at INTEGER,
  CHECK ((plan_id='14d' AND amount_cents=89) OR (plan_id='1m' AND amount_cents=149) OR (plan_id='3m' AND amount_cents=399)),
  CHECK (state='pending' OR (state='paid_sandbox' AND environment='sandbox') OR (state='paid' AND environment='live')),
  CHECK ((state='pending' AND paid_at IS NULL) OR (state<>'pending' AND paid_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS portal_checkouts_member ON portal_checkouts(telegram_sub,created_at);
CREATE INDEX IF NOT EXISTS portal_checkouts_pending ON portal_checkouts(environment,state,checked_at);
CREATE TABLE IF NOT EXISTS portal_managed (
  telegram_sub TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub),
  uuid TEXT NOT NULL UNIQUE,
  plan_id TEXT NOT NULL CHECK(plan_id IN ('trial','14d','1m','3m')),
  expires_at INTEGER NOT NULL,
  trial_retry_at INTEGER NOT NULL DEFAULT 0,
  quota_epoch INTEGER NOT NULL DEFAULT 1,
  blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  synced_revision INTEGER NOT NULL DEFAULT 0,
  sync_attempt_at INTEGER NOT NULL DEFAULT 0,
  CHECK (synced_revision<=revision)
);
-- Durable, exactly-once entitlement update in the same transaction as settlement.
-- Sandbox settlement cannot grant access. The conditional state transition is
-- performed only after an independent provider verification by the Worker.
-- Stamp newly created monthly orders. Pending pre-upgrade QRs still grant
-- the 30 days originally quoted. Reapplying the migration preserves both.
CREATE TABLE IF NOT EXISTS portal_calendar_orders (
  order_id TEXT PRIMARY KEY REFERENCES portal_checkouts(id) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS portal_stamp_month
AFTER INSERT ON portal_checkouts WHEN NEW.plan_id='1m' AND NEW.environment='live'
BEGIN
  INSERT INTO portal_calendar_orders(order_id) VALUES(NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS portal_settle_live_checkout
AFTER UPDATE OF state ON portal_checkouts
WHEN OLD.state='pending' AND NEW.state='paid' AND NEW.environment='live'
BEGIN
  INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at)
  SELECT NEW.telegram_sub,NEW.candidate_uuid,NEW.plan_id,
    CASE NEW.plan_id
      WHEN '14d' THEN base+1209600
      WHEN '3m' THEN base+7776000
      WHEN '1m' THEN CASE WHEN EXISTS(SELECT 1 FROM portal_calendar_orders WHERE order_id=NEW.id)
        THEN min(
          unixepoch(base,'unixepoch','+7 hours','+1 month','-7 hours'),
          unixepoch(base,'unixepoch','+7 hours','start of month','+2 months','-1 day','-7 hours')+(base+25200)%86400
        )
        ELSE base+2592000 END
    END
  FROM (SELECT max(NEW.paid_at,coalesce((
    SELECT expires_at FROM portal_managed WHERE telegram_sub=NEW.telegram_sub AND plan_id<>'trial'
  ),0)) AS base) WHERE 1
  ON CONFLICT(telegram_sub) DO UPDATE SET
    expires_at=excluded.expires_at,
    plan_id=NEW.plan_id,
    quota_epoch=portal_managed.quota_epoch+1,
    revision=portal_managed.revision+1,
    sync_attempt_at=0;
END;

CREATE TABLE IF NOT EXISTS vpn_meter (
 uuid TEXT NOT NULL, epoch INTEGER NOT NULL, ip TEXT NOT NULL,
 used INTEGER NOT NULL CHECK(used>=0),PRIMARY KEY(uuid,epoch)
);
CREATE TABLE IF NOT EXISTS vpn_leases (
 id TEXT PRIMARY KEY,uuid TEXT NOT NULL,epoch INTEGER NOT NULL,revision INTEGER NOT NULL,
 ip TEXT NOT NULL,deadline INTEGER NOT NULL,budget INTEGER NOT NULL CHECK(budget>0),
 spent INTEGER CHECK(spent BETWEEN 0 AND budget), successor TEXT
);
CREATE INDEX IF NOT EXISTS vpn_active ON vpn_leases(uuid,spent,deadline);
CREATE INDEX IF NOT EXISTS vpn_gc ON vpn_leases(deadline);
CREATE TRIGGER IF NOT EXISTS vpn_reserve AFTER INSERT ON vpn_leases BEGIN
 INSERT INTO vpn_meter(uuid,epoch,ip,used) VALUES(NEW.uuid,NEW.epoch,NEW.ip,NEW.budget)
 ON CONFLICT(uuid,epoch) DO UPDATE SET used=used+NEW.budget,ip=NEW.ip;
END;
CREATE TRIGGER IF NOT EXISTS vpn_refund AFTER UPDATE OF spent ON vpn_leases
WHEN OLD.spent IS NULL AND NEW.spent IS NOT NULL BEGIN
 UPDATE vpn_meter SET used=used-NEW.budget+NEW.spent WHERE uuid=NEW.uuid AND epoch=NEW.epoch;
END;

-- Additive upgrade for existing portal databases. Safe to reapply.
CREATE TABLE IF NOT EXISTS vpn_manual (
 uuid TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL,
 connection_limit INTEGER NOT NULL CHECK(connection_limit BETWEEN 1 AND 65535),
 ip_limit INTEGER NOT NULL CHECK(ip_limit BETWEEN 0 AND 65535),
 validity_days INTEGER NOT NULL CHECK(validity_days BETWEEN 0 AND 36500),
 first_used INTEGER, quota_bytes INTEGER NOT NULL CHECK(quota_bytes>=0),
 blocked INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1,
 deleted_at INTEGER
);
CREATE TABLE IF NOT EXISTS vpn_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), address TEXT NOT NULL, host TEXT NOT NULL
);
-- One row per Telegram member. A NULL override uses the paid plan default.
CREATE TABLE IF NOT EXISTS portal_member_controls (
 telegram_sub TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 paid_ip_limit INTEGER CHECK(paid_ip_limit BETWEEN 1 AND 65535),
 request_kind TEXT CHECK(request_kind IN ('trial','ips')),
 requested_at INTEGER,
 declined INTEGER NOT NULL DEFAULT 0 CHECK(declined IN (0,1))
);
-- A successful grant or payment supersedes any pending trial request.
CREATE TRIGGER IF NOT EXISTS portal_grant_created AFTER INSERT ON portal_managed BEGIN
 UPDATE portal_member_controls SET request_kind=NULL,requested_at=NULL,declined=0
 WHERE telegram_sub=NEW.telegram_sub;
END;
CREATE TRIGGER IF NOT EXISTS portal_grant_changed AFTER UPDATE OF plan_id ON portal_managed BEGIN
 UPDATE portal_member_controls SET request_kind=NULL,requested_at=NULL,declined=0
 WHERE telegram_sub=NEW.telegram_sub AND (request_kind='trial' OR NEW.plan_id='trial');
END;
CREATE TRIGGER IF NOT EXISTS portal_member_linked AFTER UPDATE OF vpn_uuid ON portal_members
WHEN NEW.vpn_uuid IS NOT NULL BEGIN
 UPDATE portal_member_controls SET request_kind=NULL,requested_at=NULL,declined=0
 WHERE telegram_sub=NEW.telegram_sub;
END;
-- One saved offer. The original terms apply until the first admin edit.
CREATE TABLE IF NOT EXISTS portal_trial_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL CHECK(revision>0),
 days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 3650),
 quota_bytes INTEGER NOT NULL CHECK(quota_bytes BETWEEN 100000000 AND 1000000000000000),
 cooldown_days INTEGER NOT NULL CHECK(cooldown_days BETWEEN 0 AND 3650),
 published INTEGER NOT NULL CHECK(published IN (0,1)),
 headline TEXT NOT NULL CHECK(length(headline)<=80),
 headline_km TEXT NOT NULL CHECK(length(headline_km)<=80)
);
CREATE VIEW IF NOT EXISTS portal_trial_current AS
 SELECT revision,days,quota_bytes,cooldown_days,published,headline,headline_km FROM portal_trial_settings
 UNION ALL SELECT 0,3,30000000000,7,1,'','' WHERE NOT EXISTS (SELECT 1 FROM portal_trial_settings);

-- Epoch 0 is a pending request. Positive epochs follow the VPN usage ledger.
CREATE TABLE IF NOT EXISTS portal_trial_terms (
 telegram_sub TEXT NOT NULL REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 epoch INTEGER NOT NULL CHECK(epoch>=0),
 offer_revision INTEGER NOT NULL,
 days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 3650),
 quota_bytes INTEGER NOT NULL CHECK(quota_bytes BETWEEN 100000000 AND 1000000000000000),
 cooldown_days INTEGER NOT NULL CHECK(cooldown_days BETWEEN 0 AND 3650),
 started_at INTEGER, candidate_uuid TEXT,
 PRIMARY KEY(telegram_sub,epoch),
 CHECK(epoch=0 OR (started_at IS NOT NULL AND candidate_uuid IS NOT NULL))
);
CREATE TRIGGER IF NOT EXISTS portal_first_trial_request AFTER INSERT ON portal_member_controls
WHEN NEW.request_kind='trial' AND NEW.declined=0 BEGIN
 INSERT INTO portal_trial_terms(telegram_sub,epoch,offer_revision,days,quota_bytes,cooldown_days)
 SELECT NEW.telegram_sub,0,revision,days,quota_bytes,cooldown_days FROM portal_trial_current;
END;
CREATE TRIGGER IF NOT EXISTS portal_next_trial_request AFTER UPDATE OF request_kind,declined ON portal_member_controls
WHEN NEW.request_kind='trial' AND NEW.declined=0 AND (OLD.request_kind IS NOT 'trial' OR OLD.declined=1) BEGIN
 INSERT INTO portal_trial_terms(telegram_sub,epoch,offer_revision,days,quota_bytes,cooldown_days)
 SELECT NEW.telegram_sub,0,revision,days,quota_bytes,cooldown_days FROM portal_trial_current;
END;
CREATE TRIGGER IF NOT EXISTS portal_clear_trial_request AFTER UPDATE OF request_kind,declined ON portal_member_controls
WHEN NEW.request_kind IS NOT 'trial' OR NEW.declined=1 BEGIN
 DELETE FROM portal_trial_terms WHERE telegram_sub=NEW.telegram_sub AND epoch=0;
END;

-- A request made before this upgrade keeps the original 3/30/7 offer.
CREATE VIEW IF NOT EXISTS portal_trial_choice AS
 SELECT m.telegram_sub,
   CASE WHEN c.telegram_sub IS NULL THEN o.revision ELSE coalesce(t.offer_revision,0) END AS revision,
   CASE WHEN c.telegram_sub IS NULL THEN o.days ELSE coalesce(t.days,3) END AS days,
   CASE WHEN c.telegram_sub IS NULL THEN o.quota_bytes ELSE coalesce(t.quota_bytes,30000000000) END AS quota_bytes,
   CASE WHEN c.telegram_sub IS NULL THEN o.cooldown_days ELSE coalesce(t.cooldown_days,7) END AS cooldown_days
 FROM portal_members m CROSS JOIN portal_trial_current o
 LEFT JOIN portal_member_controls c ON c.telegram_sub=m.telegram_sub AND c.request_kind='trial' AND c.declined=0
 LEFT JOIN portal_trial_terms t ON t.telegram_sub=m.telegram_sub AND t.epoch=0;

-- Grant, expiry, cooldown and saved limits are committed as one write.
CREATE TRIGGER IF NOT EXISTS portal_activate_trial AFTER INSERT ON portal_trial_terms
WHEN NEW.epoch>0 BEGIN
 INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at,trial_retry_at,quota_epoch)
 VALUES(NEW.telegram_sub,NEW.candidate_uuid,'trial',NEW.started_at+86400*NEW.days,
   NEW.started_at+86400*(NEW.days+NEW.cooldown_days),NEW.epoch)
 ON CONFLICT(telegram_sub) DO UPDATE SET
   plan_id='trial',expires_at=excluded.expires_at,trial_retry_at=excluded.trial_retry_at,
   quota_epoch=excluded.quota_epoch,revision=portal_managed.revision+1,sync_attempt_at=0;
END;
-- A reseller is an existing Telegram user. Only an administrator can enroll one.
CREATE TABLE IF NOT EXISTS portal_resellers (
 owner TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reseller_applications (
 owner TEXT PRIMARY KEY REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 request_id TEXT NOT NULL UNIQUE,
 requested_at INTEGER NOT NULL,
 declined_at INTEGER
);
CREATE INDEX IF NOT EXISTS reseller_inbox ON reseller_applications(declined_at,requested_at);
-- Both direct enrollment and application approval resolve the outstanding request.
CREATE TRIGGER IF NOT EXISTS reseller_enrolled AFTER INSERT ON portal_resellers BEGIN
 DELETE FROM reseller_applications WHERE owner=NEW.owner;
END;
CREATE TABLE IF NOT EXISTS reseller_pricing (
 id INTEGER PRIMARY KEY CHECK(id=1), cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000),
 revision INTEGER NOT NULL CHECK(revision>0)
);
-- A NULL override follows the default again. Keep its version to invalidate stale quotes.
CREATE TABLE IF NOT EXISTS reseller_price_overrides (
 owner TEXT PRIMARY KEY REFERENCES portal_resellers(owner) ON DELETE CASCADE,
 cents INTEGER CHECK(cents IS NULL OR cents BETWEEN 1 AND 100000),
 version TEXT NOT NULL, changed_at INTEGER NOT NULL
);
CREATE VIEW IF NOT EXISTS reseller_rates AS
 SELECT s.owner,s.enabled,coalesce(p.cents,g.cents,15) AS cents,p.cents IS NOT NULL AS custom,
   coalesce(g.revision,0) AS default_revision,
   CASE WHEN p.cents IS NOT NULL THEN p.version
        WHEN p.owner IS NOT NULL THEN p.version||':'||coalesce(g.revision,0)
        ELSE coalesce(g.revision,0) END AS revision
 FROM portal_resellers s LEFT JOIN reseller_price_overrides p ON p.owner=s.owner
 LEFT JOIN reseller_pricing g ON g.id=1;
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
CREATE TABLE IF NOT EXISTS reseller_cards (
 handle TEXT PRIMARY KEY REFERENCES reseller_customers(handle) ON DELETE CASCADE,
 token TEXT NOT NULL CHECK(length(token)=64)
);
CREATE TRIGGER IF NOT EXISTS reseller_drop_card AFTER UPDATE OF deleted_at ON reseller_customers
WHEN NEW.deleted_at IS NOT NULL BEGIN
 DELETE FROM reseller_cards WHERE handle=NEW.handle;
END;
CREATE TRIGGER IF NOT EXISTS reseller_uuid_reserved BEFORE INSERT ON vpn_manual
WHEN EXISTS(SELECT 1 FROM reseller_customers WHERE uuid=NEW.uuid) BEGIN
 SELECT RAISE(ABORT,'UUID already used');
END;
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
CREATE VIEW IF NOT EXISTS reseller_terms AS
 SELECT p.*,o.owner,a.max_cents FROM reseller_periods p JOIN reseller_orders o ON o.id=p.root_id
 LEFT JOIN reseller_autopay a ON a.root_id=p.root_id
 WHERE NOT EXISTS(SELECT 1 FROM reseller_periods n WHERE n.previous_id=p.id);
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
-- Count paused allocations and let existing leases drain after removal.
CREATE INDEX IF NOT EXISTS reseller_priority ON reseller_customers(owner,created_at);
CREATE VIEW IF NOT EXISTS reseller_demand AS
 SELECT c.owner,c.uuid,c.created_at,c.rowid AS seq,c.ip_limit FROM reseller_customers c
 WHERE (c.deleted_at IS NULL AND (c.expires_at IS NULL OR c.expires_at>unixepoch()))
 OR ((c.deleted_at>unixepoch()-31 OR (c.deleted_at IS NULL AND c.expires_at BETWEEN unixepoch()-31 AND unixepoch()))
    AND EXISTS(SELECT 1 FROM vpn_leases l WHERE l.uuid=c.uuid AND l.spent IS NULL AND l.deadline>unixepoch()));
CREATE VIEW IF NOT EXISTS reseller_balance AS
 SELECT s.owner,s.enabled,s.lifetime+s.monthly AS purchased,
 coalesce((SELECT sum(d.ip_limit) FROM reseller_demand d WHERE d.owner=s.owner),0) AS allocated
 FROM reseller_capacity s;
-- Oldest assignments retain capacity first. Keep the original limits for restoration.
CREATE VIEW IF NOT EXISTS reseller_assignments AS
 SELECT c.*,s.enabled,s.lifetime,s.monthly,s.confirmed,s.first_day,s.observed,coalesce((
   SELECT sum(d.ip_limit) FROM reseller_demand d WHERE d.owner=c.owner
    AND (d.created_at,d.seq)<(c.created_at,c.rowid)),0) AS prior_slots
 FROM reseller_customers c JOIN reseller_capacity s ON s.owner=c.owner WHERE c.deleted_at IS NULL;
CREATE VIEW IF NOT EXISTS reseller_funding AS
 SELECT a.*,min(a.ip_limit,max(0,a.lifetime+a.monthly-a.prior_slots)) AS funded
 FROM reseller_assignments a;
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
CREATE TRIGGER IF NOT EXISTS vpn_first_use AFTER INSERT ON vpn_leases BEGIN
 UPDATE vpn_manual SET first_used=unixepoch() WHERE uuid=NEW.uuid AND first_used IS NULL;
END;

-- Apply once before upgrading an existing portal. Safe to reapply.
-- Only checkouts with a matching row here may be verified through KHPAY.
CREATE TABLE IF NOT EXISTS portal_khpay (
  order_id TEXT PRIMARY KEY REFERENCES portal_checkouts(id),
  transaction_id TEXT UNIQUE,
  expires_at INTEGER NOT NULL,
  closed TEXT CHECK(closed IN ('failed','expired','cancelled')),
  CHECK(transaction_id IS NULL OR substr(transaction_id,1,4)='txn_')
);
CREATE INDEX IF NOT EXISTS portal_khpay_expiry ON portal_khpay(closed,expires_at);

CREATE TRIGGER IF NOT EXISTS reseller_tx_reserved BEFORE UPDATE OF transaction_id ON portal_khpay
WHEN NEW.transaction_id IS NOT NULL AND EXISTS(SELECT 1 FROM reseller_orders WHERE transaction_id=NEW.transaction_id) BEGIN
 SELECT RAISE(ABORT,'Payment already registered');
END;

-- Additive, idempotent. No IP, account, hostname or payload is retained here.
CREATE TABLE IF NOT EXISTS vpn_traffic_hourly (
 hour INTEGER NOT NULL, route TEXT NOT NULL,
 uploaded INTEGER NOT NULL DEFAULT 0, downloaded INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(hour,route)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS vpn_traffic_alerts (
 period INTEGER NOT NULL, kind TEXT NOT NULL, raised INTEGER NOT NULL,
 PRIMARY KEY(period,kind)
) WITHOUT ROWID;

-- Replace the existing settlement UPDATE with a single statement. The same
-- spent IS NULL guard prevents duplicate metering and duplicate quota refunds.
CREATE VIEW IF NOT EXISTS vpn_settlement AS
 SELECT NULL AS id, NULL AS uuid, NULL AS route, NULL AS uploaded, NULL AS downloaded WHERE 0;
CREATE TRIGGER IF NOT EXISTS vpn_record_settlement
INSTEAD OF INSERT ON vpn_settlement
WHEN EXISTS(SELECT 1 FROM vpn_leases WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL)
BEGIN
 UPDATE vpn_leases SET spent=NEW.uploaded+NEW.downloaded,ip=''
 WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL;
 INSERT INTO vpn_traffic_hourly(hour,route,uploaded,downloaded)
 VALUES(unixepoch()/3600*3600,NEW.route,NEW.uploaded,NEW.downloaded)
 ON CONFLICT(hour,route) DO UPDATE SET uploaded=uploaded+excluded.uploaded,downloaded=downloaded+excluded.downloaded;
END;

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
 SELECT 'slots',o.id,o.owner,o.quantity*o.unit_cents,o.paid_at,
   CASE WHEN i.kind IN ('renew','credit') AND p.id IS NULL AND d.id IS NULL THEN 'credit' WHEN d.method='qr' THEN 'renewal' ELSE 'slots' END,
   CASE WHEN i.kind IN ('renew','credit') AND p.id IS NULL AND d.id IS NULL THEN 0 WHEN d.method='qr' THEN o.quantity ELSE o.quantity+o.quantity/10 END
 FROM reseller_orders o LEFT JOIN reseller_intents i ON i.order_id=o.id
 LEFT JOIN reseller_periods p ON p.id=o.id LEFT JOIN reseller_debits d ON d.id=o.id WHERE o.paid_at IS NOT NULL;

-- Count actual payload once at settlement, never the upfront reservation.
CREATE TABLE IF NOT EXISTS business_reseller_daily (
 day TEXT NOT NULL, owner TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>=0),
 PRIMARY KEY(day,owner)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS reseller_usage_by_day ON business_reseller_daily(owner,day);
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

-- Keep activity separate from VPN credentials. Resolve the current name on read.
CREATE TABLE IF NOT EXISTS reseller_activity (
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL, handle TEXT NOT NULL,
 action TEXT NOT NULL, occurred_at INTEGER NOT NULL,
 ip_limit INTEGER NOT NULL, expires_at INTEGER, quota_bytes INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reseller_activity_recent ON reseller_activity(owner,id DESC);
CREATE TRIGGER IF NOT EXISTS reseller_log_created AFTER INSERT ON reseller_customers BEGIN
 INSERT INTO reseller_activity(owner,handle,action,occurred_at,ip_limit,expires_at,quota_bytes)
 VALUES(NEW.owner,NEW.handle,'Created',unixepoch(),NEW.ip_limit,NEW.expires_at,NEW.quota_bytes);
END;
CREATE TRIGGER IF NOT EXISTS reseller_log_change AFTER UPDATE ON reseller_customers
WHEN NEW.revision<>OLD.revision BEGIN
 INSERT INTO reseller_activity(owner,handle,action,occurred_at,ip_limit,expires_at,quota_bytes)
 VALUES(NEW.owner,NEW.handle,
   CASE WHEN NEW.deleted_at IS NOT NULL THEN 'Deleted'
        WHEN NEW.blocked<>OLD.blocked THEN CASE NEW.blocked WHEN 1 THEN 'Paused' ELSE 'Resumed' END
        WHEN NEW.expires_at>OLD.expires_at THEN 'Renewed'
        WHEN NEW.name<>OLD.name THEN 'Renamed' ELSE 'Updated' END,
   unixepoch(),NEW.ip_limit,NEW.expires_at,NEW.quota_bytes);
END;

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

-- PN-CAM relay fleet. Idempotent, additive. No customer credentials.
CREATE TABLE IF NOT EXISTS pn_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), settings TEXT NOT NULL, revision INTEGER NOT NULL,
 start INTEGER NOT NULL DEFAULT 0, observed INTEGER NOT NULL DEFAULT 0,
 bytes INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pn_nodes (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, host TEXT NOT NULL, region TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','standby','active','drain','revoked')),
 generation INTEGER NOT NULL DEFAULT 1, token_hash TEXT, expires INTEGER, joined INTEGER,
 max_sessions INTEGER NOT NULL, cost INTEGER NOT NULL, allowance INTEGER NOT NULL,
 billing_day INTEGER NOT NULL, mbps INTEGER NOT NULL, weight INTEGER NOT NULL,
 created INTEGER NOT NULL, changed INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 ready INTEGER DEFAULT 0, beat_ms INTEGER DEFAULT 0, checked INTEGER DEFAULT 0, rtt INTEGER,
 cpu INTEGER, ram INTEGER, sessions INTEGER DEFAULT 0, tx INTEGER, rx INTEGER, version TEXT,
 cycle INTEGER DEFAULT 0, used INTEGER DEFAULT 0, speed REAL DEFAULT 0, auto_dns INTEGER DEFAULT 0,
 external INTEGER DEFAULT 0, target TEXT, activated INTEGER DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS pn_active_host ON pn_nodes(host) WHERE state!='revoked';
CREATE TABLE IF NOT EXISTS pn_events (
 event TEXT PRIMARY KEY, node TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pn_event_time ON pn_events(at);
CREATE TABLE IF NOT EXISTS pn_capacity (
 hour INTEGER PRIMARY KEY, mbps REAL NOT NULL, sessions INTEGER NOT NULL, nodes INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pn_requests (
 id TEXT PRIMARY KEY, created INTEGER NOT NULL, cost INTEGER NOT NULL, status TEXT NOT NULL,
 node TEXT UNIQUE, result TEXT
);

-- One D1 statement per final settlement. The original triggers still own
-- refunds, usage, per-reseller reporting and duplicate protection.
CREATE VIEW IF NOT EXISTS vpn_close AS
 SELECT NULL AS id,NULL AS uuid,NULL AS route,NULL AS uploaded,NULL AS downloaded WHERE 0;
CREATE TRIGGER IF NOT EXISTS vpn_finish INSTEAD OF INSERT ON vpn_close
WHEN EXISTS(SELECT 1 FROM vpn_leases WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL)
BEGIN
 INSERT INTO vpn_settlement(id,uuid,route,uploaded,downloaded)
 SELECT NEW.id,NEW.uuid,NEW.route,NEW.uploaded,NEW.downloaded WHERE NEW.route IS NOT NULL;
 UPDATE vpn_leases SET spent=NEW.uploaded+NEW.downloaded,ip=''
 WHERE NEW.route IS NULL AND id=NEW.id AND uuid=NEW.uuid AND spent IS NULL;
 UPDATE vpn_meter SET ip='' WHERE uuid=NEW.uuid AND ip<>'' AND NOT EXISTS
  (SELECT 1 FROM vpn_leases WHERE uuid=NEW.uuid AND spent IS NULL AND deadline>unixepoch());
END;

-- Independent, node-specific credentials. The real VPN UUID stays in D1.
CREATE TABLE IF NOT EXISTS pn_direct_profiles (
 uuid TEXT NOT NULL, node TEXT NOT NULL, generation INTEGER NOT NULL,
 alias TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
 PRIMARY KEY(uuid,node)
);
-- One public-facing display name per seller. Existing links need no rewrite.
CREATE TABLE IF NOT EXISTS reseller_card_settings (
 owner TEXT PRIMARY KEY REFERENCES portal_resellers(owner) ON DELETE CASCADE,
 card_name TEXT NOT NULL CHECK(length(card_name)<=48),
 revision INTEGER NOT NULL CHECK(revision>0)
);
-- Install before deploying the capacity-aware Worker. Safe to run twice.
CREATE TABLE IF NOT EXISTS pn_node_limits (
 node TEXT PRIMARY KEY REFERENCES pn_nodes(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL,
 installed INTEGER NOT NULL CHECK(installed BETWEEN 32 AND 10000)
);

-- Single-use correlation for signed, ordinary-profile WebSocket upgrades.
CREATE TABLE IF NOT EXISTS pn_tcp_handoffs (
 ticket TEXT PRIMARY KEY, node TEXT NOT NULL, generation INTEGER NOT NULL,
 ip TEXT NOT NULL, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_handoffs_expiry ON pn_tcp_handoffs(expires);

-- Short-lived, keyed circuit state for repeated TCP timeouts. No raw addresses.
CREATE TABLE IF NOT EXISTS pn_tcp_retries (
 token TEXT PRIMARY KEY, failures INTEGER NOT NULL, retry INTEGER NOT NULL, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_retry_expiry ON pn_tcp_retries(expires);

-- Short-lived permits only for new TCP handshakes during an extreme burst.
CREATE TABLE IF NOT EXISTS pn_tcp_pending (
 scope TEXT NOT NULL, lease TEXT NOT NULL, expires INTEGER NOT NULL,
 PRIMARY KEY(scope,lease)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_pending_expiry ON pn_tcp_pending(expires);

-- Aggregate diagnostics only. Keep this independent of customer metering.
CREATE TABLE IF NOT EXISTS pn_relay_quality (
 minute INTEGER NOT NULL, node TEXT NOT NULL, generation INTEGER NOT NULL,
 samples INTEGER NOT NULL DEFAULT 0, upgrade_ms INTEGER NOT NULL DEFAULT 0,
 dns_early INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
 early INTEGER NOT NULL DEFAULT 0, switches INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(minute,node,generation)
) WITHOUT ROWID;

-- The route hint key is private to one account, policy and edge location.
CREATE TABLE IF NOT EXISTS pn_udp_retries (
 token TEXT PRIMARY KEY, node TEXT NOT NULL, generation INTEGER NOT NULL,
 hits INTEGER NOT NULL, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_udp_retry_expiry ON pn_udp_retries(expires);
-- Existing vpn_close and vpn_settlement stay intact for rolling upgrades.
CREATE VIEW IF NOT EXISTS vpn_close_fast AS
 SELECT NULL AS id,NULL AS uuid,NULL AS route,NULL AS uploaded,NULL AS downloaded WHERE 0;
CREATE TRIGGER IF NOT EXISTS vpn_finish_fast INSTEAD OF INSERT ON vpn_close_fast
WHEN EXISTS(SELECT 1 FROM vpn_leases WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL)
BEGIN
 UPDATE vpn_leases SET spent=NEW.uploaded+NEW.downloaded,ip=''
 WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL;
 INSERT INTO vpn_traffic_hourly(hour,route,uploaded,downloaded)
 SELECT unixepoch()/3600*3600,NEW.route,NEW.uploaded,NEW.downloaded WHERE NEW.route IS NOT NULL
 ON CONFLICT(hour,route) DO UPDATE SET uploaded=uploaded+excluded.uploaded,downloaded=downloaded+excluded.downloaded;
 UPDATE vpn_meter SET ip='' WHERE uuid=NEW.uuid AND ip<>'' AND NOT EXISTS
  (SELECT 1 FROM vpn_leases WHERE uuid=NEW.uuid AND spent IS NULL AND deadline>unixepoch());
END;
-- Only a sanitized aggregate. No API credentials or request events.
CREATE TABLE IF NOT EXISTS pn_performance_report(
  id INTEGER PRIMARY KEY CHECK(id=1), end INTEGER NOT NULL,
  body TEXT NOT NULL CHECK(json_valid(body) AND length(body) <= 32768)
);
CREATE TABLE IF NOT EXISTS pn_serverless (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL CHECK(revision>0),
 settings TEXT NOT NULL CHECK(json_valid(settings)),
 updated INTEGER NOT NULL
);
