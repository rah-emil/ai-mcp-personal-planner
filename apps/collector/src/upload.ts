import type { UsageUpload } from '@planner/shared';

import type { Store } from './store.ts';

export interface Server {
  url: string;
  token: string;
}

/** Small enough for the 10 ms of CPU a request gets on the free Workers plan. */
const HOURS_PER_REQUEST = 150;

export async function upload(store: Store, server: Server): Promise<number> {
  let sent = 0;
  for (;;) {
    const sessions = store.pending(HOURS_PER_REQUEST);
    if (sessions.length === 0) return sent;
    const response = await fetch(new URL('/v1/usage', server.url), {
      method: 'POST',
      headers: { Authorization: `Bearer ${server.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessions } satisfies UsageUpload),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(`The server answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    store.confirm(sessions);
    sent += sessions.reduce((total, session) => total + session.hours.length, 0);
  }
}
