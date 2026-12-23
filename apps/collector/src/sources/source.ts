export interface Tokens {
  /** Input outside the prompt cache. */
  input: number;
  cacheWrite: number;
  /** The part of `cacheWrite` stored for the longer, more expensive time. */
  cacheWriteLong: number;
  cacheRead: number;
  output: number;
}

/** One answer of a model, as found in a log. */
export interface ModelResponse {
  kind: 'response';
  /** Unique within the source: logs repeat an answer while it streams and when a session is resumed. */
  id: string;
  sessionId: string;
  /** ISO 8601, UTC. */
  at: string;
  cwd: string;
  model: string;
  agent: string;
  skill: string;
  tokens: Tokens;
  /** Multiplier for a faster, more expensive mode. */
  priceFactor: number;
}

export interface SessionTitle {
  kind: 'title';
  sessionId: string;
  title: string;
  /** A title with a higher rank wins, e.g. one typed by a person over a generated one. */
  rank: number;
}

/**
 * Reads the logs of one tool. Log formats are internal to each tool and change
 * without notice, so a reader skips what it does not recognise.
 */
export interface Source {
  name: string;
  /** Files or folders with JSON Lines logs. */
  paths(home: string): string[];
  /** Lines without any of these strings are skipped without parsing. */
  markers: string[];
  /** `context` belongs to one file and survives between runs. */
  read(record: any, context: Record<string, string>): ModelResponse | SessionTitle | null;
}

export const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;

export const text = (value: unknown): string => (typeof value === 'string' ? value : '');
