import { workload } from '@planner/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { HolidayLabel, useHolidayName } from './holiday-label';
import { Icon } from './icon';
import { Section, Text } from './ui';

/**
 * How full these days are together; `null` when all of them are over. Counts every project:
 * the owner's time is one, whatever the filter shows.
 */
function useLoad(days: string[]) {
  const theme = useTheme();
  const { t } = useI18n();
  const { tasks, workHours, holidays, today } = usePlanner();
  const loads = [...workload(tasks, workHours, holidays, today, days).values()];
  if (loads.length === 0) return null;
  const workMinutes = loads.reduce((total, load) => total + load.workMinutes, 0);
  const plannedMinutes = loads.reduce((total, load) => total + load.plannedMinutes, 0);
  // A repeating task comes up on many days, but it is one to estimate.
  const unestimated = new Set(loads.flatMap((load) => load.unestimated)).size;
  const over = plannedMinutes > workMinutes;
  const text =
    workMinutes === 0 && plannedMinutes === 0
      ? t.workHours.dayOff
      : t.workHours.load(t.duration(plannedMinutes), t.duration(workMinutes));
  const missing = unestimated > 0 ? t.workHours.unestimated(unestimated) : null;
  return {
    workMinutes,
    plannedMinutes,
    filled: over ? 1 : workMinutes && plannedMinutes / workMinutes,
    over,
    color: over ? theme.danger : theme.textMuted,
    text,
    missing,
    spoken: [`${t.workHours.title}: ${text}`, missing].filter(Boolean).join(', '),
  };
}

export const openWorkHours = (day: string) => router.push({ pathname: '/work-hours', params: { day } });

/** For the title of a day. Days that are over have none. */
export function DayLoad({ day }: { day: string }) {
  const load = useLoad([day]);
  if (!load) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={load.spoken}
      hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }}
      onPress={() => openWorkHours(day)}>
      <Text variant="small" color={load.color} style={styles.numbers}>
        {load.text}
      </Text>
    </Pressable>
  );
}

/** The same for Today, with a bar. */
export function DayLoadCard({ day }: { day: string }) {
  const theme = useTheme();
  const { t } = useI18n();
  const holiday = useHolidayName()(day);
  const load = useLoad([day]);
  if (!load) return null;
  return (
    <Section>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[holiday, load.spoken].filter(Boolean).join(', ')}
        onPress={() => openWorkHours(day)}
        style={({ pressed }) => [styles.card, { opacity: pressed ? 0.6 : 1 }]}>
        <View style={styles.row}>
          <Text style={styles.title}>{t.workHours.title}</Text>
          <Text color={load.color} style={styles.numbers}>
            {load.text}
          </Text>
          <Icon name="next" color={theme.textMuted} size={13} />
        </View>
        <HolidayLabel day={day} />
        <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
          <View
            style={[
              styles.fill,
              {
                width: `${load.filled * 100}%`,
                backgroundColor: load.over ? theme.danger : theme.accent,
              },
            ]}
          />
        </View>
        {load.missing ? (
          <Text variant="small" color={theme.textMuted}>
            {load.missing}
          </Text>
        ) : null}
      </Pressable>
    </Section>
  );
}

export interface LoadColumn {
  days: string[];
  label: string;
  /** The label in full, for a screen reader. */
  name: string;
  onPress: () => void;
}

/** A week by days, or a month by weeks. Only what is ahead counts, so a period that is over has none. */
export function PeriodLoad({ columns }: { columns: LoadColumn[] }) {
  const theme = useTheme();
  const { t } = useI18n();
  const { tasks, workHours, holidays, today } = usePlanner();
  const days = columns.flatMap((column) => column.days);
  const load = useLoad(days);
  if (!load) return null;
  const loads = workload(tasks, workHours, holidays, today, days);
  const highest = Math.max(
    1,
    ...columns.map((column) => {
      const own = column.days.flatMap((day) => loads.get(day) ?? []);
      return Math.max(
        own.reduce((total, { workMinutes }) => total + workMinutes, 0),
        own.reduce((total, { plannedMinutes }) => total + plannedMinutes, 0),
      );
    }),
  );
  return (
    <Section>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.title}>{t.workHours.period}</Text>
          <Text color={load.color} style={styles.numbers}>
            {load.text}
          </Text>
        </View>
        <View style={styles.columns}>
          {columns.map((column) => (
            <Column key={column.days[0]} column={column} highest={highest} />
          ))}
        </View>
        {load.missing ? (
          <Text variant="small" color={theme.textMuted}>
            {load.missing}
          </Text>
        ) : null}
      </View>
    </Section>
  );
}

/** The pale bar is the work window, the one in front of it is what is planned. */
function Column({ column, highest }: { column: LoadColumn; highest: number }) {
  const theme = useTheme();
  const { today } = usePlanner();
  const nameOf = useHolidayName();
  const holiday = column.days.length === 1 ? nameOf(column.days[0]) : null;
  const load = useLoad(column.days);
  const height = (minutes: number) => (minutes / highest) * COLUMN_HEIGHT;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[column.name, holiday, load?.spoken].filter(Boolean).join('. ')}
      onPress={column.onPress}
      style={({ pressed }) => [styles.column, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={styles.plot}>
        {load ? (
          <>
            <View
              style={[
                styles.bar,
                { height: height(load.workMinutes), backgroundColor: theme.surfaceMuted },
              ]}
            />
            <View
              style={[
                styles.bar,
                {
                  height: height(load.plannedMinutes),
                  backgroundColor: load.over ? theme.danger : theme.accent,
                },
              ]}
            />
          </>
        ) : null}
        <View style={[styles.baseline, { backgroundColor: theme.border }]} />
      </View>
      <Text
        variant="small"
        numberOfLines={1}
        color={
          holiday
            ? theme.holiday
            : column.days.includes(today)
              ? theme.accent
              : theme.textMuted
        }
        style={holiday !== null && styles.strong}>
        {column.label}
      </Text>
    </Pressable>
  );
}

const COLUMN_HEIGHT = 56;

const styles = StyleSheet.create({
  columns: { flexDirection: 'row' },
  column: { flex: 1, alignItems: 'center', gap: space.xs },
  plot: { height: COLUMN_HEIGHT, alignSelf: 'stretch', alignItems: 'center' },
  bar: {
    position: 'absolute',
    bottom: 0,
    width: 18,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  baseline: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
  },
  card: { gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { flex: 1 },
  strong: { fontWeight: '600' },
  numbers: { fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
