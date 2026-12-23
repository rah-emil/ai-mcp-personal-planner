import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import { connect } from './connect.ts';
import { scan } from './scan.ts';
import { install, nodePath, uninstall } from './schedule.ts';
import { SOURCES } from './sources/index.ts';
import { Store } from './store.ts';
import { upload, type Server } from './upload.ts';

const HELP = `Reads token usage from the logs of AI agents on this computer and sends it to your planner.
Only numbers and the names of projects, sessions, models, agents and skills leave the computer.

  report        Read the logs and show the last 14 days. Sends nothing.
  setup <url>   Save the server address and the agent token.
  connect       Let the AI agents on this computer use the planner.
  run           Read the logs and send what is new.
  resend        Send everything again, for example to a new server.
  install       Run every 15 minutes.
  uninstall     Stop running every 15 minutes.`;

const home = homedir();
const folder = process.env.PLANNER_COLLECTOR_HOME ?? path.join(home, '.planner-collector');
const configFile = path.join(folder, 'config.json');

async function setup(address: string | undefined) {
  const url = new URL(address ?? '');
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('The address must start with https://');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const token = (await prompt.question('Agent token (AGENT_TOKEN): ')).trim();
  prompt.close();
  if (!token) throw new Error('The token is empty');
  writeFileSync(configFile, JSON.stringify({ url: url.origin, token } satisfies Server), {
    mode: 0o600,
  });
  chmodSync(configFile, 0o600);
  console.log(`Saved to ${configFile}`);
}

function server(): Server {
  if (!existsSync(configFile)) throw new Error('No server yet. Run: pnpm collect setup <url>');
  return JSON.parse(readFileSync(configFile, 'utf8')) as Server;
}

async function withStore(work: (store: Store) => Promise<void>) {
  const store = new Store(path.join(folder, 'state.db'));
  try {
    await work(store);
  } finally {
    store.close();
  }
}

async function send() {
  const target = server();
  await withStore(async (store) => {
    await scan(store, SOURCES, home);
    console.log(`Hours sent: ${await upload(store, target)}`);
  });
}

async function report() {
  await withStore(async (store) => {
    await scan(store, SOURCES, home);
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 13) + ':00';
    const rows = store.summary(since);
    const total = rows.reduce((sum, row) => sum + row.cost, 0);
    console.table(
      rows.map((row) => ({
        Tool: row.source,
        Project: row.project || '(no repository)',
        'API price, $': Math.round(row.cost),
        'Share, %': total > 0 ? Math.round((100 * row.cost) / total) : 0,
        Responses: row.responses,
      })),
    );
  });
}

async function main([command, argument]: string[]) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  switch (command) {
    case 'report':
      return report();
    case 'setup':
      return setup(argument);
    case 'connect':
      console.log((await connect(server(), home)).join('\n'));
      console.log('Start a new conversation in each agent to see the planner.');
      return;
    case 'run':
      return send();
    case 'resend':
      await withStore(async (store) => store.resend());
      return send();
    case 'install':
      server();
      return install(
        home,
        [nodePath(), fileURLToPath(import.meta.url), 'run'],
        path.join(folder, 'collector.log'),
      );
    case 'uninstall':
      return uninstall(home);
    default:
      console.log(HELP);
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(`${new Date().toISOString()} ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
