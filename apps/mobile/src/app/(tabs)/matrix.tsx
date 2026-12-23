import { groupByQuadrant, isWaitingForOwner, type Quadrant, type Task } from '@planner/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { IncomeLabel } from '@/components/income-label';
import { ProjectDot } from '@/components/project-dot';
import { StatusLabel } from '@/components/status-label';
import { TabScreen } from '@/components/tab-screen';
import { Text } from '@/components/ui';
import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { radius, space, useTheme } from '@/theme';

const ROWS: Quadrant[][] = [
  ['do', 'schedule'],
  ['delegate', 'drop'],
];

export default function MatrixScreen() {
  const theme = useTheme();
  const { t } = useI18n();
  const { visibleTasks, today } = usePlanner();
  const groups = groupByQuadrant(visibleTasks, today);

  return (
    <TabScreen title={t.tabs.matrix}>
      <View style={styles.matrix}>
        {ROWS.map((row) => (
          <View key={row[0]} style={styles.row}>
            {row.map((quadrant) => (
              <QuadrantCard key={quadrant} quadrant={quadrant} tasks={groups[quadrant]} />
            ))}
          </View>
        ))}
        <Text variant="small" color={theme.textMuted} style={styles.hint}>
          {t.matrix.hint}
        </Text>
      </View>
    </TabScreen>
  );
}

function QuadrantCard({ quadrant, tasks }: { quadrant: Quadrant; tasks: Task[] }) {
  const theme = useTheme();
  const { t } = useI18n();
  const { projects } = usePlanner();
  const { title, subtitle } = t.quadrants[quadrant];
  const color = theme.quadrant[quadrant];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitle}>
          <Text variant="heading" color={color} numberOfLines={1} style={styles.name}>
            {title}
          </Text>
          <Text variant="small" color={theme.textMuted}>
            {tasks.length}
          </Text>
        </View>
        <Text variant="small" color={theme.textMuted}>
          {subtitle}
        </Text>
      </View>
      {tasks.length === 0 ? (
        <Text variant="small" color={theme.textMuted}>
          {t.matrix.empty}
        </Text>
      ) : null}
      {tasks.map((task) => {
        const project = projects.find((candidate) => candidate.id === task.projectId);
        return (
          <Pressable
            key={task.id}
            accessibilityRole="button"
            accessibilityLabel={[
              task.title,
              task.income > 0 ? t.task.incomeLevel(task.income) : null,
              t.statuses[task.status],
              project?.name,
            ]
              .filter(Boolean)
              .join(', ')}
            onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
            style={({ pressed }) => [
              styles.task,
              { backgroundColor: theme.background, opacity: pressed ? 0.6 : 1 },
            ]}>
            <Text variant="small" numberOfLines={3}>
              {task.title}
            </Text>
            {task.income > 0 || isWaitingForOwner(task) ? (
              <View style={styles.labels}>
                <IncomeLabel income={task.income} />
                {isWaitingForOwner(task) ? <StatusLabel status={task.status} /> : null}
              </View>
            ) : null}
            {project ? (
              <View style={styles.project}>
                <ProjectDot color={project.color} size={7} />
                <Text numberOfLines={1} color={theme.textMuted} style={styles.projectName}>
                  {project.name}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  matrix: { gap: space.s, paddingHorizontal: space.m },
  row: { flexDirection: 'row', gap: space.s },
  card: {
    flex: 1,
    minHeight: 230,
    gap: space.s,
    padding: space.m,
    borderRadius: radius.m,
    borderCurve: 'continuous',
  },
  cardHeader: { gap: 1 },
  cardTitle: { flexDirection: 'row', alignItems: 'baseline', gap: space.xs },
  name: { flex: 1, fontSize: 16 },
  task: {
    minHeight: 44,
    justifyContent: 'center',
    gap: 3,
    padding: space.s,
    borderRadius: radius.s,
    borderCurve: 'continuous',
  },
  labels: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.s },
  project: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  projectName: { flex: 1, fontSize: 12 },
  hint: { paddingHorizontal: space.xs, paddingTop: space.s },
});
