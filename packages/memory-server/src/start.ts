// Starting the memory server (specification 1.4, "User settings";
// ADR-0039): sign in as the agent, read the preferences document once,
// compare its classification with the start values, and build the
// server. Until task 5.2 the classifier is the placeholder of task 3.2,
// which holds every item back.
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  placeholderClassifier,
  readPreferences,
  remember,
} from "@knowledge-pods/memory";
import type { SignedIn } from "@knowledge-pods/signin";
import { StartValuesError, type StartValues } from "./config.js";
import { createMemoryServer } from "./server.js";

export interface StartOptions {
  values: StartValues;
  signIn: (credentials: string) => Promise<SignedIn>;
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
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  return root;
}

export async function startMemoryServer({
  values,
  signIn,
}: StartOptions): Promise<{ server: Server; close: () => Promise<void> }> {
  if (values.webid === undefined)
    throw new StartValuesError(
      "No WebID is configured: set it with kp config set webid, or KP_WEBID.",
    );
  const appFolder = new URL("knowledge-pods/", podRoot(values.pod)).href;
  const session = await signIn(values.credentials);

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

  const server = createMemoryServer({
    remember: (content) =>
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
    startWarnings: preferences.warnings,
  });
  // `close` ends the agent's session; the caller closes the server.
  return { server, close: () => session.close() };
}
