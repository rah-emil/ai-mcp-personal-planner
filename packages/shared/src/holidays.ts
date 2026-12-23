import { z } from 'zod';

import { isoDateSchema, isoDateTimeSchema } from './domain';

/** A public holiday: the work window of the day is 0 until the owner gives it one. */
export const holidaySchema = z.object({ day: isoDateSchema, name: z.string().min(1).max(200) });
export type Holiday = z.infer<typeof holidaySchema>;

/**
 * The public holidays of one year. The phone downloads them, and the newest version of
 * a year wins. `country` is `null` after the owner has turned holidays off.
 */
export const holidayYearSchema = z.object({
  /** The year, `YYYY`. */
  id: z.string().regex(/^\d{4}$/),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  days: z.array(holidaySchema).max(200),
  updatedAt: isoDateTimeSchema,
});
export type HolidayYear = z.infer<typeof holidayYearSchema>;

/** Name of the holiday by day. */
export type Holidays = ReadonlyMap<string, string>;

export const holidaysByDay = (years: readonly Pick<HolidayYear, 'days'>[]): Holidays =>
  new Map(years.flatMap(({ days }) => days.map(({ day, name }) => [day, name] as const)));

/** The country chosen last: earlier years keep the one they had. */
export const holidayCountry = (years: readonly HolidayYear[]): string | null =>
  [...years].sort((a, b) => (a.id < b.id ? 1 : -1))[0]?.country ?? null;
