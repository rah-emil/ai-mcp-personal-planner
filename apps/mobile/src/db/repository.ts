import {
  completion,
  holidayCountry,
  isUntouched,
  localDay,
  nextTask,
  nextTaskId,
  projectKey,
  type Holiday,
  type HolidayYear,
  type Project,
  type ProjectColor,
  type Task,
  type TaskDraft,
  type TaskNote,
  type WorkHours,
} from '@planner/shared';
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

/** The last entry of every task in review: the result, or what the owner has answered to it. */
export async function listReviewNotes(db: SQLiteDatabase): Promise<Map<string, TaskNote>> {
  const notes = await selectRows(
    db,
    'task_notes',
    `task_id IN (SELECT id FROM tasks WHERE status = 'in_review' AND deleted_at IS NULL)
     ORDER BY created_at`,
  );
  return new Map(notes.map((note) => [note.taskId, note]));
}

export const listWorkHours = (db: SQLiteDatabase): Promise<WorkHours[]> =>
  selectRows(db, 'work_hours', 'true');

/** Sets the work window of a weekday or a day; `null` takes it back. */
export const setWorkHours = (
  db: SQLiteDatabase,
  id: WorkHours['id'],
  minutes: number | null,
): Promise<void> => insertRow(db, 'work_hours', { id, minutes, updatedAt: now() });

export const listHolidayYears = (db: SQLiteDatabase): Promise<HolidayYear[]> =>
  selectRows(db, 'holidays', 'true');

/** Replaces the holidays of these years; no country turns them off. */
export async function setHolidays(
  db: SQLiteDatabase,
  country: string | null,
  years: Record<string, Holiday[]>,
): Promise<void> {
  for (const [id, days] of Object.entries(years)) {
    await insertRow(db, 'holidays', { id, country, days, updatedAt: now() });
  }
}

/** The same for a download in the background: the owner may have chosen another country meanwhile. */
export async function refreshHolidays(
  db: SQLiteDatabase,
  country: string,
  years: Record<string, Holiday[]>,
): Promise<void> {
  if (holidayCountry(await listHolidayYears(db)) === country) await setHolidays(db, country, years);
}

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
  scheduledTime: draft.scheduledOn && draft.scheduledTime,
  durationMinutes: draft.durationMinutes,
  dueOn: draft.dueOn,
  repeat: draft.repeat,
  timesPerDay: draft.timesPerDay,
  timesDone: draft.timesDone,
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
  const time = now();
  const clean = cleanTask(draft);
  const task: Task = {
    id: randomUUID(),
    ...clean,
    ...completion(clean, time),
    ...source,
    externalKey: null,
    createdAt: time,
    updatedAt: time,
    deletedAt: null,
  };
  await insertRow(db, 'tasks', task);
  if (task.status === 'done') await addNext(db, task);
  return task.id;
}

/** Saves only what differs between `task`, as it was shown, and `draft`. */
export async function updateTask(db: SQLiteDatabase, task: Task, draft: TaskDraft): Promise<void> {
  const clean = cleanTask(draft);
  const changed: Task = { ...task, ...clean, ...completion(clean, task.completedAt ?? now()) };
  await updateRow(db, 'tasks', task.id, difference(task, changed));
  if (changed.status === task.status) return;
  if (changed.status === 'done') {
    await addNext(db, changed);
  } else if (task.status === 'done') {
    const next = await nextOf(db, task);
    if (next && isUntouched(next)) await deleteTask(db, next.id);
  }
}

const nextOf = async (db: SQLiteDatabase, task: Task): Promise<Task | undefined> =>
  (await selectRows(db, 'tasks', 'id = ?', nextTaskId(task.id)))[0];

/** Completing a repeating task adds the next one, unless an agent has done it already. */
async function addNext(db: SQLiteDatabase, task: Task): Promise<void> {
  const next = nextTask(task, localDay(new Date()), now());
  if (!next) return;
  const existing = await nextOf(db, task);
  if (!existing || existing.deletedAt) await insertRow(db, 'tasks', next);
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
