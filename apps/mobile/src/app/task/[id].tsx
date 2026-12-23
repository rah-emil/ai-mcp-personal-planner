import { isWaitingForOwner, type Task, type TaskNote } from '@planner/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { Icon } from '@/components/icon';
import { TaskFields } from '@/components/task-fields';
import { Button, Divider, EmptyState, Section, Text } from '@/components/ui';
import { addNote, deleteTask, listNotes, updateTask } from '@/db/repository';
import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

export default function TaskScreen() {
  const { t } = useI18n();
  const { tasks } = usePlanner();
  const { id } = useLocalSearchParams<{ id: string }>();
  const task = tasks.find((candidate) => candidate.id === id);

  if (!task) {
    return (
      <EmptyState title={t.task.notFound}>
        <Button kind="plain" label={t.common.close} onPress={() => router.back()} />
      </EmptyState>
    );
  }
  return <TaskEditor key={task.id} task={task} />;
}

function TaskEditor({ task }: { task: Task }) {
  const theme = useTheme();
  const { t } = useI18n();
  const { mutate } = usePlanner();
  const [draft, setDraft] = useState(task);
  // The agent's question or result is in the log, so show it before the form.
  const waiting = isWaitingForOwner(task);

  const confirmDelete = () =>
    Alert.alert(t.task.deleteTitle, task.title, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: async () => {
          if (await mutate((db) => deleteTask(db, task.id))) router.back();
        },
      },
    ]);

  return (
    <FormScreen
      title={t.task.edit}
      canSave={draft.title.trim() !== ''}
      onSave={() => mutate((db) => updateTask(db, task.id, draft))}>
      {task.origin === 'agent' ? (
        <View style={styles.origin}>
          <Icon name="agent" color={theme.textMuted} size={14} />
          <Text variant="small" color={theme.textMuted}>
            {task.agentName ? `${t.task.fromAgent}: ${task.agentName}` : t.task.fromAgent}
          </Text>
        </View>
      ) : null}
      {waiting ? <Notes taskId={task.id} /> : null}
      <TaskFields
        draft={draft}
        onChange={(changes) => setDraft((current) => ({ ...current, ...changes }))}
      />
      {waiting ? null : <Notes taskId={task.id} />}
      <Button kind="danger" label={t.common.delete} onPress={confirmDelete} />
    </FormScreen>
  );
}

function Notes({ taskId }: { taskId: string }) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { mutate } = usePlanner();
  const [notes, setNotes] = useState<TaskNote[]>([]);
  const [body, setBody] = useState('');

  const refresh = useCallback(() => listNotes(db, taskId).then(setNotes), [db, taskId]);
  useEffect(() => {
    refresh().catch((error: unknown) => Alert.alert(String(error)));
  }, [refresh]);

  const add = async () => {
    if (await mutate((database) => addNote(database, taskId, body))) {
      setBody('');
      await refresh();
    }
  };

  return (
    <Section title={t.task.notes}>
      <View style={styles.compose}>
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder={t.task.notePlaceholder}
          accessibilityLabel={t.task.notePlaceholder}
          placeholderTextColor={theme.textMuted}
          maxLength={8000}
          multiline
          style={[styles.input, { color: theme.text }]}
        />
        {body.trim() ? (
          <Button kind="plain" label={t.common.add} onPress={() => void add()} />
        ) : null}
      </View>
      {notes.map((note) => (
        <Fragment key={note.id}>
          <Divider />
          <View style={styles.note}>
            <Text variant="small" color={theme.textMuted}>
              {`${note.origin === 'agent' ? (note.agentName ?? t.task.fromAgent) : t.task.you} · ${new Intl.DateTimeFormat(
                locale,
                { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
              ).format(new Date(note.createdAt))}`}
            </Text>
            <Text selectable>{note.body}</Text>
          </View>
        </Fragment>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  origin: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20 },
  compose: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  input: { flex: 1, fontSize: 16, paddingHorizontal: space.l, paddingVertical: space.m },
  note: { gap: 2, paddingHorizontal: space.l, paddingVertical: space.m },
});
