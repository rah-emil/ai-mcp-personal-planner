import type { Task } from './domain';
import { addDays, addMonths, daysBetween, startOfMonth, startOfWeek } from './dates';

/**
 * Repeating tasks. The rule is a small part of iCalendar's RRULE, a format that agents know:
 * `FREQ=DAILY`, `FREQ=WEEKLY;INTERVAL=2;BYDAY=FR`, `FREQ=MONTHLY;BYMONTHDAY=31`.
 * Unlike in iCalendar, a month without such a day uses its last day.
 *
 * Only one task of a series is open. Completing it adds the next one, so missed days never pile up.
 */

/** RRULE weekdays, from Monday. */
export const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const MAX_REPEAT_INTERVAL = 99;
export const MAX_TIMES_PER_DAY = 24;

const FREQUENCIES = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month' } as const;

export type Repeat =
  | { every: 'day'; interval: number }
  | { every: 'week'; interval: number; weekdays: Weekday[] }
  | { every: 'month'; interval: number; monthDay: number };

export const weekdayOf = (day: string): Weekday => WEEKDAYS[daysBetween(startOfWeek(day), day)]!;

/** `null` for a rule the planner does not support. `start` fills in a missing weekday or day of the month. */
export function parseRepeat(rule: string, start?: string): Repeat | null {
  const parts = new Map<string, string>();
  for (const part of rule.trim().toUpperCase().replace(/^RRULE:/, '').split(';')) {
    const [name, value, ...rest] = part.split('=');
    if (!name || !value || rest.length > 0 || parts.has(name)) return null;
    parts.set(name, value);
  }
  const take = (name: string) => {
    const value = parts.get(name);
    parts.delete(name);
    return value;
  };
  const number = (text: string, max: number) =>
    /^\d{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= max ? Number(text) : null;

  const every = FREQUENCIES[take('FREQ') as keyof typeof FREQUENCIES];
  const interval = number(take('INTERVAL') ?? '1', MAX_REPEAT_INTERVAL);
  if (!every || !interval) return null;
  let repeat: Repeat;
  if (every === 'day') {
    repeat = { every, interval };
  } else if (every === 'week') {
    const days = take('BYDAY')?.split(',') ?? (start ? [weekdayOf(start)] : []);
    const weekdays = WEEKDAYS.filter((weekday) => days.includes(weekday));
    if (weekdays.length === 0 || weekdays.length !== new Set(days).size) return null;
    repeat = { every, interval, weekdays };
  } else {
    const monthDay = number(take('BYMONTHDAY') ?? start?.slice(8) ?? '', 31);
    if (!monthDay) return null;
    repeat = { every, interval, monthDay };
  }
  // Something it does not know, such as an end date, must not be ignored silently.
  return parts.size === 0 ? repeat : null;
}

export function formatRepeat(repeat: Repeat): string {
  const interval = repeat.interval > 1 ? `;INTERVAL=${repeat.interval}` : '';
  if (repeat.every === 'day') return `FREQ=DAILY${interval}`;
  if (repeat.every === 'month') return `FREQ=MONTHLY${interval};BYMONTHDAY=${repeat.monthDay}`;
  const weekdays = WEEKDAYS.filter((weekday) => repeat.weekdays.includes(weekday));
  return `FREQ=WEEKLY${interval};BYDAY=${weekdays.join(',')}`;
}

/** The first day of the series after `after`. Intervals are counted from `start`. */
export function nextRepeatDay(repeat: Repeat, start: string, after: string): string {
  const { every, interval } = repeat;
  const from = after < start ? addDays(start, -1) : after;
  if (every === 'day') {
    const passed = Math.floor(daysBetween(start, from) / interval);
    return addDays(start, (passed + 1) * interval);
  }
  const months = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  const passed =
    every === 'week'
      ? daysBetween(startOfWeek(start), startOfWeek(from)) / 7
      : months(from) - months(start);
  // The current period can be over, but the one after it always has a day.
  for (let period = Math.max(0, Math.floor(passed / interval)) * interval; ; period += interval) {
    const days =
      every === 'week'
        ? repeat.weekdays.map((weekday) =>
            addDays(startOfWeek(start), period * 7 + WEEKDAYS.indexOf(weekday)),
          )
        : [monthDay(addMonths(startOfMonth(start), period), repeat.monthDay)];
    const day = days.find((candidate) => candidate > from);
    if (day) return day;
  }
}

const monthDay = (month: string, day: number) => {
  const last = addDays(addMonths(month, 1), -1);
  return day < Number(last.slice(8)) ? addDays(month, day - 1) : last;
};

type Series = Pick<Task, 'repeat' | 'timesPerDay' | 'timesDone' | 'scheduledOn' | 'dueOn'>;
const dayOf = (task: Series) => task.scheduledOn ?? task.dueOn;

/** Both dates move together, so the deadline stays as far from the planned day as it was. */
function moveTo(task: Series, day: string): Pick<Series, 'scheduledOn' | 'dueOn'> {
  const current = dayOf(task);
  if (!current) return { scheduledOn: day, dueOn: null };
  const shift = daysBetween(current, day);
  return {
    scheduledOn: task.scheduledOn && addDays(task.scheduledOn, shift),
    dueOn: task.dueOn && addDays(task.dueOn, shift),
  };
}

/** The dates for a rule that has just been set: from the current day, or today, to the first that fits. */
export function alignToRepeat(task: Series, today: string): Pick<Series, 'scheduledOn' | 'dueOn'> {
  const repeat = task.repeat ? parseRepeat(task.repeat) : null;
  if (!repeat) return { scheduledOn: task.scheduledOn, dueOn: task.dueOn };
  const start = dayOf(task) ?? today;
  return moveTo(task, nextRepeatDay({ ...repeat, interval: 1 }, start, addDays(start, -1)));
}

/** What one tap changes: another time today, or the whole task. */
export function countOnce(
  task: Series,
  today: string,
): Partial<Series> & { status?: 'done' } {
  if (task.timesPerDay === 1) return { status: 'done' };
  const repeat = task.repeat ? parseRepeat(task.repeat) : null;
  const day = dayOf(task);
  // The day that was missed is over: the tap is the first one of today.
  if (repeat && day && day < today && nextRepeatDay(repeat, day, addDays(today, -1)) === today) {
    return { ...moveTo(task, today), timesDone: 1 };
  }
  const timesDone = task.timesDone + 1;
  return timesDone < task.timesPerDay ? { timesDone } : { timesDone, status: 'done' };
}

/** What follows from the status: everything is counted once the task is done, and not before. */
export const completion = (
  task: Pick<Task, 'status' | 'timesPerDay' | 'timesDone'>,
  now: string,
): Pick<Task, 'completedAt' | 'timesDone'> =>
  task.status === 'done'
    ? { completedAt: now, timesDone: task.timesPerDay }
    : { completedAt: null, timesDone: Math.min(task.timesDone, task.timesPerDay - 1) };

/** The task to add when this one is done, or `null` if it does not repeat. */
export function nextTask(task: Task, today: string, now: string): Task | null {
  const repeat = task.repeat ? parseRepeat(task.repeat) : null;
  if (!repeat) return null;
  const start = dayOf(task) ?? today;
  return {
    ...task,
    id: nextTaskId(task.id),
    ...moveTo(task, nextRepeatDay(repeat, start, start > today ? start : today)),
    status: 'todo',
    timesDone: 0,
    // The key stays with the first task of the series; the server finds the open one from it.
    externalKey: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

/** Reopening a task takes back the next one, unless something has already happened to it. */
export const isUntouched = (next: Task): boolean =>
  next.status === 'todo' && next.timesDone === 0 && next.deletedAt === null;

/** All tasks of a series have IDs between these two. */
export const seriesIds = (id: string): [first: string, last: string] => [
  id.slice(0, -12) + '0'.repeat(12),
  id.slice(0, -12) + 'f'.repeat(12),
];

/**
 * The phone and the server can complete the same task without knowing about each other.
 * Both then add the same next one, because its ID follows from the previous ID.
 */
export function nextTaskId(id: string): string {
  const tail = (BigInt(`0x${id.slice(-12)}`) + 1n) % (1n << 48n);
  return id.slice(0, -12) + tail.toString(16).padStart(12, '0');
}

/** The days from `from` to `to` on which the task will come up again after the open one. */
export function upcomingDays(task: Series, today: string, from: string, to: string): string[] {
  const repeat = task.repeat ? parseRepeat(task.repeat) : null;
  const start = dayOf(task);
  if (!repeat || !start) return [];
  const days: string[] = [];
  let day = [start, today, addDays(from, -1)].reduce((a, b) => (a > b ? a : b));
  while ((day = nextRepeatDay(repeat, start, day)) <= to) days.push(day);
  return days;
}
