import { PRIORITIES, type Task } from './domain';
import { addDays, localDay } from './dates';
import { upcomingDays } from './repeat';

/** A deadline this many days away, or closer, makes a task urgent. */
export const URGENT_WINDOW_DAYS = 2;

export const QUADRANTS = ['do', 'schedule', 'delegate', 'drop'] as const;
export type Quadrant = (typeof QUADRANTS)[number];

type Dated = Pick<Task, 'scheduledOn' | 'dueOn'>;

export function isOpen(task: Pick<Task, 'status'>): boolean {
  return task.status !== 'done' && task.status !== 'cancelled';
}

/** The next move is the owner's: a decision, or a review of finished work. */
export function isWaitingForOwner(task: Pick<Task, 'status'>): boolean {
  return task.status === 'needs_input' || task.status === 'in_review';
}

/** The one day a task occupies on the calendar: the plan wins over the deadline. */
export function calendarDay(task: Dated): string | null {
  return task.scheduledOn ?? task.dueOn;
}

/** The time a task is planned for on this day, if any. */
export function timeOn(
  task: Pick<Task, 'scheduledOn' | 'scheduledTime'>,
  day: string,
): string | null {
  return task.scheduledOn === day ? task.scheduledTime : null;
}

/** Without a manual choice: high and highest priority are important. */
export function isImportant(task: Pick<Task, 'important' | 'priority'>): boolean {
  return task.important ?? (task.priority === 'highest' || task.priority === 'high');
}

/** Without a manual choice: a close deadline, or no deadline but planned by today. */
export function isUrgent(task: Pick<Task, 'urgent'> & Dated, today: string): boolean {
  if (task.urgent !== null) return task.urgent;
  if (task.dueOn) return task.dueOn <= addDays(today, URGENT_WINDOW_DAYS);
  return task.scheduledOn !== null && task.scheduledOn <= today;
}

export function quadrantOf(
  task: Pick<Task, 'urgent' | 'important' | 'priority'> & Dated,
  today: string,
): Quadrant {
  if (isImportant(task)) return isUrgent(task, today) ? 'do' : 'schedule';
  return isUrgent(task, today) ? 'delegate' : 'drop';
}

/** Priority first, then income, the nearest date (undated last) and the oldest. */
export function compareTasks(a: Task, b: Task): number {
  const byPriority = PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority);
  if (byPriority !== 0) return byPriority;
  if (a.income !== b.income) return b.income - a.income;
  const dayA = a.dueOn ?? a.scheduledOn ?? '9999-12-31';
  const dayB = b.dueOn ?? b.scheduledOn ?? '9999-12-31';
  if (dayA !== dayB) return dayA < dayB ? -1 : 1;
  if (a.createdAt === b.createdAt) return 0;
  return a.createdAt < b.createdAt ? -1 : 1;
}

/** Tasks with a time first, in its order. The rest keep the order they have. */
export const compareTimes = (day: string) => (a: Task, b: Task): number => {
  const timeA = timeOn(a, day) ?? '24:00';
  const timeB = timeOn(b, day) ?? '24:00';
  if (timeA === timeB) return 0;
  return timeA < timeB ? -1 : 1;
};

/** The order of a day: by time, then as everywhere else. */
export const compareOnDay = (day: string) => (a: Task, b: Task): number =>
  compareTimes(day)(a, b) || compareTasks(a, b);

export interface DayPlan {
  /** Everything that waits for the owner, whatever its dates. */
  waiting: Task[];
  /** Open tasks whose planned day or deadline has passed. */
  overdue: Task[];
  today: Task[];
  /** Open tasks with no dates at all, so that nothing an agent adds gets lost. */
  undated: Task[];
  completed: Task[];
}

export function planDay(tasks: readonly Task[], today: string): DayPlan {
  const plan: DayPlan = { waiting: [], overdue: [], today: [], undated: [], completed: [] };
  for (const task of tasks) {
    if (task.status === 'done') {
      if (task.completedAt && localDay(new Date(task.completedAt)) === today) {
        plan.completed.push(task);
      }
    } else if (isWaitingForOwner(task)) {
      plan.waiting.push(task);
    } else if (isOpen(task)) {
      if (task.dueOn === today || task.scheduledOn === today) plan.today.push(task);
      else if (
        (task.dueOn !== null && task.dueOn < today) ||
        (task.scheduledOn !== null && task.scheduledOn < today)
      ) {
        plan.overdue.push(task);
      } else if (calendarDay(task) === null) plan.undated.push(task);
    }
  }
  plan.waiting.sort(compareTasks);
  plan.overdue.sort(compareTasks);
  plan.today.sort(compareOnDay(today));
  plan.undated.sort(compareTasks);
  plan.completed.sort(compareTasks);
  return plan;
}

/** Open tasks by calendar day, each day already sorted. */
export function groupByDay(tasks: readonly Task[]): Map<string, Task[]> {
  const days = new Map<string, Task[]>();
  for (const task of tasks) {
    const day = calendarDay(task);
    if (!day || !isOpen(task)) continue;
    const list = days.get(day);
    if (list) list.push(task);
    else days.set(day, [task]);
  }
  for (const [day, list] of days) list.sort(compareOnDay(day));
  return days;
}

/** Open tasks as they will come up again from `from` to `to`, each day already sorted. */
export function repeatsByDay(
  tasks: readonly Task[],
  today: string,
  from: string,
  to: string,
): Map<string, Task[]> {
  const days = new Map<string, Task[]>();
  for (const task of tasks.filter(isOpen)) {
    for (const day of upcomingDays(task, today, from, to)) {
      const repeat = { ...task, scheduledOn: task.scheduledOn && day };
      days.set(day, [...(days.get(day) ?? []), repeat]);
    }
  }
  for (const [day, list] of days) list.sort(compareOnDay(day));
  return days;
}

/**
 * Only tasks that are on the calendar: those without a date are not planned yet.
 *
 * Income leads inside a quadrant: the quadrant already accounts for importance
 * and urgency, so what is left to decide is which of its tasks pays off sooner.
 */
export function groupByQuadrant(
  tasks: readonly Task[],
  today: string,
): Record<Quadrant, Task[]> {
  const groups: Record<Quadrant, Task[]> = { do: [], schedule: [], delegate: [], drop: [] };
  for (const task of tasks) {
    if (isOpen(task) && calendarDay(task) !== null) groups[quadrantOf(task, today)].push(task);
  }
  for (const quadrant of QUADRANTS) {
    groups[quadrant].sort((a, b) => b.income - a.income || compareTasks(a, b));
  }
  return groups;
}
