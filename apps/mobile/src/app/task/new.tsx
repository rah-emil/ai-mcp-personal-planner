import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { FormScreen } from '@/components/form-screen';
import { TaskFields } from '@/components/task-fields';
import { createTask } from '@/db/repository';
import { useI18n } from '@/i18n';
import { emptyDraft, usePlanner } from '@/state/planner';

export default function NewTaskScreen() {
  const { t } = useI18n();
  const { mutate } = usePlanner();
  const { day, projectId } = useLocalSearchParams<{ day?: string; projectId?: string }>();
  const [draft, setDraft] = useState(() =>
    emptyDraft({ scheduledOn: day ?? null, projectId: projectId ?? null }),
  );

  return (
    <FormScreen
      title={t.task.new}
      canSave={draft.title.trim() !== ''}
      onSave={() => mutate((db) => createTask(db, draft))}>
      <TaskFields
        draft={draft}
        onChange={(changes) => setDraft((current) => ({ ...current, ...changes }))}
        autoFocus
      />
    </FormScreen>
  );
}
