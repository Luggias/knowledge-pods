import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const source = (name: string) =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  // Tests read the source of the other packages, so they run without a build.
  resolve: {
    alias: {
      "@knowledge-pods/core": source("core"),
      "@knowledge-pods/memory": source("memory"),
      "@knowledge-pods/memory-server": source("memory-server"),
      "@knowledge-pods/owner-tool": source("owner-tool"),
      "@knowledge-pods/cli": source("cli"),
      "@knowledge-pods/signin": source("signin"),
    },
  },
  test: {
    include: ["packages/*/src/**/*.test.ts", "test/**/*.test.ts"],
    // One fresh Solid server per test run (ADR-0021).
    globalSetup: ["./test/solid-server.ts"],
    // Every test file shares that one server. A test that sets up a Pod
    // makes some thirty requests and takes about a second alone, but in
    // a full run it took three to eight times as long and crossed
    // Vitest's default of 5 s, in one file after another (pod-setup in
    // #175, the agents in #179, the command line in #180, grant
    // directories and preferences on main after #180). One bound for all
    // files, instead of one per file; the slowest test took about 8.5 s
    // in a full run on 2026-11-28.
    testTimeout: 20_000,
  },
});
