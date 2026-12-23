import type { Project, ProjectColor, Task, TaskDraft, TaskNote } from '@planner/shared';
import { projectKey } from '@planner/shared';
import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { insertRow, selectRows, updateRow } from './rows';

/** Reads and writes of the screens. Call the writes inside `transaction`. */

const now = () => new Date().toISOString();

export const listProjects = (db: SQLiteDatabase): Promise<Project[]> =>
  selectRows(db, 'projects', 'deleted_at IS NULL ORDER BY name COLLATE NOCASE');

export const listTasks = (db: SQLiteDatabase): Promise<Task[]> =>
  selectRows(db, 'tasks', 'deleted_at IS NULL');

export const listNotes = (db: SQLiteDatabase, taskId: string): Promise<TaskNote[]> =>
  selectRows(db, 'task_notes', 'task_id = ? ORDER BY created_at DESC', taskId);

export interface ProjectDraft {
  name: string;
  description: string;
  color: ProjectColor;
}

/** The fields of `next` that differ from `current`. */
export function difference<T extends object>(current: T, next: T): Partial<T> {
  const fields = Object.keys(next) as (keyof T)[];
  return Object.fromEntries(
    fields.filter((field) => next[field] !== current[field]).map((field) => [field, next[field]]),
  ) as Partial<T>;
}

const cleanProject = ({ name, description, color }: ProjectDraft): ProjectDraft => ({
  name: name.trim(),
  description: description.trim(),
  color,
});

const cleanTask = (draft: TaskDraft): TaskDraft => ({
  projectId: draft.projectId,
  title: draft.title.trim(),
  description: draft.description.trim(),
  status: draft.status,
  priority: draft.priority,
  income: draft.income,
  scheduledOn: draft.scheduledOn,
  dueOn: draft.dueOn,
  urgent: draft.urgent,
  important: draft.important,
});

export async function createProject(db: SQLiteDatabase, draft: ProjectDraft): Promise<string> {
  const id = randomUUID();
  const time = now();
  const base = projectKey(draft.name) || id.slice(0, 8);
  const taken = new Set((await listProjects(db)).map((project) => project.key));
  let key = base;
  for (let suffix = 2; taken.has(key); suffix++) key = `${base.slice(0, 60)}-${suffix}`;
  await insertRow(db, 'projects', {
    id,
    key,
    ...cleanProject(draft),
    createdAt: time,
    updatedAt: time,
    deletedAt: null,
  });
  return id;
}

/** The key stays the same on rename: agents already refer to the project by it. */
export async function updateProject(db: SQLiteDatabase, project: Project, draft: ProjectDraft) {
  const current: ProjectDraft = {
    name: project.name,
    description: project.description,
    color: project.color,
  };
  await updateRow(db, 'projects', project.id, difference(current, cleanProject(draft)));
}

export async function deleteProject(db: SQLiteDatabase, id: string): Promise<void> {
  const deletedAt = now();
  for (const task of await selectRows(db, 'tasks', 'project_id = ? AND deleted_at IS NULL', id)) {
    await updateRow(db, 'tasks', task.id, { deletedAt });
  }
  await updateRow(db, 'projects', id, { deletedAt });
}

export async function createTask(
  db: SQLiteDatabase,
  draft: TaskDraft,
  source: Pick<Task, 'origin' | 'agentName'> = { origin: 'user', agentName: null },
): Promise<string> {
  const id = randomUUID();
  const time = now();
  await insertRow(db, 'tasks', {
    id,
    ...cleanTask(draft),
    ...source,
    externalKey: null,
    completedAt: draft.status === 'done' ? time : null,
    createdAt: time,
    updatedAt: time,
    deletedAt: null,
  });
  return id;
}

/** Saves only what differs between `task`, as it was shown, and `draft`. */
export async function updateTask(db: SQLiteDatabase, task: Task, draft: TaskDraft): Promise<void> {
  const changes = difference<TaskDraft>(cleanTask(task), cleanTask(draft));
  const completed = changes.status && {
    completedAt: changes.status === 'done' ? now() : null,
  };
  await updateRow(db, 'tasks', task.id, { ...changes, ...completed });
}

export async function deleteTask(db: SQLiteDatabase, id: string): Promise<void> {
  await updateRow(db, 'tasks', id, { deletedAt: now() });
}

export async function addNote(
  db: SQLiteDatabase,
  taskId: string,
  body: string,
  source: Pick<TaskNote, 'origin' | 'agentName'> = { origin: 'user', agentName: null },
): Promise<void> {
  await insertRow(db, 'task_notes', {
    id: randomUUID(),
    taskId,
    body: body.trim(),
    ...source,
    createdAt: now(),
  });
}
