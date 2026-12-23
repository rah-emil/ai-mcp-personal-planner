import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Append-only: never edit a migration that has shipped, add the next one.
 * `PRAGMA user_version` holds the number of migrations already applied.
 */
const MIGRATIONS = [
  `
  CREATE TABLE projects (
    id          TEXT PRIMARY KEY NOT NULL,
    key         TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    color       TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    deleted_at  TEXT
  );
  CREATE UNIQUE INDEX projects_key ON projects (key) WHERE deleted_at IS NULL;

  CREATE TABLE tasks (
    id           TEXT PRIMARY KEY NOT NULL,
    project_id   TEXT REFERENCES projects (id),
    title        TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL,
    priority     TEXT NOT NULL,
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
    deleted_at   TEXT
  );
  CREATE INDEX tasks_project ON tasks (project_id);
  CREATE UNIQUE INDEX tasks_external_key ON tasks (project_id, external_key)
    WHERE external_key IS NOT NULL AND deleted_at IS NULL;

  CREATE TABLE task_notes (
    id         TEXT PRIMARY KEY NOT NULL,
    task_id    TEXT NOT NULL REFERENCES tasks (id),
    body       TEXT NOT NULL,
    origin     TEXT NOT NULL,
    agent_name TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX task_notes_task ON task_notes (task_id, created_at);
  `,
  'ALTER TABLE tasks ADD COLUMN income INTEGER NOT NULL DEFAULT 0',
  // The server guards uniqueness: rows arrive one by one, and halfway two can share a key.
  `
  DROP INDEX projects_key;
  DROP INDEX tasks_external_key;

  CREATE TABLE outbox (
    table_name TEXT NOT NULL,
    row_id     TEXT NOT NULL,
    fields     TEXT,
    version    INTEGER NOT NULL,
    PRIMARY KEY (table_name, row_id)
  ) WITHOUT ROWID;

  CREATE TABLE sync_state (
    database_id TEXT,
    since       INTEGER NOT NULL
  );
  INSERT INTO sync_state (database_id, since) VALUES (NULL, 0);
  `,
  `
  ALTER TABLE tasks ADD COLUMN repeat TEXT;
  ALTER TABLE tasks ADD COLUMN times_per_day INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE tasks ADD COLUMN times_done INTEGER NOT NULL DEFAULT 0;
  `,
  // Fetches everything once more: times that came before this version were not saved.
  `
  ALTER TABLE tasks ADD COLUMN scheduled_time TEXT;
  UPDATE sync_state SET since = 0;
  `,
  // For the same reason.
  `
  ALTER TABLE tasks ADD COLUMN duration_minutes INTEGER;
  CREATE TABLE work_hours (
    id         TEXT PRIMARY KEY NOT NULL,
    minutes    INTEGER,
    updated_at TEXT NOT NULL
  );
  UPDATE sync_state SET since = 0;
  `,
  // For the same reason.
  `
  CREATE TABLE holidays (
    id         TEXT PRIMARY KEY NOT NULL,
    country    TEXT,
    days       TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  UPDATE sync_state SET since = 0;
  `,
];

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  for (let version = row?.user_version ?? 0; version < MIGRATIONS.length; version++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
  }
}
