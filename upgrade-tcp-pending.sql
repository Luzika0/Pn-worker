-- Short-lived permits only for new TCP handshakes during an extreme burst.
CREATE TABLE IF NOT EXISTS pn_tcp_pending (
 scope TEXT NOT NULL, lease TEXT NOT NULL, expires INTEGER NOT NULL,
 PRIMARY KEY(scope,lease)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_pending_expiry ON pn_tcp_pending(expires);
