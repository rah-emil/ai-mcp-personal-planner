-- One row. `rev` is the last number given to a change. `database_id` tells the phone
-- that it is talking to another database, whose numbers mean nothing to it.
CREATE TABLE sync_state (
  database_id TEXT NOT NULL,
  rev         INTEGER NOT NULL
);
INSERT INTO sync_state (database_id, rev) VALUES (lower(hex(randomblob(16))), 0);
