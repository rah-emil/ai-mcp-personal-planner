import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AGENTS, connect } from '../src/connect.ts';
import { costOf } from '../src/pricing.ts';
import { createProjectResolver } from '../src/project.ts';
import { scan } from '../src/scan.ts';
import { nodePath } from '../src/schedule.ts';
import { SOURCES } from '../src/sources/index.ts';
import { Store } from '../src/store.ts';
import { upload } from '../src/upload.ts';

let home: string;
let store: Store;

beforeEach(() => {
  vi.stubEnv('CLAUDE_CONFIG_DIR', undefined);
  vi.stubEnv('CODEX_HOME', undefined);
  home = mkdtempSync(path.join(tmpdir(), 'collector-'));
  store = new Store(path.join(home, 'state.db'));
});
afterEach(() => {
  store.close();
  rmSync(home, { recursive: true });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const write = (file: string, ...records: unknown[]) => {
  const target = path.join(home, file);
  mkdirSync(path.dirname(target), { recursive: true });
  appendFileSync(target, records.map((record) => `${JSON.stringify(record)}\n`).join(''));
  return target;
};
const claude = (id: string, output: number, extra: object = {}) => ({
  type: 'assistant',
  sessionId: 's1',
  requestId: `req-${id}`,
  timestamp: '2026-03-10T10:20:30.000Z',
  cwd: path.join(home, 'projects/shop/src'),
  message: {
    id,
    model: 'claude-opus-5-6',
    usage: {
      input_tokens: 10,
      cache_creation_input_tokens: 100,
      cache_creation: { ephemeral_1h_input_tokens: 40 },
      cache_read_input_tokens: 1000,
      output_tokens: output,
    },
  },
  ...extra,
});
const LOG = '.claude/projects/shop/s1.jsonl';

describe('Claude Code logs', () => {
  it('counts a streamed or copied answer once, with its final size', async () => {
    write(LOG, claude('a', 1), claude('a', 50), claude('b', 5));
    // Linux gives files made within a few milliseconds the same creation time.
    await sleep(50);
    write('.claude/projects/shop/resumed.jsonl', claude('a', 50, { sessionId: 's2' }));
    await scan(store, SOURCES, home);
    const rows = store.pending(100).flatMap(({ hours }) => hours.flatMap((hour) => hour.rows));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ responses: 2, input: 20, cacheWrite: 200, output: 55 });
  });

  it('reads only what was added and waits for a line that is still being written', async () => {
    const file = write(LOG, claude('a', 5));
    const next = JSON.stringify(claude('b', 7));
    appendFileSync(file, next.slice(0, 40));
    await scan(store, SOURCES, home);
    store.confirm(store.pending(100));
    await scan(store, SOURCES, home);
    expect(store.pending(100)).toEqual([]);

    appendFileSync(file, `${next.slice(40)}\n`);
    await scan(store, SOURCES, home);
    expect(store.pending(100)[0].hours[0].rows[0]).toMatchObject({ responses: 2, output: 12 });
  });

  it('separates subagents and skills, and prefers a title typed by a person', async () => {
    write(
      LOG,
      { type: 'custom-title', sessionId: 's1', customTitle: 'Checkout' },
      { type: 'ai-title', sessionId: 's1', aiTitle: 'Generated' },
      claude('a', 5),
      claude('b', 5, { isSidechain: true, attributionAgent: 'reviewer', attributionSkill: 'review' }),
      claude('c', 5, { message: { id: 'c', model: '<synthetic>', usage: {} } }),
    );
    await scan(store, SOURCES, home);
    const [session] = store.pending(100);
    expect(session.title).toBe('Checkout');
    expect(session.hours[0].rows.map(({ agent, skill }) => [agent, skill])).toEqual([
      ['', ''],
      ['reviewer', 'review'],
    ]);
  });
});

it('reads Codex logs, where the prompt size includes the cache', async () => {
  const timestamp = '2026-03-10T10:20:30.000Z';
  write(
    '.codex/sessions/2026/03/10/rollout.jsonl',
    { type: 'session_meta', timestamp, payload: { id: 'x1', cwd: home, source: 'exec' } },
    { type: 'turn_context', timestamp, payload: { cwd: home, model: 'gpt-6.2-sol' } },
    {
      type: 'token_usage_record',
      timestamp,
      payload: {
        response_id: 'r1',
        usage: { input_tokens: 1000, cached_input_tokens: 800, output_tokens: 20 },
      },
    },
  );
  write('.codex/session_index.jsonl', { id: 'x1', thread_name: 'Review' });
  await scan(store, SOURCES, home);
  expect(store.pending(100)).toMatchObject([
    {
      source: 'codex',
      sessionId: 'x1',
      title: 'Review',
      hours: [{ rows: [{ model: 'gpt-6.2-sol', input: 200, cacheRead: 800, output: 20 }] }],
    },
  ]);
});

describe('costOf', () => {
  const tokens = { input: 0, cacheWrite: 0, cacheWriteLong: 0, cacheRead: 0, output: 0 };
  const million = 1_000_000;

  it('prices every kind of token separately', () => {
    const all = { input: million, cacheWrite: 2 * million, cacheWriteLong: million, cacheRead: million, output: million };
    expect(costOf('claude-opus-5-6', all)).toBeCloseTo(4 + 5 + 8 + 0.2 + 20);
  });
  it('uses long-prompt prices above the threshold', () => {
    expect(costOf('claude-haiku-5-5', { ...tokens, input: 100_000 })).toBeCloseTo(0.01);
    expect(costOf('claude-haiku-5-5', { ...tokens, input: 200_000 })).toBeCloseTo(0.1);
  });
  it('knows dated versions but never guesses a price', () => {
    expect(costOf('claude-haiku-4-5-20251001', { ...tokens, output: million })).toBe(5);
    expect(costOf('claude-opus-5-9', tokens)).toBeNull();
  });
});

it('names the outermost repository, also for deleted folders and outside worktrees', () => {
  for (const folder of ['work/.git', 'work/shop/.git', 'work/shop/api/.git', 'trees/fix']) {
    mkdirSync(path.join(home, folder), { recursive: true });
  }
  // `work/.git` stays empty: that is not a repository.
  writeFileSync(path.join(home, 'work/shop/.git/HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(path.join(home, 'work/shop/api/.git/HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(path.join(home, 'trees/fix/.git'), `gitdir: ${home}/work/shop/.git/worktrees/fix\n`);
  const projectOf = createProjectResolver(home);
  expect(projectOf(path.join(home, 'work/shop/api/src'))).toBe('shop');
  expect(projectOf(path.join(home, 'work/shop/gone/forever'))).toBe('shop');
  expect(projectOf(path.join(home, 'trees/fix'))).toBe('shop');
  expect(projectOf(path.join(home, 'notes'))).toBe('');
  expect(projectOf('/tmp')).toBe('');
});

it('keeps unsent hours when the server fails and never sends message text', async () => {
  write(LOG, claude('a', 5, { message: { ...claude('a', 5).message, content: 'private words' } }));
  await scan(store, SOURCES, home);
  const server = { url: 'https://planner.test', token: 'secret' };

  vi.stubGlobal('fetch', async () => new Response('down', { status: 500 }));
  await expect(upload(store, server)).rejects.toThrow('500');

  const bodies: string[] = [];
  vi.stubGlobal('fetch', async (_url: URL, init: RequestInit) => {
    bodies.push(String(init.body));
    return new Response(null, { status: 204 });
  });
  expect(await upload(store, server)).toBe(1);
  expect(bodies.join()).not.toContain('private words');
  expect(await upload(store, server)).toBe(0);
});

it('schedules Node.js by the path that survives an update', () => {
  const versioned = path.join(realpathSync(home), 'node-1.2.3');
  writeFileSync(versioned, '');
  mkdirSync(path.join(home, 'bin'));
  symlinkSync(versioned, path.join(home, 'bin/node'));
  expect(nodePath(`/nowhere:${home}/bin`, versioned)).toBe(path.join(home, 'bin/node'));
  expect(nodePath('/nowhere', versioned)).toBe(versioned);
});

describe('connect', () => {
  const server = { url: 'https://planner.example.com', token: 'secret' };
  // Stands in for the real program and writes down how it was called.
  const program = (name: string) =>
    writeFileSync(path.join(home, name), `#!/bin/sh\necho "$@" >> "${home}/calls"\n`, { mode: 0o755 });

  beforeEach(() => vi.stubEnv('PATH', `${home}:/bin`));

  it('adds the planner to the installed agents and keeps their settings', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}'));
    program('claude');
    program('codex');
    vi.stubEnv('CODEX_HOME', home);
    const config = path.join(home, 'config.toml');
    writeFileSync(config, 'model = "x"');
    expect(await connect(server, home)).toEqual([
      'Claude Code: connected',
      'Codex: connected',
      'Gemini CLI: not installed',
    ]);
    expect(readFileSync(path.join(home, 'calls'), 'utf8')).toContain(
      'mcp add --transport http --scope user planner https://planner.example.com/mcp --header Authorization: Bearer secret',
    );
    expect(readFileSync(config, 'utf8')).toBe(
      'model = "x"\n\n[mcp_servers.planner]\nurl = "https://planner.example.com/mcp"\nhttp_headers = { Authorization = "Bearer secret" }\n',
    );
    // The stand-in removes nothing, so a second table would break the file.
    expect((await connect(server, home))[1]).toContain('first');
  });

  it('changes nothing when the server refuses', async () => {
    const add = vi.fn();
    vi.stubGlobal('fetch', async () => new Response('', { status: 401 }));
    await expect(connect(server, home, [{ ...AGENTS[0]!, add }])).rejects.toThrow('401');
    expect(add).not.toHaveBeenCalled();
  });
});
