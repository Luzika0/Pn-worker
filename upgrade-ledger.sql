-- Refresh the display IP as part of the existing atomic reservation.
DROP TRIGGER IF EXISTS vpn_reserve;
CREATE TRIGGER IF NOT EXISTS vpn_reserve AFTER INSERT ON vpn_leases BEGIN
 INSERT INTO vpn_meter(uuid,epoch,ip,used) VALUES(NEW.uuid,NEW.epoch,NEW.ip,NEW.budget)
 ON CONFLICT(uuid,epoch) DO UPDATE SET used=used+NEW.budget,ip=NEW.ip;
END;
