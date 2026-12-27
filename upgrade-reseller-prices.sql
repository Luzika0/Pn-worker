-- Apply once after upgrade-reseller-calendar.sql and before deploying. Safe to repeat.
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
CREATE INDEX IF NOT EXISTS reseller_usage_by_day ON business_reseller_daily(owner,day);
