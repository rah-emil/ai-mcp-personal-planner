import { isWaitingForOwner, type Task, type TaskNote } from '@planner/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Fragment, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, TextInput, View } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { TaskFields } from '@/components/task-fields';
import { Button, Divider, EmptyState, Section, Text } from '@/components/ui';
import { addNote, deleteTask, difference, listNotes, updateTask } from '@/db/repository';
import { useI18n } from '@/i18n';
import { celebrate } from '@/state/completion';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

export default function TaskScreen() {
  const { tasks } = usePlanner();
  const { id } = useLocalSearchParams<{ id: string }>();
  const task = tasks.find((candidate) => candidate.id === id);

  return task ? <TaskEditor key={task.id} task={task} /> : <MissingTask />;
}

/** A notification can open a task that has not reached the phone yet. */
function MissingTask() {
  const theme = useTheme();
  const { t } = useI18n();
  const { sync } = usePlanner();
  const [searching, setSearching] = useState(true);
  useEffect(() => {
    void sync().then(() => setSearching(false));
  }, [sync]);

  return (
    <EmptyState title={searching ? '' : t.task.notFound}>
      {searching ? <ActivityIndicator color={theme.accent} /> : null}
      <Button kind="plain" label={t.common.close} onPress={() => router.back()} />
    </EmptyState>
  );
}

function TaskEditor({ task }: { task: Task }) {
  const theme = useTheme();
  const { t } = useI18n();
  const { mutate } = usePlanner();
  const [base, setBase] = useState(task);
  const [draft, setDraft] = useState(task);
  // An agent has changed the task while it is open: show that, but keep what the owner has edited.
  if (task !== base) {
    setBase(task);
    setDraft({ ...task, ...difference(base, draft) });
  }
  // The agent's question or result is in the log, so show it before the form.
  const waiting = isWaitingForOwner(task);

  const save = async () => {
    const saved = await mutate((db) => updateTask(db, task, draft));
    if (saved && draft.status === 'done' && task.status !== 'done') celebrate();
    return saved;
  };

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
      onSave={save}>
      {task.origin === 'agent' ? (
        <Text variant="small" color={theme.textMuted} style={styles.origin}>
          {task.agentName ? `${t.task.fromAgent}: ${task.agentName}` : t.task.fromAgent}
        </Text>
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
  const { tasks, mutate } = usePlanner();
  const [notes, setNotes] = useState<TaskNote[]>([]);
  const [body, setBody] = useState('');

  // `tasks` is new after every write and every sync, and either can bring new entries.
  useEffect(() => {
    listNotes(db, taskId)
      .then(setNotes)
      .catch((error: unknown) => Alert.alert(String(error)));
  }, [db, taskId, tasks]);

  const add = async () => {
    if (await mutate((database) => addNote(database, taskId, body))) setBody('');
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
  origin: { paddingHorizontal: 20 },
  compose: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  input: { flex: 1, fontSize: 16, paddingHorizontal: space.l, paddingVertical: space.m },
  note: { gap: 2, paddingHorizontal: space.l, paddingVertical: space.m },
});
