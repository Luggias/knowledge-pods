import { defineConfig } from "@playwright/test";

// The test of `npm run prepare-run` (task D.3): no browser and no Vite,
// only the local Solid server, which must be running (README).
export default defineConfig({
  testDir: "e2e",
  testMatch: "prepare.spec.ts",
  workers: 1,
});
