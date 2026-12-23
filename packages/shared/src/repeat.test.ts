import { describe, expect, it } from 'vitest';

import {
  alignToRepeat,
  countOnce,
  formatRepeat,
  nextTask,
  nextRepeatDay,
  parseRepeat,
  repeatSchema,
  seriesIds,
  type Task,
  upcomingDays,
} from './index';

const FRIDAY = '2026-12-25';
const ID = '0b0e7c1e-58a4-4c56-9d1f-00000000ffff';
const NOW = '2026-12-25T10:00:00.000Z';
const task = (values: Partial<Task> = {}): Task => ({
  id: ID,
  projectId: null,
  title: 'Report',
  description: '',
  status: 'todo',
  priority: 'medium',
  income: 0,
  scheduledOn: FRIDAY,
  scheduledTime: null,
  durationMinutes: null,
  dueOn: null,
  repeat: 'FREQ=DAILY',
  timesPerDay: 1,
  timesDone: 0,
  urgent: null,
  important: null,
  origin: 'user',
  agentName: null,
  externalKey: 'report',
  completedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  deletedAt: null,
  ...values,
});
/** The first days of a series that starts on `start`. */
const series = (rule: string, start: string, count = 4) => {
  const days = [start];
  while (days.length < count) days.push(nextRepeatDay(parseRepeat(rule)!, start, days.at(-1)!));
  return days.map((day) => day.slice(5));
};

describe('rules', () => {
  it('reads what agents write and always formats it the same way', () => {
    const format = (rule: string, start?: string) => formatRepeat(parseRepeat(rule, start)!);
    expect(format('RRULE:freq=weekly;byday=FR,MO;interval=2')).toBe(
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR',
    );
    expect(format('FREQ=DAILY;INTERVAL=1')).toBe('FREQ=DAILY');
    expect(format('FREQ=WEEKLY', FRIDAY)).toBe('FREQ=WEEKLY;BYDAY=FR');
    expect(format('FREQ=MONTHLY', FRIDAY)).toBe('FREQ=MONTHLY;BYMONTHDAY=25');
  });

  it('refuses what it cannot do instead of ignoring a part of it', () => {
    for (const rule of [
      '',
      'daily',
      'FREQ=YEARLY',
      'FREQ=DAILY;COUNT=3',
      'FREQ=DAILY;INTERVAL=0',
      'FREQ=WEEKLY',
      'FREQ=WEEKLY;BYDAY=1FR',
      'FREQ=MONTHLY;BYMONTHDAY=-1',
      'FREQ=DAILY;FREQ=WEEKLY',
    ]) {
      expect(parseRepeat(rule), rule).toBeNull();
    }
    expect(repeatSchema.safeParse('freq=daily').success).toBe(false);
  });
});

describe('days of a series', () => {
  it('counts days, weeks and months', () => {
    expect(series('FREQ=DAILY;INTERVAL=3', FRIDAY)).toEqual(['12-25', '12-28', '12-31', '01-03']);
    expect(series('FREQ=WEEKLY;BYDAY=FR', FRIDAY)).toEqual(['12-25', '01-01', '01-08', '01-15']);
    expect(series('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', FRIDAY, 3)).toEqual(['12-25', '01-08', '01-22']);
    expect(series('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR', FRIDAY)).toEqual([
      '12-25',
      '01-04',
      '01-08',
      '01-18',
    ]);
    expect(series('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', FRIDAY, 3)).toEqual(['12-25', '12-28', '12-29']);
  });

  it('uses the last day of a short month and then returns to the chosen day', () => {
    expect(series('FREQ=MONTHLY;BYMONTHDAY=31', '2027-01-31')).toEqual([
      '01-31',
      '02-28',
      '03-31',
      '04-30',
    ]);
    expect(series('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=5', '2026-12-05', 3)).toEqual([
      '12-05',
      '02-05',
      '04-05',
    ]);
  });
});

describe('setting a rule', () => {
  it('moves the task to the first day that fits', () => {
    const align = (values: Partial<Task>, today = '2026-12-23') => alignToRepeat(task(values), today);
    const fridays = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR';
    expect(align({ repeat: fridays, scheduledOn: null }).scheduledOn).toBe(FRIDAY);
    expect(align({ repeat: fridays, scheduledOn: '2026-12-26' }).scheduledOn).toBe('2027-01-01');
    expect(align({ repeat: fridays, scheduledOn: FRIDAY }).scheduledOn).toBe(FRIDAY);
    expect(align({ repeat: null, scheduledOn: null }).scheduledOn).toBeNull();
    expect(align({ repeat: fridays, scheduledOn: '2026-12-23', dueOn: '2026-12-24' })).toEqual({
      scheduledOn: FRIDAY,
      dueOn: '2026-12-26',
    });
  });
});

describe('completing', () => {
  it('adds one next task, after today, however many days were missed', () => {
    expect(nextTask(task(), FRIDAY, NOW)?.scheduledOn).toBe('2026-12-26');
    expect(nextTask(task(), '2026-12-30', NOW)?.scheduledOn).toBe('2026-12-31');
    // Done ahead of time: that day must not come again.
    expect(nextTask(task(), '2026-12-20', NOW)?.scheduledOn).toBe('2026-12-26');
    // Every second Friday stays on the same Fridays.
    const second = task({ repeat: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR' });
    expect(nextTask(second, '2027-01-01', NOW)?.scheduledOn).toBe('2027-01-08');
    expect(nextTask(task({ repeat: null }), FRIDAY, NOW)).toBeNull();
  });

  it('starts the next task afresh', () => {
    const done = task({ status: 'done', timesPerDay: 3, timesDone: 3, completedAt: NOW });
    expect(nextTask(done, FRIDAY, NOW)).toMatchObject({
      title: 'Report',
      status: 'todo',
      timesPerDay: 3,
      timesDone: 0,
      externalKey: null,
      completedAt: null,
      createdAt: NOW,
    });
  });

  it('keeps the distance to the deadline', () => {
    const next = nextTask(task({ dueOn: '2026-12-27' }), FRIDAY, NOW);
    expect(next).toMatchObject({ scheduledOn: '2026-12-26', dueOn: '2026-12-28' });
    expect(nextTask(task({ scheduledOn: null, dueOn: FRIDAY }), FRIDAY, NOW)).toMatchObject({
      scheduledOn: null,
      dueOn: '2026-12-26',
    });
  });

  it('gives the next task the same ID everywhere', () => {
    expect(nextTask(task(), FRIDAY, NOW)?.id).toBe('0b0e7c1e-58a4-4c56-9d1f-000000010000');
    const last = task({ id: '0b0e7c1e-58a4-4c56-9d1f-ffffffffffff' });
    expect(nextTask(last, FRIDAY, NOW)?.id).toBe('0b0e7c1e-58a4-4c56-9d1f-000000000000');
    expect(seriesIds(ID)[1]).toBe(last.id);
  });

  it('counts several times a day', () => {
    const water = task({ timesPerDay: 3 });
    expect(countOnce(task(), FRIDAY)).toEqual({ status: 'done' });
    expect(countOnce(water, FRIDAY)).toEqual({ timesDone: 1 });
    expect(countOnce({ ...water, timesDone: 2 }, FRIDAY)).toEqual({ timesDone: 3, status: 'done' });
    // Yesterday was not finished: today starts from one.
    expect(countOnce({ ...water, timesDone: 2 }, '2026-12-26')).toEqual({
      scheduledOn: '2026-12-26',
      dueOn: null,
      timesDone: 1,
    });
    // Nothing is planned for today, so the missed day is still being finished.
    const weekly = { ...water, repeat: 'FREQ=WEEKLY;BYDAY=FR', timesDone: 1 };
    expect(countOnce(weekly, '2026-12-26')).toEqual({ timesDone: 2 });
  });
});

it('shows the days to come, without the open task itself and the past', () => {
  const show = (today: string, values: Partial<Task> = {}) =>
    upcomingDays(task(values), today, '2026-12-21', '2026-12-28').map((day) => day.slice(8));
  expect(show('2026-12-23')).toEqual(['26', '27', '28']);
  expect(show('2026-12-27')).toEqual(['28']);
  expect(show('2026-12-23', { repeat: null })).toEqual([]);
});
