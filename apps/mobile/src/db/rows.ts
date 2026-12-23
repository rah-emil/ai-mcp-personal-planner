import {
  HOLIDAY_COLUMNS,
  NOTE_COLUMNS,
  PROJECT_COLUMNS,
  TASK_COLUMNS,
  WORK_HOURS_COLUMNS,
  type HolidayYear,
  type Project,
  type ProjectField,
  type Task,
  type TaskField,
  type TaskNote,
  type WorkHours,
} from '@planner/shared';
import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

export interface Tables {
  projects: Project;
  tasks: Task;
  task_notes: TaskNote;
  work_hours: WorkHours;
  holidays: HolidayYear;
}
export type Table = keyof Tables;

const COLUMNS: Record<Table, Record<string, string>> = {
  projects: PROJECT_COLUMNS,
  tasks: TASK_COLUMNS,
  task_notes: NOTE_COLUMNS,
  work_hours: WORK_HOURS_COLUMNS,
  holidays: HOLIDAY_COLUMNS,
};

let last: Promise<unknown> = Promise.resolve();

/**
 * The only way to write. SQLite has one connection here, so transactions of the
 * forms and of sync must wait for each other instead of getting mixed up.
 */
export function transaction<T>(db: SQLiteDatabase, work: () => Promise<T>): Promise<T> {
  const run = last.then(async () => {
    let result: T;
    await db.withTransactionAsync(async () => {
      result = await work();
    });
    return result!;
  });
  last = run.catch(() => {});
  return run;
}

export async function selectRows<T extends Table>(
  db: SQLiteDatabase,
  table: T,
  condition: string,
  ...params: SQLiteBindValue[]
): Promise<Tables[T][]> {
  const columns = Object.entries(COLUMNS[table]).map(([field, column]) => `${column} AS ${field}`);
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT ${columns.join(', ')} FROM ${table} WHERE ${condition}`,
    ...params,
  );
  if (table === 'tasks') {
    for (const row of rows) {
      for (const flag of ['urgent', 'important']) {
        if (row[flag] !== null) row[flag] = row[flag] === 1;
      }
    }
  }
  if (table === 'holidays') {
    for (const row of rows) row.days = JSON.parse(row.days as string);
  }
  return rows as unknown as Tables[T][];
}

const toSql = (value: unknown) =>
  (typeof value === 'boolean'
    ? Number(value)
    : Array.isArray(value)
      ? JSON.stringify(value)
      : value) as SQLiteBindValue;

/** Adds a row, or replaces what is there except for the fields in `keep`. */
export async function putRow<T extends Table>(
  db: SQLiteDatabase,
  table: T,
  row: Tables[T],
  keep: readonly string[] = [],
): Promise<void> {
  const columns = Object.entries(COLUMNS[table]);
  const values = row as unknown as Record<string, unknown>;
  await db.runAsync(
    `INSERT INTO ${table} (${columns.map(([, column]) => column).join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})
     ON CONFLICT (id) DO UPDATE SET ${columns
       .filter(([field]) => !keep.includes(field))
       .map(([, column]) => `${column} = excluded.${column}`)
       .join(', ')}`,
    ...columns.map(([field]) => toSql(values[field])),
  );
}

/**
 * Remembers what the server has to be told. Several changes to a row become one:
 * `fields` lists what differs, `null` stands for a row the server may not have.
 * `version` shows whether the row has changed again while it was being sent.
 */
async function enqueue(db: SQLiteDatabase, table: Table, id: string, fields: string[] | null) {
  const waiting = await db.getFirstAsync<{ fields: string | null }>(
    'SELECT fields FROM outbox WHERE table_name = ? AND row_id = ?',
    table,
    id,
  );
  const all =
    fields === null || waiting?.fields === null
      ? null
      : [...new Set([...(JSON.parse(waiting?.fields ?? '[]') as string[]), ...fields])];
  await db.runAsync(
    `INSERT INTO outbox (table_name, row_id, fields, version) VALUES (?, ?, ?, 1)
     ON CONFLICT DO UPDATE SET fields = excluded.fields, version = version + 1`,
    table,
    id,
    all && JSON.stringify(all),
  );
}

export async function insertRow<T extends Table>(db: SQLiteDatabase, table: T, row: Tables[T]) {
  await putRow(db, table, row);
  await enqueue(db, table, row.id, null);
}

interface Changes {
  projects: Partial<Pick<Project, ProjectField>>;
  tasks: Partial<Pick<Task, TaskField>>;
}

/** Writes only the given fields, so that an agent's change to another field survives. */
export async function updateRow<T extends keyof Changes>(
  db: SQLiteDatabase,
  table: T,
  id: string,
  changes: Changes[T],
): Promise<void> {
  const entries = Object.entries(changes);
  if (entries.length === 0) return;
  await db.runAsync(
    `UPDATE ${table} SET ${entries.map(([field]) => `${COLUMNS[table][field]} = ?`).join(', ')},
       updated_at = ? WHERE id = ?`,
    ...entries.map(([, value]) => toSql(value)),
    new Date().toISOString(),
    id,
  );
  await enqueue(
    db,
    table,
    id,
    entries.map(([field]) => field),
  );
}
