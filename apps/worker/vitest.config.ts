import { generateKeyPairSync } from 'node:crypto';
import path from 'node:path';

import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// A throwaway key: tests never reach Apple.
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, 'migrations')),
          APP_TOKEN: 'test-app-token',
          AGENT_TOKEN: 'test-agent-token',
          APNS_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
          APNS_KEY_ID: 'TESTKEY123',
          APNS_TEAM_ID: 'TESTTEAM12',
        },
      },
    })),
  ],
});
