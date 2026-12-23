import { describe, expect, it } from 'vitest';
import type { Task } from './domain';
import {
  compareTasks,
  groupByDay,
  groupByQuadrant,
  planDay,
  quadrantOf,
  repeatsByDay,
} from './planning';

const TODAY = '2026-03-10';
let nextId = 0;

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: `task-${nextId++}`,
    projectId: null,
    title: 'Task',
    description: '',
    status: 'todo',
    priority: 'medium',
    income: 0,
    scheduledOn: null,
    scheduledTime: null,
    durationMinutes: null,
    dueOn: null,
    urgent: null,
    important: null,
    origin: 'user',
    agentName: null,
    externalKey: null,
    completedAt: null,
    repeat: null,
    timesPerDay: 1,
    timesDone: 0,
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

describe('quadrantOf', () => {
  it.each([
    ['high priority, deadline in 2 days', { priority: 'high', dueOn: '2026-03-12' }, 'do'],
    ['high priority, deadline in 3 days', { priority: 'high', dueOn: '2026-03-13' }, 'schedule'],
    ['medium priority, overdue', { dueOn: '2026-03-01' }, 'delegate'],
    ['medium priority, no dates', {}, 'drop'],
    ['planned for today without a deadline', { scheduledOn: TODAY }, 'delegate'],
    ['planned for today, distant deadline', { scheduledOn: TODAY, dueOn: '2026-04-01' }, 'drop'],
  ] as const)('%s', (_name, overrides, expected) => {
    expect(quadrantOf(task(overrides), TODAY)).toBe(expected);
  });

  it('lets a manual choice win in both directions', () => {
    expect(quadrantOf(task({ urgent: true, important: true }), TODAY)).toBe('do');
    expect(
      quadrantOf(
        task({ priority: 'highest', dueOn: TODAY, urgent: false, important: false }),
        TODAY,
      ),
    ).toBe('drop');
  });
});

describe('planDay', () => {
  it('puts every open task that needs attention in exactly one section', () => {
    const late = task({ dueOn: '2026-03-09' });
    const slipped = task({ scheduledOn: '2026-03-08', dueOn: '2026-03-20' });
    const dueToday = task({ scheduledOn: '2026-03-05', dueOn: TODAY });
    const undated = task();
    const future = task({ scheduledOn: '2026-03-11' });
    const cancelled = task({ status: 'cancelled', dueOn: TODAY });
    const plan = planDay([late, slipped, dueToday, undated, future, cancelled], TODAY);

    expect(new Set(plan.overdue)).toEqual(new Set([late, slipped]));
    expect(plan.today).toEqual([dueToday]);
    expect(plan.undated).toEqual([undated]);
    expect(plan.completed).toEqual([]);
  });

  it('collects everything that waits for the owner, whatever its dates', () => {
    const question = task({ status: 'needs_input', priority: 'high', dueOn: '2026-03-01' });
    const review = task({ status: 'in_review', scheduledOn: '2026-05-01' });
    const agentWorking = task({ status: 'in_progress', scheduledOn: TODAY });
    const plan = planDay([review, agentWorking, question], TODAY);

    expect(plan.waiting).toEqual([question, review]);
    expect(plan.today).toEqual([agentWorking]);
    expect(plan.overdue).toEqual([]);
  });

  it('shows only what was completed today', () => {
    const noon = new Date(2026, 2, 10, 12).toISOString();
    const earlier = new Date(2026, 2, 9, 12).toISOString();
    const done = task({ status: 'done', completedAt: noon });
    const plan = planDay([done, task({ status: 'done', completedAt: earlier })], TODAY);
    expect(plan.completed).toEqual([done]);
  });
});

it('puts income between priority and date', () => {
  const soon = task({ dueOn: TODAY });
  const paying = task({ income: 3 });
  const important = task({ priority: 'high' });
  expect([soon, paying, important].sort(compareTasks)).toEqual([important, paying, soon]);
});

it('puts income before priority inside a quadrant, without moving tasks between quadrants', () => {
  const highest = task({ priority: 'highest', dueOn: TODAY });
  const paying = task({ priority: 'high', income: 2, dueOn: TODAY });
  const payingLater = task({ income: 4, dueOn: '2026-04-01' });
  const groups = groupByQuadrant([highest, paying, payingLater], TODAY);
  expect(groups.do).toEqual([paying, highest]);
  expect(groups.drop).toEqual([payingLater]);
});

it('sorts by priority, then date, then age', () => {
  const low = task({ priority: 'low', dueOn: TODAY });
  const highLater = task({ priority: 'high', dueOn: '2026-03-20' });
  const highUndated = task({ priority: 'high' });
  const highSoon = task({ priority: 'high', dueOn: '2026-03-11' });
  expect([low, highUndated, highLater, highSoon].sort(compareTasks)).toEqual([
    highSoon,
    highLater,
    highUndated,
    low,
  ]);
});

it('groups by the planned day before the deadline and skips closed tasks', () => {
  const planned = task({ scheduledOn: '2026-03-11', dueOn: '2026-03-15' });
  const days = groupByDay([planned, task({ status: 'done', dueOn: TODAY }), task()]);
  expect([...days]).toEqual([['2026-03-11', [planned]]]);
});

it('leaves closed tasks out of the matrix', () => {
  const open = (['todo', 'in_progress', 'needs_input', 'in_review'] as const).map((status) =>
    task({ status, dueOn: '2026-04-01' }),
  );
  const closed = (['done', 'cancelled'] as const).map((status) => task({ status, dueOn: TODAY }));
  const groups = groupByQuadrant([...open, ...closed], TODAY);
  expect(new Set(groups.drop)).toEqual(new Set(open));
});

it('leaves tasks without a date out of the matrix', () => {
  const planned = task({ priority: 'high', scheduledOn: TODAY });
  const deadline = task({ priority: 'high', dueOn: TODAY });
  const undated = task({ priority: 'high', urgent: true });
  const groups = groupByQuadrant([planned, deadline, undated], TODAY);
  expect(new Set(Object.values(groups).flat())).toEqual(new Set([planned, deadline]));
});

describe('time of day', () => {
  const evening = task({ priority: 'highest', scheduledOn: TODAY, scheduledTime: '18:30' });
  const morning = task({ priority: 'low', scheduledOn: TODAY, scheduledTime: '09:05' });
  const anyTime = task({ priority: 'high', scheduledOn: TODAY });
  const lessImportant = task({ priority: 'lowest', scheduledOn: TODAY });

  it('orders a day by time, then the rest by priority', () => {
    // It was planned for the morning of another day, so today it has no time.
    const slipped = task({ scheduledOn: '2026-03-09', scheduledTime: '08:00', dueOn: TODAY });
    const plan = planDay([lessImportant, slipped, evening, anyTime, morning], TODAY);
    expect(plan.today).toEqual([morning, evening, anyTime, slipped, lessImportant]);
    expect(groupByDay([lessImportant, evening, anyTime, morning]).get(TODAY)).toEqual([
      morning,
      evening,
      anyTime,
      lessImportant,
    ]);
  });

  it('keeps the time of a task that repeats', () => {
    const daily = { ...evening, repeat: 'FREQ=DAILY' };
    const earlier = { ...morning, repeat: 'FREQ=DAILY' };
    const [tomorrow] = repeatsByDay([daily, earlier], TODAY, TODAY, '2026-03-11');
    expect(tomorrow).toMatchObject([
      '2026-03-11',
      [
        { id: earlier.id, scheduledOn: '2026-03-11', scheduledTime: '09:05' },
        { id: daily.id, scheduledOn: '2026-03-11', scheduledTime: '18:30' },
      ],
    ]);
  });
});
