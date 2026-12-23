import { z } from 'zod';

import type { Origin, Priority, Task } from './domain';
import { isWaitingForOwner } from './planning';

/** An iPhone that receives push notifications. The app sends this each time it starts. */
export const deviceSchema = z.object({
  /** APNs token. */
  token: z.string().regex(/^[0-9a-f]{64,200}$/i),
  /** Apple runs separate push services for apps signed for development and for release. */
  environment: z.enum(['sandbox', 'production']),
  bundleId: z.string().regex(/^[A-Za-z0-9.-]{1,155}$/),
  locale: z.enum(['en', 'ru']),
  /** Decides when it is morning and when it is night. */
  timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone'),
});
export type Device = z.infer<typeof deviceSchema>;

function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Priorities at which any news from an agent is worth a notification. */
const NOTABLE: readonly Priority[] = ['highest', 'high', 'medium'];

export type NotificationReason = 'decision' | 'review' | 'new_task' | 'new_note';

/** What one write did to a task. */
export interface TaskChange {
  task: Pick<Task, 'status' | 'priority'>;
  by: Origin;
  created: boolean;
  statusChanged: boolean;
  /** The write added an entry to the task's log. */
  noted: boolean;
  /** The write moved a task that was there before, see `isRescheduled`. */
  rescheduled: boolean;
}

const SCHEDULE = [
  'scheduledOn',
  'scheduledTime',
  'durationMinutes',
  'dueOn',
  'repeat',
  'timesPerDay',
] as const satisfies readonly (keyof Task)[];

export const isRescheduled = (before: Task, after: Task): boolean =>
  SCHEDULE.some((field) => before[field] !== after[field]);

/**
 * Whether the owner should hear about a change right away. Work that has stopped
 * until the owner acts always notifies; other news only from medium priority up.
 * A note that comes with a new date only explains the move, and one request can move many tasks.
 */
export function notificationReason(change: TaskChange): NotificationReason | null {
  const { task, by, created, statusChanged } = change;
  const news = change.noted && !change.rescheduled;
  if (by === 'user') return null;
  if (isWaitingForOwner(task) && (created || statusChanged || news)) {
    return task.status === 'needs_input' ? 'decision' : 'review';
  }
  if (!NOTABLE.includes(task.priority)) return null;
  return created ? 'new_task' : news ? 'new_note' : null;
}
