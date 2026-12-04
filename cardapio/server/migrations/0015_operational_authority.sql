-- One authority database per shop. Its identity survives process restarts.
CREATE TABLE operational_authority (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  installation TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  instance TEXT, credential TEXT, pairing TEXT, pairUntil INTEGER,
  holder TEXT, generation INTEGER NOT NULL DEFAULT 0,
  expires INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'OFFLINE'
);
INSERT INTO operational_authority(singleton) VALUES(1);
