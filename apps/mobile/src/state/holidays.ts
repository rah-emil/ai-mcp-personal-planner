import { addDays, holidayCountry, type HolidayYear } from '@planner/shared';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect } from 'react';

import { fetchHolidays } from '@/api/holidays';
import { refreshHolidays } from '@/db/repository';
import { transaction } from '@/db/rows';

/** Governments add and move days, so what is saved is checked again from time to time. */
const REFRESH_DAYS = 30;

/** This year and the next one: enough to plan ahead, also in December. */
export const holidayYears = (today: string): string[] => {
  const year = Number(today.slice(0, 4));
  return [String(year), String(year + 1)];
};

/** Downloads what is missing or old, on start and on every new day. Without a network it waits. */
export function useHolidayRefresh(
  db: SQLiteDatabase,
  saved: HolidayYear[] | undefined,
  today: string,
  reload: () => Promise<void>,
  sync: () => Promise<boolean>,
) {
  const country = saved ? holidayCountry(saved) : null;
  const due = holidayYears(today)
    .filter((id) => {
      const year = saved?.find((row) => row.id === id);
      return !year || year.country !== country || year.updatedAt < addDays(today, -REFRESH_DAYS);
    })
    .join();

  useEffect(() => {
    if (!country || !due) return;
    const refresh = async () => {
      const years = await fetchHolidays(country, due.split(','));
      await transaction(db, () => refreshHolidays(db, country, years));
      await reload();
      void sync();
    };
    refresh().catch((error: unknown) => console.warn('Holidays were not updated', error));
  }, [country, due, today, db, reload, sync]);
}
