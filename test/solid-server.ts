// Starts one Community Solid Server per test run, in memory, with the
// test accounts of seed.json, and stops it at the end (ADR-0021).
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { AppRunner } from "@solid/community-server";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    /** Base URL of the Solid server of this test run, with a trailing slash. */
    solidServerUrl: string;
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const port = await freePort();
  const app = await new AppRunner().create({
    shorthand: {
      port,
      loggingLevel: "error",
      seedConfig: fileURLToPath(new URL("./seed.json", import.meta.url)),
    },
  });
  await app.start();
  project.provide("solidServerUrl", `http://localhost:${port}/`);
  return () => app.stop();
}
