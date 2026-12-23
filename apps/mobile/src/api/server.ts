import type { Device, SyncRequest, SyncResponse, UsageMark, UsageReport } from '@planner/shared';
import * as SecureStore from 'expo-secure-store';

/** The owner's own server. The address and token live in the Keychain, never in the bundle. */
export interface Connection {
  url: string;
  token: string;
}

const KEY = 'planner.connection';

export async function loadConnection(): Promise<Connection | null> {
  const saved = await SecureStore.getItemAsync(KEY);
  return saved ? (JSON.parse(saved) as Connection) : null;
}

export async function storeConnection(connection: Connection | null): Promise<void> {
  if (connection) await SecureStore.setItemAsync(KEY, JSON.stringify(connection));
  else await SecureStore.deleteItemAsync(KEY);
}

/** `null` for an address the token must not be sent to: anything but HTTPS or this computer. */
export function serverOrigin(input: string): string | null {
  const text = input.trim();
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

async function request(connection: Connection, path: string, init?: RequestInit) {
  const response = await fetch(connection.url + path, {
    ...init,
    headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

export const isWrongToken = (error: unknown) =>
  error instanceof Error && /^HTTP 40[13]$/.test(error.message);

export async function exchangeChanges(
  connection: Connection,
  changes: SyncRequest,
): Promise<SyncResponse> {
  const init = { method: 'POST', body: JSON.stringify(changes) };
  return (await (await request(connection, '/v1/sync', init)).json()) as SyncResponse;
}

export async function fetchUsage(
  connection: Connection,
  { from, to, project }: { from: string; to: string; project: string | null },
): Promise<UsageReport> {
  const offset = -new Date().getTimezoneOffset();
  const filter = project === null ? '' : `&project=${encodeURIComponent(project)}`;
  const path = `/v1/usage?from=${from}&to=${to}&offset=${offset}${filter}`;
  return (await (await request(connection, path)).json()) as UsageReport;
}

export async function saveUsageMark(connection: Connection, mark: UsageMark): Promise<void> {
  await request(connection, '/v1/usage/marks', { method: 'POST', body: JSON.stringify(mark) });
}

export async function deleteUsageMark(connection: Connection, id: string): Promise<void> {
  await request(connection, `/v1/usage/marks/${id}`, { method: 'DELETE' });
}

export async function saveDevice(connection: Connection, device: Device): Promise<void> {
  await request(connection, '/v1/devices', { method: 'POST', body: JSON.stringify(device) });
}

export async function deleteDevice(connection: Connection, token: string): Promise<void> {
  await request(connection, `/v1/devices/${token}`, { method: 'DELETE' });
}

/** Sends a test notification to every registered device. `errors` holds the reasons Apple gave. */
export async function sendTestNotification(
  connection: Connection,
): Promise<{ sent: number; errors: string[] }> {
  const response = await request(connection, '/v1/notifications/test', { method: 'POST' });
  return (await response.json()) as { sent: number; errors: string[] };
}
