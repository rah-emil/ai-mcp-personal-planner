import { PROJECT_COLORS } from '@planner/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { Icon } from '@/components/icon';
import { Button, Divider, Section, Text } from '@/components/ui';
import { createProject, deleteProject, updateProject, type ProjectDraft } from '@/db/repository';
import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

/** Creates a project, or edits the one whose `id` is in the route. */
export default function ProjectFormScreen() {
  const theme = useTheme();
  const { t } = useI18n();
  const { projects, mutate } = usePlanner();
  const { id } = useLocalSearchParams<{ id?: string }>();
  // As it was when the form opened: only what the owner changes here is saved.
  const [project] = useState(() => projects.find((candidate) => candidate.id === id));
  const [draft, setDraft] = useState<ProjectDraft>(() => ({
    name: project?.name ?? '',
    description: project?.description ?? '',
    color: project?.color ?? PROJECT_COLORS[projects.length % PROJECT_COLORS.length],
  }));

  const confirmDelete = (projectId: string) =>
    Alert.alert(t.projects.deleteTitle, t.projects.deleteBody, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: async () => {
          if (await mutate((db) => deleteProject(db, projectId))) router.dismissTo('/projects');
        },
      },
    ]);

  return (
    <FormScreen
      title={project ? t.projects.edit : t.projects.new}
      canSave={draft.name.trim() !== ''}
      onSave={() =>
        mutate((db) => (project ? updateProject(db, project, draft) : createProject(db, draft)))
      }>
      <Section>
        <TextInput
          autoFocus={!project}
          value={draft.name}
          onChangeText={(name) => setDraft({ ...draft, name })}
          placeholder={t.projects.name}
          accessibilityLabel={t.projects.name}
          placeholderTextColor={theme.textMuted}
          maxLength={120}
          style={[styles.input, styles.name, { color: theme.text }]}
        />
        <Divider />
        <TextInput
          value={draft.description}
          onChangeText={(description) => setDraft({ ...draft, description })}
          placeholder={t.projects.description}
          accessibilityLabel={t.projects.description}
          placeholderTextColor={theme.textMuted}
          maxLength={4000}
          multiline
          style={[styles.input, { color: theme.text }]}
        />
      </Section>
      <Section title={t.projects.color}>
        <View style={styles.colors} accessibilityRole="radiogroup">
          {PROJECT_COLORS.map((color) => (
            <Pressable
              key={color}
              accessibilityRole="radio"
              accessibilityState={{ checked: color === draft.color }}
              accessibilityLabel={color}
              hitSlop={4}
              onPress={() => setDraft({ ...draft, color })}
              style={[styles.color, { backgroundColor: theme.project[color] }]}>
              {color === draft.color ? <Icon name="check" color={theme.surface} size={16} /> : null}
            </Pressable>
          ))}
        </View>
      </Section>
      {project ? (
        <>
          <Section title={t.projects.key}>
            <Text selectable style={styles.key}>
              {project.key}
            </Text>
          </Section>
          <Button
            kind="danger"
            label={t.common.delete}
            onPress={() => confirmDelete(project.id)}
          />
        </>
      ) : null}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  input: { fontSize: 16, paddingHorizontal: space.l, paddingVertical: space.m, minHeight: 48 },
  name: { fontSize: 18, fontWeight: '600' },
  colors: { flexDirection: 'row', justifyContent: 'space-between', padding: space.l },
  color: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  key: { paddingHorizontal: space.l, paddingVertical: space.m },
});
