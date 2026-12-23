import type { UsageReport, UsageRow } from '@planner/shared';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AGENT, APP, call, clear, migrate } from './setup';

const row = (values: Partial<UsageRow> = {}): UsageRow => ({
  project: 'shop',
  model: 'model-a',
  agent: '',
  skill: '',
  responses: 1,
  input: 10,
  cacheWrite: 20,
  cacheRead: 70,
  output: 5,
  cost: 1,
  ...values,
});
const session = (id: string, hour: string, rows: UsageRow[], source = 'claude-code') => ({
  source,
  sessionId: id,
  title: `Session ${id}`,
  hours: [{ hour, rows }],
});
const upload = (...sessions: ReturnType<typeof session>[]) =>
  call('/v1/usage', AGENT, { body: { sessions } });
const report = async (query: string) =>
  (await (await call(`/v1/usage?${query}`, APP)).json()) as UsageReport;

beforeAll(migrate);
beforeEach(() => clear('usage', 'usage_sessions', 'usage_marks'));

describe('access', () => {
  it('leaves only the health check open', async () => {
    expect((await call('/health')).status).toBe(200);
    expect((await call('/v1/usage?from=2026-03-01&to=2026-03-01')).status).toBe(401);
    expect((await call('/v1/usage?from=2026-03-01&to=2026-03-01', 'wrong')).status).toBe(401);
  });

  it('lets agents write usage but not read it, and the app the other way round', async () => {
    expect((await call('/v1/usage?from=2026-03-01&to=2026-03-01', AGENT)).status).toBe(403);
    expect((await call('/v1/usage', APP, { body: { sessions: [] } })).status).toBe(403);
  });

  it('explains what is wrong with a request', async () => {
    const response = await call('/v1/usage', AGENT, { body: { sessions: [{ source: 'x' }] } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('sessionId') });
    expect((await call('/v1/usage?from=2026-03-02&to=2026-03-01', APP)).status).toBe(400);
  });
});

describe('usage', () => {
  it('counts a repeated upload once and replaces an hour that has grown', async () => {
    const first = session('a', '2026-03-10T10:00', [row()]);
    expect((await upload(first)).status).toBe(204);
    await upload(first);
    await upload(session('a', '2026-03-10T10:00', [row({ responses: 3, cost: 2 })]));
    await upload(session('a', '2026-03-10T11:00', [row()]));

    const { days } = await report('from=2026-03-10&to=2026-03-10');
    expect(days).toEqual([
      { day: '2026-03-10', cost: 3, responses: 4, context: 200, output: 10, unpriced: 0 },
    ]);
  });

  it("puts an hour on the owner's day and returns the previous period for comparison", async () => {
    await upload(
      session('late', '2026-03-10T22:00', [row()]),
      session('before', '2026-03-10T12:00', [row({ cost: 5 })]),
      session('old', '2026-03-09T12:00', [row({ cost: 9 })]),
    );
    const { days, groups } = await report('from=2026-03-11&to=2026-03-11&offset=180');
    expect(days.map(({ day, cost }) => [day, cost])).toEqual([
      ['2026-03-10', 5],
      ['2026-03-11', 1],
    ]);
    expect(groups.session.map(({ key }) => key)).toEqual(['claude-code:late']);
  });

  it('breaks usage down, keeps every project in the list and reports models without a price', async () => {
    await upload(
      session('a', '2026-03-10T10:00', [row(), row({ agent: 'reviewer', skill: 'review', cost: 4 })]),
      session('b', '2026-03-10T10:00', [row({ project: 'blog', model: 'new', cost: null })], 'codex'),
    );
    const all = await report('from=2026-03-10&to=2026-03-10');
    expect(all.groups.agent.map(({ key, cost }) => [key, cost])).toEqual([
      ['reviewer', 4],
      ['', 1],
    ]);
    expect(all.groups.source.map(({ key, unpriced }) => [key, unpriced])).toEqual([
      ['claude-code', 0],
      ['codex', 1],
    ]);
    expect(all.groups.session[0]).toMatchObject({ title: 'Session a', project: 'shop', cost: 5 });

    const blog = await report('from=2026-03-10&to=2026-03-10&project=blog');
    expect(blog.days[0]).toMatchObject({ cost: 0, unpriced: 1 });
    expect(blog.groups.project.map(({ key }) => key)).toEqual(['shop', 'blog']);
    expect(blog.groups.model.map(({ key }) => key)).toEqual(['new']);
  });

  it('stores and removes marks', async () => {
    const mark = { id: crypto.randomUUID(), day: '2026-03-10', label: 'Shorter prompt' };
    await call('/v1/usage/marks', APP, { body: mark });
    expect((await report('from=2026-03-10&to=2026-03-10')).marks).toEqual([mark]);
    await call(`/v1/usage/marks/${mark.id}`, APP, { method: 'DELETE' });
    expect((await report('from=2026-03-10&to=2026-03-10')).marks).toEqual([]);
  });
});
