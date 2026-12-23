import { clockToLocalDate } from '@planner/shared';
import { useCalendars, useLocales } from 'expo-localization';

import { en, type Strings } from './en';
import { ru } from './ru';

export function useI18n(): { t: Strings; locale: string; firstWeekday: number } {
  const [locale] = useLocales();
  const [calendar] = useCalendars();
  const russian = locale?.languageCode === 'ru';
  return {
    t: russian ? ru : en,
    // Dates follow the interface language, with the device's regional format for English.
    locale: russian ? 'ru' : locale?.languageCode === 'en' ? locale.languageTag : 'en',
    // Expo counts weekdays from 1 (Sunday); the date helpers count from 0.
    firstWeekday: (calendar?.firstWeekday ?? 2) - 1,
  };
}

export function formatDay(
  day: Date,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const text = new Intl.DateTimeFormat(locale, options).format(day);
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/** `HH:MM` the way the language writes it: 15:00 or 3:00 PM. */
export function formatTime(time: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(
    clockToLocalDate(time),
  );
}
