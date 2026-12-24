import { dayToLocalDate, planDay } from '@planner/shared';

import { DayLoadCard } from '@/components/day-load';
import { TabScreen } from '@/components/tab-screen';
import { TaskList } from '@/components/task-row';
import { Button, EmptyState, Section } from '@/components/ui';
import { loadDemoData } from '@/db/demo';
import { formatDay, useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { useTheme } from '@/theme';

export default function TodayScreen() {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { today, tasks, projects, visibleTasks, mutate, syncStatus } = usePlanner();
  const plan = planDay(visibleTasks, today);
  const review = plan.waiting.filter((task) => task.status === 'in_review');
  const questions = plan.waiting.filter((task) => task.status !== 'in_review');
  const firstRun = tasks.length === 0 && projects.length === 0;

  return (
    <TabScreen
      title={t.tabs.today}
      subtitle={formatDay(dayToLocalDate(today), locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })}>
      {firstRun ? (
        <EmptyState title={t.today.firstTitle} body={t.today.firstBody}>
          {/* Examples would end up on the server among the real tasks. */}
          {syncStatus ? null : (
            <Button
              kind="plain"
              label={t.today.loadDemo}
              onPress={() => void mutate((db) => loadDemoData(db, today, locale === 'ru'))}
            />
          )}
        </EmptyState>
      ) : (
        <DayLoadCard day={today} />
      )}
      {questions.length > 0 ? (
        <Section title={t.today.waiting} color={theme.status.needs_input}>
          <TaskList tasks={questions} day={today} />
        </Section>
      ) : null}
      {review.length > 0 ? (
        <Section title={`${t.today.review} · ${review.length}`} color={theme.status.in_review}>
          <TaskList tasks={review} day={today} review />
        </Section>
      ) : null}
      {plan.overdue.length > 0 ? (
        <Section title={t.today.overdue} color={theme.danger}>
          <TaskList tasks={plan.overdue} day={today} />
        </Section>
      ) : null}
      {plan.today.length > 0 ? (
        <Section title={t.today.today}>
          <TaskList tasks={plan.today} day={today} />
        </Section>
      ) : null}
      {!firstRun && plan.today.length + plan.overdue.length + plan.waiting.length === 0 ? (
        <EmptyState title={t.today.emptyTitle} body={t.today.emptyBody} />
      ) : null}
      {plan.undated.length > 0 ? (
        <Section title={t.today.undated}>
          <TaskList tasks={plan.undated} day={today} />
        </Section>
      ) : null}
      {plan.completed.length > 0 ? (
        <Section title={t.today.completed}>
          <TaskList tasks={plan.completed} day={today} />
        </Section>
      ) : null}
    </TabScreen>
  );
}
