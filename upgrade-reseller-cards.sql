-- Additive. Existing customers receive a key on first share.
CREATE TABLE IF NOT EXISTS reseller_cards (
 handle TEXT PRIMARY KEY REFERENCES reseller_customers(handle) ON DELETE CASCADE,
 token TEXT NOT NULL CHECK(length(token)=64)
);
CREATE TRIGGER IF NOT EXISTS reseller_drop_card AFTER UPDATE OF deleted_at ON reseller_customers
WHEN NEW.deleted_at IS NOT NULL BEGIN
 DELETE FROM reseller_cards WHERE handle=NEW.handle;
END;
