import { z } from 'zod';

import {
  projectSchema,
  taskNoteSchema,
  taskSchema,
  type Project,
  type Task,
  type TaskNote,
} from './domain';
import { holidayYearSchema, type HolidayYear } from './holidays';
import { workHoursSchema, type WorkHours } from './workload';

/** Column of every field, the same in SQLite on the phone and in D1. */
export const PROJECT_COLUMNS = {
  id: 'id',
  key: 'key',
  name: 'name',
  description: 'description',
  color: 'color',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  deletedAt: 'deleted_at',
} as const satisfies Record<keyof Project, string>;

export const TASK_COLUMNS = {
  id: 'id',
  projectId: 'project_id',
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  income: 'income',
  scheduledOn: 'scheduled_on',
  scheduledTime: 'scheduled_time',
  durationMinutes: 'duration_minutes',
  dueOn: 'due_on',
  repeat: 'repeat',
  timesPerDay: 'times_per_day',
  timesDone: 'times_done',
  urgent: 'urgent',
  important: 'important',
  origin: 'origin',
  agentName: 'agent_name',
  externalKey: 'external_key',
  completedAt: 'completed_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  deletedAt: 'deleted_at',
} as const satisfies Record<keyof Task, string>;

export const NOTE_COLUMNS = {
  id: 'id',
  taskId: 'task_id',
  body: 'body',
  origin: 'origin',
  agentName: 'agent_name',
  createdAt: 'created_at',
} as const satisfies Record<keyof TaskNote, string>;

export const WORK_HOURS_COLUMNS = {
  id: 'id',
  minutes: 'minutes',
  updatedAt: 'updated_at',
} as const satisfies Record<keyof WorkHours, string>;

export const HOLIDAY_COLUMNS = {
  id: 'id',
  country: 'country',
  days: 'days',
  updatedAt: 'updated_at',
} as const satisfies Record<keyof HolidayYear, string>;

/** What the owner can change after creation. `updatedAt` travels with every change. */
export const PROJECT_FIELDS = ['name', 'description', 'color', 'deletedAt'] as const;
export const TASK_FIELDS = [
  'projectId',
  'title',
  'description',
  'status',
  'priority',
  'income',
  'scheduledOn',
  'scheduledTime',
  'durationMinutes',
  'dueOn',
  'repeat',
  'timesPerDay',
  'timesDone',
  'urgent',
  'important',
  'completedAt',
  'deletedAt',
] as const;
export type ProjectField = (typeof PROJECT_FIELDS)[number];
export type TaskField = (typeof TASK_FIELDS)[number];

/** Most changes in one request, and rows after which an answer is split. */
export const SYNC_PUSH_LIMIT = 100;
export const SYNC_PULL_LIMIT = 200;

/**
 * One exchange: the phone sends its changes and gets everything newer than `since`.
 *
 * A change carries the whole row, so that a server that does not have it can add
 * it, and the names of the changed fields, so that nothing else is overwritten.
 * `fields: null` stands for a row that the server may not have yet; if it does,
 * the newer version wins.
 */
export const syncRequestSchema = z
  .object({
    /** The database that `since` belongs to, or `null` on the first exchange. */
    databaseId: z.string().max(64).nullable(),
    since: z.number().int().min(0),
    projects: z.array(
      z.object({ row: projectSchema, fields: z.array(z.enum(PROJECT_FIELDS)).nullable() }),
    ),
    tasks: z.array(z.object({ row: taskSchema, fields: z.array(z.enum(TASK_FIELDS)).nullable() })),
    /** Notes are only ever added. */
    notes: z.array(taskNoteSchema),
    /** The newest one wins. An app from before the work window does not send any. */
    workHours: z.array(workHoursSchema).default([]),
    /** The same goes for holidays. */
    holidays: z.array(holidayYearSchema).default([]),
  })
  .refine(
    ({ projects, tasks, notes, workHours, holidays }) =>
      projects.length + tasks.length + notes.length + workHours.length + holidays.length <=
      SYNC_PUSH_LIMIT,
    { message: `At most ${SYNC_PUSH_LIMIT} changes per request` },
  );
export type SyncRequest = z.infer<typeof syncRequestSchema>;

export interface SyncResponse {
  /**
   * When it differs from the one in the request, the server has ignored the
   * request: the phone must start over with this database.
   */
  databaseId: string;
  /** Pass it as `since` next time. */
  rev: number;
  /** There is more to fetch right away. */
  more: boolean;
  projects: Project[];
  tasks: Task[];
  notes: TaskNote[];
  workHours: WorkHours[];
  holidays: HolidayYear[];
}
