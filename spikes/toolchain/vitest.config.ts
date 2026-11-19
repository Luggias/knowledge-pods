import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests read the source of the other package directly, so no build is needed first.
export default defineConfig({
  resolve: { alias: { '@spike/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)) } },
  test: { include: ['packages/*/src/**/*.test.ts'] },
});
