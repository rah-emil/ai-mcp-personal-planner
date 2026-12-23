-- Token usage per session and UTC hour. Only numbers and names, never message text.
CREATE TABLE usage (
  source      TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  hour        TEXT NOT NULL,
  project     TEXT NOT NULL,
  model       TEXT NOT NULL,
  agent       TEXT NOT NULL,
  skill       TEXT NOT NULL,
  responses   INTEGER NOT NULL,
  input       INTEGER NOT NULL,
  cache_write INTEGER NOT NULL,
  cache_read  INTEGER NOT NULL,
  output      INTEGER NOT NULL,
  cost        REAL,
  PRIMARY KEY (source, session_id, hour, project, model, agent, skill)
) WITHOUT ROWID;
CREATE INDEX usage_hour ON usage (hour);

CREATE TABLE usage_sessions (
  source     TEXT NOT NULL,
  session_id TEXT NOT NULL,
  title      TEXT NOT NULL,
  PRIMARY KEY (source, session_id)
) WITHOUT ROWID;

-- "Changed something here": days to compare usage before and after.
CREATE TABLE usage_marks (
  id    TEXT PRIMARY KEY NOT NULL,
  day   TEXT NOT NULL,
  label TEXT NOT NULL
) WITHOUT ROWID;
