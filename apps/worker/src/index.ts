import {
  deviceSchema,
  isoDateSchema,
  syncRequestSchema,
  usageMarkSchema,
  usageUploadSchema,
} from '@planner/shared';
import { z } from 'zod';

import { roleOf, type Role } from './auth';
import { serveMcp } from './mcp';
import { deleteDevice, saveDevice, sendReminders, sendTest } from './notifications';
import { serveOAuth } from './oauth';
import { sync } from './sync';
import { deleteMark, saveMark, saveUsage, usageReport } from './usage';

const MAX_BODY_BYTES = 1_000_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const reportQuerySchema = z
  .object({
    from: isoDateSchema,
    to: isoDateSchema,
    offset: z.coerce.number().int().min(-840).max(840).default(0),
    project: z.string().max(200).nullable().default(null),
  })
  .refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 366 * 86_400_000, {
    message: 'The period must be 1 to 367 days long',
  });

async function readBody<Output>(request: Request, schema: z.ZodType<Output>): Promise<Output> {
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) throw new HttpError(413, 'Request is too large');
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new HttpError(400, 'Request is not valid JSON');
  }
  return parse(schema, json);
}

function parse<Output>(schema: z.ZodType<Output>, value: unknown): Output {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, z.prettifyError(result.error));
  return result.data;
}

async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname}`;
  if (route === 'GET /health') return Response.json({ ok: true });

  const role = await roleOf(request, env);
  const signIn = role ? null : await serveOAuth(request, env, ctx);
  if (signIn) return signIn;
  if (!role) throw new HttpError(401, 'Missing or wrong token');
  const only = (allowed: Role) => {
    if (role !== allowed) throw new HttpError(403, `This route needs the ${allowed} token`);
  };

  if (url.pathname === '/mcp') {
    only('agent');
    return serveMcp(request);
  }
  if (route === 'POST /v1/sync') {
    only('app');
    return Response.json(await sync(env.DB, await readBody(request, syncRequestSchema)));
  }
  if (route === 'POST /v1/usage') {
    only('agent');
    await saveUsage(env.DB, await readBody(request, usageUploadSchema));
    return new Response(null, { status: 204 });
  }
  if (route === 'GET /v1/usage') {
    only('app');
    const query = parse(reportQuerySchema, Object.fromEntries(url.searchParams));
    return Response.json(await usageReport(env.DB, query));
  }
  if (route === 'POST /v1/usage/marks') {
    only('app');
    await saveMark(env.DB, await readBody(request, usageMarkSchema));
    return new Response(null, { status: 204 });
  }
  const mark = route.match(/^DELETE \/v1\/usage\/marks\/([0-9a-f-]{36})$/)?.[1];
  if (mark) {
    only('app');
    await deleteMark(env.DB, mark);
    return new Response(null, { status: 204 });
  }
  if (route === 'POST /v1/devices') {
    only('app');
    await saveDevice(env.DB, await readBody(request, deviceSchema));
    return new Response(null, { status: 204 });
  }
  const device = route.match(/^DELETE \/v1\/devices\/([0-9a-f]{64,200})$/i)?.[1];
  if (device) {
    only('app');
    await deleteDevice(env.DB, device);
    return new Response(null, { status: 204 });
  }
  if (route === 'POST /v1/notifications/test') {
    only('app');
    return Response.json(await sendTest(env));
  }
  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    let response: Response;
    try {
      response = await handle(request, env, ctx);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      const [status, message] =
        error instanceof HttpError ? [error.status, error.message] : [500, 'Something went wrong'];
      response = Response.json({ error: message }, { status });
    }
    response.headers.set('Cache-Control', 'no-store');
    return response;
  },

  async scheduled(controller, env): Promise<void> {
    await sendReminders(env, new Date(controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
