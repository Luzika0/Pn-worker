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
