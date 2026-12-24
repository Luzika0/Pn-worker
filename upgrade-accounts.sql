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
CREATE VIEW IF NOT EXISTS vpn_access AS
 SELECT uuid,revision,blocked,expires_at,quota_epoch,64 AS connection_limit,
   CASE WHEN plan_id='trial' THEN 1 ELSE 0 END AS ip_limit,
   CASE WHEN plan_id='trial' THEN 30000000000 ELSE 0 END AS quota_bytes
 FROM portal_managed
 UNION ALL
 SELECT uuid,revision,blocked,
   CASE WHEN validity_days=0 THEN 253402300799 ELSE coalesce(first_used,unixepoch())+validity_days*86400 END,
   1,connection_limit,ip_limit,quota_bytes
 FROM vpn_manual WHERE deleted_at IS NULL;
CREATE TRIGGER IF NOT EXISTS vpn_first_use AFTER INSERT ON vpn_leases BEGIN
 UPDATE vpn_manual SET first_used=unixepoch() WHERE uuid=NEW.uuid AND first_used IS NULL;
END;
