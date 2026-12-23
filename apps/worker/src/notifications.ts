import {
  localTime,
  notificationReason,
  type Device,
  type NotificationReason,
  type Task,
  type TaskChange,
} from '@planner/shared';

import { listDevices, push, type PushMessage, type PushResult } from './apns';

const REMIND_AFTER_MS = 3 * 60 * 60_000;
/** The morning reminder comes at 9, or by noon if Apple is unreachable. No reminders from 22 to 9. */
const MORNING_HOUR = 9;
const NOON_HOUR = 12;
const EVENING_HOUR = 22;

interface Texts {
  reasons: Record<NotificationReason, string>;
  stillWaiting: string;
  morning: (count: number) => string;
  more: (count: number) => string;
  test: { title: string; body: string };
}

const TEXTS = {
  en: {
    reasons: {
      decision: 'Your decision is needed',
      review: 'Ready for your review',
      new_task: 'New task',
      new_note: 'New message',
    },
    stillWaiting: 'Still waiting for you',
    morning: (count: number) => (count === 1 ? '1 task waits for you' : `${count} tasks wait for you`),
    more: (count: number) => `and ${count} more`,
    test: { title: 'Notifications work', body: 'This is how messages from your agents will arrive.' },
  },
  ru: {
    reasons: {
      decision: 'Нужно ваше решение',
      review: 'Готово, проверьте',
      new_task: 'Новая задача',
      new_note: 'Новое сообщение',
    },
    stillWaiting: 'Всё ещё ждёт вас',
    morning: (count: number) => `Ждут вас: ${count}`,
    more: (count: number) => `и ещё ${count}`,
    test: { title: 'Уведомления работают', body: 'Так будут приходить сообщения от ваших агентов.' },
  },
} satisfies Record<Device['locale'], Texts>;

export async function saveDevice(db: D1Database, device: Device): Promise<void> {
  await db
    .prepare(
      `INSERT INTO devices (token, environment, bundle_id, locale, time_zone, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET environment = excluded.environment, bundle_id = excluded.bundle_id,
         locale = excluded.locale, time_zone = excluded.time_zone, updated_at = excluded.updated_at`,
    )
    .bind(
      device.token,
      device.environment,
      device.bundleId,
      device.locale,
      device.timeZone,
      new Date().toISOString(),
    )
    .run();
}

export async function deleteDevice(db: D1Database, token: string): Promise<void> {
  await db.prepare('DELETE FROM devices WHERE token = ?').bind(token).run();
}

export async function sendTest(env: Env): Promise<PushResult> {
  return push(env, await listDevices(env.DB), (locale) => TEXTS[locale].test);
}

/** `true` when the task was waiting for the owner, who has not replied in its log yet. */
const WAITING = `t.status IN ('needs_input', 'in_review') AND t.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM task_notes n WHERE n.task_id = t.id AND n.origin = 'user'
    AND n.created_at > COALESCE(r.asked_at, t.updated_at))`;

interface WaitingTask {
  id: string;
  title: string;
  status: Task['status'];
  askedAt: string | null;
  remindedAt: string | null;
}

async function listWaiting(db: D1Database): Promise<WaitingTask[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id, t.title, t.status, r.asked_at AS askedAt, r.reminded_at AS remindedAt
       FROM tasks t LEFT JOIN owner_requests r ON r.task_id = t.id
       WHERE ${WAITING} ORDER BY COALESCE(r.asked_at, t.updated_at)`,
    )
    .all<WaitingTask>();
  return results;
}

/**
 * Tells the owner about a change if it matters. Call it after every write to a
 * task has been saved; `note` is the text the write added to the log.
 */
export async function notifyTaskChange(
  env: Env,
  change: TaskChange & {
    task: Pick<Task, 'id' | 'title' | 'description' | 'status' | 'priority'>;
    note?: string;
  },
): Promise<NotificationReason | null> {
  const { task, note } = change;
  const reason = notificationReason(change);
  if (!reason) return null;
  if (reason === 'decision' || reason === 'review') {
    await env.DB.prepare('INSERT OR REPLACE INTO owner_requests (task_id, asked_at) VALUES (?, ?)')
      .bind(task.id, new Date().toISOString())
      .run();
  }
  const [devices, waiting] = await Promise.all([listDevices(env.DB), listWaiting(env.DB)]);
  await push(env, devices, (locale) => ({
    title: TEXTS[locale].reasons[reason],
    subtitle: task.title,
    body: note || task.description,
    taskId: task.id,
    badge: waiting.length,
  }));
  return reason;
}

/** Runs every 15 minutes: one reminder per request after 3 hours, and all of them each morning. */
export async function sendReminders(env: Env, now: Date): Promise<void> {
  const devices = await listDevices(env.DB);
  // The device used last knows best where the owner is.
  const [latest] = devices;
  if (!latest) return;
  const { day, hour } = localTime(now, latest.timeZone);
  if (hour < MORNING_HOUR) return;

  const waiting = await listWaiting(env.DB);
  const due = waiting.filter(
    ({ askedAt, remindedAt }) =>
      askedAt !== null && !remindedAt && now.getTime() - Date.parse(askedAt) >= REMIND_AFTER_MS,
  );
  const send = async (write: (locale: Device['locale']) => PushMessage) =>
    (await push(env, devices, (locale) => ({ ...write(locale), badge: waiting.length }))).sent > 0;
  const markReminded = (tasks: WaitingTask[]) =>
    tasks.map(({ id }) =>
      env.DB.prepare('UPDATE owner_requests SET reminded_at = ? WHERE task_id = ?').bind(
        now.toISOString(),
        id,
      ),
    );

  const morningDone =
    hour >= NOON_HOUR ||
    (await env.DB.prepare('SELECT 1 FROM morning_reminders WHERE day = ?').bind(day).first());
  if (!morningDone) {
    const sent =
      waiting.length === 0 ||
      (await send((locale) => ({
        title: TEXTS[locale].morning(waiting.length),
        body: [
          ...waiting.slice(0, 4).map(({ title }) => `• ${title}`),
          ...(waiting.length > 4 ? [TEXTS[locale].more(waiting.length - 4)] : []),
        ].join('\n'),
        ...(waiting.length === 1 ? { taskId: waiting[0].id } : {}),
      })));
    // Not marked after a failure, so that the next run tries again.
    if (sent) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM morning_reminders'),
        env.DB.prepare('INSERT INTO morning_reminders (day) VALUES (?)').bind(day),
        ...markReminded(due),
      ]);
    }
    return;
  }

  if (hour >= EVENING_HOUR) return;
  for (const task of due) {
    const sent = await send((locale) => ({
      title: TEXTS[locale].stillWaiting,
      subtitle: task.title,
      body: TEXTS[locale].reasons[task.status === 'in_review' ? 'review' : 'decision'],
      taskId: task.id,
    }));
    if (sent) await env.DB.batch(markReminded([task]));
  }
}
