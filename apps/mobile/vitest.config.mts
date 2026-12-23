import path from 'node:path';

import { defineConfig } from 'vitest/config';

// Only the database code is tested here: it does not need React Native.
export default defineConfig({
  resolve: { alias: { '@': path.join(import.meta.dirname, 'src') } },
  test: { include: ['test/**/*.test.ts'] },
});
