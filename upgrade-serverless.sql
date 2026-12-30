CREATE TABLE IF NOT EXISTS pn_serverless (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL CHECK(revision>0),
 settings TEXT NOT NULL CHECK(json_valid(settings)),
 updated INTEGER NOT NULL
);
