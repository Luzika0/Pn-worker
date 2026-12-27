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
