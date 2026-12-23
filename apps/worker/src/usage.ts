import {
  addDays,
  daysBetween,
  type UsageDimension,
  type UsageGroup,
  type UsageMark,
  type UsageReport,
  type UsageTotals,
  type UsageUpload,
} from '@planner/shared';

const TOTALS = `
  COALESCE(SUM(cost), 0) AS cost, SUM(responses) AS responses,
  SUM(input + cache_write + cache_read) AS context, SUM(output) AS output,
  SUM(CASE WHEN cost IS NULL THEN responses ELSE 0 END) AS unpriced`;

/** The whole upload travels as one JSON parameter, so its size does not change the number of queries. */
export async function saveUsage(db: D1Database, upload: UsageUpload): Promise<void> {
  const json = JSON.stringify(upload.sessions);
  await db.batch([
    db
      .prepare(
        `DELETE FROM usage WHERE (source, session_id, hour) IN (
           SELECT s.value ->> 'source', s.value ->> 'sessionId', h.value ->> 'hour'
           FROM json_each(?) AS s, json_each(s.value, '$.hours') AS h)`,
      )
      .bind(json),
    db
      .prepare(
        `INSERT INTO usage (source, session_id, hour, project, model, agent, skill,
           responses, input, cache_write, cache_read, output, cost)
         SELECT s.value ->> 'source', s.value ->> 'sessionId', h.value ->> 'hour',
           r.value ->> 'project', r.value ->> 'model', r.value ->> 'agent', r.value ->> 'skill',
           r.value ->> 'responses', r.value ->> 'input', r.value ->> 'cacheWrite',
           r.value ->> 'cacheRead', r.value ->> 'output', r.value ->> 'cost'
         FROM json_each(?) AS s, json_each(s.value, '$.hours') AS h, json_each(h.value, '$.rows') AS r`,
      )
      .bind(json),
    db
      .prepare(
        `INSERT INTO usage_sessions (source, session_id, title)
         SELECT value ->> 'source', value ->> 'sessionId', value ->> 'title' FROM json_each(?) WHERE true
         ON CONFLICT DO UPDATE SET title = excluded.title WHERE title <> excluded.title`,
      )
      .bind(json),
  ]);
}

export interface ReportQuery {
  /** First and last day of the period in the owner's time zone. */
  from: string;
  to: string;
  /** Minutes east of UTC. */
  offset: number;
  project: string | null;
}

const GROUP_LIMIT = 30;

export async function usageReport(db: D1Database, query: ReportQuery): Promise<UsageReport> {
  const { from, to, offset, project } = query;
  const hourAt = (day: string) =>
    new Date(Date.parse(`${day}T00:00:00Z`) - offset * 60_000).toISOString().slice(0, 16);
  const end = hourAt(addDays(to, 1));
  const start = hourAt(from);
  const previousStart = hourAt(addDays(from, -(daysBetween(from, to) + 1)));

  const byProject = project === null ? '' : 'AND project = ?3';
  const bind = (sql: string, since: string) => {
    const statement = db.prepare(sql);
    return project !== null && sql.includes('?3')
      ? statement.bind(since, end, project)
      : statement.bind(since, end);
  };
  const group = (column: string, filter: string) =>
    bind(
      `SELECT ${column} AS key, ${TOTALS} FROM usage WHERE hour >= ?1 AND hour < ?2 ${filter}
       GROUP BY ${column} ORDER BY cost DESC, context DESC LIMIT ${GROUP_LIMIT}`,
      start,
    );

  const results = await db.batch([
    bind(
      `SELECT date(hour, '${offset} minutes') AS day, ${TOTALS} FROM usage
       WHERE hour >= ?1 AND hour < ?2 ${byProject} GROUP BY day ORDER BY day`,
      previousStart,
    ),
    // Not filtered by project: this is the list the owner picks a project from.
    group('project', ''),
    bind(
      `SELECT source || ':' || session_id AS key, MAX(title) AS title, MAX(project) AS project, ${TOTALS}
       FROM usage LEFT JOIN usage_sessions USING (source, session_id)
       WHERE hour >= ?1 AND hour < ?2 ${byProject}
       GROUP BY source, session_id ORDER BY cost DESC, context DESC LIMIT ${GROUP_LIMIT}`,
      start,
    ),
    group('source', byProject),
    group('model', byProject),
    group('agent', byProject),
    group('skill', byProject),
    db.prepare('SELECT id, day, label FROM usage_marks ORDER BY day DESC LIMIT 100'),
  ]);
  const rows = <Row>(index: number) => results[index].results as Row[];
  const groups = (index: number) => rows<UsageGroup>(index);
  return {
    days: rows<UsageTotals & { day: string }>(0),
    groups: {
      project: groups(1),
      session: groups(2),
      source: groups(3),
      model: groups(4),
      agent: groups(5),
      skill: groups(6),
    } satisfies Record<UsageDimension, UsageGroup[]>,
    marks: rows<UsageMark>(7),
  };
}

export async function saveMark(db: D1Database, mark: UsageMark): Promise<void> {
  await db
    .prepare(
      `INSERT INTO usage_marks (id, day, label) VALUES (?, ?, ?)
       ON CONFLICT DO UPDATE SET day = excluded.day, label = excluded.label`,
    )
    .bind(mark.id, mark.day, mark.label)
    .run();
}

export async function deleteMark(db: D1Database, id: string): Promise<void> {
  await db.prepare('DELETE FROM usage_marks WHERE id = ?').bind(id).run();
}
