import { describe, expect, it } from 'vitest';

import { PRIORITIES, type Priority, type Status } from './domain';
import { deviceSchema, notificationReason, type TaskChange } from './notifications';

const reason = (status: Status, priority: Priority, change: Partial<TaskChange>) =>
  notificationReason({
    task: { status, priority },
    by: 'agent',
    created: false,
    statusChanged: false,
    noted: false,
    rescheduled: false,
    ...change,
  });

describe('notificationReason', () => {
  it('always tells about a task that waits for the owner', () => {
    for (const priority of PRIORITIES) {
      expect(reason('needs_input', priority, { statusChanged: true })).toBe('decision');
      expect(reason('needs_input', priority, { noted: true })).toBe('decision');
      expect(reason('in_review', priority, { created: true })).toBe('review');
    }
  });

  it('tells about new tasks and messages from medium priority up', () => {
    const notified = (change: Partial<TaskChange>) =>
      PRIORITIES.filter((priority) => reason('in_progress', priority, change) !== null);
    expect(notified({ created: true })).toEqual(['highest', 'high', 'medium']);
    expect(notified({ noted: true })).toEqual(['highest', 'high', 'medium']);
    expect(reason('todo', 'high', { created: true, noted: true })).toBe('new_task');
  });

  it('stays silent when a task is moved, unless it starts to wait for the owner', () => {
    const moved = { noted: true, rescheduled: true };
    expect(reason('todo', 'highest', moved)).toBeNull();
    expect(reason('in_progress', 'highest', { ...moved, statusChanged: true })).toBeNull();
    expect(reason('needs_input', 'highest', moved)).toBeNull();
    expect(reason('needs_input', 'low', { ...moved, statusChanged: true })).toBe('decision');
  });

  it("stays silent about edits without news and about the owner's own changes", () => {
    expect(reason('needs_input', 'highest', {})).toBeNull();
    expect(reason('in_progress', 'highest', { statusChanged: true })).toBeNull();
    expect(reason('needs_input', 'highest', { statusChanged: true, by: 'user' })).toBeNull();
  });
});

it('accepts only tokens that are safe in a URL and real time zones', () => {
  const device = {
    token: 'ab'.repeat(32),
    environment: 'sandbox',
    bundleId: 'com.example.planner',
    locale: 'ru',
    timeZone: 'Europe/Athens',
  };
  expect(deviceSchema.safeParse(device).success).toBe(true);
  expect(deviceSchema.safeParse({ ...device, token: `${'a'.repeat(64)}/../x` }).success).toBe(false);
  expect(deviceSchema.safeParse({ ...device, timeZone: 'Mars/Base' }).success).toBe(false);
});
