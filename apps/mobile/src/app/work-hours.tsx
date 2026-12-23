import {
  dayToLocalDate,
  defaultMinutes,
  MAX_DAY_MINUTES,
  usualMinutes,
  weekDays,
  weekdayOf,
  workMinutes,
  type WorkHours,
} from '@planner/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { HolidayLabel, useHolidayName } from '@/components/holiday-label';
import { Icon } from '@/components/icon';
import { Divider, Section, Stepper, Text } from '@/components/ui';
import { setWorkHours } from '@/db/repository';
import { formatDay, useI18n } from '@/i18n';
import { COUNTRIES } from '@/i18n/countries';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

const STEP_MINUTES = 30;

/** How much time there is for tasks: on one day, and in a usual week. */
export default function WorkHoursScreen() {
  const theme = useTheme();
  const { t, locale, firstWeekday } = useI18n();
  const { today, workHours, holidays, country, mutate } = usePlanner();
  const { day = today } = useLocalSearchParams<{ day?: string }>();
  const [changes, setChanges] = useState<Pick<WorkHours, 'id' | 'minutes'>[]>([]);
  // The first one that is found counts.
  const hours = [...changes, ...workHours];
  const usual = defaultMinutes(hours, holidays, day);
  const holiday = useHolidayName()(day);

  const set = (id: WorkHours['id'], minutes: number | null) =>
    setChanges((current) => [{ id, minutes }, ...current.filter((change) => change.id !== id)]);
  const stepper = (label: string, minutes: number, onChange: (minutes: number) => void) => (
    <Stepper
      label={label}
      value={minutes / STEP_MINUTES}
      text={t.duration(minutes)}
      min={0}
      max={MAX_DAY_MINUTES / STEP_MINUTES}
      onChange={(steps) => onChange(steps * STEP_MINUTES)}
    />
  );

  return (
    <FormScreen
      title={t.workHours.title}
      canSave={changes.length > 0}
      onSave={() =>
        mutate(async (db) => {
          for (const { id, minutes } of changes) await setWorkHours(db, id, minutes);
        })
      }>
      <Section title={t.workHours.thisDay} note={holiday ? <HolidayLabel day={day} /> : null}>
        {stepper(
          formatDay(dayToLocalDate(day), locale, { weekday: 'long', day: 'numeric', month: 'long' }),
          workMinutes(hours, holidays, day),
          // Back at the usual time, the day follows the week and the holidays again.
          (minutes) => set(day, minutes === usual ? null : minutes),
        )}
      </Section>
      <Section title={t.workHours.usualWeek}>
        {weekDays(day, firstWeekday).map((weekday, index) => (
          <Fragment key={weekday}>
            {index > 0 ? <Divider /> : null}
            {stepper(
              formatDay(dayToLocalDate(weekday), locale, { weekday: 'long' }),
              usualMinutes(hours, weekday),
              (minutes) => set(weekdayOf(weekday), minutes),
            )}
          </Fragment>
        ))}
      </Section>
      <Section title={t.holidays.title}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/holidays')}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={styles.label}>{t.holidays.country}</Text>
          <Text color={theme.textMuted}>
            {country ? (COUNTRIES[country]?.[locale === 'ru' ? 1 : 0] ?? country) : t.holidays.off}
          </Text>
          <Icon name="next" color={theme.textMuted} size={13} />
        </Pressable>
      </Section>
      <Text variant="small" color={theme.textMuted} style={styles.hint}>
        {t.workHours.hint}
      </Text>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  hint: { paddingHorizontal: space.xl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    minHeight: 52,
    paddingHorizontal: space.l,
  },
  label: { flex: 1 },
});
