-- Stamp newly created monthly orders. Pending pre-upgrade QRs still grant
-- the 30 days originally quoted. Reapplying the migration preserves both.
CREATE TABLE IF NOT EXISTS portal_calendar_orders (
  order_id TEXT PRIMARY KEY REFERENCES portal_checkouts(id) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS portal_stamp_month
AFTER INSERT ON portal_checkouts WHEN NEW.plan_id='1m' AND NEW.environment='live'
BEGIN
  INSERT INTO portal_calendar_orders(order_id) VALUES(NEW.id);
END;
DROP TRIGGER IF EXISTS portal_settle_live_checkout;
CREATE TRIGGER IF NOT EXISTS portal_settle_live_checkout
AFTER UPDATE OF state ON portal_checkouts
WHEN OLD.state='pending' AND NEW.state='paid' AND NEW.environment='live'
BEGIN
  INSERT INTO portal_managed(telegram_sub,uuid,plan_id,expires_at)
  SELECT NEW.telegram_sub,NEW.candidate_uuid,NEW.plan_id,
    CASE NEW.plan_id
      WHEN '14d' THEN base+1209600
      WHEN '3m' THEN base+7776000
      WHEN '1m' THEN CASE WHEN EXISTS(SELECT 1 FROM portal_calendar_orders WHERE order_id=NEW.id)
        THEN min(
          unixepoch(base,'unixepoch','+7 hours','+1 month','-7 hours'),
          unixepoch(base,'unixepoch','+7 hours','start of month','+2 months','-1 day','-7 hours')+(base+25200)%86400
        )
        ELSE base+2592000 END
    END
  FROM (SELECT max(NEW.paid_at,coalesce((
    SELECT expires_at FROM portal_managed WHERE telegram_sub=NEW.telegram_sub AND plan_id<>'trial'
  ),0)) AS base) WHERE 1
  ON CONFLICT(telegram_sub) DO UPDATE SET
    expires_at=excluded.expires_at,
    plan_id=NEW.plan_id,
    quota_epoch=portal_managed.quota_epoch+1,
    revision=portal_managed.revision+1,
    sync_attempt_at=0;
END;
