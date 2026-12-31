-- Apply once after upgrade-pncam-pay.sql. Reapplying preserves observations.
-- Observations describe the public UI only. They never authorize automatic fulfillment.
CREATE TABLE IF NOT EXISTS pay_link_checks (
 merchant TEXT PRIMARY KEY REFERENCES pay_merchants(id),
 reachable INTEGER NOT NULL CHECK(reachable IN(0,1)),
 amount_entry INTEGER NOT NULL CHECK(amount_entry IN (0,1)),
 currency TEXT NOT NULL CHECK(currency IN ('USD','unknown')),
 actor TEXT NOT NULL, observed INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pay_by_merchant ON pay_orders(merchant,mode,created);
CREATE INDEX IF NOT EXISTS pay_sample_time ON pay_samples(at);
CREATE UNIQUE INDEX IF NOT EXISTS pay_single_probe ON pay_orders(owner)
 WHERE substr(owner,1,10)='key:probe:' AND state IN ('created','pending','requires_review');
