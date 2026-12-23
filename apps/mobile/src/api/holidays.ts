import type { Holiday } from '@planner/shared';

/** https://date.nager.at: open data, no key. It learns only the country and the year. */
const API = 'https://date.nager.at/api/v3/PublicHolidays';

interface NagerHoliday {
  date: string;
  name: string;
  /** `false` for a holiday of some regions only. */
  global: boolean;
  /** Besides `Public` there are days when only banks, schools or offices are closed. */
  types: string[];
}

/** Days off for the whole country, one per date. */
export function publicHolidays(list: NagerHoliday[]): Holiday[] {
  const days = new Map<string, string>();
  for (const { date, name, global, types } of list) {
    if (global && types.includes('Public') && !days.has(date)) days.set(date, name);
  }
  return [...days].map(([day, name]) => ({ day, name }));
}

/** Holidays by year. Fails if any of the years is not available. */
export async function fetchHolidays(
  country: string,
  years: readonly string[],
): Promise<Record<string, Holiday[]>> {
  const entries = years.map(async (year) => {
    const response = await fetch(`${API}/${year}/${country}`, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const days = publicHolidays((await response.json()) as NagerHoliday[]);
    if (days.length === 0) throw new Error(`No holidays for ${country} in ${year}`);
    return [year, days] as const;
  });
  return Object.fromEntries(await Promise.all(entries));
}
