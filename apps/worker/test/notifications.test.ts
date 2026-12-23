import type { Task } from '@planner/shared';
import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { notifyTaskChange, sendReminders } from '../src/notifications';
import { AGENT, APP, call, clear, migrate } from './setup';

interface Sent {
  url: string;
  headers: Headers;
  payload: {
    aps: { alert: { title: string; subtitle?: string; body: string }; badge?: number };
    body: { taskId?: string };
  };
}
let sent: Sent[];
let answer: () => Response;

const TOKEN = 'ab'.repeat(32);
const device = {
  token: TOKEN,
  environment: 'sandbox',
  bundleId: 'com.example.planner',
  locale: 'ru',
  timeZone: 'Europe/Athens', // UTC+2 in winter
};
const register = (values: object = {}) =>
  call('/v1/devices', APP, { body: { ...device, ...values } });
const titles = () => sent.map(({ payload }) => payload.aps.alert.title);

async function addTask(values: Partial<Task> = {}) {
  const task = {
    id: crypto.randomUUID(),
    title: 'Оплата',
    description: 'Контекст',
    status: 'needs_input',
    priority: 'lowest',
    ...values,
  } as Task;
  const at = '2026-01-10T00:00:00.000Z';
  await env.DB.prepare(
    `INSERT INTO tasks (id, title, description, status, priority, origin, created_at, updated_at, rev)
     VALUES (?, ?, ?, ?, ?, 'agent', ?, ?, 1)`,
  )
    .bind(task.id, task.title, task.description, task.status, task.priority, at, at)
    .run();
  return task;
}
const change = { by: 'agent', created: false, statusChanged: true, rescheduled: false, noted: true } as const;
const at = (time: string) => new Date(`2026-01-${time}Z`);
const remind = (time: string) => sendReminders(env, at(time));

beforeAll(migrate);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: at('10T10:00:00') });
  await clear('owner_requests', 'morning_reminders', 'task_notes', 'tasks', 'devices');
  sent = [];
  answer = () => new Response(null, { status: 200 });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({ url, headers: new Headers(init.headers), payload: JSON.parse(String(init.body)) });
    return answer();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('delivery', () => {
  it("asks for the owner's decision whatever the priority", async () => {
    await register();
    const task = await addTask();
    await notifyTaskChange(env, { ...change, task, note: 'Какой платёжный сервис выбрать?' });

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(`https://api.sandbox.push.apple.com/3/device/${TOKEN}`);
    expect(sent[0].headers.get('apns-topic')).toBe('com.example.planner');
    expect(sent[0].headers.get('authorization')).toMatch(/^bearer [\w-]+\.[\w-]+\.[\w-]{86}$/);
    expect(sent[0].payload).toMatchObject({
      aps: {
        alert: {
          title: 'Нужно ваше решение',
          subtitle: 'Оплата',
          body: 'Какой платёжный сервис выбрать?',
        },
        badge: 1,
      },
      body: { taskId: task.id },
    });
  });

  it('keeps quiet about low-priority news', async () => {
    await register();
    const task = await addTask({ status: 'in_progress' });
    expect(await notifyTaskChange(env, { ...change, task, note: 'Ход работы' })).toBeNull();
    expect(sent).toEqual([]);
  });

  it('fits long text into the limit of 4 KB', async () => {
    await register();
    const task = await addTask({ title: '🙂'.repeat(500) });
    await notifyTaskChange(env, { ...change, task, note: '🙂'.repeat(4000) });
    expect(new TextEncoder().encode(JSON.stringify(sent[0].payload)).length).toBeLessThan(4096);
  });

  it('forgets a device Apple no longer knows, and says what went wrong', async () => {
    await register();
    answer = () => Response.json({ reason: 'Unregistered' }, { status: 410 });
    const test = () => call('/v1/notifications/test', APP, { method: 'POST' });
    expect(await (await test()).json()).toEqual({ sent: 0, errors: ['Unregistered'] });
    expect(await (await test()).json()).toEqual({ sent: 0, errors: [] });
  });

  it('lets only the app manage devices', async () => {
    expect((await call('/v1/devices', AGENT, { body: device })).status).toBe(403);
    expect((await register({ token: 'nope' })).status).toBe(400);
    await register();
    await register({ locale: 'en' });
    await call('/v1/notifications/test', APP, { method: 'POST' });
    expect(titles()).toEqual(['Notifications work']);
    await call(`/v1/devices/${TOKEN}`, APP, { method: 'DELETE' });
    await call('/v1/notifications/test', APP, { method: 'POST' });
    expect(sent).toHaveLength(1);
  });
});

describe('reminders', () => {
  /** An agent asks at noon in Athens, after that day's morning reminder. */
  async function ask() {
    await register();
    await remind('10T07:00:00');
    const task = await addTask();
    await notifyTaskChange(env, { ...change, task });
    sent = [];
    return task;
  }

  it('reminds once after 3 hours, then every morning', async () => {
    await ask();
    await remind('10T12:45:00');
    expect(titles()).toEqual([]);
    await remind('10T13:00:00');
    await remind('10T13:15:00');
    expect(titles()).toEqual(['Всё ещё ждёт вас']);
    await remind('11T06:45:00');
    await remind('11T07:00:00');
    await remind('11T07:15:00');
    await remind('12T07:00:00');
    expect(titles()).toEqual(['Всё ещё ждёт вас', 'Ждут вас: 1', 'Ждут вас: 1']);
  });

  it('stops once the owner replies or the task moves on', async () => {
    const task = await ask();
    await env.DB.prepare(
      `INSERT INTO task_notes (id, task_id, body, origin, created_at, rev)
       VALUES ('n', ?, 'Берём второй', 'user', '2026-01-10T11:00:00.000Z', 2)`,
    )
      .bind(task.id)
      .run();
    await remind('10T13:00:00');
    await remind('11T07:00:00');
    expect(sent).toEqual([]);
  });

  it('does not wake the owner at night: the morning reminder covers it', async () => {
    await ask();
    vi.setSystemTime(at('10T18:30:00'));
    await notifyTaskChange(env, { ...change, task: await addTask({ title: 'Письмо' }) });
    await remind('10T13:00:00');
    sent = [];
    await remind('10T21:30:00');
    await remind('11T03:00:00');
    expect(sent).toEqual([]);
    await remind('11T07:00:00');
    await remind('11T07:15:00');
    expect(titles()).toEqual(['Ждут вас: 2']);
    expect(sent[0].payload.aps.alert.body).toContain('• Письмо');
  });

  it('tries again when Apple was unreachable', async () => {
    await ask();
    answer = () => new Response(null, { status: 503 });
    await remind('10T13:00:00');
    answer = () => new Response(null, { status: 200 });
    await remind('10T13:15:00');
    await remind('10T13:30:00');
    expect(sent).toHaveLength(2);
  });
});
