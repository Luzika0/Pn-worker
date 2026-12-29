-- Short-lived, keyed circuit state for repeated TCP timeouts. No raw addresses.
CREATE TABLE IF NOT EXISTS pn_tcp_retries (
 token TEXT PRIMARY KEY, failures INTEGER NOT NULL, retry INTEGER NOT NULL, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_retry_expiry ON pn_tcp_retries(expires);
