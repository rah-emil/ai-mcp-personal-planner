import {
  addDays,
  dayToLocalDate,
  parseRepeat,
  WEEKDAYS,
  type Task,
  type Weekday,
} from '@planner/shared';
import { StyleSheet, View } from 'react-native';

import { formatDay, useI18n } from '@/i18n';
import { useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './ui';

const MONDAY = '2024-01-01';
export const WORKDAYS: Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR'];

export function useRepeatTexts() {
  const { t, locale } = useI18n();
  const weekday = (day: Weekday) =>
    formatDay(dayToLocalDate(addDays(MONDAY, WEEKDAYS.indexOf(day))), locale, { weekday: 'short' });

  const describe = (rule: string | null): string | null => {
    const repeat = rule ? parseRepeat(rule) : null;
    if (!repeat) return null;
    const { every, interval } = repeat;
    if (every === 'day') return t.repeat.everyDays(interval);
    if (every === 'month') return t.repeat.everyMonths(interval, repeat.monthDay);
    if (interval === 1 && repeat.weekdays.join() === WORKDAYS.join()) return t.repeat.workdays;
    return t.repeat.everyWeeks(interval, repeat.weekdays.map(weekday).join(', '));
  };
  /** How the task repeats and how much of today is done, or `null` for an ordinary task. */
  const label = (task: Pick<Task, 'repeat' | 'timesPerDay' | 'timesDone'>): string | null =>
    [
      describe(task.repeat),
      task.timesPerDay > 1 ? t.repeat.progress(task.timesDone, task.timesPerDay) : null,
    ]
      .filter(Boolean)
      .join(' · ') || null;
  return { weekday, label };
}

export function RepeatLabel({ task }: { task: Task }) {
  const theme = useTheme();
  const { label } = useRepeatTexts();
  const text = label(task);
  if (!text) return null;
  return (
    <View style={styles.row}>
      {task.repeat ? <Icon name="repeat" color={theme.textMuted} size={11} /> : null}
      <Text variant="small" color={theme.textMuted}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
});
