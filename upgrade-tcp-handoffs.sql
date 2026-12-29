-- Single-use correlation for signed, ordinary-profile WebSocket upgrades.
CREATE TABLE IF NOT EXISTS pn_tcp_handoffs (
 ticket TEXT PRIMARY KEY, node TEXT NOT NULL, generation INTEGER NOT NULL,
 ip TEXT NOT NULL, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_handoffs_expiry ON pn_tcp_handoffs(expires);
