import {
  AuthorizationError,
  insufficientScope,
  OAuthAuthorizationServer,
  OAuthError,
  OAuthResourceServer,
} from '@cloudflare/workers-oauth-provider';

import { agentKeyId, matches } from './auth';
import { consentPage, errorPage, textsFor } from './consent';
import { serveMcp } from './mcp';

/**
 * Sign-in for agents that cannot send a fixed token, such as ChatGPT. The owner confirms once
 * with the agent token, and the app gets its own short-lived tokens with the same rights.
 */
const SCOPE = 'tasks';
const DAY = 86_400;

interface Props {
  /** Which agent token confirmed the access, see `agentKeyId`. */
  keyId: string;
}

function createServers(origin: string) {
  const resource = `${origin}/mcp`;
  const authorization = new OAuthAuthorizationServer<Env>({
    issuer: origin,
    resources: [resource],
    scopesSupported: [SCOPE],
    // The newer way, a client metadata document, does not work here: chatgpt.com answers 403 when a
    // Worker asks for its document. Without it ChatGPT registers itself.
    clientRegistrationEndpoint: '/oauth/register',
    // An app that is not used for this long has to ask again.
    refreshTokenTTL: 90 * DAY,
    refreshTokenIdleTTL: 90 * DAY,
    tokenExchangeCallback: async ({ props, env }) => {
      if ((props as Props).keyId !== (await agentKeyId(env))) {
        throw new OAuthError('invalid_grant', { description: 'The agent token has changed' });
      }
    },
  });
  const mcp = new OAuthResourceServer<Env, Props>({
    resourceMetadata: {
      resource,
      authorization_servers: [origin],
      resource_name: 'Personal planner',
    },
    requiredScopes: [SCOPE],
    validateToken: (env) => async (audience, token) => {
      const valid = await authorization.validateToken<Props>(audience, token, env);
      return valid?.props.keyId === (await agentKeyId(env)) ? valid : null;
    },
    handler: {
      fetch: (request, _env, ctx) =>
        ctx.auth.scope.includes(SCOPE) ? serveMcp(request) : insufficientScope(ctx.auth, [SCOPE]),
    },
  });
  return { authorization, mcp };
}

const AUTHORIZATION_PATHS = ['/oauth/token', '/oauth/register', '/.well-known/oauth-authorization-server'];

let servers: (ReturnType<typeof createServers> & { origin: string }) | undefined;

const html = (body: string, status: number, headers = new Headers()) => {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'same-origin');
  return new Response(body, { status, headers });
};

async function authorize(
  request: Request,
  env: Env,
  server: OAuthAuthorizationServer<Env>,
): Promise<Response> {
  const oauth = server.getOAuthApi(env);
  const texts = textsFor(request);

  const showPage = async (wrongKey: boolean) => {
    // The form is sent to the same address, so the request can be read from it again.
    const asked = await oauth.parseAuthRequest(new Request(request.url));
    const details = await oauth.describeConsent(asked);
    const { handle, headers } = await oauth.beginConsent(asked);
    return html(consentPage(texts, details, handle, wrongKey), wrongKey ? 403 : 200, headers);
  };

  try {
    if (request.method === 'GET') return await showPage(false);
    if (request.method !== 'POST') return html(errorPage(texts), 405, new Headers({ Allow: 'GET, POST' }));

    const form = await request.formData();
    const handle = String(form.get('handle') ?? '');
    if (form.get('decision') !== 'allow') {
      const { headers } = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers });
    }
    if (!(await matches(String(form.get('key') ?? '').trim(), env.AGENT_TOKEN))) {
      return await showPage(true);
    }
    const { request: approved, headers } = await oauth.approveConsent(request, handle, { scope: [SCOPE] });
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved,
      userId: 'owner',
      metadata: {},
      scope: approved.scope,
      props: { keyId: await agentKeyId(env) } satisfies Props,
    });
    headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers });
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) {
      return new Response(null, { status: 302, headers: { Location: error.redirectTo } });
    }
    if (error instanceof AuthorizationError) {
      console.warn(error.message);
      return html(errorPage(texts), 400);
    }
    throw error;
  }
}

/** Answers what belongs to the sign-in, and `/mcp` for apps that have signed in. Otherwise null. */
export async function serveOAuth(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response | null> {
  const { origin, pathname, protocol, hostname } = new URL(request.url);
  // Keys and codes must not travel in the clear; plain http is only for `wrangler dev`.
  if (protocol !== 'https:' && hostname !== 'localhost' && hostname !== '127.0.0.1') return null;
  if (servers?.origin !== origin) servers = { origin, ...createServers(origin) };

  if (pathname === '/authorize') return authorize(request, env, servers.authorization);
  if (AUTHORIZATION_PATHS.includes(pathname)) {
    return servers.authorization.fetch(request, env, ctx);
  }
  if (pathname === '/mcp' || pathname.startsWith('/.well-known/oauth-protected-resource')) {
    return servers.mcp.fetch(request, env, ctx);
  }
  return null;
}
