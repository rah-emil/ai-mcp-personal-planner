import type { Project, SyncRequest, SyncResponse, Task, TaskNote } from '@planner/shared';
import { env } from 'cloudflare:workers';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { NEXT_REV, REV } from '../src/sync';
import { AGENT, APP, call, clear, migrate } from './setup';

const T1 = '2026-01-10T10:00:00.000Z';
const T2 = '2026-01-10T11:00:00.000Z';
const times = { createdAt: T1, updatedAt: T1, deletedAt: null };

const project = (values: Partial<Project> = {}): Project => ({
  id: crypto.randomUUID(),
  key: 'shop',
  name: 'Shop',
  description: '',
  color: 'teal',
  ...times,
  ...values,
});
const task = (values: Partial<Task> = {}): Task => ({
  id: crypto.randomUUID(),
  projectId: null,
  title: 'Fix checkout',
  description: 'Old',
  status: 'todo',
  priority: 'medium',
  income: 2,
  scheduledOn: null,
  scheduledTime: null,
  durationMinutes: null,
  dueOn: '2026-01-12',
  repeat: null,
  timesPerDay: 1,
  timesDone: 0,
  urgent: true,
  important: null,
  origin: 'user',
  agentName: null,
  externalKey: null,
  completedAt: null,
  ...times,
  ...values,
});
const note = (taskId: string, body = 'Hi'): TaskNote => ({
  id: crypto.randomUUID(),
  taskId,
  body,
  origin: 'user',
  agentName: null,
  createdAt: T1,
});

let databaseId: string;
const exchange = async (request: Partial<SyncRequest> = {}): Promise<SyncResponse> => {
  const body = { databaseId, since: 0, projects: [], tasks: [], notes: [], ...request };
  const response = await call('/v1/sync', APP, { body });
  expect(response.status, await response.clone().text()).toBe(200);
  return response.json();
};
/** What an agent's write will do from stage 4 on. */
const agentSets = (id: string, set: string) =>
  env.DB.batch([
    env.DB.prepare(NEXT_REV),
    env.DB.prepare(`UPDATE tasks SET ${set}, rev = ${REV} WHERE id = ?`).bind(id),
  ]);

beforeAll(migrate);
beforeEach(async () => {
  await clear('task_notes', 'tasks', 'projects', 'work_hours', 'holidays');
  ({ databaseId } = await exchange({ databaseId: null }));
});

describe('POST /v1/sync', () => {
  it('is for the app only and checks every row', async () => {
    const body = { databaseId, since: 0, projects: [], tasks: [], notes: [] };
    expect((await call('/v1/sync', undefined, { body })).status).toBe(401);
    expect((await call('/v1/sync', AGENT, { body })).status).toBe(403);
    const wrong = { row: { ...task(), status: 'later' }, fields: null };
    expect((await call('/v1/sync', APP, { body: { ...body, tasks: [wrong] } })).status).toBe(400);
    const origin = { row: task(), fields: ['origin'] };
    expect((await call('/v1/sync', APP, { body: { ...body, tasks: [origin] } })).status).toBe(400);
  });

  it('accepts an older app and keeps what it does not know', async () => {
    const row = task();
    const { repeat, timesPerDay, timesDone, scheduledTime, durationMinutes, ...old } = row;
    await exchange({ tasks: [{ row: old as Task, fields: null }] });
    await agentSets(row.id, "repeat = 'FREQ=DAILY', times_per_day = 3, duration_minutes = 45");
    const edited = { ...old, title: 'New', updatedAt: T2 } as Task;
    const { tasks } = await exchange({ tasks: [{ row: edited, fields: ['title'] }] });
    expect(tasks).toMatchObject([
      { title: 'New', repeat: 'FREQ=DAILY', timesPerDay: 3, timesDone, durationMinutes: 45 },
    ]);
    expect([repeat, timesPerDay, durationMinutes]).toEqual([null, 1, null]);
  });

  it('returns what was sent, once', async () => {
    const shop = project();
    const checkout = task({ projectId: shop.id });
    const reply = note(checkout.id);
    const push = {
      projects: [{ row: shop, fields: null }],
      tasks: [{ row: checkout, fields: null }],
      notes: [reply],
    };
    const first = await exchange(push);
    expect(first).toMatchObject({ projects: [shop], tasks: [checkout], notes: [reply], more: false });
    // The phone repeats a request when the answer was lost.
    const repeated = await exchange(push);
    expect(repeated).toMatchObject({ projects: [shop], tasks: [checkout], notes: [reply] });
    expect(await exchange({ since: repeated.rev })).toMatchObject({
      rev: repeated.rev,
      projects: [],
      tasks: [],
      notes: [],
    });
  });

  it('changes only the listed fields, so both sides keep their edits', async () => {
    const row = task();
    const { rev } = await exchange({ tasks: [{ row, fields: null }] });
    await agentSets(row.id, "description = 'New', status = 'in_progress'");
    const edited = { ...row, dueOn: null, urgent: false, updatedAt: T2 };
    const { tasks } = await exchange({
      since: rev,
      tasks: [{ row: edited, fields: ['dueOn', 'urgent'] }],
    });
    expect(tasks).toEqual([{ ...edited, description: 'New', status: 'in_progress' }]);
  });

  it('keeps the newer version when the phone joins a database that has the row', async () => {
    const [stale, fresh] = [task(), task()];
    await exchange({ tasks: [stale, fresh].map((row) => ({ row, fields: null })) });
    await agentSets(stale.id, `title = 'Agent', updated_at = '${T2}'`);
    const { tasks } = await exchange({
      tasks: [
        { row: { ...stale, title: 'Phone' }, fields: null },
        { row: { ...fresh, title: 'Phone', updatedAt: T2 }, fields: null },
      ],
    });
    expect(new Map(tasks.map(({ id, title }) => [id, title]))).toEqual(
      new Map([
        [stale.id, 'Agent'],
        [fresh.id, 'Phone'],
      ]),
    );
  });

  it('ignores a request meant for another database', async () => {
    const answer = await exchange({
      databaseId: 'other',
      since: 7,
      tasks: [{ row: task(), fields: null }],
    });
    expect(answer).toEqual({ databaseId, rev: 0, more: true, projects: [], tasks: [], notes: [], workHours: [], holidays: [] });
    expect((await exchange()).tasks).toEqual([]);
  });

  it('resolves clashes with what agents wrote instead of failing', async () => {
    const [agents, phones] = [project(), project()];
    await exchange({ projects: [{ row: agents, fields: null }] });
    const { projects } = await exchange({ projects: [{ row: phones, fields: null }] });
    const keys = new Map(projects.map(({ id, key }) => [id, key]));
    expect(keys.get(agents.id)).toBe('shop');
    expect(keys.get(phones.id)).toBe(`shop-${phones.id.slice(0, 8)}`);

    const kept = task({ projectId: agents.id, externalKey: 'issue-1' });
    const moved = task({ projectId: phones.id, externalKey: 'issue-1' });
    await exchange({ tasks: [kept, moved].map((row) => ({ row, fields: null })) });
    const { tasks } = await exchange({
      tasks: [
        { row: { ...moved, projectId: agents.id }, fields: ['projectId'] },
        { row: task({ projectId: crypto.randomUUID(), title: 'Lost project' }), fields: null },
      ],
      notes: [note(crypto.randomUUID())],
    });
    const byId = new Map(tasks.map((row) => [row.id, row]));
    expect(byId.get(kept.id)?.externalKey).toBe('issue-1');
    expect(byId.get(moved.id)).toMatchObject({ projectId: agents.id, externalKey: null });
    expect(tasks.find(({ title }) => title === 'Lost project')?.projectId).toBeNull();
  });

  it('keeps the newest work window', async () => {
    const saturday = { id: 'SA' as const, minutes: 120, updatedAt: T2 };
    const day = { id: '2026-01-12', minutes: 60, updatedAt: T1 };
    const { rev, workHours } = await exchange({ workHours: [saturday, day] });
    expect(workHours).toEqual(expect.arrayContaining([saturday, day]));
    // From a phone that was offline for a while.
    await exchange({ workHours: [{ ...saturday, minutes: 300, updatedAt: T1 }] });
    const usual = { ...day, minutes: null, updatedAt: T2 };
    expect((await exchange({ since: rev, workHours: [usual] })).workHours).toEqual([usual]);
    expect((await exchange()).workHours).toEqual(expect.arrayContaining([saturday, usual]));
    const body = { databaseId, since: 0, projects: [], tasks: [], notes: [] };
    const wrong = { ...day, id: 'someday' };
    expect((await call('/v1/sync', APP, { body: { ...body, workHours: [wrong] } })).status).toBe(400);
  });

  it('keeps the newest holidays of a year', async () => {
    const days = [{ day: '2026-12-25', name: 'Christmas Day' }];
    const year = { id: '2026', country: 'CY', days, updatedAt: T2 };
    const { rev, holidays } = await exchange({ holidays: [year] });
    expect(holidays).toEqual([year]);
    await exchange({ holidays: [{ ...year, country: 'GR', days: [], updatedAt: T1 }] });
    expect((await exchange()).holidays).toEqual([year]);
    const off = { ...year, country: null, days: [], updatedAt: '2026-01-10T12:00:00.000Z' };
    expect((await exchange({ since: rev, holidays: [off] })).holidays).toEqual([off]);
    const body = { databaseId, since: 0, projects: [], tasks: [], notes: [] };
    const wrong = { ...year, country: 'Cyprus' };
    expect((await call('/v1/sync', APP, { body: { ...body, holidays: [wrong] } })).status).toBe(400);
  });

  it('splits a long answer into pages without losing rows', async () => {
    const rows = Array.from({ length: 230 }, () => task());
    for (let start = 0; start < rows.length; start += 100) {
      const part = rows.slice(start, start + 100);
      await exchange({ since: 1e9, tasks: part.map((row) => ({ row, fields: null })) });
    }
    const seen = new Set<string>();
    let [since, more, pages] = [0, true, 0];
    while (more) {
      const page = await exchange({ since });
      page.tasks.forEach(({ id }) => seen.add(id));
      ({ rev: since, more } = page);
      pages++;
    }
    expect(seen.size).toBe(230);
    expect(pages).toBe(2);
  });

  it('refuses more than 100 changes at once', async () => {
    const tasks = Array.from({ length: 101 }, () => ({ row: task(), fields: null }));
    const body = { databaseId, since: 0, projects: [], tasks, notes: [] };
    expect((await call('/v1/sync', APP, { body })).status).toBe(400);
  });
});
