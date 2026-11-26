// The start values of the memory server (specification 1.5, "Start
// values"; ADR-0039): a local file that environment variables override.
// The agent is named by KP_AGENT in the harness's MCP configuration, and
// its credentials file lies in the same folder (ADR-0023).
import { posix, win32 } from "node:path";

export interface StartValues {
  webid?: string;
  pod?: string;
  /** The agent's local name; `default` when none is given. */
  agent: string;
  /** The agent's credentials file (ADR-0023). */
  credentials: string;
  classification: { endpoint?: string; model?: string };
}

/** A configuration the memory server cannot start with. */
export class StartValuesError extends Error {
  override name = "StartValuesError";
}

// The keys of the file and the variables that override them. `machine`
// is read only by the owner tool.
const keys = [
  ["webid", "KP_WEBID"],
  ["pod", "KP_POD"],
  ["agent", "KP_AGENT"],
  ["classification.endpoint", "KP_CLASSIFICATION_ENDPOINT"],
  ["classification.model", "KP_CLASSIFICATION_MODEL"],
] as const;

// A local name becomes a file name, so it may not leave the folder.
const localName = /^[a-z0-9][a-z0-9-]{0,39}$/;

export interface StartValuesSource {
  env: Record<string, string | undefined>;
  platform: string;
  home: string;
  /** The content of a file, or null when there is none. */
  readFile: (path: string) => string | null;
}

/** The folder of the configuration and the credentials files. */
function folder({ env, platform, home }: StartValuesSource): {
  dir: string;
  join: (...parts: string[]) => string;
} {
  if (platform === "win32") {
    const appData = env.APPDATA ?? win32.join(home, "AppData", "Roaming");
    return {
      dir: win32.join(appData, "knowledge-pods"),
      join: (...p) => win32.join(...p),
    };
  }
  return {
    dir: posix.join(home, ".config", "knowledge-pods"),
    join: (...p) => posix.join(...p),
  };
}

/** Reads the start values; throws StartValuesError on a broken file. */
export function readStartValues(source: StartValuesSource): StartValues {
  const { dir, join } = folder(source);
  const path = join(dir, "config.json");
  const content = source.readFile(path);
  let file: Record<string, unknown> = {};
  if (content !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new StartValuesError(`${path} is not JSON.`);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      throw new StartValuesError(`${path} is not a JSON object.`);
    file = parsed as Record<string, unknown>;
  }

  const values: Partial<Record<(typeof keys)[number][0], string>> = {};
  for (const [key, variable] of keys) {
    const fromFile = file[key];
    if (fromFile !== undefined && typeof fromFile !== "string")
      throw new StartValuesError(`${key} in ${path} is not text.`);
    const value = source.env[variable] ?? fromFile;
    if (value !== undefined) values[key] = value;
  }

  const agent = values.agent ?? "default";
  if (!localName.test(agent))
    throw new StartValuesError(
      "The agent's name may hold lower-case letters, digits and hyphens only.",
    );
  return {
    ...(values.webid === undefined ? {} : { webid: values.webid }),
    ...(values.pod === undefined ? {} : { pod: values.pod }),
    agent,
    credentials: join(dir, "agents", `${agent}.json`),
    classification: {
      ...(values["classification.endpoint"] === undefined
        ? {}
        : { endpoint: values["classification.endpoint"] }),
      ...(values["classification.model"] === undefined
        ? {}
        : { model: values["classification.model"] }),
    },
  };
}
