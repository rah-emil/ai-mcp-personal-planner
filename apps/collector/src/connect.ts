import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { Server } from './upload.ts';

/** Adds the planner's MCP server to the AI agents on this computer, for all projects. */

const NAME = 'planner';

export interface Agent {
  name: string;
  command: string;
  add(server: Server, home: string): void;
}

function run(command: string, args: string[]) {
  const { status, stderr, error } = spawnSync(command, args, { encoding: 'utf8' });
  // The arguments hold the token, so they are not part of the message.
  if (error || status !== 0) throw new Error(`${command} failed: ${error?.message ?? stderr.trim()}`);
}

/** Works for every program whose `mcp add` takes headers. */
function addWithHeader(command: string) {
  return ({ url, token }: Server) => {
    // Fails when there is nothing to remove, which is fine.
    spawnSync(command, ['mcp', 'remove', '--scope', 'user', NAME]);
    run(command, [
      ...['mcp', 'add', '--transport', 'http', '--scope', 'user', NAME, `${url}/mcp`],
      ...['--header', `Authorization: Bearer ${token}`],
    ]);
  };
}

/** `codex mcp add` takes a token only from an environment variable, which the desktop app does not see. */
function addToCodex({ url, token }: Server, home: string) {
  const file = path.join(process.env.CODEX_HOME ?? path.join(home, '.codex'), 'config.toml');
  spawnSync('codex', ['mcp', 'remove', NAME]);
  const config = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (config.includes(`[mcp_servers.${NAME}`)) throw new Error(`Remove [mcp_servers.${NAME}] from ${file} first`);
  const header = JSON.stringify(`Bearer ${token}`);
  appendFileSync(
    file,
    `${config && !config.endsWith('\n') ? '\n' : ''}\n[mcp_servers.${NAME}]\nurl = ${JSON.stringify(`${url}/mcp`)}\nhttp_headers = { Authorization = ${header} }\n`,
    { mode: 0o600 },
  );
  chmodSync(file, 0o600);
}

export const AGENTS: Agent[] = [
  { name: 'Claude Code', command: 'claude', add: addWithHeader('claude') },
  { name: 'Codex', command: 'codex', add: addToCodex },
  { name: 'Gemini CLI', command: 'gemini', add: addWithHeader('gemini') },
];

/** Fails before anything is changed if agents could not use the server. */
async function check({ url, token }: Server) {
  const response = await fetch(`${url}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  await response.body?.cancel();
  if (response.status === 404) throw new Error('This server has no MCP yet. Deploy the latest version.');
  if (!response.ok) throw new Error(`The server answered ${response.status}. Check the token: pnpm collect setup <url>`);
}

/** Resolves to one line per agent. */
export async function connect(server: Server, home: string, agents = AGENTS): Promise<string[]> {
  await check(server);
  return agents.map(({ name, command, add }) => {
    if (spawnSync(command, ['--version']).error) return `${name}: not installed`;
    try {
      add(server, home);
      return `${name}: connected`;
    } catch (error) {
      return `${name}: ${error instanceof Error ? error.message : error}`;
    }
  });
}
