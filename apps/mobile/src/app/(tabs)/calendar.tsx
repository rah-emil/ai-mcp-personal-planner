import {
  addDays,
  addMonths,
  dayToLocalDate,
  groupByDay,
  monthGrid,
  repeatsByDay,
  startOfMonth,
  weekDays,
  type Task,
} from '@planner/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { DayLoad, openWorkHours, PeriodLoad, type LoadColumn } from '@/components/day-load';
import { HolidayLabel, useHolidayName } from '@/components/holiday-label';
import { Icon } from '@/components/icon';
import { TabScreen } from '@/components/tab-screen';
import { TaskList } from '@/components/task-row';
import { Chips, Section, Text } from '@/components/ui';
import { formatDay, useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { radius, space, useTheme } from '@/theme';

type Mode = 'week' | 'month';

export default function CalendarScreen() {
  const theme = useTheme();
  const { t, locale, firstWeekday } = useI18n();
  const { today, visibleTasks, projectFilter } = usePlanner();
  const [mode, setMode] = useState<Mode>('week');
  const [selected, setSelected] = useState(today);
  const holidayOf = useHolidayName();
  const days = groupByDay(visibleTasks);
  const week = weekDays(selected, firstWeekday);
  const weeks = mode === 'month' ? monthGrid(selected, firstWeekday) : [week];
  const repeats = repeatsByDay(visibleTasks, today, weeks[0][0], weeks[weeks.length - 1][6]);

  const format = (day: string, options: Intl.DateTimeFormatOptions) =>
    formatDay(dayToLocalDate(day), locale, options);

  const range =
    mode === 'month'
      ? format(selected, { month: 'long', year: 'numeric' })
      : // Hermes has no `Intl.DateTimeFormat.formatRange`.
        [week[0], week[6]].map((day) => format(day, { day: 'numeric', month: 'short' })).join(' – ');

  // A week that belongs to two months counts in each with its own days.
  const month = weeks
    .map((days) => days.filter((day) => day.slice(0, 7) === selected.slice(0, 7)))
    .filter((days) => days.length > 0);
  const columns: LoadColumn[] =
    mode === 'week'
      ? week.map((day) => ({
          days: [day],
          label: format(day, { weekday: 'short' }),
          name: format(day, { weekday: 'long', day: 'numeric', month: 'long' }),
          onPress: () => openWorkHours(day),
        }))
      : month.map((days) => {
          const [first, last] = [days[0], days[days.length - 1]];
          const label = [...new Set([first, last])].map((day) => Number(day.slice(8))).join('–');
          return {
            days,
            label,
            name: `${t.calendar.week} ${label}`,
            onPress: () => {
              setSelected(first < today && last >= today ? today : first);
              setMode('week');
            },
          };
        });

  const move = (step: number) =>
    setSelected(
      mode === 'month' ? startOfMonth(addMonths(selected, step)) : addDays(selected, 7 * step),
    );

  return (
    <TabScreen
      title={t.tabs.calendar}
      onAdd={() =>
        router.push({
          pathname: '/task/new',
          params: { day: selected, ...(projectFilter ? { projectId: projectFilter } : {}) },
        })
      }>
      <View style={styles.controls}>
        <View style={styles.modes}>
          <Chips<Mode>
            label={t.tabs.calendar}
            value={mode}
            onChange={setMode}
            inset={0}
            options={[
              { value: 'week', label: t.calendar.week },
              { value: 'month', label: t.calendar.month },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setSelected(today)}
            style={styles.today}>
            <Text variant="small" color={theme.accent} style={styles.strong}>
              {t.calendar.goToday}
            </Text>
          </Pressable>
        </View>
        <View style={styles.range}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.calendar.previous}
            onPress={() => move(-1)}
            style={styles.arrow}>
            <Icon name="previous" color={theme.accent} />
          </Pressable>
          <Text variant="heading" accessibilityLiveRegion="polite">
            {range}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.calendar.next}
            onPress={() => move(1)}
            style={styles.arrow}>
            <Icon name="next" color={theme.accent} />
          </Pressable>
        </View>
        {mode === 'month' ? (
          <MonthGrid
            weeks={weeks}
            selected={selected}
            days={days}
            repeats={repeats}
            onSelect={setSelected}
          />
        ) : null}
      </View>

      <PeriodLoad columns={columns} />

      {(mode === 'week' ? week : [selected]).map((day) => {
        const tasks = days.get(day) ?? [];
        const upcoming = repeats.get(day) ?? [];
        return (
          <Section
            key={day}
            title={format(day, { weekday: 'long', day: 'numeric', month: 'long' })}
            aside={<DayLoad day={day} />}
            note={holidayOf(day) ? <HolidayLabel day={day} /> : null}
            color={day === today ? theme.accent : undefined}>
            {tasks.length + upcoming.length > 0 ? (
              <TaskList tasks={tasks} day={day} repeats={upcoming} />
            ) : (
              <Text variant="small" color={theme.textMuted} style={styles.free}>
                {t.calendar.free}
              </Text>
            )}
          </Section>
        );
      })}
    </TabScreen>
  );
}

function MonthGrid({
  weeks,
  selected,
  days,
  repeats,
  onSelect,
}: {
  weeks: string[][];
  selected: string;
  days: Map<string, Task[]>;
  repeats: Map<string, Task[]>;
  onSelect: (day: string) => void;
}) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { today } = usePlanner();
  const holidayOf = useHolidayName();

  return (
    <View style={[styles.grid, { backgroundColor: theme.surface }]}>
      <View style={styles.week}>
        {weeks[0].map((day) => (
          <Text key={day} variant="small" color={theme.textMuted} style={styles.weekday}>
            {formatDay(dayToLocalDate(day), locale, { weekday: 'short' })}
          </Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]} style={styles.week}>
          {week.map((day) => {
            const open = days.get(day)?.length ?? 0;
            const tasks = [...(days.get(day) ?? []), ...(repeats.get(day) ?? [])];
            const isSelected = day === selected;
            const holiday = holidayOf(day);
            const inMonth = day.slice(0, 7) === selected.slice(0, 7);
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={[
                  formatDay(dayToLocalDate(day), locale, { day: 'numeric', month: 'long' }),
                  holiday,
                  t.projects.open(tasks.length),
                ]
                  .filter(Boolean)
                  .join(', ')}
                onPress={() => onSelect(day)}
                style={[
                  styles.day,
                  isSelected
                    ? { backgroundColor: theme.accent }
                    : holiday !== null && inMonth && { backgroundColor: `${theme.holiday}1F` },
                ]}>
                <Text
                  color={
                    isSelected
                      ? theme.onAccent
                      : !inMonth
                        ? theme.textMuted
                        : holiday !== null
                          ? theme.holiday
                          : day === today
                            ? theme.accent
                            : theme.text
                  }
                  style={day === today && styles.strong}>
                  {Number(day.slice(8))}
                </Text>
                {/* One dot per task, up to three, in the order of the day. Repeats to come are paler. */}
                <View style={styles.dots}>
                  {tasks.slice(0, 3).map((task, index) => (
                    <View
                      key={task.id}
                      style={[
                        styles.dot,
                        {
                          backgroundColor: isSelected
                            ? theme.onAccent
                            : theme.priority[task.priority],
                          opacity: index < open ? 1 : 0.4,
                        },
                      ]}
                    />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  controls: { gap: space.m, paddingHorizontal: space.l },
  modes: { flexDirection: 'row', alignItems: 'center' },
  today: { minHeight: 34, justifyContent: 'center' },
  range: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  strong: { fontWeight: '700' },
  free: { paddingHorizontal: space.l, paddingVertical: space.m },
  grid: { borderRadius: radius.m, borderCurve: 'continuous', padding: space.s, gap: 2 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: space.xs },
  day: {
    flex: 1,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.s,
    borderCurve: 'continuous',
  },
  dots: { flexDirection: 'row', gap: 3, height: 5, marginTop: 2 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
});
