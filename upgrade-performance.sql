-- Only a sanitized aggregate. No API credentials or request events.
CREATE TABLE IF NOT EXISTS pn_performance_report(
  id INTEGER PRIMARY KEY CHECK(id=1), end INTEGER NOT NULL,
  body TEXT NOT NULL CHECK(json_valid(body) AND length(body) <= 32768)
);
