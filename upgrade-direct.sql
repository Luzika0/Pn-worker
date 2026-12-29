-- One D1 statement per final settlement. The original triggers still own
-- refunds, usage, per-reseller reporting and duplicate protection.
CREATE VIEW IF NOT EXISTS vpn_close AS
 SELECT NULL AS id,NULL AS uuid,NULL AS route,NULL AS uploaded,NULL AS downloaded WHERE 0;
CREATE TRIGGER IF NOT EXISTS vpn_finish INSTEAD OF INSERT ON vpn_close
WHEN EXISTS(SELECT 1 FROM vpn_leases WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL)
BEGIN
 INSERT INTO vpn_settlement(id,uuid,route,uploaded,downloaded)
 SELECT NEW.id,NEW.uuid,NEW.route,NEW.uploaded,NEW.downloaded WHERE NEW.route IS NOT NULL;
 UPDATE vpn_leases SET spent=NEW.uploaded+NEW.downloaded,ip=''
 WHERE NEW.route IS NULL AND id=NEW.id AND uuid=NEW.uuid AND spent IS NULL;
 UPDATE vpn_meter SET ip='' WHERE uuid=NEW.uuid AND ip<>'' AND NOT EXISTS
  (SELECT 1 FROM vpn_leases WHERE uuid=NEW.uuid AND spent IS NULL AND deadline>unixepoch());
END;

-- Independent, node-specific credentials. The real VPN UUID stays in D1.
CREATE TABLE IF NOT EXISTS pn_direct_profiles (
 uuid TEXT NOT NULL, node TEXT NOT NULL, generation INTEGER NOT NULL,
 alias TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
 PRIMARY KEY(uuid,node)
);
