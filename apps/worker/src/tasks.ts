import {
  addDays,
  alignToRepeat,
  calendarDay,
  completion,
  formatRepeat,
  groupByDay,
  HOLIDAY_COLUMNS,
  holidaysByDay,
  isOpen,
  isRescheduled,
  isWaitingForOwner,
  localTime,
  nextTask,
  nextTaskId,
  parseRepeat,
  planDay,
  PROJECT_COLORS,
  PROJECT_COLUMNS,
  projectKey,
  seriesIds,
  STATUSES,
  TASK_COLUMNS,
  WORK_HOURS_COLUMNS,
  workload,
  workMinutes,
  type Project,
  type Status,
  type Task,
  type TaskNote,
  type WorkHours,
} from '@planner/shared';

import { listDevices } from './apns';
import { notifyTaskChange } from './notifications';
import { NEXT_REV, REV, select, toHolidayYear, toTask, type HolidayRow, type TaskRow } from './sync';

/**
 * What agents can do with tasks. Nothing is deleted here, and what the owner
 * has deleted stays deleted. Texts are short: agents pay for every word.
 */

/** The agent can correct this itself, so it gets the message. */
export class AgentError extends Error {}

const SEARCH_WORDS = 8;
const LOG_LIMIT = 30;

type Found = Task & {
  projectKey: string | null;
  lastNote: string | null;
  lastNoteBy: 'user' | 'agent' | null;
  lastNoteAgent: string | null;
};

const LAST_NOTE = (column: string) =>
  `(SELECT n.${column} FROM task_notes n WHERE n.task_id = tasks.id ORDER BY n.created_at DESC LIMIT 1)`;
const FOUND = `SELECT ${select(TASK_COLUMNS)},
    (SELECT p.key FROM projects p WHERE p.id = tasks.project_id) AS projectKey,
    ${LAST_NOTE('body')} AS lastNote, ${LAST_NOTE('origin')} AS lastNoteBy,
    ${LAST_NOTE('agent_name')} AS lastNoteAgent
  FROM tasks`;

async function findTasks(
  db: D1Database,
  condition: string,
  ...params: (string | number | null)[]
): Promise<Found[]> {
  const { results } = await db
    .prepare(`${FOUND} WHERE ${condition}`)
    .bind(...params)
    .all<TaskRow & Omit<Found, keyof Task>>();
  return results.map(toTask);
}

/** Leaves out what is empty. */
const compact = (values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== null && value !== '' && value !== false),
  );

const summary = (task: Found) =>
  compact({
    id: task.id,
    project: task.projectKey,
    title: task.title,
    status: task.status,
    priority: task.priority,
    income: task.income || null,
    scheduledOn: task.scheduledOn,
    scheduledTime: task.scheduledOn && task.scheduledTime,
    durationMinutes: task.durationMinutes,
    dueOn: task.dueOn,
    repeat: task.repeat,
    ...(task.timesPerDay > 1 ? { timesPerDay: task.timesPerDay, timesDone: task.timesDone } : {}),
    // The agent can go on: the answer is in the log.
    ownerReplied: isWaitingForOwner(task) && task.lastNoteBy === 'user',
  });

const listLiveProjects = async (db: D1Database): Promise<Project[]> =>
  (
    await db
      .prepare(`SELECT ${select(PROJECT_COLUMNS)} FROM projects WHERE deleted_at IS NULL ORDER BY key`)
      .all<Project>()
  ).results;

export async function listProjects(db: D1Database) {
  const [projects, { results }] = await Promise.all([
    listLiveProjects(db),
    db
      .prepare(
        `SELECT project_id AS id, COUNT(*) AS count FROM tasks
         WHERE deleted_at IS NULL AND status NOT IN ('done', 'cancelled') GROUP BY project_id`,
      )
      .all<{ id: string | null; count: number }>(),
  ]);
  const open = new Map(results.map(({ id, count }) => [id, count]));
  return projects.map(({ id, key, name, description }) =>
    compact({ key, name, description, openTasks: open.get(id) ?? 0 }),
  );
}

export async function ensureProject(
  db: D1Database,
  input: { key: string; name?: string; description?: string },
) {
  const key = projectKey(input.key);
  if (!key) throw new AgentError('`key` needs at least one letter or digit.');
  const projects = await listLiveProjects(db);
  const existing = projects.find((project) => project.key === key);
  if (existing) return { key, name: existing.name, created: false };

  const name = input.name ?? input.key;
  const now = new Date().toISOString();
  // Another agent can add the same project at the same moment.
  await db.batch([
    db.prepare(NEXT_REV),
    db
      .prepare(
        `INSERT INTO projects (id, key, name, description, color, created_at, updated_at, rev)
         VALUES (?, ?, ?, ?, ?, ?, ?, ${REV}) ON CONFLICT DO NOTHING`,
      )
      .bind(
        crypto.randomUUID(),
        key,
        name,
        input.description ?? '',
        PROJECT_COLORS[projects.length % PROJECT_COLORS.length]!,
        now,
        now,
      ),
  ]);
  return { key, name, created: true };
}

async function projectId(db: D1Database, key: string | null): Promise<string | null> {
  if (key === null) return null;
  const projects = await listLiveProjects(db);
  const project = projects.find((candidate) => candidate.key === projectKey(key));
  if (project) return project.id;
  const known = projects.map((candidate) => candidate.key).join(', ') || 'none yet';
  throw new AgentError(`No project "${key}". Known: ${known}. Add it with upsert_project.`);
}

export async function searchTasks(
  db: D1Database,
  input: { project?: string | null; statuses?: Status[]; query?: string; limit: number },
) {
  const statuses = input.statuses?.length ? input.statuses : STATUSES.filter((status) => isOpen({ status }));
  const where = ['deleted_at IS NULL', 'status IN (SELECT value FROM json_each(?))'];
  const params: (string | number | null)[] = [JSON.stringify(statuses)];
  if (input.project !== undefined) {
    where.push('project_id IS ?');
    params.push(await projectId(db, input.project));
  }
  let order = 'updated_at DESC';
  const words = searchWords(input.query ?? '');
  if (words.length > 0) {
    // LOWER() in SQLite works for English only (`GitHub`), so for other languages the usual spellings
    // are looked for in the text as it is. More words, higher rank.
    const text = `(tasks.title || ' ' || tasks.description)`;
    const score = `(SELECT COUNT(DISTINCT w.value ->> 0) FROM json_each(?) AS w, json_each(w.value) AS s
      WHERE instr(${text}, s.value) > 0 OR instr(LOWER(${text}), s.value) > 0)`;
    const json = JSON.stringify(words);
    where.push(`${score} > 0`);
    order = `${score} DESC, updated_at DESC`;
    params.push(json, json);
  }
  const tasks = await findTasks(
    db,
    `${where.join(' AND ')} ORDER BY ${order} LIMIT ?`,
    ...params,
    input.limit,
  );
  return tasks.map(summary);
}

/** Each word as it can be spelled. Long words lose their ending: `оплату` also finds `оплата`. */
export function searchWords(query: string): string[][] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const stems = words
    .filter((word) => word.length > 2 || /\p{N}/u.test(word))
    .map((word) => (word.length > 5 ? word.slice(0, -2) : word));
  return [...new Set(stems)]
    .slice(0, SEARCH_WORDS)
    .map((word) => [word, word.charAt(0).toUpperCase() + word.slice(1), word.toUpperCase()]);
}

async function liveTask(db: D1Database, id: string): Promise<Found> {
  const [task] = await findTasks(db, 'id = ?', id);
  if (!task) throw new AgentError(`No task "${id}". Look for it with find_tasks.`);
  if (task.deletedAt) throw new AgentError('The owner has deleted this task. Do not add it again.');
  return task;
}

export async function readTask(db: D1Database, id: string) {
  const task = await liveTask(db, id);
  const { results } = await db
    .prepare(
      `SELECT body, origin, agent_name AS agentName, created_at AS createdAt FROM task_notes
       WHERE task_id = ? ORDER BY created_at DESC LIMIT ${LOG_LIMIT}`,
    )
    .bind(id)
    .all<Pick<TaskNote, 'body' | 'origin' | 'agentName' | 'createdAt'>>();
  return {
    ...summary(task),
    description: task.description,
    log: results.reverse().map(({ body, origin, agentName, createdAt }) => ({
      by: origin === 'user' ? 'owner' : (agentName ?? 'agent'),
      at: createdAt,
      body,
    })),
  };
}

export interface TaskInput {
  agent: string;
  id?: string;
  project?: string | null;
  externalKey?: string;
  title?: string;
  description?: string;
  status?: Status;
  priority?: Task['priority'];
  income?: Task['income'];
  scheduledOn?: string | null;
  scheduledTime?: string | null;
  durationMinutes?: number | null;
  dueOn?: string | null;
  repeat?: string | null;
  timesPerDay?: number;
  note?: string;
}

/** Adds a task or changes the given fields of an existing one, and tells the owner if it matters. */
export async function writeTask(env: Env, input: TaskInput) {
  const db = env.DB;
  const project = input.project === undefined ? undefined : await projectId(db, input.project);
  const now = new Date().toISOString();
  const { today, timeZone } = await ownerTime(db, new Date(now));
  const existing = await findExisting(db, input, project, today, timeZone);
  const { title, description, status, priority, income, scheduledOn, dueOn, timesPerDay } = input;
  const dates = {
    scheduledOn: scheduledOn === undefined ? (existing?.scheduledOn ?? null) : scheduledOn,
    dueOn: dueOn === undefined ? (existing?.dueOn ?? null) : dueOn,
  };
  const repeat = input.repeat && readRepeat(input.repeat, calendarDay(dates) ?? today);
  const given = {
    projectId: project,
    title,
    description,
    status,
    priority,
    income,
    scheduledOn,
    scheduledTime: input.scheduledTime,
    durationMinutes: input.durationMinutes,
    dueOn,
    repeat,
    timesPerDay,
  };

  const statusChanged = status !== undefined && status !== existing?.status;
  if (statusChanged && isWaitingForOwner({ status }) && !input.note) {
    throw new AgentError(
      `Status ${status} needs a \`note\`: ${status === 'needs_input' ? 'your question with options' : 'the result, or a link to it'}.`,
    );
  }

  /** A new rule moves the task to the first day that fits it. */
  const align = (changed: Task) =>
    changed.repeat && changed.repeat !== existing?.repeat ? alignToRepeat(changed, today) : {};

  /** A time belongs to the planned day and goes away with it. */
  const timed = (changed: Task) => {
    if (changed.scheduledOn) return {};
    if (input.scheduledTime) throw new AgentError('`scheduledTime` needs `scheduledOn`.');
    return { scheduledTime: null };
  };

  let task: Task;
  const writes: D1PreparedStatement[] = [];
  if (existing) {
    const wanted: Task = {
      ...existing,
      ...Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)),
    };
    Object.assign(wanted, align(wanted), completion(wanted, existing.completedAt ?? now));
    Object.assign(wanted, timed(wanted));
    const fields = (Object.keys(TASK_COLUMNS) as (keyof Task)[])
      .filter((field) => wanted[field] !== existing[field])
      .map((field) => [field, wanted[field]] as const);
    task = wanted;
    if (fields.length > 0) {
      const columns = fields.map(([field]) => `${TASK_COLUMNS[field]} = ?`);
      writes.push(
        db
          .prepare(`UPDATE tasks SET ${columns.join(', ')}, updated_at = ?, rev = ${REV} WHERE id = ?`)
          .bind(...fields.map(([, value]) => value as string | number | null), now, existing.id),
      );
    }
  } else {
    if (!title) throw new AgentError('A new task needs a `title`.');
    task = {
      id: crypto.randomUUID(),
      projectId: project ?? null,
      title,
      description: description ?? '',
      status: status ?? 'todo',
      priority: priority ?? 'medium',
      income: income ?? 0,
      scheduledOn: scheduledOn ?? null,
      scheduledTime: input.scheduledTime ?? null,
      durationMinutes: input.durationMinutes ?? null,
      dueOn: dueOn ?? null,
      repeat: repeat ?? null,
      timesPerDay: timesPerDay ?? 1,
      timesDone: 0,
      urgent: null,
      important: null,
      origin: 'agent',
      agentName: input.agent,
      externalKey: input.externalKey ?? null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    Object.assign(task, align(task), completion(task, now));
    Object.assign(task, timed(task));
    writes.push(insertTask(db, task));
  }

  if (statusChanged && status === 'done') {
    const next = nextTask(task, today, now);
    // It is there already if the owner has completed the task too, or deleted if it was reopened.
    if (next) {
      const columns = Object.values(TASK_COLUMNS).filter((column) => column !== 'id');
      writes.push(
        insertTask(
          db,
          next,
          `ON CONFLICT (id) DO UPDATE SET rev = excluded.rev,
             ${columns.map((column) => `${column} = excluded.${column}`).join(', ')}
           WHERE tasks.deleted_at IS NOT NULL`,
        ),
      );
    }
  } else if (statusChanged && existing?.status === 'done' && existing.repeat) {
    // The same condition as `isUntouched`.
    writes.push(
      db
        .prepare(
          `UPDATE tasks SET deleted_at = ?1, updated_at = ?1, rev = ${REV}
           WHERE id = ?2 AND status = 'todo' AND times_done = 0 AND deleted_at IS NULL`,
        )
        .bind(now, nextTaskId(existing.id)),
    );
  }

  // An agent that got no answer repeats the call; the log must not repeat with it.
  const repeated =
    existing?.lastNote === input.note &&
    existing?.lastNoteBy === 'agent' &&
    existing.lastNoteAgent === input.agent;
  const note = repeated ? undefined : input.note;
  if (note) {
    writes.push(
      db
        .prepare(
          `INSERT INTO task_notes (id, task_id, body, origin, agent_name, created_at, rev)
           VALUES (?, ?, ?, 'agent', ?, ?, ${REV})`,
        )
        .bind(crypto.randomUUID(), task.id, note, input.agent, now),
    );
  }

  const result = compact({
    id: task.id,
    status: task.status,
    scheduledOn: task.repeat && task.scheduledOn,
    dueOn: task.repeat && task.dueOn,
    repeat: task.repeat,
  });
  if (writes.length === 0) return { ...result, result: 'unchanged' };
  try {
    await db.batch([db.prepare(NEXT_REV), ...writes]);
  } catch (error) {
    if (!String(error).includes('UNIQUE')) throw error;
    throw new AgentError('This project already has a task with this `externalKey`. Try again.');
  }
  // The write is saved: a failed notification must not make the agent repeat it.
  const notified = await notifyTaskChange(env, {
    by: 'agent',
    task,
    created: !existing,
    statusChanged,
    noted: note !== undefined,
    rescheduled: existing !== undefined && isRescheduled(existing, task),
    note,
  }).catch((error: unknown) => {
    console.error(error);
    return null;
  });
  const moved = isOpen(task) && task.scheduledOn !== (existing?.scheduledOn ?? null);
  return {
    ...result,
    result: existing ? 'updated' : 'created',
    ownerNotified: notified !== null,
    ...(moved ? await holidayWarning(db, task.scheduledOn) : {}),
  };
}

const insertTask = (db: D1Database, task: Task, conflict = '') => {
  const fields = Object.keys(TASK_COLUMNS) as (keyof Task)[];
  return db
    .prepare(
      `INSERT INTO tasks (${fields.map((field) => TASK_COLUMNS[field]).join(', ')}, rev)
       VALUES (${fields.map(() => '?').join(', ')}, ${REV}) ${conflict}`,
    )
    .bind(...fields.map((field) => task[field]));
};

function readRepeat(rule: string, start: string): string {
  const repeat = parseRepeat(rule, start);
  if (repeat) return formatRepeat(repeat);
  throw new AgentError(
    `Unknown \`repeat\` "${rule}". Use FREQ=DAILY, FREQ=WEEKLY;BYDAY=MO,FR or FREQ=MONTHLY;BYMONTHDAY=31, and INTERVAL if needed. Other parts are not supported.`,
  );
}

async function workCalendar(db: D1Database) {
  const [hours, years] = await Promise.all([
    db.prepare(`SELECT ${select(WORK_HOURS_COLUMNS)} FROM work_hours`).all<WorkHours>(),
    db.prepare(`SELECT ${select(HOLIDAY_COLUMNS)} FROM holidays`).all<HolidayRow>(),
  ]);
  return { hours: hours.results, holidays: holidaysByDay(years.results.map(toHolidayYear)) };
}

/** Agents do not always look at the agenda first. The owner decides, so the task stays where it is. */
async function holidayWarning(db: D1Database, day: string | null) {
  if (!day) return {};
  const { hours, holidays } = await workCalendar(db);
  const name = holidays.get(day);
  if (!name || workMinutes(hours, holidays, day) > 0) return {};
  return {
    warning: `${day} is a public holiday (${name}). Move work to a working day, unless the owner asked for this day.`,
  };
}

/** The day it is for the owner, by the phone used last. */
async function ownerTime(db: D1Database, now: Date) {
  const [device] = await listDevices(db);
  const timeZone = device?.timeZone ?? 'UTC';
  return { timeZone, today: localTime(now, timeZone).day };
}

async function findExisting(
  db: D1Database,
  { id, externalKey, status }: TaskInput,
  project: string | null | undefined,
  today: string,
  timeZone: string,
): Promise<Found | undefined> {
  if (id) return liveTask(db, id);
  if (!externalKey) return undefined;
  let [task] = await findTasks(
    db,
    'project_id IS ? AND external_key = ? ORDER BY deleted_at IS NOT NULL LIMIT 1',
    project ?? null,
    externalKey,
  );
  if (task?.status === 'done' && task.repeat) {
    // The key belongs to the first task of the series; the agent means the open one.
    const [current, previous] = await findTasks(
      db,
      `id BETWEEN ? AND ?
       ORDER BY deleted_at IS NULL AND status NOT IN ('done', 'cancelled') DESC, created_at DESC, id DESC
       LIMIT 2`,
      ...seriesIds(task.id),
    );
    // An agent that got no answer repeats "done"; that must not complete the next one too.
    const repeated =
      status === 'done' &&
      (calendarDay(current!) ?? '') > today &&
      previous?.completedAt &&
      localTime(new Date(previous.completedAt), timeZone).day === today;
    task = repeated ? previous : current;
  }
  if (task?.deletedAt) {
    throw new AgentError('The owner has deleted this task. Do not add it again.');
  }
  return task;
}

/** The owner's plan as the app shows it, in the time zone of the owner's phone. */
export async function agenda(db: D1Database, days: number, now: Date) {
  const { today, timeZone } = await ownerTime(db, now);
  // What is done today has taken its time. Two days back cover today in every time zone.
  const [tasks, { hours, holidays }] = await Promise.all([
    findTasks(
      db,
      `deleted_at IS NULL AND (status NOT IN ('done', 'cancelled') OR status = 'done' AND completed_at > ?)`,
      new Date(now.getTime() - 2 * 86_400_000).toISOString(),
    ),
    workCalendar(db),
  ]);
  const plan = planDay(tasks, today);
  const show = (list: Task[]) => (list as Found[]).map(summary);
  const last = addDays(today, days - 1);
  const later = [...groupByDay(tasks.filter((task) => !isWaitingForOwner(task)))]
    .filter(([day]) => day > today && day <= last)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const range = Array.from({ length: days }, (_, index) => addDays(today, index));
  const loads = workload(
    tasks,
    hours,
    holidays,
    today,
    range,
    (moment) => localTime(moment, timeZone).day,
  );
  return {
    today,
    time: [...loads].map(([day, { workMinutes, plannedMinutes, unestimated }]) => ({
      day,
      ...(holidays.has(day) ? { holiday: holidays.get(day) } : {}),
      workMinutes,
      plannedMinutes,
      freeMinutes: Math.max(0, workMinutes - plannedMinutes),
      ...(unestimated.length > 0 ? { tasksWithoutDuration: unestimated.length } : {}),
    })),
    waitingForOwner: show(plan.waiting),
    overdue: show(plan.overdue),
    planned: show(plan.today),
    ...(days > 1 ? { later: later.map(([day, list]) => ({ day, tasks: show(list) })) } : {}),
    undated: show(plan.undated.slice(0, 20)),
  };
}
