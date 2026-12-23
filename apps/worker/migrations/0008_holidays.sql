-- Public holidays, see packages/shared/src/holidays.ts. `id` is a year, `days` is JSON.
CREATE TABLE holidays (
  id         TEXT PRIMARY KEY NOT NULL,
  country    TEXT,
  days       TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  rev        INTEGER NOT NULL
);
