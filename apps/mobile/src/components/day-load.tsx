import { workload } from '@planner/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { Icon } from './icon';
import { Section, Text } from './ui';

/** Counts every project: the owner's time is one, whatever the filter shows. */
function useDayLoad(day: string) {
  const theme = useTheme();
  const { t } = useI18n();
  const { tasks, workHours, today } = usePlanner();
  const load = workload(tasks, workHours, today, [day]).get(day);
  if (!load) return null;
  const { workMinutes, plannedMinutes, unestimated } = load;
  const over = plannedMinutes > workMinutes;
  const text =
    workMinutes === 0 && plannedMinutes === 0
      ? t.workHours.dayOff
      : t.workHours.load(t.duration(plannedMinutes), t.duration(workMinutes));
  const missing = unestimated > 0 ? t.workHours.unestimated(unestimated) : null;
  return {
    filled: over ? 1 : workMinutes && plannedMinutes / workMinutes,
    over,
    color: over ? theme.danger : theme.textMuted,
    text,
    missing,
    spoken: [`${t.workHours.title}: ${text}`, missing].filter(Boolean).join(', '),
  };
}

const openWorkHours = (day: string) => router.push({ pathname: '/work-hours', params: { day } });

/** For the title of a day. Days that are over have none. */
export function DayLoad({ day }: { day: string }) {
  const load = useDayLoad(day);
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
  const load = useDayLoad(day);
  if (!load) return null;
  return (
    <Section>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={load.spoken}
        onPress={() => openWorkHours(day)}
        style={({ pressed }) => [styles.card, { opacity: pressed ? 0.6 : 1 }]}>
        <View style={styles.row}>
          <Text style={styles.title}>{t.workHours.title}</Text>
          <Text color={load.color} style={styles.numbers}>
            {load.text}
          </Text>
          <Icon name="next" color={theme.textMuted} size={13} />
        </View>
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

const styles = StyleSheet.create({
  card: { gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { flex: 1 },
  numbers: { fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
