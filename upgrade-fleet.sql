-- PN-CAM relay fleet. Idempotent, additive. No customer credentials.
CREATE TABLE IF NOT EXISTS pn_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), settings TEXT NOT NULL, revision INTEGER NOT NULL,
 start INTEGER NOT NULL DEFAULT 0, observed INTEGER NOT NULL DEFAULT 0,
 bytes INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pn_nodes (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, host TEXT NOT NULL, region TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','standby','active','drain','revoked')),
 generation INTEGER NOT NULL DEFAULT 1, token_hash TEXT, expires INTEGER, joined INTEGER,
 max_sessions INTEGER NOT NULL, cost INTEGER NOT NULL, allowance INTEGER NOT NULL,
 billing_day INTEGER NOT NULL, mbps INTEGER NOT NULL, weight INTEGER NOT NULL,
 created INTEGER NOT NULL, changed INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 ready INTEGER DEFAULT 0, beat_ms INTEGER DEFAULT 0, checked INTEGER DEFAULT 0, rtt INTEGER,
 cpu INTEGER, ram INTEGER, sessions INTEGER DEFAULT 0, tx INTEGER, rx INTEGER, version TEXT,
 cycle INTEGER DEFAULT 0, used INTEGER DEFAULT 0, speed REAL DEFAULT 0, auto_dns INTEGER DEFAULT 0,
 external INTEGER DEFAULT 0, target TEXT, activated INTEGER DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS pn_active_host ON pn_nodes(host) WHERE state!='revoked';
CREATE TABLE IF NOT EXISTS pn_events (
 event TEXT PRIMARY KEY, node TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pn_event_time ON pn_events(at);
CREATE TABLE IF NOT EXISTS pn_capacity (
 hour INTEGER PRIMARY KEY, mbps REAL NOT NULL, sessions INTEGER NOT NULL, nodes INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pn_requests (
 id TEXT PRIMARY KEY, created INTEGER NOT NULL, cost INTEGER NOT NULL, status TEXT NOT NULL,
 node TEXT UNIQUE, result TEXT
);
-- Install before deploying the capacity-aware Worker. Safe to run twice.
CREATE TABLE IF NOT EXISTS pn_node_limits (
 node TEXT PRIMARY KEY REFERENCES pn_nodes(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL,
 installed INTEGER NOT NULL CHECK(installed BETWEEN 32 AND 10000)
);

-- Single-use correlation for signed, ordinary-profile WebSocket upgrades.
CREATE TABLE IF NOT EXISTS pn_tcp_handoffs (
 ticket TEXT PRIMARY KEY, node TEXT NOT NULL, generation INTEGER NOT NULL,
 ip TEXT NOT NULL, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_handoffs_expiry ON pn_tcp_handoffs(expires);

-- Short-lived, keyed circuit state for repeated TCP timeouts. No raw addresses.
CREATE TABLE IF NOT EXISTS pn_tcp_retries (
 token TEXT PRIMARY KEY, failures INTEGER NOT NULL, retry INTEGER NOT NULL, expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_retry_expiry ON pn_tcp_retries(expires);

-- Short-lived permits only for new TCP handshakes during an extreme burst.
CREATE TABLE IF NOT EXISTS pn_tcp_pending (
 scope TEXT NOT NULL, lease TEXT NOT NULL, expires INTEGER NOT NULL,
 PRIMARY KEY(scope,lease)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pn_tcp_pending_expiry ON pn_tcp_pending(expires);
