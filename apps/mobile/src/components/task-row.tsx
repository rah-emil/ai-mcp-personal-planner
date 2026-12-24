import { compareTimes, countOnce, dayToLocalDate, timeOn, type Task } from '@planner/shared';
import { router } from 'expo-router';
import { Fragment, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { formatDay, formatTime, useI18n } from '@/i18n';
import { acknowledge, celebrate } from '@/state/completion';
import { usePlanner } from '@/state/planner';
import { radius, space, useTheme } from '@/theme';

import { firstLink } from './first-link';
import { Icon, PriorityIcon } from './icon';
import { IncomeLabel } from './income-label';
import { ProjectDot } from './project-dot';
import { RepeatLabel, useRepeatTexts } from './repeat-label';
import { StatusLabel } from './status-label';
import { Divider, Text } from './ui';

/** How long a completed task stays to show its tick, and then takes to leave the list. */
const TICK_MS = 450;
const LEAVE_MS = 250;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * `day` is the day the list is for, and `repeats` are tasks that will come up again on it.
 * `review` shows the result of every task, to accept it without opening the task.
 */
export function TaskList({
  tasks,
  day,
  repeats = [],
  review = false,
}: {
  tasks: Task[];
  day?: string;
  repeats?: Task[];
  review?: boolean;
}) {
  const rows =
    day && repeats.length > 0 ? [...tasks, ...repeats].sort(compareTimes(day)) : tasks;
  return rows.map((task, index) => (
    <Fragment key={task.id}>
      {index > 0 ? <Divider /> : null}
      {repeats.includes(task) ? (
        <RepeatRow task={task} />
      ) : (
        <TaskRow task={task} day={day} review={review} />
      )}
    </Fragment>
  ));
}

const openTask = (task: Task) =>
  router.push({ pathname: '/task/[id]', params: { id: task.id } });

/** Nothing to tick off yet: the task itself is on an earlier day. */
function RepeatRow({ task }: { task: Task }) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const time =
    task.scheduledOn && task.scheduledTime ? formatTime(task.scheduledTime, locale) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[time, task.title, t.repeat.title].filter(Boolean).join(', ')}
      onPress={() => openTask(task)}
      style={({ pressed }) => [styles.repeat, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={styles.repeatIcon}>
        <Icon name="repeat" color={theme.textMuted} size={15} />
      </View>
      <Text numberOfLines={1} color={theme.textMuted} style={styles.repeatTitle}>
        {time ? <Text color={theme.textMuted} style={styles.time}>{`${time}  `}</Text> : null}
        {task.title}
      </Text>
    </Pressable>
  );
}

/** Ticks a task off: it shows the tick, leaves the list, and only then is saved as done. */
function useTick(task: Task) {
  const { today, toggleDone } = usePlanner();
  const [closing, setClosing] = useState(false);
  const height = useSharedValue(0);
  const shown = useSharedValue(1);
  const scale = useSharedValue(1);
  const rowStyle = useAnimatedStyle(() => ({
    height: shown.get() === 1 ? 'auto' : height.get() * shown.get(),
    opacity: shown.get(),
  }));
  const checkStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const tick = async () => {
    if (closing) return;
    if (task.status === 'done') {
      await toggleDone(task);
      return;
    }
    scale.set(withSequence(withTiming(1.35, { duration: 120 }), withSpring(1)));
    if (countOnce(task, today).status !== 'done') {
      acknowledge();
      await toggleDone(task);
      return;
    }
    celebrate();
    setClosing(true);
    await wait(TICK_MS);
    shown.set(withTiming(0, { duration: LEAVE_MS }));
    await wait(LEAVE_MS);
    if (await toggleDone(task)) return;
    shown.set(1);
    setClosing(false);
  };

  return { tick, closing, rowStyle, checkStyle, setHeight: (value: number) => height.set(value) };
}

function TaskRow({ task, day, review }: { task: Task; day?: string; review: boolean }) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { projects, today } = usePlanner();
  const { tick, closing, rowStyle, checkStyle, setHeight } = useTick(task);
  const { label: repeatLabel } = useRepeatTexts();
  const project = projects.find((candidate) => candidate.id === task.projectId);
  const done = closing || task.status === 'done';
  const closed = task.status === 'done' || task.status === 'cancelled';
  const crossed = closing || closed;
  const late = !closed && task.dueOn !== null && task.dueOn < today;
  const due =
    task.dueOn && !closed
      ? `${t.task.due}: ${formatDay(dayToLocalDate(task.dueOn), locale, { day: 'numeric', month: 'short' })}`
      : null;
  // On another day than the one of the list, a time alone would mislead.
  const planned =
    task.scheduledOn && task.scheduledTime && !closed
      ? [
          day && timeOn(task, day)
            ? null
            : formatDay(dayToLocalDate(task.scheduledOn), locale, { day: 'numeric', month: 'short' }),
          formatTime(task.scheduledTime, locale),
        ]
          .filter(Boolean)
          .join(', ')
      : null;

  const row = (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={`${done ? t.task.markOpen : t.task.markDone}: ${task.title}`}
        onPress={() => void tick()}
        style={styles.checkArea}>
        <Animated.View
          style={[
            styles.check,
            { borderColor: done ? theme.accent : theme.textMuted },
            done && { backgroundColor: theme.accent },
            checkStyle,
          ]}>
          {done ? <Icon name="check" color={theme.onAccent} size={12} /> : null}
        </Animated.View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          planned,
          task.title,
          task.durationMinutes ? `${t.task.duration}: ${t.duration(task.durationMinutes)}` : null,
          `${t.task.priority}: ${t.priorities[task.priority]}`,
          task.income > 0 ? t.task.incomeLevel(task.income) : null,
          t.statuses[task.status],
          project?.name,
          due,
          repeatLabel(task),
        ]
          .filter(Boolean)
          .join(', ')}
        onPress={() => openTask(task)}
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.6 : 1 }]}>
        <View style={styles.texts}>
          <Text
            numberOfLines={2}
            color={crossed ? theme.textMuted : theme.text}
            style={crossed && styles.closed}>
            {task.title}
          </Text>
          <View style={styles.meta}>
            {planned ? (
              <Text variant="small" color={theme.accent} style={styles.time}>
                {planned}
              </Text>
            ) : null}
            {task.durationMinutes ? (
              <Text variant="small" color={theme.textMuted}>
                {t.duration(task.durationMinutes)}
              </Text>
            ) : null}
            <IncomeLabel income={task.income} />
            {review ? null : <StatusLabel status={task.status} />}
            {project ? (
              <View style={styles.project}>
                <ProjectDot color={project.color} />
                <Text variant="small" color={theme.textMuted} numberOfLines={1}>
                  {project.name}
                </Text>
              </View>
            ) : null}
            {due ? (
              <Text variant="small" color={late ? theme.danger : theme.textMuted}>
                {due}
              </Text>
            ) : null}
            <RepeatLabel task={task} />
          </View>
        </View>
        <PriorityIcon priority={task.priority} />
      </Pressable>
    </View>
  );

  return (
    <Animated.View style={[styles.leaving, rowStyle]}>
      <View onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
        {row}
        {review ? <Result task={task} disabled={closing} onAccept={() => void tick()} /> : null}
      </View>
    </Animated.View>
  );
}

/** What the agent has handed in, with the two things to do about it in a list. */
function Result({
  task,
  disabled,
  onAccept,
}: {
  task: Task;
  disabled: boolean;
  onAccept: () => void;
}) {
  const theme = useTheme();
  const { t } = useI18n();
  const note = usePlanner().reviewNotes.get(task.id);
  const link = note ? firstLink(note.body) : null;
  return (
    <View style={styles.result}>
      {note ? (
        <Pressable accessibilityRole="button" onPress={() => openTask(task)}>
          <Text variant="small" color={theme.textMuted} numberOfLines={5}>
            {note.origin === 'user' ? `${t.task.you}: ${note.body}` : note.body}
          </Text>
        </Pressable>
      ) : null}
      <View style={styles.actions}>
        <SmallButton
          label={t.today.accept}
          spoken={`${t.today.accept}: ${task.title}`}
          disabled={disabled}
          primary
          onPress={onAccept}
        />
        {link ? (
          <SmallButton
            label={link.host}
            spoken={link.host}
            onPress={() =>
              Linking.openURL(link.url).catch((error: unknown) => Alert.alert(String(error)))
            }
          />
        ) : null}
      </View>
    </View>
  );
}

function SmallButton({
  label,
  spoken,
  primary = false,
  disabled = false,
  onPress,
}: {
  label: string;
  spoken: string;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      disabled={disabled}
      hitSlop={{ top: 5, bottom: 5 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.smallButton,
        {
          backgroundColor: primary ? theme.accent : theme.surfaceMuted,
          opacity: pressed ? 0.7 : 1,
        },
      ]}>
      <Text
        variant="small"
        numberOfLines={1}
        color={primary ? theme.onAccent : theme.accent}
        style={styles.smallButtonLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  leaving: { overflow: 'hidden' },
  row: { flexDirection: 'row', minHeight: 56 },
  result: { gap: space.m, paddingLeft: 52, paddingRight: space.l, paddingBottom: space.m },
  actions: { flexDirection: 'row', gap: space.s },
  smallButton: {
    minHeight: 34,
    flexShrink: 1,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderRadius: radius.m,
    borderCurve: 'continuous',
  },
  smallButtonLabel: { fontWeight: '600' },
  checkArea: { width: 52, alignItems: 'center', paddingTop: 15 },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingRight: space.l,
  },
  repeat: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: space.l },
  repeatIcon: { width: 52, alignItems: 'center' },
  repeatTitle: { flex: 1 },
  time: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  texts: { flex: 1, gap: 3 },
  closed: { textDecorationLine: 'line-through' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 },
  project: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
});
