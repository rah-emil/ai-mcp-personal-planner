import { env, exports } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AGENT, call, migrate } from './setup';

const ORIGIN = 'https://planner.test';
const CALLBACK = 'https://chat.example/callback';
const VERIFIER = 'v'.repeat(64);

let client: string;
beforeAll(migrate);
beforeEach(async () => {
  client = await register();
});
afterEach(() => {
  env.AGENT_TOKEN = AGENT;
});

const send = (url: string, init?: RequestInit) =>
  exports.default.fetch(new Request(new URL(url, ORIGIN), { redirect: 'manual', ...init }));
const form = (values: Record<string, string>, headers: Record<string, string> = {}) => ({
  method: 'POST',
  body: new URLSearchParams(values),
  headers,
});

async function register(name = 'Chat', redirect = CALLBACK): Promise<string> {
  const response = await send('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json<{ client_id: string }>()).client_id;
}
async function authorizeUrl(changes: Record<string, string> = {}): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(VERIFIER));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  return `/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: client,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'some-state',
    scope: 'tasks',
    resource: `${ORIGIN}/mcp`,
    ...changes,
  })}`;
}
async function openPage(url: string, headers: Record<string, string> = {}) {
  const response = await send(url, { headers });
  const text = await response.text();
  return {
    response,
    text,
    handle: text.match(/name="handle" value="([^"]+)"/)?.[1] ?? '',
    cookie: response.headers.get('Set-Cookie')?.split(';')[0] ?? '',
  };
}
/** Confirms on the page and returns the address the browser is sent to. */
async function confirm(values: Record<string, string> = {}) {
  const url = await authorizeUrl();
  const { handle, cookie } = await openPage(url);
  return send(url, form({ handle, decision: 'allow', key: AGENT, ...values }, { Cookie: cookie }));
}
const exchange = (values: Record<string, string>) =>
  send('/oauth/token', form({ client_id: client, ...values }));
async function signIn() {
  const back = new URL((await confirm()).headers.get('Location')!);
  const response = await exchange({
    grant_type: 'authorization_code',
    code: back.searchParams.get('code')!,
    redirect_uri: CALLBACK,
    code_verifier: VERIFIER,
  });
  expect(response.status).toBe(200);
  return response.json<{ access_token: string; refresh_token: string }>();
}
const listTools = (token?: string) =>
  call('/mcp', token, {
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
  });

describe('sign-in of apps', () => {
  it('can be found by an app that knows only the address', async () => {
    const refused = await listTools();
    expect(refused.status).toBe(401);
    const metadata = `${ORIGIN}/.well-known/oauth-protected-resource/mcp`;
    expect(refused.headers.get('WWW-Authenticate')).toContain(`resource_metadata="${metadata}"`);

    expect(await (await send(metadata)).json()).toMatchObject({
      resource: `${ORIGIN}/mcp`,
      authorization_servers: [ORIGIN],
      scopes_supported: ['tasks'],
    });
    const server = await (await send('/.well-known/oauth-authorization-server')).json();
    expect(server).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      code_challenge_methods_supported: ['S256'],
      registration_endpoint: `${ORIGIN}/oauth/register`,
      authorization_response_iss_parameter_supported: true,
    });
    // See the comment about chatgpt.com in src/oauth.ts.
    expect(server).not.toHaveProperty('client_id_metadata_document_supported', true);
  });

  it('lets an app in after the owner confirms, for agent routes only', async () => {
    const response = await confirm();
    expect(response.status).toBe(302);
    const back = new URL(response.headers.get('Location')!);
    expect(back.origin + back.pathname).toBe(CALLBACK);
    expect(back.searchParams.get('state')).toBe('some-state');
    expect(back.searchParams.get('iss')).toBe(ORIGIN);

    const { access_token: token } = await signIn();
    const tools = await listTools(token);
    expect(tools.status).toBe(200);
    expect(await tools.text()).toContain('upsert_task');

    expect((await call('/v1/sync', token, { body: {} })).status).toBe(401);
    expect((await call('/v1/usage', token, { body: {} })).status).toBe(401);
  });

  it('gives a new token without asking the owner again', async () => {
    const first = await signIn();
    const response = await exchange({ grant_type: 'refresh_token', refresh_token: first.refresh_token });
    const { access_token: token } = await response.json<{ access_token: string }>();
    expect(token).not.toBe(first.access_token);
    expect((await listTools(token)).status).toBe(200);
  });

  it('forgets every app when the agent token changes', async () => {
    const { access_token: token, refresh_token } = await signIn();
    env.AGENT_TOKEN = 'another-agent-token';
    expect((await listTools(token)).status).toBe(401);
    const refreshed = await exchange({ grant_type: 'refresh_token', refresh_token });
    expect(refreshed.status).toBe(400);
    expect(await refreshed.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('refuses a wrong key and lets the owner try again', async () => {
    for (const key of ['', 'wrong', 'test-app-token']) {
      const response = await confirm({ key });
      expect(response.status).toBe(403);
      expect(response.headers.get('Location')).toBeNull();
      expect(await response.text()).toContain('does not match');
    }
  });

  it('tells the app that the owner said no', async () => {
    const back = new URL((await confirm({ decision: 'deny', key: '' })).headers.get('Location')!);
    expect(back.searchParams.get('error')).toBe('access_denied');
    expect(back.searchParams.has('code')).toBe(false);
  });

  it('takes the answer once, and only from the browser that saw the page', async () => {
    const url = await authorizeUrl();
    const { handle, cookie } = await openPage(url);
    const answer = { handle, decision: 'allow', key: AGENT };
    expect((await send(url, form(answer))).status).toBe(400);
    expect((await send(url, form(answer, { Cookie: cookie }))).status).toBe(302);
    expect((await send(url, form(answer, { Cookie: cookie }))).status).toBe(400);
  });

  it('never sends a code to an address the app has not published', async () => {
    const { response } = await openPage(await authorizeUrl({ redirect_uri: 'https://evil.example/' }));
    expect(response.status).toBe(400);
    expect(response.headers.get('Location')).toBeNull();
  });

  it('does not take a code without its verifier', async () => {
    const back = new URL((await confirm()).headers.get('Location')!);
    const response = await exchange({
      grant_type: 'authorization_code',
      code: back.searchParams.get('code')!,
      redirect_uri: CALLBACK,
      code_verifier: 'x'.repeat(64),
    });
    expect(response.status).toBe(400);
  });

  it('shows who asks, safely and in the language of the browser', async () => {
    client = await register('<script>alert(1)</script>');
    const { response, text } = await openPage(await authorizeUrl(), { 'Accept-Language': 'ru-RU,ru;q=0.9' });
    expect(text).toContain('Разрешить');
    expect(text).toContain('chat.example');
    expect(text).not.toContain('<script');
    expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('warns when the access goes to a program on the computer', async () => {
    const local = 'http://localhost:1234/callback';
    client = await register('Chat', local);
    const { text } = await openPage(await authorizeUrl({ redirect_uri: local }));
    expect(text).toContain('an app on your computer');
  });

  it('does not work over plain http', async () => {
    const insecure = (path: string) => exports.default.fetch(new Request(`http://planner.test${path}`));
    expect((await insecure(await authorizeUrl())).status).toBe(401);
    expect((await insecure('/.well-known/oauth-authorization-server')).status).toBe(401);
  });
});
