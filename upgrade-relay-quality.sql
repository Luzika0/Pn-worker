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
