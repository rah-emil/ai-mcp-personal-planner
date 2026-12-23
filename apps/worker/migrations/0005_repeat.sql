-- How a task repeats, see packages/shared/src/repeat.ts.
ALTER TABLE tasks ADD COLUMN repeat TEXT;
ALTER TABLE tasks ADD COLUMN times_per_day INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tasks ADD COLUMN times_done INTEGER NOT NULL DEFAULT 0;
