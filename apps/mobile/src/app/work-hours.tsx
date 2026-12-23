import {
  dayToLocalDate,
  MAX_DAY_MINUTES,
  usualMinutes,
  weekDays,
  weekdayOf,
  workMinutes,
  type WorkHours,
} from '@planner/shared';
import { useLocalSearchParams } from 'expo-router';
import { Fragment, useState } from 'react';
import { StyleSheet } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { Divider, Section, Stepper, Text } from '@/components/ui';
import { setWorkHours } from '@/db/repository';
import { formatDay, useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

const STEP_MINUTES = 30;

/** How much time there is for tasks: on one day, and in a usual week. */
export default function WorkHoursScreen() {
  const theme = useTheme();
  const { t, locale, firstWeekday } = useI18n();
  const { today, workHours, mutate } = usePlanner();
  const { day = today } = useLocalSearchParams<{ day?: string }>();
  const [changes, setChanges] = useState<Pick<WorkHours, 'id' | 'minutes'>[]>([]);
  // The first one that is found counts.
  const hours = [...changes, ...workHours];
  const usual = usualMinutes(hours, day);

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
      <Section title={t.workHours.thisDay}>
        {stepper(
          formatDay(dayToLocalDate(day), locale, { weekday: 'long', day: 'numeric', month: 'long' }),
          workMinutes(hours, day),
          // Back at the usual time, the day follows the week again.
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
      <Text variant="small" color={theme.textMuted} style={styles.hint}>
        {t.workHours.hint}
      </Text>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  hint: { paddingHorizontal: space.xl },
});
