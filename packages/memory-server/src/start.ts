// Starting the memory server (specification 1.4, "User settings";
// ADR-0039): sign in as the agent, read the preferences document once,
// compare its classification with the start values, and build the
// server with the model of task 5.2 as its classifier (ADR-0056).
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  modelChecker,
  modelClassifier,
  promote,
  readPreferences,
  recall,
  remember,
  sourcesOf,
  type RecallInput,
} from "@knowledge-pods/memory";
import {
  checkAddress,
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
  /**
   * The call of the model: `KP_CLASSIFICATION_KEY` (a variable only,
   * specification 1.5), and the fetch, by default the global one, never
   * the agent's session, whose token the endpoint must not see.
   */
  classification?: { key?: string | undefined; fetch?: typeof fetch };
}

// Two endpoints, compared as the URL parser writes them; a value that
// cannot be parsed, or none, counts as differing (specification 1.4).
const sameEndpoint = (a: string | undefined, b: string | undefined) =>
  a !== undefined &&
  b !== undefined &&
  URL.canParse(a) &&
  URL.canParse(b) &&
  new URL(a).href === new URL(b).href;

/** The Pod's root as a URL ending with a slash, or a StartValuesError. */
function podRoot(pod: string | undefined): URL {
  if (pod === undefined)
    throw new StartValuesError(
      "No Pod is configured: set it with kp config set pod, or KP_POD.",
    );
  // Memory and tokens travel to the Pod: the rule of the start values
  // (signin, specification 1.5), the same the command line applies.
  const root = new URL(checkAddress("pod", pod));
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  return root;
}

export async function startMemoryServer({
  values,
  signIn,
  log,
  classification,
}: StartOptions): Promise<{
  server: Server;
  close: () => Promise<void>;
  idle: () => Promise<void>;
}> {
  const appFolder = new URL("knowledge-pods/", podRoot(values.pod)).href;
  const session = await signIn(values.credentials);
  try {
    return await afterSignIn(session, values, appFolder, log, classification);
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
  call: StartOptions["classification"],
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
    !sameEndpoint(local.endpoint, pod.endpoint) ||
    local.model === undefined ||
    local.model !== pod.model;
  // Built from the values of this machine; while they differ from the
  // Pod's, `remember` calls no model (option A), so it is never called.
  const model = {
    endpoint: local.endpoint ?? "",
    model: local.model ?? "",
    key: call?.key,
    fetch: call?.fetch ?? globalThis.fetch,
    ...(log === undefined ? {} : { log }),
  };
  const classifier = modelClassifier(model);
  // The check before a write calls the same endpoint and model (task
  // 5.3), and like the classifier only while the Pod agrees.
  const checker = modelChecker(model);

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
    agent: session.webId,
    remember: (content, asking) =>
      track(
        remember(
          {
            fetch: session.fetch,
            appFolder,
            agent: session.webId,
            classifier,
            checker,
            classifierMismatch,
            asking,
            ...(log === undefined ? {} : { log }),
          },
          content,
        ),
      ),
    // recall checks the arguments itself and carries the warnings of
    // the start in its result.
    // The Pods of others come from the source list, read on every call,
    // so that a contact removed from it is not read on the next one
    // (ADR-0055; specification 1.4).
    recall: (args) =>
      track(
        (async () => {
          const sources = await sourcesOf(
            session.fetch,
            appFolder,
            session.webId,
          );
          return recall(args as unknown as RecallInput, {
            fetch: session.fetch,
            memory: `${appFolder}memory/`,
            settings: preferences.settings,
            warnings: sources.unusable
              ? [...preferences.warnings, "sources-unusable"]
              : preferences.warnings,
            agent: session.webId,
            own: sources.own,
            others: sources.others,
          });
        })(),
      ),
    promote: (args, asking) =>
      track(
        promote(
          {
            fetch: session.fetch,
            appFolder,
            checker,
            classifierMismatch,
            agent: session.webId,
            asking,
            ...(log === undefined ? {} : { log }),
          },
          args,
        ),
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
