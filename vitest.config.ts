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
  },
});
