import { z } from 'zod';

import { localDay } from './dates';
import { isoDateSchema, isoDateTimeSchema, MAX_DAY_MINUTES, type Task } from './domain';
import type { Holidays } from './holidays';
import { calendarDay, isOpen } from './planning';
import { upcomingDays, WEEKDAYS, weekdayOf } from './repeat';

/** The work window: how much time the owner has for tasks on a day. */
export const DEFAULT_WORK_MINUTES = 7 * 60;

/**
 * What the owner has set for a weekday (`id` is `MO` to `SU`) or for one day (`id` is its date).
 * `null` takes it back. Weekdays without a row have the default.
 */
export const workHoursSchema = z.object({
  id: z.union([z.enum(WEEKDAYS), isoDateSchema]),
  minutes: z.number().int().min(0).max(MAX_DAY_MINUTES).nullable(),
  updatedAt: isoDateTimeSchema,
});
export type WorkHours = z.infer<typeof workHoursSchema>;
type Hours = readonly Pick<WorkHours, 'id' | 'minutes'>[];

const minutesOf = (hours: Hours, id: string) => hours.find((row) => row.id === id)?.minutes ?? null;

/** The window of a weekday, when the day is no holiday and has none of its own. */
export function usualMinutes(hours: Hours, day: string): number {
  const weekday = weekdayOf(day);
  const weekend = weekday === 'SA' || weekday === 'SU';
  return minutesOf(hours, weekday) ?? (weekend ? 0 : DEFAULT_WORK_MINUTES);
}

/** The window of a day before the owner has changed it. */
export const defaultMinutes = (hours: Hours, holidays: Holidays, day: string): number =>
  holidays.has(day) ? 0 : usualMinutes(hours, day);

export const workMinutes = (hours: Hours, holidays: Holidays, day: string): number =>
  minutesOf(hours, day) ?? defaultMinutes(hours, holidays, day);

export interface Workload {
  workMinutes: number;
  /** Today this includes what is already done and what is left from earlier days. */
  plannedMinutes: number;
  /** Open tasks of the day without an estimate, so the real load is higher. */
  unestimated: Planned[];
}

type Planned = Pick<
  Task,
  | 'status'
  | 'completedAt'
  | 'scheduledOn'
  | 'dueOn'
  | 'repeat'
  | 'timesPerDay'
  | 'timesDone'
  | 'durationMinutes'
>;

/** How full each day from `from` to `to` is. Days before today are over and are left out. */
export function workload(
  tasks: readonly Planned[],
  hours: Hours,
  holidays: Holidays,
  today: string,
  days: readonly string[],
  /** The owner's day of a moment; the server runs in another time zone. */
  dayOf: (moment: Date) => string = localDay,
): Map<string, Workload> {
  const loads = new Map(
    days
      .filter((day) => day >= today)
      .map((day): [string, Workload] => [
        day,
        { workMinutes: workMinutes(hours, holidays, day), plannedMinutes: 0, unestimated: [] },
      ]),
  );
  const add = (day: string, task: Planned) => {
    const load = loads.get(day);
    if (!load) return;
    load.plannedMinutes += task.durationMinutes ?? 0;
    if (task.durationMinutes === null && isOpen(task)) load.unestimated.push(task);
  };
  const [first, last] = [days[0], days.at(-1)];
  if (!first || !last) return loads;
  for (const task of tasks) {
    if (isOpen(task)) {
      const day = calendarDay(task);
      if (!day) continue;
      add(day < today ? today : day, task);
      for (const repeat of upcomingDays(task, today, first, last)) add(repeat, task);
    } else if (task.status === 'done' && task.completedAt) {
      if (dayOf(new Date(task.completedAt)) === today) add(today, task);
    }
  }
  return loads;
}
