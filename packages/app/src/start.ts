// `kp app` up to the server (specification of the app, "Starting"):
// signed in as the person with the keychain credentials (ADR-0031,
// ADR-0063), the Pod checked to be set up, then the server with the
// interface. The memory server and the chat follow with task A.3.
import { fileURLToPath } from "node:url";
import { placeReady } from "@knowledge-pods/owner-tool";
import { signInAsOwner, type Keychain } from "@knowledge-pods/signin";
import { interfaceRoutes } from "./interface.js";
import { startAppServer, type AppServer } from "./server.js";

export interface AppStart {
  keychain: Keychain;
  /** The person's WebID and app folder, from the start values. */
  owner: string;
  kp: string;
  port: number;
  /** The built page's folder; by default the one of this package. */
  pageDir?: string;
  /** A fetch without sign-in, for profiles; by default the global one. */
  publicFetch?: typeof fetch;
}

export interface RunningApp {
  server: AppServer;
  /** Stops the server and closes the sign-in. */
  close: () => Promise<void>;
}

const builtPage = fileURLToPath(new URL("../page/dist/", import.meta.url));

/** Signs in, checks the Pod and starts the server; stops at the first failure. */
export async function startApp(start: AppStart): Promise<RunningApp> {
  const session = await signInAsOwner(start.keychain, start.owner);
  try {
    await placeReady(session.fetch, start.kp);
    const server = await startAppServer({
      port: start.port,
      pageDir: start.pageDir ?? builtPage,
      routes: interfaceRoutes({
        fetch: session.fetch,
        owner: session.webId,
        kp: start.kp,
        publicFetch: start.publicFetch ?? fetch,
      }),
    });
    return {
      server,
      close: async () => {
        await server.close();
        await session.close();
      },
    };
  } catch (error) {
    await session.close();
    throw error;
  }
}
