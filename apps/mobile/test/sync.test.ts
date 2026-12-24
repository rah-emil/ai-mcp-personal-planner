import {
  addDays,
  localDay,
  syncRequestSchema,
  type SyncRequest,
  type SyncResponse,
  type Task,
  type TaskDraft,
} from '@planner/shared';
import type { SQLiteDatabase } from 'expo-sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { publicHolidays } from '@/api/holidays';
import { migrate } from '@/db/migrations';
import * as repository from '@/db/repository';
import { transaction } from '@/db/rows';
import { syncDatabase } from '@/db/sync';

import { openDatabase } from './database';

vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));

const draft = (values: Partial<TaskDraft> = {}): TaskDraft => ({
  projectId: null,
  title: 'Fix checkout',
  description: 'Old',
  status: 'todo',
  priority: 'medium',
  income: 0,
  scheduledOn: null,
  scheduledTime: null,
  durationMinutes: null,
  dueOn: null,
  repeat: null,
  timesPerDay: 1,
  timesDone: 0,
  urgent: true,
  important: null,
  ...values,
});

let db: SQLiteDatabase;
let requests: SyncRequest[];
let databaseId: string;
/** What the server has to say, one answer per request; then nothing new. */
let answers: Partial<SyncResponse>[];
let during: (() => Promise<unknown>) | null;

const exchange = async (request: SyncRequest): Promise<SyncResponse> => {
  requests.push(syncRequestSchema.parse(JSON.parse(JSON.stringify(request))));
  const empty = { databaseId, rev: 0, more: true, projects: [], tasks: [], notes: [], workHours: [], holidays: [] };
  if (request.databaseId !== databaseId) return empty;
  await during?.();
  during = null;
  return { ...empty, rev: request.since, more: false, ...answers.shift() };
};
const sync = () => {
  requests = [];
  return syncDatabase(db, exchange);
};
const write = <T>(work: () => Promise<T>) => transaction(db, work);
const addTask = (values?: Partial<TaskDraft>) =>
  write(() => repository.createTask(db, draft(values)));
const getTask = async (id: string) =>
  (await repository.listTasks(db)).find((task) => task.id === id) as Task;
const last = () => requests.at(-1)!;

beforeEach(async () => {
  db = openDatabase();
  await migrate(db);
  databaseId = 'first';
  answers = [];
  during = null;
});

describe('syncDatabase', () => {
  it('uploads everything that was on the phone before the server, once', async () => {
    const projectId = await write(() =>
      repository.createProject(db, { name: 'Shop', description: '', color: 'teal' }),
    );
    const id = await addTask({ projectId });
    await write(() => repository.addNote(db, id, 'Hello'));
    // As after an update from a version without the queue.
    await db.runAsync('DELETE FROM outbox');

    await sync();
    expect(last().projects).toMatchObject([{ row: { id: projectId, key: 'shop' }, fields: null }]);
    expect(last().tasks).toEqual([{ row: await getTask(id), fields: null }]);
    expect(last().notes).toMatchObject([{ taskId: id, body: 'Hello' }]);

    await sync();
    expect(last()).toMatchObject({ databaseId: 'first', projects: [], tasks: [], notes: [] });
  });

  it('sends only the fields that have changed', async () => {
    const id = await addTask();
    await sync();
    await write(async () => {
      const task = await getTask(id);
      await repository.updateTask(db, task, { ...task, title: ' Fix checkout ' });
    });
    await sync();
    expect(last().tasks).toEqual([]);

    const task = await getTask(id);
    await write(() => repository.updateTask(db, task, { ...task, status: 'done' }));
    await write(async () =>
      repository.updateTask(db, await getTask(id), { ...(await getTask(id)), dueOn: '2026-01-12' }),
    );
    await sync();
    expect(last().tasks).toHaveLength(1);
    expect(last().tasks[0]!.fields!.toSorted()).toEqual(['completedAt', 'dueOn', 'status', 'timesDone']);
  });

  it('keeps the queue when the server cannot be reached', async () => {
    const id = await addTask();
    await sync();
    await write(() => repository.deleteTask(db, id));
    await expect(
      syncDatabase(db, async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    await sync();
    expect(last().tasks).toMatchObject([{ row: { id }, fields: ['deletedAt'] }]);
  });

  it('saves what the server has, but not over a change made meanwhile', async () => {
    const id = await addTask();
    await sync();
    const task = await getTask(id);
    answers = [{ rev: 5, tasks: [{ ...task, title: 'Agent', description: 'Agent' }] }];
    during = () => write(() => repository.updateTask(db, task, { ...task, title: 'Owner' }));
    expect(await sync()).toBe(true);
    expect(await getTask(id)).toMatchObject({ title: 'Owner', description: 'Agent', urgent: true });

    await sync();
    expect(last()).toMatchObject({ since: 5, tasks: [{ row: { title: 'Owner' }, fields: ['title'] }] });
  });

  it('puts rows in order even when a task comes a page before its project', async () => {
    await sync();
    const id = await addTask();
    const task = { ...(await getTask(id)), id: crypto.randomUUID(), projectId: crypto.randomUUID() };
    const { createdAt, updatedAt } = task;
    const project = { key: 'shop', name: 'Shop', description: '', color: 'teal' } as const;
    answers = [
      { rev: 1, more: true, tasks: [task] },
      { rev: 2, projects: [{ ...project, id: task.projectId, createdAt, updatedAt, deletedAt: null }] },
    ];
    await sync();
    expect(requests.map(({ since }) => since)).toEqual([0, 1]);
    expect(await getTask(task.id)).toEqual(task);
  });

  it('sends a long queue in parts', async () => {
    for (let index = 0; index < 120; index++) await addTask({ description: 'я'.repeat(4000) });
    await sync();
    const sent = requests.flatMap(({ tasks }) => tasks.map(({ row }) => row.id));
    expect(new Set(sent).size).toBe(120);
    expect(sent).toHaveLength(120);
    for (const request of requests) {
      expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(1_000_000);
    }
  });

  it('uploads everything again to another server', async () => {
    const kept = await addTask();
    const deleted = await addTask();
    await sync();
    await write(() => repository.deleteTask(db, deleted));
    await sync();
    databaseId = 'second';
    await sync();
    expect(last()).toMatchObject({ databaseId: 'second', since: 0 });
    expect(last().tasks.map(({ row, fields }) => [row.id, fields])).toEqual([[kept, null]]);
  });
});

describe('repeating tasks', () => {
  const change = async (id: string, values: Partial<TaskDraft>) => {
    const task = await getTask(id);
    await write(() => repository.updateTask(db, task, { ...task, ...values }));
  };
  const open = async () =>
    (await repository.listTasks(db)).filter((task) => task.status !== 'done');

  it('adds the next one when done, and takes it back when reopened', async () => {
    const today = localDay(new Date());
    const id = await addTask({ repeat: 'FREQ=DAILY', timesPerDay: 2, scheduledOn: today });
    await change(id, { status: 'done' });
    expect(await getTask(id)).toMatchObject({ status: 'done', timesDone: 2 });
    const [next] = await open();
    expect(next).toMatchObject({ scheduledOn: addDays(today, 1), timesDone: 0, status: 'todo' });

    await sync();
    expect(last().tasks).toMatchObject([{ row: { id } }, { row: { id: next.id }, fields: null }]);

    await change(id, { status: 'todo' });
    expect(await open()).toMatchObject([{ id, timesDone: 1, completedAt: null }]);
    await change(id, { status: 'done', title: 'New' });
    expect(await open()).toMatchObject([{ id: next.id, title: 'New', deletedAt: null }]);

    // What the owner has started stays.
    await change(next.id, { status: 'in_progress' });
    await change(id, { status: 'todo' });
    expect(await open()).toHaveLength(2);
  });

  it('sends the work window and takes what the server has', async () => {
    await sync();
    await write(() => repository.setWorkHours(db, 'SA', 120));
    await write(() => repository.setWorkHours(db, 'SA', 180));
    const sunday = { id: 'SU' as const, minutes: 60, updatedAt: '2026-01-10T10:00:00.000Z' };
    answers = [{ rev: 5, workHours: [sunday] }];
    await sync();
    expect(last().workHours).toMatchObject([{ id: 'SA', minutes: 180 }]);
    expect(await repository.listWorkHours(db)).toMatchObject([{ id: 'SA', minutes: 180 }, sunday]);
    await sync();
    expect(last().workHours).toEqual([]);
  });
});

describe('holidays', () => {
  const holiday = { date: '2027-04-30', name: 'Good Friday', global: true, types: ['Public'] };

  it('are days off for the whole country, not only for banks or a region', () => {
    expect(
      publicHolidays([
        holiday,
        { ...holiday, name: 'Another name' },
        { ...holiday, date: '2027-05-04', types: ['Bank'] },
        { ...holiday, date: '2027-05-05', global: false },
      ]),
    ).toEqual([{ day: '2027-04-30', name: 'Good Friday' }]);
  });

  it('go to the server and come from it', async () => {
    const days = [{ day: '2027-04-30', name: 'Good Friday' }];
    await write(() => repository.setHolidays(db, 'CY', { '2027': days }));
    await sync();
    expect(last().holidays).toMatchObject([{ id: '2027', country: 'CY', days }]);

    const year = { id: '2028', country: 'GR', days: [], updatedAt: '2027-01-01T00:00:00.000Z' };
    answers = [{ rev: 5, holidays: [year] }];
    expect(await sync()).toBe(true);
    expect(last().holidays).toEqual([]);
    expect(await repository.listHolidayYears(db)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: '2027', days }), year]),
    );
  });

  it('are not updated for a country that is no longer chosen', async () => {
    await write(() => repository.setHolidays(db, null, { '2027': [] }));
    await write(() => repository.refreshHolidays(db, 'CY', { '2027': [{ day: '2027-01-01', name: 'A' }] }));
    expect(await repository.listHolidayYears(db)).toMatchObject([{ country: null, days: [] }]);
  });
});

describe('review', () => {
  it('shows the last entry of the tasks in review only', async () => {
    const agent = { origin: 'agent', agentName: 'codex' } as const;
    const ready = await repository.createTask(db, draft({ status: 'in_review' }), agent);
    const asked = await repository.createTask(db, draft({ status: 'needs_input' }), agent);
    vi.useFakeTimers({ now: new Date('2026-01-05T10:00:00Z') });
    await repository.addNote(db, ready, 'First result', agent);
    await repository.addNote(db, asked, 'A question', agent);
    vi.setSystemTime(new Date('2026-01-05T11:00:00Z'));
    await repository.addNote(db, ready, 'Second result', agent);
    vi.useRealTimers();

    const notes = await repository.listReviewNotes(db);
    expect([...notes].map(([id, note]) => [id, note.body])).toEqual([[ready, 'Second result']]);
  });
});
