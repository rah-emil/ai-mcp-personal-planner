import { z } from 'zod';
import { isoDateSchema } from './domain';

/**
 * Token usage of AI agents. Nothing here depends on a vendor: `source` names the
 * tool that wrote the log (`claude-code`, `codex`, …) and is free text, so a new
 * tool needs only a new reader in the collector.
 */

const count = z.number().int().nonnegative();
const name = z.string().max(200);

/** One UTC hour, `YYYY-MM-DDTHH:00`. */
export const usageHourSchema = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:00$/);

export const usageRowSchema = z.object({
  /** Repository name; empty for work outside a repository. */
  project: name,
  model: name.min(1),
  /** Subagent name; empty for the main agent. */
  agent: name,
  /** Skill or command the tokens were spent on; empty when there is none. */
  skill: name,
  responses: count,
  /** Input that was neither read from nor written to the prompt cache. */
  input: count,
  cacheWrite: count,
  cacheRead: count,
  output: count,
  /** What the tokens would cost at API list prices, USD; `null` for a model without a known price. */
  cost: z.number().nonnegative().nullable(),
});

export const usageUploadSchema = z.object({
  sessions: z
    .array(
      z.object({
        source: name.min(1),
        sessionId: name.min(1),
        title: name,
        /** Every hour listed here replaces what the server had for it, so a retry changes nothing. */
        hours: z.array(z.object({ hour: usageHourSchema, rows: z.array(usageRowSchema).max(500) })),
      }),
    )
    .max(500),
});

export const usageMarkSchema = z.object({
  id: z.uuid(),
  day: isoDateSchema,
  /** What changed that day, e.g. "shorter system prompt". */
  label: z.string().trim().min(1).max(120),
});

export type UsageRow = z.infer<typeof usageRowSchema>;
export type UsageUpload = z.infer<typeof usageUploadSchema>;
export type UsageMark = z.infer<typeof usageMarkSchema>;

export interface UsageTotals {
  cost: number;
  responses: number;
  /** All tokens sent to the model: fresh input, cache writes and cache reads. */
  context: number;
  output: number;
  /** Responses of models without a known price: they are missing from `cost`. */
  unpriced: number;
}

export const USAGE_DIMENSIONS = ['project', 'session', 'source', 'model', 'agent', 'skill'] as const;
export type UsageDimension = (typeof USAGE_DIMENSIONS)[number];

export interface UsageGroup extends UsageTotals {
  key: string;
  /** Session title; other groups are named by their key. */
  title?: string;
  project?: string;
}

export interface UsageReport {
  /** Days with usage from the start of the previous period, oldest first. */
  days: (UsageTotals & { day: string })[];
  groups: Record<UsageDimension, UsageGroup[]>;
  marks: UsageMark[];
}

export function sumUsage(items: readonly UsageTotals[]): UsageTotals {
  const total: UsageTotals = { cost: 0, responses: 0, context: 0, output: 0, unpriced: 0 };
  for (const item of items) {
    total.cost += item.cost;
    total.responses += item.responses;
    total.context += item.context;
    total.output += item.output;
    total.unpriced += item.unpriced;
  }
  return total;
}
