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
