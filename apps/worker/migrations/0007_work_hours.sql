-- The owner's own time for a task.
ALTER TABLE tasks ADD COLUMN duration_minutes INTEGER;

-- The work window, see packages/shared/src/workload.ts. `id` is a weekday, `MO` to `SU`, or a date.
CREATE TABLE work_hours (
  id         TEXT PRIMARY KEY NOT NULL,
  minutes    INTEGER,
  updated_at TEXT NOT NULL,
  rev        INTEGER NOT NULL
);
