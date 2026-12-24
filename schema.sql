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
