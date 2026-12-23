import {
  HOLIDAY_COLUMNS,
  NOTE_COLUMNS,
  PROJECT_COLUMNS,
  PROJECT_FIELDS,
  SYNC_PULL_LIMIT,
  TASK_COLUMNS,
  TASK_FIELDS,
  type HolidayYear,
  type Project,
  type SyncRequest,
  type SyncResponse,
  type Task,
  type TaskNote,
  WORK_HOURS_COLUMNS,
  type WorkHours,
} from '@planner/shared';

/** Run first in the batch of every write to rows that are synced; they then take `REV`. */
export const NEXT_REV = 'UPDATE sync_state SET rev = rev + 1';
export const REV = '(SELECT rev FROM sync_state)';

type Columns = Record<string, string>;

/** Selects the columns under the names of the fields. */
export const select = (columns: Columns) =>
  Object.entries(columns)
    .map(([field, column]) => `${column} AS ${field}`)
    .join(', ');

/** Adds the rows the database does not have. `values` replaces the plain value of a field. */
const insert = (table: string, columns: Columns, values: Columns, where = 'true') => `
  INSERT INTO ${table} (${Object.values(columns).join(', ')}, rev)
  SELECT ${Object.keys(columns)
    .map((field) => values[field] ?? `c.value ->> '$.row.${field}'`)
    .join(', ')}, ${REV}
  FROM json_each(?) AS c WHERE ${where}
  ON CONFLICT (id) DO NOTHING`;

/** Changes only the listed fields of the rows it has, or all of them if the phone's row is newer. */
const update = (
  table: string,
  columns: Columns,
  fields: readonly string[],
  values: Columns,
  extra = '',
) => `
  UPDATE ${table} SET
    ${fields
      .map((field) => {
        const value = values[field] ?? `c.value ->> '$.row.${field}'`;
        return `${columns[field]} = CASE WHEN ${changes(field)} THEN ${value} ELSE ${table}.${columns[field]} END`;
      })
      .join(',\n    ')},
    ${extra}
    updated_at = MAX(${table}.updated_at, c.value ->> '$.row.updatedAt'),
    rev = ${REV}
  FROM json_each(?) AS c
  WHERE ${table}.id = c.value ->> '$.row.id' AND (
    json_type(c.value, '$.fields') <> 'null' OR c.value ->> '$.row.updatedAt' > ${table}.updated_at)`;

const changes = (field: string) =>
  `(json_type(c.value, '$.fields') = 'null'
     OR EXISTS (SELECT 1 FROM json_each(c.value, '$.fields') AS f WHERE f.value = '${field}'))`;

// Nothing below may fail because of what the rows contain: the phone would repeat the
// same request forever. So clashes with what agents have written are resolved in place.

/** Two projects can get the same key while the phone is offline; agents know the older one by it. */
const freeKey = `CASE WHEN EXISTS (
    SELECT 1 FROM projects AS p
    WHERE p.key = c.value ->> '$.row.key' AND p.id <> c.value ->> '$.row.id' AND p.deleted_at IS NULL)
  THEN substr(c.value ->> '$.row.key', 1, 55) || '-' || substr(c.value ->> '$.row.id', 1, 8)
  ELSE c.value ->> '$.row.key' END`;
const knownProject = `(SELECT p.id FROM projects AS p WHERE p.id = c.value ->> '$.row.projectId')`;
const keyTaken = (self: string, key: string) => `EXISTS (
    SELECT 1 FROM tasks AS t
    WHERE t.project_id = c.value ->> '$.row.projectId' AND t.external_key = ${key}
      AND t.id <> ${self} AND t.deleted_at IS NULL)`;

const SQL = {
  projects: [
    insert('projects', PROJECT_COLUMNS, { key: freeKey }),
    update('projects', PROJECT_COLUMNS, PROJECT_FIELDS, {}),
  ],
  tasks: [
    insert('tasks', TASK_COLUMNS, {
      projectId: knownProject,
      externalKey: `CASE WHEN NOT ${keyTaken(`c.value ->> '$.row.id'`, `c.value ->> '$.row.externalKey'`)}
        THEN c.value ->> '$.row.externalKey' END`,
    }),
    update(
      'tasks',
      TASK_COLUMNS,
      TASK_FIELDS,
      { projectId: knownProject },
      `external_key = CASE WHEN ${changes('projectId')} AND ${keyTaken('tasks.id', 'tasks.external_key')}
         THEN NULL ELSE tasks.external_key END,`,
    ),
  ],
  notes: [
    insert(
      'task_notes',
      NOTE_COLUMNS,
      {},
      `EXISTS (SELECT 1 FROM tasks WHERE id = c.value ->> '$.row.taskId')`,
    ),
  ],
  workHours: [
    insert('work_hours', WORK_HOURS_COLUMNS, {}),
    update('work_hours', WORK_HOURS_COLUMNS, ['minutes'], {}),
  ],
  holidays: [
    insert('holidays', HOLIDAY_COLUMNS, {}),
    update('holidays', HOLIDAY_COLUMNS, ['country', 'days'], {}),
  ],
};

export type TaskRow = Omit<Task, 'urgent' | 'important'> & Record<'urgent' | 'important', number | null>;
const toBoolean = (value: number | null) => (value === null ? null : value === 1);
/** SQLite has no booleans. */
export const toTask = <T extends TaskRow>(row: T) => ({
  ...row,
  urgent: toBoolean(row.urgent),
  important: toBoolean(row.important),
});

export type HolidayRow = Omit<HolidayYear, 'days'> & { days: string };
/** `days` is stored as JSON. */
export const toHolidayYear = (row: HolidayRow): HolidayYear => ({
  ...row,
  days: JSON.parse(row.days) as HolidayYear['days'],
});

const NOTHING = { projects: [], tasks: [], notes: [], workHours: [], holidays: [] };

export async function sync(db: D1Database, request: SyncRequest): Promise<SyncResponse> {
  const state = await db
    .prepare('SELECT database_id AS databaseId FROM sync_state')
    .first<{ databaseId: string }>();
  if (!state) throw new Error('sync_state is empty');
  const { databaseId } = state;
  if (request.databaseId !== databaseId) {
    return { databaseId, rev: 0, more: true, ...NOTHING };
  }

  const pushed = {
    projects: request.projects,
    tasks: request.tasks,
    notes: request.notes.map((row) => ({ row })),
    workHours: request.workHours.map((row) => ({ row, fields: null })),
    holidays: request.holidays.map((row) => ({ row, fields: null })),
  };
  const writes = (['projects', 'tasks', 'notes', 'workHours', 'holidays'] as const)
    .filter((table) => pushed[table].length > 0)
    .flatMap((table) => {
      // As in the usage upload, one JSON parameter carries all the rows.
      const json = JSON.stringify(pushed[table]);
      return SQL[table].map((sql) => db.prepare(sql).bind(json));
    });
  if (writes.length > 0) await db.batch([db.prepare(NEXT_REV), ...writes]);

  // A row that changes between the two reads gets a higher number and comes with the next page.
  const page = await db
    .prepare(
      `SELECT COUNT(*) AS count, MAX(rev) AS rev FROM (
         SELECT rev FROM projects WHERE rev > ?1
         UNION ALL SELECT rev FROM tasks WHERE rev > ?1
         UNION ALL SELECT rev FROM task_notes WHERE rev > ?1
         UNION ALL SELECT rev FROM work_hours WHERE rev > ?1
         UNION ALL SELECT rev FROM holidays WHERE rev > ?1
         ORDER BY rev LIMIT ${SYNC_PULL_LIMIT})`,
    )
    .bind(request.since)
    .first<{ count: number; rev: number | null }>();
  if (!page?.rev) {
    return { databaseId, rev: request.since, more: false, ...NOTHING };
  }
  const range = [request.since, page.rev];
  const changed = (table: string, columns: Columns) =>
    db.prepare(`SELECT ${select(columns)} FROM ${table} WHERE rev > ? AND rev <= ?`).bind(...range);
  const [projects, tasks, notes, workHours, holidays] = await db.batch([
    changed('projects', PROJECT_COLUMNS),
    changed('tasks', TASK_COLUMNS),
    changed('task_notes', NOTE_COLUMNS),
    changed('work_hours', WORK_HOURS_COLUMNS),
    changed('holidays', HOLIDAY_COLUMNS),
  ]);
  return {
    databaseId,
    rev: page.rev,
    more: page.count === SYNC_PULL_LIMIT,
    projects: projects.results as Project[],
    tasks: (tasks.results as TaskRow[]).map(toTask),
    notes: notes.results as TaskNote[],
    workHours: workHours.results as WorkHours[],
    holidays: (holidays.results as HolidayRow[]).map(toHolidayYear),
  };
}
