import {
  countOnce,
  holidayCountry,
  holidaysByDay,
  localDay,
  type Holidays,
  type HolidayYear,
  type Project,
  type Task,
  type TaskDraft,
  type TaskNote,
  type WorkHours,
} from '@planner/shared';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Alert, AppState } from 'react-native';

import * as repository from '@/db/repository';
import { transaction } from '@/db/rows';
import { useI18n } from '@/i18n';

import { useHolidayRefresh } from './holidays';
import { useSync, type SyncStatus } from './sync';

interface Planner {
  today: string;
  projects: Project[];
  tasks: Task[];
  /** The last entry of every task in review, by the ID of the task. */
  reviewNotes: ReadonlyMap<string, TaskNote>;
  workHours: WorkHours[];
  holidays: Holidays;
  /** Where the holidays are from; `null` if the owner has not chosen. */
  country: string | null;
  /** Tasks of the project picked in the filter, or all of them. */
  visibleTasks: Task[];
  projectFilter: string | null;
  setProjectFilter: (projectId: string | null) => void;
  /**
   * Runs a write in a transaction and refreshes the lists. Resolves to `false` after telling the
   * user when the write failed, so that a form can stay open with its input.
   */
  mutate: (write: (db: SQLiteDatabase) => Promise<unknown>) => Promise<boolean>;
  /** Counts one more time for a task that is done several times a day. */
  toggleDone: (task: Task) => Promise<boolean>;
  /** Exchanges changes with the server now. Resolves to `false` if that failed. */
  sync: () => Promise<boolean>;
  /** `null` without a server. */
  syncStatus: SyncStatus | null;
}

type Data = Pick<
  Planner,
  'projects' | 'tasks' | 'reviewNotes' | 'workHours' | 'holidays' | 'country'
> & {
  holidayYears: HolidayYear[];
};

async function load(db: SQLiteDatabase): Promise<Data> {
  const [projects, tasks, reviewNotes, workHours, holidayYears] = await Promise.all([
    repository.listProjects(db),
    repository.listTasks(db),
    repository.listReviewNotes(db),
    repository.listWorkHours(db),
    repository.listHolidayYears(db),
  ]);
  return {
    projects,
    tasks,
    reviewNotes,
    workHours,
    holidayYears,
    holidays: holidaysByDay(holidayYears),
    country: holidayCountry(holidayYears),
  };
}

const PlannerContext = createContext<Planner | null>(null);

export function PlannerProvider({
  children,
  onReady,
}: {
  children: ReactNode;
  onReady: () => void;
}) {
  const db = useSQLiteContext();
  const { t } = useI18n();
  const [data, setData] = useState<Data | null>(null);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [today, setToday] = useState(() => localDay(new Date()));

  const reload = useCallback(async () => setData(await load(db)), [db]);
  const { sync, status: syncStatus } = useSync(db, reload);
  useHolidayRefresh(db, data?.holidayYears, today, reload, sync);

  useEffect(() => {
    load(db)
      .then(setData)
      .catch((error: unknown) => {
        Alert.alert(String(error));
        onReady();
      });
  }, [db, onReady]);

  // Hide the splash screen only once the first screen has been drawn.
  const loaded = data !== null;
  useEffect(() => {
    if (loaded) onReady();
  }, [loaded, onReady]);

  // The app can stay open past midnight, in the foreground or in the background.
  useEffect(() => {
    const update = () => setToday(localDay(new Date()));
    const timer = setInterval(update, 60_000);
    const subscription = AppState.addEventListener('change', update);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  if (!data) return null;

  const mutate: Planner['mutate'] = async (write) => {
    try {
      await transaction(db, () => write(db));
      await reload();
      void sync();
      return true;
    } catch (error) {
      Alert.alert(t.common.error, error instanceof Error ? error.message : String(error));
      return false;
    }
  };

  // A deleted project must not keep hiding everything else.
  const filter = data.projects.some((project) => project.id === projectFilter)
    ? projectFilter
    : null;

  const value: Planner = {
    today,
    projects: data.projects,
    tasks: data.tasks,
    reviewNotes: data.reviewNotes,
    workHours: data.workHours,
    holidays: data.holidays,
    country: data.country,
    visibleTasks: filter ? data.tasks.filter((task) => task.projectId === filter) : data.tasks,
    projectFilter: filter,
    setProjectFilter,
    mutate,
    toggleDone: (task) =>
      mutate((database) =>
        repository.updateTask(database, task, {
          ...task,
          ...(task.status === 'done' ? { status: 'todo' } : countOnce(task, today)),
        }),
      ),
    sync,
    syncStatus,
  };

  return <PlannerContext value={value}>{children}</PlannerContext>;
}

export function usePlanner(): Planner {
  const planner = use(PlannerContext);
  if (!planner) throw new Error('usePlanner must be used inside PlannerProvider');
  return planner;
}

export function emptyDraft(values: Partial<TaskDraft> = {}): TaskDraft {
  return {
    projectId: null,
    title: '',
    description: '',
    status: 'todo',
    priority: 'medium',
    income: 0,
    scheduledOn: null,
    scheduledTime: null,
    durationMinutes: null,
    dueOn: null,
    repeat: null,
    timesPerDay: 1,
    timesDone: 0,
    urgent: null,
    important: null,
    ...values,
  };
}
