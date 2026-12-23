import { describe, expect, it } from 'vitest';

import type { Task } from './domain';
import { workload, workMinutes } from './workload';

// A Tuesday.
const TODAY = '2026-03-10';
const DAYS = ['2026-03-09', TODAY, '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14'];

const NONE = new Map<string, string>();

const task = (values: Partial<Task>) => ({
  status: 'todo' as const,
  completedAt: null,
  scheduledOn: null,
  dueOn: null,
  repeat: null,
  timesPerDay: 1,
  timesDone: 0,
  durationMinutes: 60,
  ...values,
});

describe('workMinutes', () => {
  it('is 7 hours on weekdays until the owner changes a weekday or a day', () => {
    expect(DAYS.map((day) => workMinutes([], NONE, day))).toEqual([420, 420, 420, 420, 420, 0]);
    const hours = [
      { id: 'SA', minutes: 120 },
      { id: 'TU', minutes: 300 },
      { id: TODAY, minutes: 0 },
      { id: '2026-03-14', minutes: null },
    ];
    expect(workMinutes(hours, NONE, TODAY)).toBe(0);
    expect(workMinutes(hours, NONE, '2026-03-17')).toBe(300);
    expect(workMinutes(hours, NONE, '2026-03-14')).toBe(120);
  });

  it('is 0 on a public holiday, unless the owner gives that day hours', () => {
    const holidays = new Map([['2026-03-11', 'Spring Day'], ['2026-03-14', 'Pi Day']]);
    const hours = [{ id: 'SA', minutes: 120 }];
    expect(DAYS.map((day) => workMinutes(hours, holidays, day))).toEqual([420, 420, 0, 420, 420, 0]);
    expect(workMinutes([{ id: '2026-03-11', minutes: 60 }], holidays, '2026-03-11')).toBe(60);
    // Taken back: the holiday counts again.
    expect(workMinutes([{ id: '2026-03-11', minutes: null }], holidays, '2026-03-11')).toBe(0);
  });
});

describe('workload', () => {
  const planned = (tasks: Parameters<typeof workload>[0]) =>
    Object.fromEntries(
      [...workload(tasks, [], NONE, TODAY, DAYS)].map(([day, load]) => [day, load.plannedMinutes]),
    );

  it('counts what is open on its day, and leaves out the days that are over', () => {
    expect(
      planned([
        task({ scheduledOn: '2026-03-11', dueOn: '2026-03-13' }),
        task({ dueOn: '2026-03-11', durationMinutes: 30 }),
        task({ dueOn: '2026-03-12', status: 'in_review' }),
        task({ scheduledOn: '2026-03-12', status: 'cancelled' }),
        task({}),
      ]),
    ).toEqual({
      [TODAY]: 0,
      '2026-03-11': 90,
      '2026-03-12': 60,
      '2026-03-13': 0,
      '2026-03-14': 0,
    });
  });

  it('counts late tasks and what is done today for today', () => {
    const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();
    const loads = planned([
      task({ dueOn: '2026-03-02' }),
      task({ status: 'done', completedAt: noon(TODAY), scheduledOn: '2026-03-12', durationMinutes: 45 }),
      task({ status: 'done', completedAt: noon('2026-03-09'), scheduledOn: TODAY }),
    ]);
    expect(loads[TODAY]).toBe(105);
    expect(loads['2026-03-12']).toBe(0);
  });

  it('counts a repeating task on every day it comes up', () => {
    const late = task({ scheduledOn: '2026-03-08', repeat: 'FREQ=DAILY', durationMinutes: 15 });
    expect(Object.values(planned([late]))).toEqual([15, 15, 15, 15, 15]);
  });

  it('names the tasks without an estimate', () => {
    const unknown = task({ dueOn: TODAY, durationMinutes: null });
    const load = workload([unknown], [], NONE, TODAY, [TODAY]);
    expect(load.get(TODAY)).toEqual({ workMinutes: 420, plannedMinutes: 0, unestimated: [unknown] });
  });
});
