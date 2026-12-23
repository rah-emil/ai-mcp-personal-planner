import { compareTasks, isOpen } from '@planner/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { TaskList } from '@/components/task-row';
import { Button, EmptyState, Section, Text } from '@/components/ui';
import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

export default function ProjectScreen() {
  const theme = useTheme();
  const { t } = useI18n();
  const { projects, tasks } = usePlanner();
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = projects.find((candidate) => candidate.id === id);
  if (!project) return null;

  const own = tasks.filter((task) => task.projectId === id).sort(compareTasks);
  const open = own.filter(isOpen);
  const closed = own.filter((task) => !isOpen(task));

  return (
    <>
      <Stack.Screen
        options={{
          title: project.name,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.projects.edit}
              onPress={() => router.push({ pathname: '/project/form', params: { id } })}
              style={styles.edit}>
              <Text color={theme.accent}>•••</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}>
        {project.description ? (
          <Text color={theme.textMuted} style={styles.description}>
            {project.description}
          </Text>
        ) : null}
        {own.length === 0 ? <EmptyState title={t.projects.noTasks} /> : null}
        {open.length > 0 ? (
          <Section title={t.projects.active}>
            <TaskList tasks={open} />
          </Section>
        ) : null}
        {closed.length > 0 ? (
          <Section title={t.projects.closed}>
            <TaskList tasks={closed} />
          </Section>
        ) : null}
        <View style={styles.add}>
          <Button
            label={t.task.new}
            onPress={() => router.push({ pathname: '/task/new', params: { projectId: id } })}
          />
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  edit: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  content: { gap: space.xl, paddingVertical: space.l },
  description: { paddingHorizontal: 20 },
  add: { paddingHorizontal: space.l },
});
