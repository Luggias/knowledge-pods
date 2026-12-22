// `kp app` (specification of the app, "Starting"): signed in as the
// person with the keychain credentials (ADR-0031, ADR-0063), the Pod
// checked to be set up, the memory server started over MCP stdio as the
// agent of the start values (ADR-0062), then the server with the
// interface and the chat.
import { fileURLToPath } from "node:url";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { placeReady } from "@knowledge-pods/owner-tool";
import {
  deleteOwner,
  signInAsOwner,
  type Keychain,
} from "@knowledge-pods/signin";
import { chatRoutes, Questions, type ChatModel } from "./chat.js";
import { interfaceRoutes } from "./interface.js";
import {
  connectMemoryServer,
  memoryServerTransport,
  type MemoryConnection,
} from "./memory.js";
import { startAppServer, type AppServer } from "./server.js";
import { maxSpeechBody, speechRoutes } from "./speech.js";

export interface AppStart {
  keychain: Keychain;
  /** The person's WebID and app folder, from the start values. */
  owner: string;
  kp: string;
  port: number;
  /** The agent the chat's memory server signs in as (`agent`). */
  agent: string;
  /** The chat's model (`chat.endpoint`, `chat.model`, KP_CHAT_KEY). */
  chat: ChatModel;
  /** The local speech recognizer (`speech.endpoint`), if any. */
  speech?: { endpoint?: string };
  /** The built page's folder; by default the one of this package. */
  pageDir?: string;
  /** A fetch without sign-in, for profiles; by default the global one. */
  publicFetch?: typeof fetch;
  /** The fetch for the chat's model; by default the global one. */
  modelFetch?: typeof fetch;
  /** The fetch for the speech recognizer; by default the global one. */
  speechFetch?: typeof fetch;
  /** The way to the memory server; by default its executable. */
  memoryTransport?: () => Transport;
}

export interface RunningApp {
  server: AppServer;
  /** Stops the server and the memory server, and closes the sign-in. */
  close: () => Promise<void>;
  /** Resolves once the person logged out in the page. */
  signedOut: Promise<void>;
}

const builtPage = fileURLToPath(new URL("../page/dist/", import.meta.url));

/**
 * Signs in, checks the Pod, starts the memory server and the server;
 * stops at the first failure.
 */
export async function startApp(start: AppStart): Promise<RunningApp> {
  const session = await signInAsOwner(start.keychain, start.owner);
  let memory: MemoryConnection | null = null;
  try {
    await placeReady(session.fetch, start.kp);
    const questions = new Questions();
    const connect = () =>
      connectMemoryServer(
        (start.memoryTransport ?? (() => memoryServerTransport(start.agent)))(),
        start.agent,
        (question, gaveUp) => questions.ask(question, gaveUp),
      );
    memory = await connect();
    // If the memory server stopped, the next message starts it again;
    // the owner's views keep working meanwhile.
    // Two requests at once start one memory server, not two.
    let starting: Promise<MemoryConnection> | null = null;
    const current = async () => {
      if (memory !== null && memory.connected()) return memory;
      starting ??= connect().finally(() => {
        starting = null;
      });
      memory = await starting;
      return memory;
    };
    // Logging out in the page does what `kp owner logout` does: the
    // credentials leave the keychain; then the app stops, as on Ctrl-C.
    let loggedOut = () => {};
    const signedOut = new Promise<void>((resolve) => {
      loggedOut = resolve;
    });
    const server = await startAppServer({
      port: start.port,
      pageDir: start.pageDir ?? builtPage,
      routes: {
        ...interfaceRoutes({
          fetch: session.fetch,
          owner: session.webId,
          kp: start.kp,
          publicFetch: start.publicFetch ?? fetch,
          chat: start.chat,
          localAgent: () =>
            current().then(
              (m) => m.agent,
              () => null,
            ),
        }),
        ...chatRoutes({
          model: start.chat,
          memory: current,
          questions,
          fetch: start.modelFetch ?? fetch,
        }),
        "POST /api/logout": async () => {
          await deleteOwner(start.keychain, start.owner);
          // After the answer has gone out.
          setTimeout(loggedOut, 50);
          return {
            status: 200,
            body: { webId: start.owner, revoked: false },
          };
        },
        ...speechRoutes({
          ...(start.speech?.endpoint === undefined
            ? {}
            : { endpoint: start.speech.endpoint }),
          fetch: start.speechFetch ?? fetch,
        }),
      },
      bodyLimits: { "POST /api/speech": maxSpeechBody },
    });
    return {
      server,
      signedOut,
      close: async () => {
        await server.close();
        await memory?.close();
        await session.close();
      },
    };
  } catch (error) {
    await memory?.close();
    await session.close();
    throw error;
  }
}
