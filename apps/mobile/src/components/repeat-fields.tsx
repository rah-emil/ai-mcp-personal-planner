import {
  alignToRepeat,
  calendarDay,
  formatRepeat,
  isOpen,
  MAX_REPEAT_INTERVAL,
  MAX_TIMES_PER_DAY,
  parseRepeat,
  WEEKDAYS,
  weekdayOf,
  type Repeat,
  type TaskDraft,
  type Weekday,
} from '@planner/shared';
import { Pressable, StyleSheet, View } from 'react-native';

import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { radius, space, useTheme } from '@/theme';

import { useRepeatTexts, WORKDAYS } from './repeat-label';
import { Chips, Choice, Divider, Stepper, Text } from './ui';

type Kind = 'none' | 'workdays' | Repeat['every'];

export function RepeatFields({
  draft,
  onChange,
}: {
  draft: TaskDraft;
  onChange: (changes: Partial<TaskDraft>) => void;
}) {
  const { t, firstWeekday } = useI18n();
  const { today } = usePlanner();
  const { weekday } = useRepeatTexts();
  const day = calendarDay(draft) ?? today;
  const repeat = draft.repeat ? parseRepeat(draft.repeat) : null;

  /** The date moves along, so the form shows when the task comes up first. */
  const setRepeat = (next: Repeat) => {
    const rule = formatRepeat(next);
    onChange({ repeat: rule, ...alignToRepeat({ ...draft, repeat: rule }, today) });
  };
  const setKind = (kind: Kind) => {
    if (kind === 'none') onChange({ repeat: null, timesPerDay: 1, timesDone: 0 });
    else if (kind === 'workdays') setRepeat({ every: 'week', interval: 1, weekdays: WORKDAYS });
    else if (kind === 'week') setRepeat({ every: 'week', interval: 1, weekdays: [weekdayOf(day)] });
    else if (kind === 'month') {
      setRepeat({ every: 'month', interval: 1, monthDay: Number(day.slice(8)) });
    } else setRepeat({ every: 'day', interval: 1 });
  };
  const kind: Kind = !repeat
    ? 'none'
    : repeat.every === 'week' &&
        repeat.interval === 1 &&
        repeat.weekdays.join() === WORKDAYS.join()
      ? 'workdays'
      : repeat.every;
  // `WEEKDAYS` starts on Monday, the number of the device on Sunday.
  const first = (firstWeekday + 6) % 7;
  const intervals = { day: t.repeat.days, week: t.repeat.weeks, month: t.repeat.months };

  return (
    <>
      <Choice label={t.repeat.title}>
        <Chips<Kind>
          wrap
          label={t.repeat.title}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'none', label: t.repeat.none },
            { value: 'day', label: t.repeat.daily },
            { value: 'workdays', label: t.repeat.workdays },
            { value: 'week', label: t.repeat.weekly },
            { value: 'month', label: t.repeat.monthly },
          ]}
        />
        {repeat?.every === 'week' ? (
          <Weekdays
            days={[...WEEKDAYS.slice(first), ...WEEKDAYS.slice(0, first)]}
            selected={repeat.weekdays}
            name={weekday}
            onChange={(weekdays) => setRepeat({ ...repeat, weekdays })}
          />
        ) : null}
      </Choice>
      {repeat ? (
        <>
          <Divider />
          <Stepper
            label={t.repeat.interval}
            value={repeat.interval}
            text={intervals[repeat.every](repeat.interval)}
            min={1}
            max={MAX_REPEAT_INTERVAL}
            onChange={(interval) => setRepeat({ ...repeat, interval })}
          />
        </>
      ) : null}
      {repeat?.every === 'month' ? (
        <>
          <Divider />
          <Stepper
            label={t.repeat.monthDay}
            value={repeat.monthDay}
            min={1}
            max={31}
            onChange={(monthDay) => setRepeat({ ...repeat, monthDay })}
          />
        </>
      ) : null}
      {repeat || draft.timesPerDay > 1 ? (
        <>
          <Divider />
          <Stepper
            label={t.repeat.timesPerDay}
            value={draft.timesPerDay}
            min={1}
            max={MAX_TIMES_PER_DAY}
            onChange={(timesPerDay) =>
              onChange({ timesPerDay, timesDone: Math.min(draft.timesDone, timesPerDay - 1) })
            }
          />
        </>
      ) : null}
      {draft.timesPerDay > 1 && isOpen(draft) ? (
        <>
          <Divider />
          <Stepper
            label={t.repeat.timesDone}
            value={draft.timesDone}
            min={0}
            max={draft.timesPerDay - 1}
            onChange={(timesDone) => onChange({ timesDone })}
          />
        </>
      ) : null}
    </>
  );
}

function Weekdays({
  days,
  selected,
  name,
  onChange,
}: {
  days: Weekday[];
  selected: Weekday[];
  name: (day: Weekday) => string;
  onChange: (weekdays: Weekday[]) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.weekdays}>
      {days.map((day) => {
        const checked = selected.includes(day);
        const next = checked ? selected.filter((other) => other !== day) : [...selected, day];
        return (
          <Pressable
            key={day}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            accessibilityLabel={name(day)}
            // A weekly task needs at least one day.
            onPress={() => (next.length > 0 ? onChange(next) : undefined)}
            style={[
              styles.weekday,
              { backgroundColor: checked ? theme.accent : theme.surfaceMuted },
            ]}>
            <Text variant="small" color={checked ? theme.onAccent : theme.text}>
              {name(day)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  weekdays: { flexDirection: 'row', gap: 6, paddingHorizontal: space.l, paddingTop: space.xs },
  weekday: {
    flex: 1,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.s,
    borderCurve: 'continuous',
  },
});
