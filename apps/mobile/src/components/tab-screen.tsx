import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { Icon } from './icon';
import { ProjectDot } from './project-dot';
import { Chips, Text } from './ui';

/** The frame every tab shares: a large title, an add button, the project filter and sync. */
export function TabScreen({
  title,
  subtitle,
  filter = true,
  addLabel,
  onAdd,
  children,
}: {
  title: string;
  subtitle?: string;
  filter?: boolean;
  addLabel?: string;
  /** What the add button does; `null` hides it. Creates a task by default. */
  onAdd?: (() => void) | null;
  children: ReactNode;
}) {
  const theme = useTheme();
  const { t } = useI18n();
  const { projects, projectFilter, setProjectFilter, sync, syncStatus } = usePlanner();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await sync();
    setRefreshing(false);
  };
  const addTask = () =>
    router.push({
      pathname: '/task/new',
      params: projectFilter ? { projectId: projectFilter } : {},
    });

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      refreshControl={
        syncStatus ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={theme.textMuted}
          />
        ) : undefined
      }>
      <View style={styles.header}>
        <View style={styles.titles}>
          <Text variant="title" accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text color={theme.textMuted}>{subtitle}</Text> : null}
        </View>
        {onAdd === null ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={addLabel ?? t.task.new}
            onPress={onAdd ?? addTask}
            style={({ pressed }) => [
              styles.add,
              { backgroundColor: theme.accent, opacity: pressed ? 0.7 : 1 },
            ]}>
            <Icon name="add" color={theme.onAccent} size={20} />
          </Pressable>
        )}
      </View>
      {syncStatus?.problem ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/server')}
          style={styles.problem}>
          <Text variant="small" color={theme.textMuted}>
            {t.sync[syncStatus.problem]}
          </Text>
        </Pressable>
      ) : null}
      {filter && projects.length > 0 ? (
        <Chips
          label={t.task.project}
          value={projectFilter}
          onChange={setProjectFilter}
          options={[
            { value: null, label: t.filter.all },
            ...projects.map((project) => ({
              value: project.id,
              label: project.name,
              icon: <ProjectDot color={project.color} />,
            })),
          ]}
        />
      ) : null}
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.xl, paddingTop: space.m, paddingBottom: space.xl },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
  },
  titles: { flex: 1 },
  problem: { paddingHorizontal: space.l },
  add: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
