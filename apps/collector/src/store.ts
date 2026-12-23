import type { UsageRow, UsageUpload } from '@planner/shared';
import { DatabaseSync } from 'node:sqlite';

import type { SessionTitle } from './sources/source.ts';

export interface StoredResponse extends Omit<UsageRow, 'responses'> {
  id: string;
  source: string;
  sessionId: string;
  hour: string;
}

type Session = UsageUpload['sessions'][number];

/**
 * What the collector has already read. Every answer is kept under its ID, so
 * repeats are counted once and the total survives the clean-up of old logs.
 */
export class Store {
  readonly #db: DatabaseSync;

  constructor(file: string) {
    this.#db = new DatabaseSync(file);
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS files (
        path TEXT PRIMARY KEY, offset INTEGER NOT NULL, context TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS responses (
        id TEXT PRIMARY KEY, source TEXT NOT NULL, session_id TEXT NOT NULL, hour TEXT NOT NULL,
        project TEXT NOT NULL, model TEXT NOT NULL, agent TEXT NOT NULL, skill TEXT NOT NULL,
        input INTEGER NOT NULL, cache_write INTEGER NOT NULL, cache_read INTEGER NOT NULL,
        output INTEGER NOT NULL, cost REAL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS responses_hour ON responses (source, session_id, hour);
      CREATE TABLE IF NOT EXISTS titles (
        source TEXT, session_id TEXT, title TEXT NOT NULL, rank INTEGER NOT NULL,
        PRIMARY KEY (source, session_id)
      ) WITHOUT ROWID;
      -- Hours the server has not seen yet; an empty hour means that only the title changed.
      CREATE TABLE IF NOT EXISTS pending (
        source TEXT, session_id TEXT, hour TEXT, PRIMARY KEY (source, session_id, hour)
      ) WITHOUT ROWID;
    `);
  }

  close() {
    this.#db.close();
  }

  transaction(work: () => void) {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      work();
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  position(file: string): { offset: number; context: Record<string, string> } {
    const row = this.#db.prepare('SELECT offset, context FROM files WHERE path = ?').get(file);
    return row
      ? { offset: Number(row.offset), context: JSON.parse(String(row.context)) }
      : { offset: 0, context: {} };
  }

  savePosition(file: string, offset: number, context: Record<string, string>) {
    this.#db
      .prepare('INSERT OR REPLACE INTO files (path, offset, context) VALUES (?, ?, ?)')
      .run(file, offset, JSON.stringify(context));
  }

  addResponse(response: StoredResponse) {
    const { id, source, sessionId, hour, project, model, agent, skill } = response;
    // A later copy of the same answer wins only when it counted more tokens.
    const changed = this.#db
      .prepare(
        `INSERT INTO responses VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET input = excluded.input, cache_write = excluded.cache_write,
           cache_read = excluded.cache_read, output = excluded.output, cost = excluded.cost
         WHERE excluded.input + excluded.cache_write + excluded.cache_read + excluded.output
           > input + cache_write + cache_read + output
         RETURNING source, session_id, hour`,
      )
      .get(
        `${source}:${id}`,
        source,
        sessionId,
        hour,
        project,
        model,
        agent,
        skill,
        response.input,
        response.cacheWrite,
        response.cacheRead,
        response.output,
        response.cost,
      );
    if (changed) this.#markPending(source, String(changed.session_id), String(changed.hour));
  }

  addTitle(source: string, { sessionId, title, rank }: SessionTitle) {
    const { changes } = this.#db
      .prepare(
        `INSERT INTO titles VALUES (?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET title = excluded.title, rank = excluded.rank
         WHERE excluded.rank >= rank AND excluded.title <> title`,
      )
      .run(source, sessionId, title.slice(0, 200), rank);
    if (changes) this.#markPending(source, sessionId, '');
  }

  #markPending(source: string, sessionId: string, hour: string) {
    this.#db.prepare('INSERT OR IGNORE INTO pending VALUES (?, ?, ?)').run(source, sessionId, hour);
  }

  /** Up to `limit` hours to upload, grouped by session. */
  pending(limit: number): Session[] {
    const hours = this.#db
      .prepare(
        // A title on its own is worth sending only for a session that used tokens.
        `SELECT source, session_id, hour FROM pending
         WHERE hour <> '' OR EXISTS (SELECT 1 FROM responses
           WHERE source = pending.source AND session_id = pending.session_id)
         ORDER BY source, session_id, hour LIMIT ?`,
      )
      .all(limit);
    const title = this.#db.prepare('SELECT title FROM titles WHERE source = ? AND session_id = ?');
    const rows = this.#db.prepare(
      `SELECT project, model, agent, skill, COUNT(*) AS responses, SUM(input) AS input,
         SUM(cache_write) AS cacheWrite, SUM(cache_read) AS cacheRead, SUM(output) AS output,
         SUM(cost) AS cost
       FROM responses WHERE source = ? AND session_id = ? AND hour = ?
       GROUP BY project, model, agent, skill`,
    );
    const sessions: Session[] = [];
    for (const entry of hours) {
      const [source, sessionId, hour] = [entry.source, entry.session_id, entry.hour].map(String);
      let session = sessions.at(-1);
      if (session?.source !== source || session.sessionId !== sessionId) {
        const name = String(title.get(source, sessionId)?.title ?? '');
        sessions.push((session = { source, sessionId, title: name, hours: [] }));
      }
      if (hour) {
        session.hours.push({
          hour,
          rows: rows.all(source, sessionId, hour).map((row) => ({ ...row }) as unknown as UsageRow),
        });
      }
    }
    return sessions;
  }

  confirm(sessions: Session[]) {
    const remove = this.#db.prepare(
      'DELETE FROM pending WHERE source = ? AND session_id = ? AND hour = ?',
    );
    this.transaction(() => {
      for (const { source, sessionId, hours } of sessions) {
        for (const hour of ['', ...hours.map((entry) => entry.hour)]) {
          remove.run(source, sessionId, hour);
        }
      }
    });
  }

  /** Forgets what was sent, e.g. after moving to a new server. */
  resend() {
    this.#db.exec(
      'INSERT OR IGNORE INTO pending SELECT DISTINCT source, session_id, hour FROM responses',
    );
  }

  summary(since: string): { source: string; project: string; cost: number; responses: number }[] {
    return this.#db
      .prepare(
        `SELECT source, project, COALESCE(SUM(cost), 0) AS cost, COUNT(*) AS responses
         FROM responses WHERE hour >= ? GROUP BY source, project ORDER BY cost DESC`,
      )
      .all(since) as never;
  }
}
