import { SYNC_PUSH_LIMIT, type SyncRequest, type SyncResponse } from '@planner/shared';
import type { SQLiteDatabase } from 'expo-sqlite';

import { putRow, selectRows, transaction, type Table, type Tables } from './rows';

/** Keeps a request below the server's limit of 1 MB, even in a script with 3 bytes per letter. */
const MAX_REQUEST_CHARS = 300_000;

interface Waiting {
  table: Table;
  id: string;
  fields: string | null;
  version: number;
}
/** Projects go before their tasks, and tasks before their notes. */
const WAITING = `
  SELECT table_name AS "table", row_id AS id, fields, version FROM outbox
  ORDER BY CASE table_name WHEN 'projects' THEN 0 WHEN 'tasks' THEN 1 ELSE 2 END`;

/**
 * Sends local changes and fetches everything new. Safe to interrupt at any point:
 * what has not been confirmed is sent or fetched again next time.
 * Resolves to `true` when rows on this phone have changed.
 */
export async function syncDatabase(
  db: SQLiteDatabase,
  exchange: (request: SyncRequest) => Promise<SyncResponse>,
): Promise<boolean> {
  const state = await db.getFirstAsync<{ databaseId: string | null; since: number }>(
    'SELECT database_id AS databaseId, since FROM sync_state',
  );
  let { databaseId, since } = state!;
  let restarted = false;
  // Rows can refer to ones on a later page, so nothing is saved until all pages are here.
  const received = {
    projects: new Map<string, Tables['projects']>(),
    tasks: new Map<string, Tables['tasks']>(),
    task_notes: new Map<string, Tables['task_notes']>(),
    work_hours: new Map<string, Tables['work_hours']>(),
    holidays: new Map<string, Tables['holidays']>(),
  };

  for (;;) {
    // The first exchange only asks which database this is: it would ignore the changes.
    const { changes, sent, complete } = databaseId
      ? await transaction(db, () => collect(db))
      : { changes: noChanges(), sent: [], complete: true };
    const response = await exchange({ databaseId, since, ...changes });

    if (response.databaseId !== databaseId) {
      if (restarted) throw new Error('The server keeps changing its database');
      restarted = true;
      ({ databaseId } = response);
      since = 0;
      await transaction(db, () => startOver(db, response.databaseId));
      continue;
    }
    await transaction(db, async () => {
      for (const { table, id, version } of sent) {
        await db.runAsync(
          'DELETE FROM outbox WHERE table_name = ? AND row_id = ? AND version = ?',
          table,
          id,
          version,
        );
      }
    });
    for (const row of response.projects) received.projects.set(row.id, row);
    for (const row of response.tasks) received.tasks.set(row.id, row);
    for (const row of response.notes) received.task_notes.set(row.id, row);
    for (const row of response.workHours) received.work_hours.set(row.id, row);
    for (const row of response.holidays) received.holidays.set(row.id, row);
    since = response.rev;
    if (complete && !response.more) break;
  }

  if (since === state!.since && !restarted) return false;
  await transaction(db, async () => {
    const waiting = new Map(
      (await db.getAllAsync<Waiting>(WAITING)).map((entry) => [entry.table + entry.id, entry]),
    );
    const save = async <T extends Table>(table: T, rows: Map<string, Tables[T]>) => {
      for (const [id, row] of rows) {
        const change = waiting.get(table + id);
        // What the owner has changed during the exchange is newer and goes out next time.
        if (change?.fields === null) continue;
        await putRow(db, table, row, change ? (JSON.parse(change.fields) as string[]) : []);
      }
    };
    await save('projects', received.projects);
    await save('tasks', received.tasks);
    await save('task_notes', received.task_notes);
    await save('work_hours', received.work_hours);
    await save('holidays', received.holidays);
    await db.runAsync('UPDATE sync_state SET since = ?', since);
  });
  return Object.values(received).some((rows) => rows.size > 0);
}

const noChanges = (): Omit<SyncRequest, 'databaseId' | 'since'> => ({
  projects: [],
  tasks: [],
  notes: [],
  workHours: [],
  holidays: [],
});

/** The next part of the outbox, with the rows as they are now. */
async function collect(db: SQLiteDatabase) {
  const changes = noChanges();
  const waiting = await db.getAllAsync<Waiting>(`${WAITING} LIMIT ?`, SYNC_PUSH_LIMIT + 1);
  const sent: Waiting[] = [];
  let size = 0;
  for (const entry of waiting.slice(0, SYNC_PUSH_LIMIT)) {
    const fields = entry.fields === null ? null : JSON.parse(entry.fields);
    const [row] = await selectRows(db, entry.table, 'id = ?', entry.id);
    size += JSON.stringify(row).length;
    if (size > MAX_REQUEST_CHARS && sent.length > 0) break;
    sent.push(entry);
    if (entry.table === 'projects') {
      changes.projects.push({ row: row as Tables['projects'], fields });
    } else if (entry.table === 'tasks') {
      changes.tasks.push({ row: row as Tables['tasks'], fields });
    } else if (entry.table === 'task_notes') {
      changes.notes.push(row as Tables['task_notes']);
    } else if (entry.table === 'holidays') {
      changes.holidays.push(row as Tables['holidays']);
    } else {
      changes.workHours.push(row as Tables['work_hours']);
    }
  }
  return { changes, sent, complete: sent.length === waiting.length };
}

/** A database the phone has not met yet gets everything that is on the phone. */
async function startOver(db: SQLiteDatabase, databaseId: string) {
  await db.runAsync('UPDATE sync_state SET database_id = ?, since = 0', databaseId);
  const live = {
    projects: 'SELECT id FROM projects WHERE deleted_at IS NULL',
    tasks: 'SELECT id FROM tasks WHERE deleted_at IS NULL',
    task_notes: `SELECT id FROM task_notes
      WHERE task_id IN (SELECT id FROM tasks WHERE deleted_at IS NULL)`,
    work_hours: 'SELECT id FROM work_hours',
    holidays: 'SELECT id FROM holidays',
  };
  for (const [table, rows] of Object.entries(live)) {
    await db.runAsync(
      `INSERT INTO outbox (table_name, row_id, fields, version)
       SELECT ?, id, NULL, 1 FROM (${rows}) WHERE true
       ON CONFLICT DO UPDATE SET fields = NULL, version = version + 1`,
      table,
    );
  }
}
