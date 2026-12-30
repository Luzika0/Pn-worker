-- Existing vpn_close and vpn_settlement stay intact for rolling upgrades.
CREATE VIEW IF NOT EXISTS vpn_close_fast AS
 SELECT NULL AS id,NULL AS uuid,NULL AS route,NULL AS uploaded,NULL AS downloaded WHERE 0;
CREATE TRIGGER IF NOT EXISTS vpn_finish_fast INSTEAD OF INSERT ON vpn_close_fast
WHEN EXISTS(SELECT 1 FROM vpn_leases WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL)
BEGIN
 UPDATE vpn_leases SET spent=NEW.uploaded+NEW.downloaded,ip=''
 WHERE id=NEW.id AND uuid=NEW.uuid AND spent IS NULL;
 INSERT INTO vpn_traffic_hourly(hour,route,uploaded,downloaded)
 SELECT unixepoch()/3600*3600,NEW.route,NEW.uploaded,NEW.downloaded WHERE NEW.route IS NOT NULL
 ON CONFLICT(hour,route) DO UPDATE SET uploaded=uploaded+excluded.uploaded,downloaded=downloaded+excluded.downloaded;
 UPDATE vpn_meter SET ip='' WHERE uuid=NEW.uuid AND ip<>'' AND NOT EXISTS
  (SELECT 1 FROM vpn_leases WHERE uuid=NEW.uuid AND spent IS NULL AND deadline>unixepoch());
END;
