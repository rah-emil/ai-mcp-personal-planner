import type { Device } from '@planner/shared';

/** Apple Push Notification service, without anyone in between. */

export interface PushMessage {
  title: string;
  subtitle?: string;
  body: string;
  /** The task that opens when the notification is tapped. */
  taskId?: string;
  /** Number on the app icon. */
  badge?: number;
}

export interface PushResult {
  sent: number;
  /** Why devices were not reached, as Apple puts it. */
  errors: string[];
}

const HOSTS = {
  sandbox: 'https://api.sandbox.push.apple.com',
  production: 'https://api.push.apple.com',
} satisfies Record<Device['environment'], string>;

/** Apple's answers that mean the token will never work again. */
const DEAD_TOKEN = ['BadDeviceToken', 'Unregistered', 'ExpiredToken', 'DeviceTokenNotForTopic'];

/** Apple accepts a token for an hour and refuses senders that renew it too often. */
const TOKEN_LIFETIME_MS = 40 * 60_000;
let cached: { token: string; keyId: string; expiresAt: number } | null = null;

const base64Url = (data: string | ArrayBuffer) =>
  btoa(typeof data === 'string' ? data : String.fromCharCode(...new Uint8Array(data)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

async function providerToken(key: string, keyId: string, teamId: string): Promise<string> {
  const now = Date.now();
  if (cached && cached.keyId === keyId && cached.expiresAt > now) return cached.token;

  const der = Uint8Array.from(atob(key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
  const privateKey = await crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']);
  const header = base64Url(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const claims = base64Url(JSON.stringify({ iss: teamId, iat: Math.floor(now / 1000) }));
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(`${header}.${claims}`),
  );
  const token = `${header}.${claims}.${base64Url(signature)}`;
  cached = { token, keyId, expiresAt: now + TOKEN_LIFETIME_MS };
  return token;
}

/** Cuts by whole characters; Apple refuses notifications over 4 KB. */
const shorten = (text: string, length: number) => {
  const characters = Array.from(text);
  return characters.length > length ? `${characters.slice(0, length - 1).join('')}…` : text;
};

export function pushPayload({ title, subtitle, body, taskId, badge }: PushMessage) {
  return {
    aps: {
      alert: {
        title: shorten(title, 80),
        ...(subtitle ? { subtitle: shorten(subtitle, 160) } : {}),
        body: shorten(body, 400),
      },
      sound: 'default',
      ...(taskId ? { 'thread-id': taskId } : {}),
      ...(badge === undefined ? {} : { badge }),
    },
    // `expo-notifications` hands the app what is under `body`.
    body: taskId ? { taskId } : {},
  };
}

export async function listDevices(db: D1Database): Promise<Device[]> {
  const { results } = await db
    .prepare(
      `SELECT token, environment, bundle_id AS bundleId, locale, time_zone AS timeZone
       FROM devices ORDER BY updated_at DESC LIMIT 20`,
    )
    .all<Device>();
  return results;
}

/** Sends to every device, each in its own language. Never throws: a failed push must not fail a write. */
export async function push(
  env: Env,
  devices: Device[],
  write: (locale: Device['locale']) => PushMessage,
): Promise<PushResult> {
  const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID } = env;
  if (!APNS_KEY || !APNS_KEY_ID || !APNS_TEAM_ID) return { sent: 0, errors: ['NotConfigured'] };
  let authorization: string;
  try {
    authorization = `bearer ${await providerToken(APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID)}`;
  } catch (error) {
    console.error('APNS_KEY is not a valid .p8 key', error);
    return { sent: 0, errors: ['InvalidKey'] };
  }

  const errors = await Promise.all(
    devices.map(async ({ token, environment, bundleId, locale }) => {
      try {
        const response = await fetch(`${HOSTS[environment]}/3/device/${token}`, {
          method: 'POST',
          headers: {
            authorization,
            'apns-topic': bundleId,
            'apns-push-type': 'alert',
            'apns-priority': '10',
          },
          body: JSON.stringify(pushPayload(write(locale))),
          signal: AbortSignal.timeout(10_000),
        });
        if (response.ok) return null;
        const { reason = `HTTP ${response.status}` } = await response
          .json<{ reason?: string }>()
          .catch(() => ({ reason: undefined }));
        if (DEAD_TOKEN.includes(reason)) {
          await env.DB.prepare('DELETE FROM devices WHERE token = ?').bind(token).run();
        }
        return reason;
      } catch (error) {
        console.error('Apple could not be reached', error);
        return 'Unreachable';
      }
    }),
  );
  const failed = errors.filter((error) => error !== null);
  if (failed.length > 0) console.error('Push notifications failed', failed);
  return { sent: devices.length - failed.length, errors: failed };
}
