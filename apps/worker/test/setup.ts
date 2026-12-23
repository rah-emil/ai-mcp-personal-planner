import { applyD1Migrations, type D1Migration } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';

export const APP = 'test-app-token';
export const AGENT = 'test-agent-token';

export const migrate = () =>
  applyD1Migrations(env.DB, (env as unknown as { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS);

export const clear = (...tables: string[]) =>
  env.DB.batch(tables.map((table) => env.DB.prepare(`DELETE FROM ${table}`)));

export const call = (
  path: string,
  token?: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
) =>
  exports.default.fetch(
    new Request(`https://planner.test${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
