import { defineConfig } from "@playwright/test";

// The browser tests of the demo (ADR-0049): the installed Google Chrome,
// no browser download; the local Solid server must be running (README);
// the tests seed it and start and stop Vite themselves. A server that
// already answers on 5173 is an error, not reused, since it may run the
// code of another checkout (Amelia's review of PR #148).
export default defineConfig({
  testDir: "e2e",
  // The prepare test needs no browser; it has its own configuration.
  testIgnore: "prepare.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  // The sign-ins share one account session on the Solid server.
  workers: 1,
  use: { channel: "chrome", baseURL: "http://127.0.0.1:5173/" },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:5173/",
    reuseExistingServer: false,
  },
});
