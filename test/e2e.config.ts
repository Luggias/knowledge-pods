// The end-to-end tests of the app's page (task A.4): Playwright drives a
// browser against the app, the app runs against a fresh Solid server as
// the other tests do (ADR-0021). Run with `pnpm run test:e2e`; they need
// the built page and Chromium
// (`pnpm --filter @knowledge-pods/test exec playwright install chromium`).
// mergeConfig would add the lists of the base to these, so the base is
// spread instead: only these tests, and its global setup once.
import { defineConfig } from "vitest/config";
import base from "../vitest.config.js";

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ["test/**/*.e2e.ts"],
    testTimeout: 180_000,
    hookTimeout: 60_000,
  },
});
