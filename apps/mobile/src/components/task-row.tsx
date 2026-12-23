import { compareTimes, dayToLocalDate, timeOn, type Task } from '@planner/shared';
import { router } from 'expo-router';
import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatDay, formatTime, useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { Icon, PriorityIcon } from './icon';
import { IncomeLabel } from './income-label';
import { ProjectDot } from './project-dot';
import { RepeatLabel, useRepeatTexts } from './repeat-label';
import { StatusLabel } from './status-label';
import { Divider, Text } from './ui';

/** `day` is the day the list is for, and `repeats` are tasks that will come up again on it. */
export function TaskList({
  tasks,
  day,
  repeats = [],
}: {
  tasks: Task[];
  day?: string;
  repeats?: Task[];
}) {
  const rows =
    day && repeats.length > 0 ? [...tasks, ...repeats].sort(compareTimes(day)) : tasks;
  return rows.map((task, index) => (
    <Fragment key={task.id}>
      {index > 0 ? <Divider /> : null}
      {repeats.includes(task) ? <RepeatRow task={task} /> : <TaskRow task={task} day={day} />}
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

function TaskRow({ task, day }: { task: Task; day?: string }) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { projects, today, toggleDone } = usePlanner();
  const { label: repeatLabel } = useRepeatTexts();
  const project = projects.find((candidate) => candidate.id === task.projectId);
  const done = task.status === 'done';
  const closed = done || task.status === 'cancelled';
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

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={`${done ? t.task.markOpen : t.task.markDone}: ${task.title}`}
        onPress={() => void toggleDone(task)}
        style={styles.checkArea}>
        <View
          style={[
            styles.check,
            { borderColor: done ? theme.accent : theme.textMuted },
            done && { backgroundColor: theme.accent },
          ]}>
          {done ? <Icon name="check" color={theme.onAccent} size={12} /> : null}
        </View>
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
          task.origin === 'agent' ? t.task.fromAgent : null,
        ]
          .filter(Boolean)
          .join(', ')}
        onPress={() => openTask(task)}
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.6 : 1 }]}>
        <View style={styles.texts}>
          <Text
            numberOfLines={2}
            color={closed ? theme.textMuted : theme.text}
            style={closed && styles.closed}>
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
            <StatusLabel status={task.status} />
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
        {task.origin === 'agent' ? <Icon name="agent" color={theme.textMuted} size={14} /> : null}
        <PriorityIcon priority={task.priority} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', minHeight: 56 },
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
