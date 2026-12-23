import { INCOME_LEVELS, PRIORITIES, STATUSES, type TaskDraft } from '@planner/shared';
import { StyleSheet, TextInput } from 'react-native';

import { useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { DateField, TimeField } from './date-field';
import { PriorityIcon } from './icon';
import { incomeSymbols } from './income-label';
import { ProjectDot } from './project-dot';
import { RepeatFields } from './repeat-fields';
import { Chips, Choice, Divider, Section, type ChipOption } from './ui';

/** Minutes to pick from; an agent can set any other number. */
const DURATIONS = [15, 30, 60, 90, 120, 180, 240, 360, 420];

export function TaskFields({
  draft,
  onChange,
  autoFocus = false,
}: {
  draft: TaskDraft;
  onChange: (changes: Partial<TaskDraft>) => void;
  autoFocus?: boolean;
}) {
  const theme = useTheme();
  const { t } = useI18n();
  const { projects } = usePlanner();
  const override: ChipOption<boolean | null>[] = [
    { value: null, label: t.task.auto },
    { value: true, label: t.task.yes },
    { value: false, label: t.task.no },
  ];

  return (
    <>
      <Section>
        <TextInput
          autoFocus={autoFocus}
          value={draft.title}
          onChangeText={(title) => onChange({ title })}
          placeholder={t.task.title}
          accessibilityLabel={t.task.title}
          placeholderTextColor={theme.textMuted}
          maxLength={200}
          multiline
          submitBehavior="blurAndSubmit"
          style={[styles.input, styles.title, { color: theme.text }]}
        />
        <Divider />
        <TextInput
          value={draft.description}
          onChangeText={(description) => onChange({ description })}
          placeholder={t.task.description}
          accessibilityLabel={t.task.description}
          placeholderTextColor={theme.textMuted}
          maxLength={8000}
          multiline
          style={[styles.input, styles.description, { color: theme.text }]}
        />
      </Section>

      <Section>
        <Choice label={t.task.priority}>
          <Chips
            wrap
            label={t.task.priority}
            value={draft.priority}
            onChange={(priority) => onChange({ priority })}
            options={PRIORITIES.map((priority) => ({
              value: priority,
              label: t.priorities[priority],
              icon: <PriorityIcon priority={priority} size={13} />,
            }))}
          />
        </Choice>
        <Divider />
        <Choice label={t.task.income}>
          <Chips
            wrap
            label={t.task.income}
            value={draft.income}
            onChange={(income) => onChange({ income })}
            options={INCOME_LEVELS.map((income) => ({
              value: income,
              label: incomeSymbols(income) || t.task.noIncome,
            }))}
          />
        </Choice>
        <Divider />
        <Choice label={t.task.status}>
          <Chips
            wrap
            label={t.task.status}
            value={draft.status}
            onChange={(status) => onChange({ status })}
            options={STATUSES.map((status) => ({ value: status, label: t.statuses[status] }))}
          />
        </Choice>
        <Divider />
        <Choice label={t.task.project}>
          <Chips
            wrap
            label={t.task.project}
            value={draft.projectId}
            onChange={(projectId) => onChange({ projectId })}
            options={[
              { value: null, label: t.task.noProject },
              ...projects.map((project) => ({
                value: project.id,
                label: project.name,
                icon: <ProjectDot color={project.color} />,
              })),
            ]}
          />
        </Choice>
      </Section>

      <Section>
        <Choice label={t.task.duration}>
          <Chips
            wrap
            label={t.task.duration}
            value={draft.durationMinutes}
            onChange={(durationMinutes) => onChange({ durationMinutes })}
            options={[
              { value: null, label: t.task.noDuration },
              ...[...new Set([...DURATIONS, draft.durationMinutes ?? DURATIONS[0]])]
                .sort((a, b) => a - b)
                .map((minutes) => ({ value: minutes, label: t.duration(minutes) })),
            ]}
          />
        </Choice>
        <Divider />
        <DateField
          label={t.task.scheduledOn}
          value={draft.scheduledOn}
          onChange={(scheduledOn) =>
            onChange(scheduledOn ? { scheduledOn } : { scheduledOn, scheduledTime: null })
          }
        />
        <Divider />
        {draft.scheduledOn ? (
          <>
            <TimeField
              label={t.task.scheduledTime}
              value={draft.scheduledTime}
              onChange={(scheduledTime) => onChange({ scheduledTime })}
            />
            <Divider />
          </>
        ) : null}
        <DateField
          label={t.task.dueOn}
          value={draft.dueOn}
          onChange={(dueOn) => onChange({ dueOn })}
        />
        <Divider />
        <RepeatFields draft={draft} onChange={onChange} />
      </Section>

      <Section title={t.tabs.matrix}>
        <Choice label={t.task.important}>
          <Chips
            wrap
            label={t.task.important}
            value={draft.important}
            onChange={(important) => onChange({ important })}
            options={override}
          />
        </Choice>
        <Divider />
        <Choice label={t.task.urgent}>
          <Chips
            wrap
            label={t.task.urgent}
            value={draft.urgent}
            onChange={(urgent) => onChange({ urgent })}
            options={override}
          />
        </Choice>
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  input: { paddingHorizontal: space.l, paddingVertical: space.m, fontSize: 16 },
  title: { fontSize: 18, fontWeight: '600' },
  description: { minHeight: 96, lineHeight: 21, textAlignVertical: 'top' },
});
