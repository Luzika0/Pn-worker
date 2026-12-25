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
