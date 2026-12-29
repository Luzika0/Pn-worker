-- Additive. Existing customers receive a key on first share.
CREATE TABLE IF NOT EXISTS reseller_cards (
 handle TEXT PRIMARY KEY REFERENCES reseller_customers(handle) ON DELETE CASCADE,
 token TEXT NOT NULL CHECK(length(token)=64)
);
CREATE TRIGGER IF NOT EXISTS reseller_drop_card AFTER UPDATE OF deleted_at ON reseller_customers
WHEN NEW.deleted_at IS NOT NULL BEGIN
 DELETE FROM reseller_cards WHERE handle=NEW.handle;
END;

-- One public-facing display name per seller. Existing links need no rewrite.
CREATE TABLE IF NOT EXISTS reseller_card_settings (
 owner TEXT PRIMARY KEY REFERENCES portal_resellers(owner) ON DELETE CASCADE,
 card_name TEXT NOT NULL CHECK(length(card_name)<=48),
 revision INTEGER NOT NULL CHECK(revision>0)
);
