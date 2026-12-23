-- Mirrors the database on the phone (apps/mobile/src/db/migrations.ts).
-- `rev` is the number of the change that last touched the row; sync asks for everything newer.
CREATE TABLE projects (
  id          TEXT PRIMARY KEY NOT NULL,
  key         TEXT NOT NULL,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT,
  rev         INTEGER NOT NULL
);
CREATE UNIQUE INDEX projects_key ON projects (key) WHERE deleted_at IS NULL;
CREATE INDEX projects_rev ON projects (rev);

CREATE TABLE tasks (
  id           TEXT PRIMARY KEY NOT NULL,
  project_id   TEXT REFERENCES projects (id),
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL,
  priority     TEXT NOT NULL,
  income       INTEGER NOT NULL DEFAULT 0,
  scheduled_on TEXT,
  due_on       TEXT,
  urgent       INTEGER,
  important    INTEGER,
  origin       TEXT NOT NULL,
  agent_name   TEXT,
  external_key TEXT,
  completed_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT,
  rev          INTEGER NOT NULL
);
CREATE INDEX tasks_project ON tasks (project_id);
CREATE UNIQUE INDEX tasks_external_key ON tasks (project_id, external_key)
  WHERE external_key IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX tasks_rev ON tasks (rev);

CREATE TABLE task_notes (
  id         TEXT PRIMARY KEY NOT NULL,
  task_id    TEXT NOT NULL REFERENCES tasks (id),
  body       TEXT NOT NULL,
  origin     TEXT NOT NULL,
  agent_name TEXT,
  created_at TEXT NOT NULL,
  rev        INTEGER NOT NULL
);
CREATE INDEX task_notes_task ON task_notes (task_id, created_at);
CREATE INDEX task_notes_rev ON task_notes (rev);
