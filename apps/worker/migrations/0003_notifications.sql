CREATE TABLE devices (
  token       TEXT PRIMARY KEY NOT NULL,
  environment TEXT NOT NULL,
  bundle_id   TEXT NOT NULL,
  locale      TEXT NOT NULL,
  time_zone   TEXT NOT NULL,
  updated_at  TEXT NOT NULL
) WITHOUT ROWID;

-- When an agent last asked the owner for something, for the reminder a few hours later.
CREATE TABLE owner_requests (
  task_id     TEXT PRIMARY KEY NOT NULL REFERENCES tasks (id),
  asked_at    TEXT NOT NULL,
  reminded_at TEXT
) WITHOUT ROWID;

-- Days in the owner's time zone on which the morning reminder is done.
CREATE TABLE morning_reminders (
  day TEXT PRIMARY KEY NOT NULL
) WITHOUT ROWID;
