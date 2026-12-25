-- Apply after upgrade-members.sql. Existing subscriptions and quotas stay intact.
-- One saved offer. The original terms apply until the first admin edit.
CREATE TABLE IF NOT EXISTS portal_trial_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL CHECK(revision>0),
 days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 3650),
 quota_bytes INTEGER NOT NULL CHECK(quota_bytes BETWEEN 100000000 AND 1000000000000000),
 cooldown_days INTEGER NOT NULL CHECK(cooldown_days BETWEEN 0 AND 3650),
 published INTEGER NOT NULL CHECK(published IN (0,1)),
 headline TEXT NOT NULL CHECK(length(headline)<=80),
 headline_km TEXT NOT NULL CHECK(length(headline_km)<=80)
);
CREATE VIEW IF NOT EXISTS portal_trial_current AS
 SELECT revision,days,quota_bytes,cooldown_days,published,headline,headline_km FROM portal_trial_settings
 UNION ALL SELECT 0,3,30000000000,7,1,'','' WHERE NOT EXISTS (SELECT 1 FROM portal_trial_settings);

-- Epoch 0 is a pending request. Positive epochs follow the VPN usage ledger.
CREATE TABLE IF NOT EXISTS portal_trial_terms (
 telegram_sub TEXT NOT NULL REFERENCES portal_members(telegram_sub) ON DELETE CASCADE,
 epoch INTEGER NOT NULL CHECK(epoch>=0),
 offer_revision INTEGER NOT NULL,
 days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 3650),
 quota_bytes INTEGER NOT NULL CHECK(quota_bytes BETWEEN 100000000 AND 1000000000000000),
 cooldown_days INTEGER NOT NULL CHECK(cooldown_days BETWEEN 0 AND 3650),
 started_at INTEGER, candidate_uuid TEXT,
 PRIMARY KEY(telegram_sub,epoch),
 CHECK(epoch=0 OR (started_at IS NOT NULL AND candidate_uuid IS NOT NULL))
);
CREATE TRIGGER IF NOT EXISTS portal_first_trial_request AFTER INSERT ON portal_member_controls
WHEN NEW.request_kind='trial' AND NEW.declined=0 BEGIN
 INSERT INTO portal_trial_terms(telegram_sub,epoch,offer_revision,days,quota_bytes,cooldown_days)
 SELECT NEW.telegram_sub,0,revision,days,quota_bytes,cooldown_days FROM portal_trial_current;
END;
CREATE TRIGGER IF NOT EXISTS portal_next_trial_request AFTER UPDATE OF request_kind,declined ON portal_member_controls
WHEN NEW.request_kind='trial' AND NEW.declined=0 AND (OLD.request_kind IS NOT 'trial' OR OLD.declined=1) BEGIN
 INSERT INTO portal_trial_terms(telegram_sub,epoch,offer_revision,days,quota_bytes,cooldown_days)
 SELECT NEW.telegram_sub,0,revision,days,quota_bytes,cooldown_days FROM portal_trial_current;
END;
CREATE TRIGGER IF NOT EXISTS portal_clear_trial_request AFTER UPDATE OF request_kind,declined ON portal_member_controls
WHEN NEW.request_kind IS NOT 'trial' OR NEW.declined=1 BEGIN
 DELETE FROM portal_trial_terms WHERE telegram_sub=NEW.telegram_sub AND epoch=0;
END;

-- A request made before this upgrade keeps the original 3/30/7 offer.
CREATE VIEW IF NOT EXISTS portal_trial_choice AS
 SELECT m.telegram_sub,
   CASE WHEN c.telegram_sub IS NULL THEN o.revision ELSE coalesce(t.offer_revision,0) END AS revision,
   CASE WHEN c.telegram_sub IS NULL THEN o.days ELSE coalesce(t.days,3) END AS days,
   CASE WHEN c.telegram_sub IS NULL THEN o.quota_bytes ELSE coalesce(t.quota_bytes,30000000000) END AS quota_bytes,
   CASE WHEN c.telegram_sub IS NULL THEN o.cooldown_days ELSE coalesce(t.cooldown_days,7) END AS cooldown_days
 FROM portal_members m CROSS JOIN portal_trial_current o
 LEFT JOIN portal_member_controls c ON c.telegram_sub=m.telegram_sub AND c.request_kind='trial' AND c.declined=0
 LEFT JOIN portal_trial_terms t ON t.telegram_sub=m.telegram_sub AND t.epoch=0;

-- Grant, expiry, cooldown and saved limits are committed as one write.
CREATE TRIGGER IF NOT EXISTS portal_activate_trial AFTER INSERT ON portal_trial_terms
WHEN NEW.epoch>0 BEGIN
 INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at,trial_retry_at,quota_epoch)
 VALUES(NEW.telegram_sub,NEW.candidate_uuid,'trial',NEW.started_at+86400*NEW.days,
   NEW.started_at+86400*(NEW.days+NEW.cooldown_days),NEW.epoch)
 ON CONFLICT(telegram_sub) DO UPDATE SET
   plan_id='trial',expires_at=excluded.expires_at,trial_retry_at=excluded.trial_retry_at,
   quota_epoch=excluded.quota_epoch,revision=portal_managed.revision+1,sync_attempt_at=0;
END;
DROP VIEW IF EXISTS vpn_access;
CREATE VIEW IF NOT EXISTS vpn_access AS
 SELECT m.uuid,m.revision,m.blocked,m.expires_at,m.quota_epoch,64 AS connection_limit,
   CASE WHEN m.plan_id='trial' THEN 1 ELSE coalesce(c.paid_ip_limit,3) END AS ip_limit,
   CASE WHEN m.plan_id='trial' THEN coalesce(t.quota_bytes,30000000000) ELSE 0 END AS quota_bytes
 FROM portal_managed m LEFT JOIN portal_member_controls c ON c.telegram_sub=m.telegram_sub
 LEFT JOIN portal_trial_terms t ON t.telegram_sub=m.telegram_sub AND t.epoch=m.quota_epoch
 UNION ALL
 SELECT uuid,revision,blocked,
   CASE WHEN validity_days=0 THEN 253402300799 ELSE coalesce(first_used,unixepoch())+validity_days*86400 END,
   1,connection_limit,ip_limit,quota_bytes
 FROM vpn_manual WHERE deleted_at IS NULL;
