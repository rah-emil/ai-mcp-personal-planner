export type Role = 'app' | 'agent';

const digest = (value: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));

/** Compares hashes, so that neither the length nor the contents of a token leak through timing. */
async function matches(given: string, expected: string | undefined): Promise<boolean> {
  if (!expected) return false;
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export async function roleOf(request: Request, env: Env): Promise<Role | null> {
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  if (await matches(token, env.APP_TOKEN)) return 'app';
  if (await matches(token, env.AGENT_TOKEN)) return 'agent';
  return null;
}
