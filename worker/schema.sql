-- Page views: one counter per UTC day, path, referring host, ?ref= source and country. Nothing per visitor.
CREATE TABLE IF NOT EXISTS hits (
  day TEXT NOT NULL, path TEXT NOT NULL, ref TEXT NOT NULL, src TEXT NOT NULL, country TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path, ref, src, country)
);
-- Pilot sign-ups from /bevakning/.
CREATE TABLE IF NOT EXISTS pilot (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, name TEXT NOT NULL, org TEXT NOT NULL, email TEXT NOT NULL, watch TEXT NOT NULL, country TEXT NOT NULL DEFAULT ''
);
