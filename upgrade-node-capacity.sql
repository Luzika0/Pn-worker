-- Install before deploying the capacity-aware Worker. Safe to run twice.
CREATE TABLE IF NOT EXISTS pn_node_limits (
 node TEXT PRIMARY KEY REFERENCES pn_nodes(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL,
 installed INTEGER NOT NULL CHECK(installed BETWEEN 32 AND 10000)
);
