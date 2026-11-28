// Starting the memory server (specification 1.4, "User settings";
// ADR-0039): sign in as the agent, read the preferences document once,
// compare its classification with the start values, and build the
// server. Until task 5.2 the classifier is the placeholder of task 3.2,
// which holds every item back.
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  placeholderClassifier,
  readPreferences,
  recall,
  remember,
  type RecallInput,
} from "@knowledge-pods/memory";
import {
  SignInError,
  StartValuesError,
  type SignedIn,
  type StartValues,
} from "@knowledge-pods/signin";
import { createMemoryServer } from "./server.js";

export interface StartOptions {
  values: StartValues;
  signIn: (credentials: string) => Promise<SignedIn>;
  /** One line for standard error; never the content of a call. */
  log?: (line: string) => void;
}

/** The Pod's root as a URL ending with a slash, or a StartValuesError. */
function podRoot(pod: string | undefined): URL {
  if (pod === undefined)
    throw new StartValuesError(
      "No Pod is configured: set it with kp config set pod, or KP_POD.",
    );
  if (!URL.canParse(pod)) throw new StartValuesError("The Pod is no URL.");
  const root = new URL(pod);
  // Memory and tokens travel to the Pod: https, or http on this machine
  // only, as for the issuer of a credentials file (specification 1.3).
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(root.hostname);
  if (root.protocol !== "https:" && !(root.protocol === "http:" && local))
    throw new StartValuesError(
      "The Pod must be an https address (http only on this machine).",
    );
  // A user and password in the address would travel with every request
  // or be refused by fetch only after the sign-in; a query or fragment
  // names no folder. readStartValues gives the parser's form, in which
  // `?` and `#` are only delimiters; an empty query or fragment keeps
  // its sign although `search` and `hash` are empty.
  if (
    root.username !== "" ||
    root.password !== "" ||
    pod.includes("?") ||
    pod.includes("#")
  )
    throw new StartValuesError(
      "The Pod's address may hold no user, password, query or fragment.",
    );
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  return root;
}

export async function startMemoryServer({
  values,
  signIn,
  log,
}: StartOptions): Promise<{
  server: Server;
  close: () => Promise<void>;
  idle: () => Promise<void>;
}> {
  const appFolder = new URL("knowledge-pods/", podRoot(values.pod)).href;
  const session = await signIn(values.credentials);
  try {
    return await afterSignIn(session, values, appFolder, log);
  } catch (error) {
    // The session keeps a timer for its token; left open, it would keep
    // a process alive that failed to start.
    await session.close().catch(() => {});
    throw error;
  }
}

async function afterSignIn(
  session: SignedIn,
  values: StartValues,
  appFolder: string,
  log: StartOptions["log"],
): Promise<{
  server: Server;
  close: () => Promise<void>;
  idle: () => Promise<void>;
}> {
  // The agent's WebID comes from the token of its credentials file, and
  // an agent lies in the Pod it acts for (ADR-0005). A pod start value
  // that names another Pod, set by a variable in a project's MCP
  // configuration for example, would get every fact and give its items
  // as the owner's rules; so the server does not start. An agent's
  // WebID is <kp>agents/<segment>#id, the segment `default` or a UUID
  // (specification 1.3); the local name is no part of it. It is checked
  // as the URL parser writes it, so that `..`, an encoded `..` or a
  // backslash cannot point outside agents/. The values are not named:
  // the start value may come from someone else.
  const agentsFolder = `${appFolder}agents/`;
  const parsed = URL.canParse(session.webId) ? new URL(session.webId).href : "";
  const segment =
    parsed === session.webId && parsed.startsWith(agentsFolder)
      ? parsed.slice(agentsFolder.length)
      : "";
  if (
    !/^(default|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})#id$/.test(
      segment,
    )
  )
    throw new StartValuesError(
      "The agent's credentials file signs in as no agent in agents/ of the Pod the pod start value names. Check pod (or KP_POD) and the agent.",
    );
  // A classification the Pod does not name the same way counts as a
  // difference, a missing one included (specification 1.2).
  const preferences = await readPreferences(session.fetch, appFolder);
  const local = values.classification;
  const pod = preferences.classification;
  const classifierMismatch =
    local.endpoint === undefined ||
    local.model === undefined ||
    local.endpoint !== pod.endpoint ||
    local.model !== pod.model;

  // The calls still running, so that a shutdown on the end of standard
  // input can wait for them.
  const running = new Set<Promise<unknown>>();
  // A failed renewal turns every call into own-pod-unreachable; the
  // person learns why on standard error, once per failure, by its code
  // only, since its message names files of the machine.
  let reported: unknown;
  const reportRenewal = () => {
    const failure = session.renewalError;
    if (failure === undefined || failure === reported) {
      reported = failure;
      return;
    }
    reported = failure;
    const code = failure instanceof SignInError ? failure.code : "failed";
    log?.(
      `signing in again as the agent failed (${code}); if its credentials were deleted, run kp agent add --default.`,
    );
  };
  const track = <T>(call: Promise<T>): Promise<T> => {
    running.add(call);
    void call
      .finally(() => {
        running.delete(call);
        reportRenewal();
      })
      .catch(() => {});
    return call;
  };

  const server = createMemoryServer({
    remember: (content) =>
      track(
        remember(
          {
            fetch: session.fetch,
            appFolder,
            agent: session.webId,
            classifier: placeholderClassifier,
            classifierMismatch,
          },
          content,
        ),
      ),
    // recall checks the arguments itself and carries the warnings of
    // the start in its result.
    recall: (args) =>
      track(
        recall(args as unknown as RecallInput, {
          fetch: session.fetch,
          memory: `${appFolder}memory/`,
          settings: preferences.settings,
          warnings: preferences.warnings,
        }),
      ),
    recallSettings: preferences.settings,
    startWarnings: preferences.warnings,
  });
  // `close` ends the agent's session; the caller closes the server.
  return {
    server,
    close: () => session.close(),
    idle: async () => {
      await Promise.allSettled([...running]);
    },
  };
}
