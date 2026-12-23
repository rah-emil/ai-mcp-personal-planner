/**
 * Calendar-day arithmetic on `YYYY-MM-DD` strings. Days are computed in UTC so
 * that daylight saving changes can never shift a date.
 */

const DAY_MS = 86_400_000;

const pad = (value: number) => String(value).padStart(2, '0');

function toUtc(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function fromUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The calendar day of a moment in the device's own time zone. */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The calendar day and hour of a moment in a given time zone, e.g. on a server that runs in UTC. */
export function localTime(date: Date, timeZone: string): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return { day: `${part('year')}-${part('month')}-${part('day')}`, hour: Number(part('hour')) };
}

/** Local noon of a day, for date pickers and `Intl` formatting. */
export function dayToLocalDate(day: string): Date {
  return new Date(`${day}T12:00:00`);
}

/** The time of day of a moment in the device's own time zone, `HH:MM`. */
export function localClock(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Some day at this local time, for time pickers and `Intl` formatting. */
export function clockToLocalDate(time: string): Date {
  return new Date(`2000-01-01T${time}:00`);
}

export function addDays(day: string, amount: number): string {
  return fromUtc(new Date(toUtc(day).getTime() + amount * DAY_MS));
}

/** Whole days from `start` to `end`; negative when `end` comes first. */
export function daysBetween(start: string, end: string): number {
  return Math.round((toUtc(end).getTime() - toUtc(start).getTime()) / DAY_MS);
}

/** Moves by whole months and clamps to the last day: 31 January + 1 = 28 February. */
export function addMonths(day: string, amount: number): string {
  const date = toUtc(day);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return fromUtc(target);
}

/** `firstWeekday`: 0 is Sunday, 1 is Monday. */
export function startOfWeek(day: string, firstWeekday = 1): string {
  const offset = (toUtc(day).getUTCDay() - firstWeekday + 7) % 7;
  return addDays(day, -offset);
}

export function weekDays(day: string, firstWeekday = 1): string[] {
  const start = startOfWeek(day, firstWeekday);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** Full weeks that cover the month, including days of the neighbouring months. */
export function monthGrid(day: string, firstWeekday = 1): string[][] {
  const first = startOfMonth(day);
  const lastDay = addDays(addMonths(first, 1), -1);
  const weeks: string[][] = [];
  for (let start = startOfWeek(first, firstWeekday); start <= lastDay; start = addDays(start, 7)) {
    weeks.push(weekDays(start, firstWeekday));
  }
  return weeks;
}
