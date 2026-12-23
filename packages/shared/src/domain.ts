import { z } from 'zod';

import { formatRepeat, MAX_TIMES_PER_DAY, parseRepeat } from './repeat';

/**
 * The domain model shared by the app, the REST API and the MCP server.
 * Rows look the same in SQLite on the phone and in D1 on Cloudflare.
 */

export const PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest'] as const;
/**
 * `needs_input`: work has stopped until the owner decides or answers something.
 * `in_review`: the result is ready and needs the owner's approval.
 */
export const STATUSES = [
  'todo',
  'in_progress',
  'needs_input',
  'in_review',
  'done',
  'cancelled',
] as const;
export const MAX_DAY_MINUTES = 24 * 60;
/** How close a task brings the owner to income, shown as that many `$`. 0 means it does not. */
export const INCOME_LEVELS = [0, 1, 2, 3, 4] as const;
export const ORIGINS = ['user', 'agent'] as const;
export const PROJECT_COLORS = [
  'indigo',
  'teal',
  'orange',
  'pink',
  'green',
  'purple',
  'brown',
  'gray',
] as const;

export const prioritySchema = z.enum(PRIORITIES);
export const statusSchema = z.enum(STATUSES);
export const incomeSchema = z.literal(INCOME_LEVELS);
export const originSchema = z.enum(ORIGINS);
export const projectColorSchema = z.enum(PROJECT_COLORS);

/** A calendar day in the owner's time zone, `YYYY-MM-DD`. Never a timestamp. */
export const isoDateSchema = z.iso.date();
/** A time of day in the owner's time zone, `HH:MM`. */
export const isoTimeSchema = z.iso.time({ precision: -1 });
/** A moment in UTC, `YYYY-MM-DDTHH:mm:ss.sssZ`. */
export const isoDateTimeSchema = z.iso.datetime();

const syncFields = {
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  /** Deletions are soft so that they can reach every device. */
  deletedAt: isoDateTimeSchema.nullable(),
};

export const projectSchema = z.object({
  id: z.uuid(),
  /** Stable identifier agents use to find the project, e.g. `personal-planner`. */
  key: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(4000),
  color: projectColorSchema,
  ...syncFields,
});

/** A rule in exactly the form `formatRepeat` gives, so that equal rules are equal strings. */
export const repeatSchema = z.string().refine((rule) => {
  const repeat = parseRepeat(rule);
  return repeat !== null && formatRepeat(repeat) === rule;
});
const timesSchema = z.number().int().min(0).max(MAX_TIMES_PER_DAY);

export const taskSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid().nullable(),
  title: z.string().trim().min(1).max(200),
  /** Short context: why the task exists and what done looks like. */
  description: z.string().max(8000),
  status: statusSchema,
  priority: prioritySchema,
  income: incomeSchema,
  /** The day the owner plans to work on it. */
  scheduledOn: isoDateSchema.nullable(),
  /** When on that day; means nothing without it. An app from before times does not send it. */
  scheduledTime: isoTimeSchema.nullable().default(null),
  /**
   * How much of the owner's own time it takes, all times of a day together. Work of an agent does
   * not count, but reading, approving and switching to it do. `null`: not estimated.
   */
  durationMinutes: z.number().int().min(1).max(MAX_DAY_MINUTES).nullable().default(null),
  /** The deadline. */
  dueOn: isoDateSchema.nullable(),
  /** How the task repeats, see `repeat.ts`. An app from before repeating tasks sends none of the three. */
  repeat: repeatSchema.nullable().default(null),
  timesPerDay: timesSchema.min(1).default(1),
  /** How many of them are done; all of them once the task is. */
  timesDone: timesSchema.default(0),
  /** Manual Eisenhower override; `null` derives the value (see `planning.ts`). */
  urgent: z.boolean().nullable(),
  important: z.boolean().nullable(),
  origin: originSchema,
  /** Which agent created the task, e.g. `codex` or `claude-code`. */
  agentName: z.string().max(80).nullable(),
  /** Idempotency key: the same agent key in a project always means the same task. */
  externalKey: z.string().max(200).nullable(),
  completedAt: isoDateTimeSchema.nullable(),
  ...syncFields,
});

/** An append-only log entry on a task: progress, a decision, a link. */
export const taskNoteSchema = z.object({
  id: z.uuid(),
  taskId: z.uuid(),
  body: z.string().trim().min(1).max(8000),
  origin: originSchema,
  agentName: z.string().max(80).nullable(),
  createdAt: isoDateTimeSchema,
});

export type Priority = z.infer<typeof prioritySchema>;
export type Income = z.infer<typeof incomeSchema>;
export type Status = z.infer<typeof statusSchema>;
export type Origin = z.infer<typeof originSchema>;
export type ProjectColor = z.infer<typeof projectColorSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Task = z.infer<typeof taskSchema>;
export type TaskNote = z.infer<typeof taskNoteSchema>;

/** The fields a person edits in the task form. */
export type TaskDraft = Pick<
  Task,
  | 'projectId'
  | 'title'
  | 'description'
  | 'status'
  | 'priority'
  | 'income'
  | 'scheduledOn'
  | 'scheduledTime'
  | 'durationMinutes'
  | 'dueOn'
  | 'repeat'
  | 'timesPerDay'
  | 'timesDone'
  | 'urgent'
  | 'important'
>;
