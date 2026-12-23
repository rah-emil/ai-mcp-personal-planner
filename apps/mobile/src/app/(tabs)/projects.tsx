import { isOpen } from '@planner/shared';
import { router } from 'expo-router';
import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ProjectDot } from '@/components/project-dot';
import { TabScreen } from '@/components/tab-screen';
import { Divider, EmptyState, Section, Text } from '@/components/ui';
import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

export default function ProjectsScreen() {
  const theme = useTheme();
  const { t } = useI18n();
  const { projects, tasks } = usePlanner();

  return (
    <TabScreen
      title={t.tabs.projects}
      filter={false}
      addLabel={t.projects.new}
      onAdd={() => router.push('/project/form')}>
      {projects.length === 0 ? (
        <EmptyState title={t.projects.emptyTitle} body={t.projects.emptyBody} />
      ) : (
        <Section>
          {projects.map((project, index) => {
            const open = tasks.filter(
              (task) => task.projectId === project.id && isOpen(task),
            ).length;
            return (
              <Fragment key={project.id}>
                {index > 0 ? <Divider /> : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({ pathname: '/project/[id]', params: { id: project.id } })
                  }
                  style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
                  <ProjectDot color={project.color} size={18} />
                  <View style={styles.texts}>
                    <Text numberOfLines={1}>{project.name}</Text>
                    <Text variant="small" color={theme.textMuted}>
                      {t.projects.open(open)}
                    </Text>
                  </View>
                  <Icon name="next" color={theme.textMuted} size={14} />
                </Pressable>
              </Fragment>
            );
          })}
        </Section>
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 60,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
  },
  texts: { flex: 1 },
});
