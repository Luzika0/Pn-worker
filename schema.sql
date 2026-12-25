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
CREATE TRIGGER IF NOT EXISTS portal_settle_live_checkout
AFTER UPDATE OF state ON portal_checkouts
WHEN OLD.state='pending' AND NEW.state='paid' AND NEW.environment='live'
BEGIN
  INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at)
  VALUES(NEW.telegram_sub,NEW.candidate_uuid,NEW.plan_id,NEW.paid_at+
     CASE NEW.plan_id WHEN '14d' THEN 1209600 WHEN '1m' THEN 2592000 WHEN '3m' THEN 7776000 END)
  ON CONFLICT(telegram_sub) DO UPDATE SET
    expires_at=MAX(NEW.paid_at,CASE WHEN portal_managed.plan_id<>'trial' THEN portal_managed.expires_at ELSE 0 END)+
      CASE NEW.plan_id WHEN '14d' THEN 1209600 WHEN '1m' THEN 2592000 WHEN '3m' THEN 7776000 END,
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
 ON CONFLICT(uuid,epoch) DO UPDATE SET used=used+NEW.budget;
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
CREATE VIEW IF NOT EXISTS vpn_access AS
 SELECT m.uuid,m.revision,m.blocked,m.expires_at,m.quota_epoch,64 AS connection_limit,
   CASE WHEN m.plan_id='trial' THEN 1 ELSE coalesce(c.paid_ip_limit,3) END AS ip_limit,
   CASE WHEN m.plan_id='trial' THEN 30000000000 ELSE 0 END AS quota_bytes
 FROM portal_managed m LEFT JOIN portal_member_controls c ON c.telegram_sub=m.telegram_sub
 UNION ALL
 SELECT uuid,revision,blocked,
   CASE WHEN validity_days=0 THEN 253402300799 ELSE coalesce(first_used,unixepoch())+validity_days*86400 END,
   1,connection_limit,ip_limit,quota_bytes
 FROM vpn_manual WHERE deleted_at IS NULL;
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
