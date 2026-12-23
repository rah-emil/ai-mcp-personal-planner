import { localDay, nextTask, type SyncResponse, type Task } from '@planner/shared';
import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { searchWords } from '../src/tasks';
import { AGENT, APP, call, clear, migrate } from './setup';

const rpc = async (method: string, params: object = {}, token = AGENT) => {
  const response = await call('/mcp', token, {
    body: { jsonrpc: '2.0', id: 1, method, params },
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
  });
  const text = await response.text();
  const json = text.startsWith('{') ? text : text.match(/^data: (\{.*)$/m)?.[1];
  return { status: response.status, body: JSON.parse(json ?? 'null') };
};
/** Resolves to what the tool returned; a refusal becomes `{ refused }`. */
const tool = async (name: string, args: object = {}) => {
  const { body } = await rpc('tools/call', { name, arguments: args });
  const { content, isError } = body.result;
  return isError ? { refused: content[0].text as string } : JSON.parse(content[0].text);
};
const agent = 'codex';
const add = (values: object) => tool('upsert_task', { agent, ...values });

let pushes: { title: string; subtitle: string; body: string }[];
let database: { databaseId: string; since: number };
const phone = async (changes: object = {}): Promise<SyncResponse> => {
  const body = { ...database, projects: [], tasks: [], notes: [], ...changes };
  return (await call('/v1/sync', APP, { body })).json();
};

beforeAll(migrate);
beforeEach(async () => {
  await clear('owner_requests', 'task_notes', 'tasks', 'projects', 'devices', 'work_hours', 'holidays');
  pushes = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    pushes.push(JSON.parse(String(init.body)).aps.alert);
    return new Response(null, { status: 200 });
  });
  database = { databaseId: '', since: 0 };
  database.databaseId = (await phone()).databaseId;
  await call('/v1/devices', APP, {
    body: {
      token: 'ab'.repeat(32),
      environment: 'sandbox',
      bundleId: 'com.example.planner',
      locale: 'en',
      timeZone: 'Europe/Athens',
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('POST /mcp', () => {
  it('is for agents only', async () => {
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    expect((await call('/mcp', undefined, { body })).status).toBe(401);
    expect((await call('/mcp', APP, { body })).status).toBe(403);
  });

  it('introduces itself with rules and tools, none of which deletes', async () => {
    const { body } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(body.result.instructions).toContain('find_tasks first');
    // Longer instructions are cut off by some clients.
    expect(body.result.instructions.length).toBeLessThan(2048);

    const { tools } = (await rpc('tools/list')).body.result;
    expect(tools.map(({ name }: { name: string }) => name)).toEqual([
      'list_projects',
      'upsert_project',
      'find_tasks',
      'get_task',
      'upsert_task',
      'add_note',
      'get_agenda',
    ]);
    // Every conversation of every agent pays for this list.
    expect(JSON.stringify(tools).length).toBeLessThan(6000);
  });

  it('says what is wrong with the arguments', async () => {
    expect((await add({ title: 'A', dueOn: '2026-02-31' })).refused).toContain('YYYY-MM-DD');
    expect((await add({ title: 'A', status: 'later' })).refused).toContain('status');
    expect((await add({ description: 'A' })).refused).toContain('title');
    expect((await add({ title: 'A', project: 'shop' })).refused).toContain('upsert_project');
    expect((await add({ id: 'nope', title: 'A' })).refused).toContain('find_tasks');
  });
});

describe('tasks', () => {
  it('goes the whole way: question, notification, reply on the phone, answer read', async () => {
    await tool('upsert_project', { key: 'My Shop' });
    const question = 'Stripe or Adyen?';
    const task = await add({ project: 'my-shop', title: 'Pick payments', income: 3, priority: 'low' });
    expect(task).toMatchObject({ result: 'created', ownerNotified: false });
    expect((await add({ id: task.id, status: 'needs_input' })).refused).toContain('note');
    expect(await add({ id: task.id, status: 'needs_input', note: question })).toMatchObject({
      result: 'updated',
      ownerNotified: true,
    });
    expect(pushes).toEqual([
      { title: 'Your decision is needed', subtitle: 'Pick payments', body: question },
    ]);

    const pulled = await phone();
    expect(pulled.projects).toMatchObject([{ key: 'my-shop', name: 'My Shop' }]);
    expect(pulled.tasks).toMatchObject([
      { id: task.id, status: 'needs_input', income: 3, origin: 'agent', agentName: agent },
    ]);
    expect(pulled.notes).toMatchObject([{ body: question, origin: 'agent', agentName: agent }]);

    const reply = {
      id: crypto.randomUUID(),
      taskId: task.id,
      body: 'Stripe',
      origin: 'user',
      agentName: null,
      createdAt: new Date(Date.now() + 1000).toISOString(),
    };
    await phone({ notes: [reply] });
    expect(await tool('find_tasks')).toMatchObject([{ id: task.id, ownerReplied: true }]);
    expect((await tool('get_task', { id: task.id })).log).toMatchObject([
      { by: agent, body: question },
      { by: 'owner', body: 'Stripe' },
    ]);
  });

  it('changes only the given fields and does nothing twice', async () => {
    const { id } = await add({ title: 'Draft', description: 'Why', dueOn: '2026-01-12' });
    const { rev } = await phone();
    const change = { id, status: 'done', note: 'Sent' };
    expect(await add(change)).toMatchObject({ result: 'updated' });
    expect(await add(change)).toMatchObject({ result: 'unchanged' });
    database.since = rev;
    const { tasks, notes } = await phone();
    expect(tasks).toMatchObject([{ description: 'Why', dueOn: '2026-01-12', status: 'done' }]);
    expect(tasks[0]!.completedAt).not.toBeNull();
    expect(notes).toHaveLength(1);
    await add({ id, status: 'todo', dueOn: null });
    expect((await phone()).tasks).toMatchObject([{ completedAt: null, dueOn: null }]);
  });

  it('updates the same task for the same external key', async () => {
    await tool('upsert_project', { key: 'shop' });
    for (const project of ['shop', null]) {
      const issue = { project, externalKey: 'issue-1' };
      const first = await add({ ...issue, title: 'Bug' });
      expect(await add({ ...issue, title: 'Bug!' })).toMatchObject({
        id: first.id,
        result: 'updated',
      });
    }
    expect(await tool('find_tasks', { project: 'shop' })).toMatchObject([{ title: 'Bug!' }]);
    expect(await tool('list_projects')).toEqual([{ key: 'shop', name: 'shop', openTasks: 1 }]);
    expect(await tool('upsert_project', { key: 'Shop' })).toMatchObject({ created: false });
  });

  it('does not bring back what the owner has deleted', async () => {
    const { id } = await add({ title: 'Spam', externalKey: 'spam' });
    const [row] = (await phone()).tasks;
    const deletedAt = new Date().toISOString();
    await phone({ tasks: [{ row: { ...row, deletedAt }, fields: ['deletedAt'] }] });
    expect((await add({ title: 'Spam', externalKey: 'spam' })).refused).toContain('deleted');
    expect((await tool('add_note', { agent, id, body: 'Hi' })).refused).toContain('deleted');
    expect(await tool('find_tasks')).toEqual([]);
  });

  it('finds similar tasks in any case and word form, best match first', async () => {
    await add({ title: 'Починить оплату на сайте' });
    await add({ title: 'Оплата хостинга', status: 'done' });
    await add({ title: 'Письмо клиентам', description: 'Про новый сайт' });
    const find = async (query: string, values: object = {}) =>
      (await tool('find_tasks', { query, ...values })).map(({ title }: { title: string }) => title);
    expect(await find('ОПЛАТА сайт')).toEqual(['Починить оплату на сайте', 'Письмо клиентам']);
    expect(await find('оплаты', { status: ['done'] })).toEqual(['Оплата хостинга']);
    expect(await find('календарь')).toEqual([]);
    expect(searchWords('Fix the iOS 26 bug')).toHaveLength(5);
  });

  it('finds names with capitals in the middle', async () => {
    await add({ title: 'Обновить GitHub Actions' });
    await add({ title: 'Release', description: 'Check on an iPhone' });
    const titles = async (query: string) =>
      (await tool('find_tasks', { query })).map(({ title }: { title: string }) => title);
    for (const query of ['GitHub', 'github', 'GITHUB']) {
      expect(await titles(query)).toEqual(['Обновить GitHub Actions']);
    }
    expect(await titles('iPhone')).toEqual(['Release']);
    expect(await titles('обновить')).toEqual(['Обновить GitHub Actions']);
  });

  it('keeps a time only together with the planned day', async () => {
    const { id } = await add({ title: 'Call', scheduledOn: '2027-01-08', scheduledTime: '14:30' });
    const [task] = await tool('find_tasks', { query: 'Call' });
    expect(task).toMatchObject({ scheduledOn: '2027-01-08', scheduledTime: '14:30' });
    expect((await phone()).tasks).toMatchObject([{ scheduledTime: '14:30' }]);

    await add({ id, scheduledOn: '2027-01-09' });
    expect(await tool('get_task', { id })).toMatchObject({ scheduledTime: '14:30' });
    await add({ id, scheduledOn: null });
    expect(await tool('get_task', { id })).not.toHaveProperty('scheduledTime');
    expect((await add({ id, scheduledTime: '10:00' })).refused).toContain('scheduledOn');
    expect((await add({ title: 'Call 2', scheduledTime: '10:00' })).refused).toContain('scheduledOn');
  });

  it("shows the owner's plan in the owner's time zone", async () => {
    // 23:30 in UTC is already the next day in Athens.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-10T23:30:00Z') });
    await add({ title: 'Late', dueOn: '2026-01-10' });
    await add({ title: 'Now', scheduledOn: '2026-01-11' });
    await add({ title: 'Later', dueOn: '2026-01-14' });
    await add({ title: 'Too far', dueOn: '2026-01-18' });
    await add({ title: 'Review', status: 'in_review', note: 'Link' });
    expect(await tool('get_agenda', { days: 7 })).toMatchObject({
      today: '2026-01-11',
      waitingForOwner: [{ title: 'Review' }],
      overdue: [{ title: 'Late' }],
      planned: [{ title: 'Now' }],
      later: [{ day: '2026-01-14', tasks: [{ title: 'Later' }] }],
      undated: [],
    });
  });

  it('moves tasks without notifications, also when it explains why', async () => {
    const { id } = await add({ title: 'Report', priority: 'high', scheduledOn: '2027-01-08' });
    pushes = [];
    const move = { id, scheduledOn: '2027-01-11', durationMinutes: 60, note: 'Friday is full' };
    expect(await add(move)).toMatchObject({ result: 'updated', ownerNotified: false });
    expect(await add({ id, dueOn: '2027-01-12' })).toMatchObject({ ownerNotified: false });
    expect(pushes).toEqual([]);
    // The same dates again are not a move.
    expect(await add({ ...move, note: 'The numbers are in' })).toMatchObject({ ownerNotified: true });
    expect(pushes).toMatchObject([{ title: 'New message', body: 'The numbers are in' }]);
  });

  it('shows on which day the owner has time for a task', async () => {
    // Already Friday for the owner.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T23:00:00Z') });
    const updatedAt = '2026-12-24T22:00:00.000Z';
    await phone({ workHours: [{ id: '2026-12-26', minutes: 120, updatedAt }] });
    const done = await add({ title: 'Done', durationMinutes: 60 });
    await add({ id: done.id, status: 'done' });
    const big = await add({ title: 'Big', scheduledOn: '2026-12-25', durationMinutes: 400 });
    await add({ title: 'Approve', scheduledOn: '2026-12-26', durationMinutes: 15 });
    await add({ title: 'Unknown', scheduledOn: '2026-12-26' });
    expect((await tool('get_agenda', { days: 3 })).time).toEqual([
      { day: '2026-12-25', workMinutes: 420, plannedMinutes: 460, freeMinutes: 0 },
      {
        day: '2026-12-26',
        workMinutes: 120,
        plannedMinutes: 15,
        freeMinutes: 105,
        tasksWithoutDuration: 1,
      },
      { day: '2026-12-27', workMinutes: 0, plannedMinutes: 0, freeMinutes: 0 },
    ]);
    expect(await tool('get_task', { id: big.id })).toMatchObject({ durationMinutes: 400 });
    await add({ id: big.id, durationMinutes: null });
    expect(await tool('get_task', { id: big.id })).not.toHaveProperty('durationMinutes');
  });

  it('shows public holidays and warns about work on them', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T10:00:00Z') });
    const updatedAt = '2026-12-23T09:00:00.000Z';
    const days = [
      { day: '2026-12-24', name: 'Christmas Eve' },
      { day: '2026-12-25', name: 'Christmas Day' },
    ];
    await phone({
      holidays: [{ id: '2026', country: 'CY', days, updatedAt }],
      // The owner has decided to work on Christmas Eve.
      workHours: [{ id: '2026-12-24', minutes: 120, updatedAt }],
    });
    expect((await tool('get_agenda', { days: 3 })).time).toEqual([
      { day: '2026-12-23', workMinutes: 420, plannedMinutes: 0, freeMinutes: 420 },
      {
        day: '2026-12-24',
        holiday: 'Christmas Eve',
        workMinutes: 120,
        plannedMinutes: 0,
        freeMinutes: 120,
      },
      {
        day: '2026-12-25',
        holiday: 'Christmas Day',
        workMinutes: 0,
        plannedMinutes: 0,
        freeMinutes: 0,
      },
    ]);
    const task = await add({ title: 'Report', scheduledOn: '2026-12-25' });
    expect(task).toMatchObject({ result: 'created', warning: expect.stringContaining('Christmas Day') });
    expect(await tool('get_task', { id: task.id })).toMatchObject({ scheduledOn: '2026-12-25' });
    // Only when the day changes, and not where the owner has hours.
    expect(await add({ id: task.id, priority: 'high' })).not.toHaveProperty('warning');
    expect(await add({ id: task.id, scheduledOn: '2026-12-24' })).not.toHaveProperty('warning');
  });

  it('repeats a task: one open at a time, on the days of its rule', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T10:00:00Z') });
    const open = () => tool('find_tasks');
    expect((await add({ title: 'A', repeat: 'FREQ=YEARLY' })).refused).toContain('FREQ=WEEKLY');
    const report = { title: 'Report', externalKey: 'report', repeat: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR' };
    const first = await add({ ...report, timesPerDay: 2 });
    expect(first).toMatchObject({ scheduledOn: '2026-12-25', repeat: report.repeat });

    // Two Fridays late, and by the key. A repeated call must not complete the next one.
    vi.setSystemTime(new Date('2027-01-05T10:00:00Z'));
    const done = { externalKey: 'report', status: 'done' };
    expect(await add(done)).toMatchObject({ id: first.id, result: 'updated' });
    expect(await add(done)).toMatchObject({ id: first.id, result: 'unchanged' });
    const [next, ...others] = await open();
    expect(others).toEqual([]);
    expect(next).toMatchObject({ scheduledOn: '2027-01-08', timesPerDay: 2, timesDone: 0 });
    expect((await phone()).tasks).toMatchObject([
      { id: first.id, status: 'done', timesDone: 2 },
      { id: next.id, status: 'todo', completedAt: null, externalKey: null },
    ]);

    // The key now means the open task.
    expect(await add({ ...report, title: 'Report!' })).toMatchObject({ id: next.id });
    // Reopened, then done again: still one open task.
    await add({ id: first.id, status: 'todo' });
    expect(await open()).toMatchObject([{ id: first.id, timesDone: 1 }]);
    await add({ id: first.id, status: 'done' });
    expect(await open()).toMatchObject([{ id: next.id, scheduledOn: '2027-01-08' }]);

    await add({ id: next.id, repeat: null });
    await add({ id: next.id, status: 'done' });
    expect(await open()).toEqual([]);
  });

  it('adds one next task when the owner and an agent complete the same one', async () => {
    const { id } = await add({ title: 'Water', repeat: 'FREQ=DAILY' });
    const [row] = (await phone()).tasks;
    const now = new Date().toISOString();
    const done = { ...row!, status: 'done', completedAt: now, timesDone: 1 } as Task;
    await add({ id, status: 'done' });
    await phone({
      tasks: [
        { row: done, fields: ['status', 'completedAt', 'timesDone'] },
        { row: nextTask(done, localDay(new Date()), now), fields: null },
      ],
    });
    expect(await tool('find_tasks')).toHaveLength(1);
  });

  it('stops a series that the owner has deleted', async () => {
    const water = { title: 'Water', externalKey: 'water', repeat: 'FREQ=DAILY' };
    const { id } = await add(water);
    await add({ id, status: 'done' });
    const next = (await phone()).tasks.find((task) => task.status === 'todo');
    const deletedAt = new Date().toISOString();
    await phone({ tasks: [{ row: { ...next, deletedAt }, fields: ['deletedAt'] }] });
    expect((await add(water)).refused).toContain('deleted');
  });

  it('is saved even when the notification fails', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    expect(await add({ title: 'Important', priority: 'high' })).toMatchObject({ result: 'created' });
    expect(await tool('find_tasks')).toHaveLength(1);
  });
});
