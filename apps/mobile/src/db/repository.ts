import type { Project, ProjectColor, Task, TaskDraft, TaskNote } from '@planner/shared';
import { projectKey } from '@planner/shared';
import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

/** All SQL lives here, so stage 3 can add the sync outbox in one place. */

const PROJECT_COLUMNS = `
  id, key, name, description, color,
  created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt`;

const TASK_COLUMNS = `
  id, project_id AS projectId, title, description, status, priority, income,
  scheduled_on AS scheduledOn, due_on AS dueOn, urgent, important, origin,
  agent_name AS agentName, external_key AS externalKey, completed_at AS completedAt,
  created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt`;

type TaskRow = Omit<Task, 'urgent' | 'important'> & {
  urgent: number | null;
  important: number | null;
};

const toBoolean = (value: number | null) => (value === null ? null : value === 1);
const toInteger = (value: boolean | null) => (value === null ? null : Number(value));
const now = () => new Date().toISOString();

export function listProjects(db: SQLiteDatabase): Promise<Project[]> {
  return db.getAllAsync<Project>(
    `SELECT ${PROJECT_COLUMNS} FROM projects WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE`,
  );
}

export async function listTasks(db: SQLiteDatabase): Promise<Task[]> {
  const rows = await db.getAllAsync<TaskRow>(
    `SELECT ${TASK_COLUMNS} FROM tasks WHERE deleted_at IS NULL`,
  );
  return rows.map((row) => ({
    ...row,
    urgent: toBoolean(row.urgent),
    important: toBoolean(row.important),
  }));
}

export function listNotes(db: SQLiteDatabase, taskId: string): Promise<TaskNote[]> {
  return db.getAllAsync<TaskNote>(
    `SELECT id, task_id AS taskId, body, origin, agent_name AS agentName, created_at AS createdAt
     FROM task_notes WHERE task_id = ? ORDER BY created_at DESC`,
    taskId,
  );
}

export interface ProjectDraft {
  name: string;
  description: string;
  color: ProjectColor;
}

export async function createProject(db: SQLiteDatabase, draft: ProjectDraft): Promise<string> {
  const id = randomUUID();
  const time = now();
  const base = projectKey(draft.name) || id.slice(0, 8);
  const taken = new Set(
    (
      await db.getAllAsync<{ key: string }>('SELECT key FROM projects WHERE deleted_at IS NULL')
    ).map((row) => row.key),
  );
  let key = base;
  for (let suffix = 2; taken.has(key); suffix++) key = `${base.slice(0, 60)}-${suffix}`;
  await db.runAsync(
    `INSERT INTO projects (id, key, name, description, color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    key,
    draft.name.trim(),
    draft.description.trim(),
    draft.color,
    time,
    time,
  );
  return id;
}

/** The key stays the same on rename: agents already refer to the project by it. */
export async function updateProject(
  db: SQLiteDatabase,
  id: string,
  draft: ProjectDraft,
): Promise<void> {
  await db.runAsync(
    'UPDATE projects SET name = ?, description = ?, color = ?, updated_at = ? WHERE id = ?',
    draft.name.trim(),
    draft.description.trim(),
    draft.color,
    now(),
    id,
  );
}

export async function deleteProject(db: SQLiteDatabase, id: string): Promise<void> {
  const time = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL',
      time,
      time,
      id,
    );
    await db.runAsync(
      'UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ?',
      time,
      time,
      id,
    );
  });
}

export async function createTask(
  db: SQLiteDatabase,
  draft: TaskDraft,
  source: Pick<Task, 'origin' | 'agentName'> = { origin: 'user', agentName: null },
): Promise<string> {
  const id = randomUUID();
  const time = now();
  await db.runAsync(
    `INSERT INTO tasks (id, project_id, title, description, status, priority, income, scheduled_on,
       due_on, urgent, important, origin, agent_name, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    draft.projectId,
    draft.title.trim(),
    draft.description.trim(),
    draft.status,
    draft.priority,
    draft.income,
    draft.scheduledOn,
    draft.dueOn,
    toInteger(draft.urgent),
    toInteger(draft.important),
    source.origin,
    source.agentName,
    draft.status === 'done' ? time : null,
    time,
    time,
  );
  return id;
}

export async function updateTask(db: SQLiteDatabase, id: string, draft: TaskDraft): Promise<void> {
  const time = now();
  await db.runAsync(
    `UPDATE tasks SET project_id = ?, title = ?, description = ?, status = ?, priority = ?,
       income = ?, scheduled_on = ?, due_on = ?, urgent = ?, important = ?,
       completed_at = CASE WHEN ? = 'done' THEN COALESCE(completed_at, ?) END, updated_at = ?
     WHERE id = ?`,
    draft.projectId,
    draft.title.trim(),
    draft.description.trim(),
    draft.status,
    draft.priority,
    draft.income,
    draft.scheduledOn,
    draft.dueOn,
    toInteger(draft.urgent),
    toInteger(draft.important),
    draft.status,
    time,
    time,
    id,
  );
}

export async function deleteTask(db: SQLiteDatabase, id: string): Promise<void> {
  const time = now();
  await db.runAsync('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?', time, time, id);
}

export async function addNote(
  db: SQLiteDatabase,
  taskId: string,
  body: string,
  source: Pick<TaskNote, 'origin' | 'agentName'> = { origin: 'user', agentName: null },
): Promise<void> {
  await db.runAsync(
    `INSERT INTO task_notes (id, task_id, body, origin, agent_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    taskId,
    body.trim(),
    source.origin,
    source.agentName,
    now(),
  );
}
