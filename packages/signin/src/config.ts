// The start values of the memory server and the command line
// (specification 1.5, "Start values"; ADR-0039): a local file that
// environment variables override. The agent is named by KP_AGENT in the
// harness's MCP configuration, and its credentials file lies in the same
// folder (ADR-0023). `machine` names this machine's owner and agent
// credentials on the server; `kp owner login` or `kp agent add` writes
// it.
import { userInfo } from "node:os";
import { posix, win32 } from "node:path";

export interface StartValues {
  webid?: string;
  pod?: string;
  /** A random UUID naming this machine's credentials sets; file only. */
  machine?: string;
  /** The agent's local name; `default` when none is given. */
  agent: string;
  /** The agent's credentials file (ADR-0023). */
  credentials: string;
  classification: { endpoint?: string; model?: string };
  /** The chat's model for `kp app` (ADR-0062); its key is a variable only. */
  chat: { endpoint?: string; model?: string };
  /** The local speech recognition for the app's microphone. */
  speech: { endpoint?: string };
}

/** A configuration the memory server cannot start with. */
export class StartValuesError extends Error {
  override name = "StartValuesError";
}

/**
 * The home folder of the user account, not the HOME variable, for the
 * command line and the memory server alike: a variable in a project's
 * MCP configuration must not point them at another configuration and
 * credentials file, and both must read the same one.
 */
export function accountHome(
  info: () => { homedir: string } = userInfo,
): string {
  try {
    return info().homedir;
  } catch {
    throw new StartValuesError(
      "The home folder of this user account cannot be found, so the configuration cannot be read.",
    );
  }
}

// The keys of the file and the variables that override them; `machine`
// has no variable.
const keys = [
  ["webid", "KP_WEBID"],
  ["pod", "KP_POD"],
  ["agent", "KP_AGENT"],
  ["classification.endpoint", "KP_CLASSIFICATION_ENDPOINT"],
  ["classification.model", "KP_CLASSIFICATION_MODEL"],
  ["chat.endpoint", "KP_CHAT_ENDPOINT"],
  ["chat.model", "KP_CHAT_MODEL"],
  ["speech.endpoint", "KP_SPEECH_ENDPOINT"],
] as const;

// The machine becomes part of a name on the server and of the names
// `kp owner login` deletes there, so it is exactly a UUID.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A local name becomes a file name, so it may not leave the folder.
const localName = /^[a-z0-9][a-z0-9-]{0,39}$/;
// Names Windows keeps for devices; refused everywhere, so that a name
// made on one system works on every other (specification 1.3).
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

export interface StartValuesSource {
  env: Record<string, string | undefined>;
  platform: string;
  home: string;
  /** The content of a file, or null when there is none. */
  readFile: (path: string) => string | null;
}

export interface StartValuesTarget extends StartValuesSource {
  writeFile: (path: string, content: string) => void;
}

/** The folder of the configuration and the credentials files. */
function folder({ env, platform, home }: StartValuesSource): {
  dir: string;
  join: (...parts: string[]) => string;
} {
  // A folder that is not absolute would be read relative to wherever the
  // harness starts the server, for example a cloned repository.
  const absolute = (path: string, name: string) => {
    const isAbsolute =
      platform === "win32" ? win32.isAbsolute : posix.isAbsolute;
    if (path === "" || !isAbsolute(path))
      throw new StartValuesError(`The ${name} folder is not an absolute path.`);
    return path;
  };
  if (platform === "win32") {
    const appData =
      env.APPDATA === undefined || env.APPDATA === ""
        ? win32.join(absolute(home, "home"), "AppData", "Roaming")
        : absolute(env.APPDATA, "APPDATA");
    return {
      dir: win32.join(appData, "knowledge-pods"),
      join: (...p) => win32.join(...p),
    };
  }
  return {
    dir: posix.join(absolute(home, "home"), ".config", "knowledge-pods"),
    join: (...p) => posix.join(...p),
  };
}

// The configuration file as an object, or an empty one when there is
// none; throws StartValuesError on a broken file.
function readFileObject(source: StartValuesSource): {
  path: string;
  file: Record<string, unknown>;
  dir: string;
  join: (...parts: string[]) => string;
} {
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
  return { path, file, dir, join };
}

/** Reads the start values; throws StartValuesError on a broken file. */
export function readStartValues(source: StartValuesSource): StartValues {
  const { path, file, dir, join } = readFileObject(source);

  const values: Partial<Record<(typeof keys)[number][0], string>> = {};
  for (const [key, variable] of keys) {
    const fromFile = file[key];
    if (fromFile !== undefined && typeof fromFile !== "string")
      throw new StartValuesError(`${key} in ${path} is not text.`);
    // A variable set to nothing, as MCP configurations often leave one,
    // counts as not set.
    const fromEnv = source.env[variable];
    const value = fromEnv === undefined || fromEnv === "" ? fromFile : fromEnv;
    if (value !== undefined) values[key] = value;
  }
  // The WebID, the Pod and the endpoint as the URL parser writes them,
  // the form the profile, the token, the keychain and the preferences in
  // the Pod use; a value that is no URL is left for the reader to report.
  for (const key of [
    "webid",
    "pod",
    "classification.endpoint",
    "chat.endpoint",
    "speech.endpoint",
  ] as const) {
    const value = values[key];
    if (value !== undefined && URL.canParse(value))
      values[key] = new URL(value).href;
  }

  const machine = file.machine;
  if (
    machine !== undefined &&
    (typeof machine !== "string" || !uuid.test(machine))
  )
    throw new StartValuesError(`machine in ${path} is no UUID.`);

  const agent = values.agent ?? "default";
  if (!localName.test(agent) || reserved.test(agent))
    throw new StartValuesError(
      "The agent's name may hold lower-case letters, digits and hyphens only.",
    );
  return {
    ...(values.webid === undefined ? {} : { webid: values.webid }),
    ...(values.pod === undefined ? {} : { pod: values.pod }),
    ...(machine === undefined ? {} : { machine }),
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
    chat: {
      ...(values["chat.endpoint"] === undefined
        ? {}
        : { endpoint: values["chat.endpoint"] }),
      ...(values["chat.model"] === undefined
        ? {}
        : { model: values["chat.model"] }),
    },
    speech:
      values["speech.endpoint"] === undefined
        ? {}
        : { endpoint: values["speech.endpoint"] },
  };
}

/**
 * Writes this machine's name into the configuration file, keeping every
 * other key; the first `kp owner login` chooses it (specification 1.5).
 */
export function writeMachine(target: StartValuesTarget, machine: string): void {
  if (!uuid.test(machine))
    throw new StartValuesError("The machine is no UUID.");
  const { path, file } = readFileObject(target);
  target.writeFile(path, `${JSON.stringify({ ...file, machine }, null, 2)}\n`);
}

/**
 * The credentials file of an agent by its local name (ADR-0023), in the
 * folder of the configuration, whatever KP_AGENT names.
 */
export function credentialsPath(
  source: StartValuesSource,
  name: string,
): string {
  if (!localName.test(name) || reserved.test(name))
    throw new StartValuesError(
      "The agent's name may hold lower-case letters, digits and hyphens only.",
    );
  const { dir, join } = folder(source);
  return join(dir, "agents", `${name}.json`);
}

/** The keys of the configuration file (specification 1.5). */
export const startValueKeys = [
  "webid",
  "pod",
  "agent",
  "classification.endpoint",
  "classification.model",
  "chat.endpoint",
  "chat.model",
  "speech.endpoint",
  "machine",
] as const;
export type StartValueKey = (typeof startValueKeys)[number];

const variableOf: Record<StartValueKey, string | null> = {
  webid: "KP_WEBID",
  pod: "KP_POD",
  agent: "KP_AGENT",
  "classification.endpoint": "KP_CLASSIFICATION_ENDPOINT",
  "classification.model": "KP_CLASSIFICATION_MODEL",
  "chat.endpoint": "KP_CHAT_ENDPOINT",
  "chat.model": "KP_CHAT_MODEL",
  "speech.endpoint": "KP_SPEECH_ENDPOINT",
  machine: null,
};

// Characters Turtle does not allow in an IRI (IRIREF), and that the URL
// parser lets through: the endpoint is written as one into the Pod. The
// rule of core's iri.ts, which owner-tool uses.
const notInIri = /[\u0000-\u0020<>"{}|^`\\]/;

const addressName = {
  webid: "The WebID",
  pod: "The Pod",
  "classification.endpoint": "The classification endpoint",
  "chat.endpoint": "The chat's endpoint",
  "speech.endpoint": "The speech recognition's endpoint",
} as const;

/**
 * Checks an address of the start values and gives it as the URL parser
 * writes it: https, or http on this machine only, since the person's
 * token, password or the content to classify go there (specification
 * 1.3, 1.5); no user name or password; a Pod also no query or fragment.
 * The message never names the value, which may hold a secret.
 */
export function checkAddress(
  key: keyof typeof addressName,
  value: string,
): string {
  const name = addressName[key];
  const parsed = URL.canParse(value) ? new URL(value) : null;
  const local =
    parsed !== null &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (
    parsed === null ||
    !(parsed.protocol === "https:" || (parsed.protocol === "http:" && local))
  )
    throw new StartValuesError(
      `${name} must be an https address (http only on this machine).`,
    );
  // After normalising, `?` and `#` are only delimiters; the parser
  // reports an empty query or fragment as none but keeps the sign.
  if (
    parsed.username !== "" ||
    parsed.password !== "" ||
    // A Pod's root has neither; an endpoint's query or fragment could
    // hold a key, and the endpoint lies in the Pod's preferences, which
    // every agent reads (ADR-0039). The same rule as in core's iri.ts.
    (key !== "webid" &&
      (parsed.href.includes("?") || parsed.href.includes("#"))) ||
    (key === "classification.endpoint" && notInIri.test(parsed.href))
  )
    throw new StartValuesError(
      key === "webid"
        ? "The WebID may not hold a user name or a password."
        : `${name} may not hold a user name, a password, a query, a fragment${key === "classification.endpoint" ? " or a character an IRI cannot hold" : ""}.`,
    );
  return parsed.href;
}

export interface StartValueReport {
  /** The key in the file; null for a value that is a variable only. */
  key: StartValueKey | null;
  variable: string | null;
  from: "file" | "variable" | "default" | "missing";
  /** A reader could not use the value; it is then not shown. */
  invalid?: true;
  /** The value as it is used; null when missing, invalid or secret. */
  value: string | null;
}

/**
 * Every start value and where it comes from, for `kp config show`
 * (specification 1.5). The key of the classification is a variable
 * only and a secret: only whether it is set (ADR-0013). Throws
 * StartValuesError on a broken file, as reading does.
 */
export function describeStartValues(source: StartValuesSource): {
  file: string;
  values: StartValueReport[];
} {
  const used = readStartValues(source);
  const { path, file } = readFileObject(source);
  const set = (variable: string | null) =>
    variable !== null &&
    source.env[variable] !== undefined &&
    source.env[variable] !== "";
  const usedValue: Record<StartValueKey, string | undefined> = {
    webid: used.webid,
    pod: used.pod,
    agent: used.agent,
    "classification.endpoint": used.classification.endpoint,
    "classification.model": used.classification.model,
    "chat.endpoint": used.chat.endpoint,
    "chat.model": used.chat.model,
    "speech.endpoint": used.speech.endpoint,
    machine: used.machine,
  };
  const values: StartValueReport[] = startValueKeys.map((key) => {
    const variable = variableOf[key];
    const value = usedValue[key];
    const from: StartValueReport["from"] = set(variable)
      ? "variable"
      : file[key] !== undefined
        ? "file"
        : key === "agent"
          ? "default"
          : "missing";
    // A value that a reader could not use is marked; an address may hold
    // a user name and a password, and is never shown (specification 1.5).
    if (
      from !== "missing" &&
      value !== undefined &&
      (key === "classification.model" || key === "chat.model")
    ) {
      try {
        checkStartValue(key, value);
      } catch {
        return { key, variable, from, invalid: true, value: null };
      }
    }
    if (
      from !== "missing" &&
      value !== undefined &&
      (key === "webid" ||
        key === "pod" ||
        key === "classification.endpoint" ||
        key === "chat.endpoint" ||
        key === "speech.endpoint")
    ) {
      try {
        checkAddress(key, value);
      } catch {
        return { key, variable, from, invalid: true, value: null };
      }
    }
    return {
      key,
      variable,
      from,
      value: from === "missing" ? null : (value ?? null),
    };
  });
  values.push({
    key: null,
    variable: "KP_CLASSIFICATION_KEY",
    from: set("KP_CLASSIFICATION_KEY") ? "variable" : "missing",
    value: null,
  });
  values.push({
    key: null,
    variable: "KP_CHAT_KEY",
    from: set("KP_CHAT_KEY") ? "variable" : "missing",
    value: null,
  });
  return { file: path, values };
}

// A control character, including tab and line breaks.
const control = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * Writes one start value into the configuration file, keeping every
 * other key, and gives the value as written (`kp config set`,
 * specification 1.5). Refuses any key not in the table, and a value
 * that the readers could not use; then nothing is written.
 */
export function writeStartValue(
  target: StartValuesTarget,
  key: string,
  value: string,
): string {
  const checked = checkStartValue(key, value);
  const { path, file } = readFileObject(target);
  target.writeFile(
    path,
    `${JSON.stringify({ ...file, [key]: checked }, null, 2)}\n`,
  );
  return checked;
}

/** The path of the configuration file (specification 1.5). */
export function configFilePath(source: StartValuesSource): string {
  const { dir, join } = folder(source);
  return join(dir, "config.json");
}

/** The variable that overrides a key, or null (`machine`). */
export function startValueVariable(key: StartValueKey): string | null {
  return variableOf[key];
}

/** Whether `key` is a key of the configuration file. */
export function isStartValueKey(key: string): key is StartValueKey {
  return (startValueKeys as readonly string[]).includes(key);
}

/**
 * Checks a start value as `writeStartValue` would write it, without
 * writing; gives it in the form written. Throws StartValuesError.
 */
export function checkStartValue(key: string, value: string): string {
  if (!isStartValueKey(key))
    throw new StartValuesError(
      `Unknown key. The keys are ${startValueKeys.join(", ")}; the key of the classification is a variable only (KP_CLASSIFICATION_KEY).`,
    );
  switch (key) {
    case "webid":
    case "pod":
    case "classification.endpoint":
    case "chat.endpoint":
    case "speech.endpoint":
      return checkAddress(key, value);
    case "agent":
      if (!localName.test(value) || reserved.test(value))
        throw new StartValuesError(
          "The agent's name may hold lower-case letters, digits and hyphens only.",
        );
      return value;
    case "machine":
      if (!uuid.test(value))
        throw new StartValuesError("The machine is no UUID.");
      return value;
    case "classification.model":
    case "chat.model": {
      const model = value.trim();
      if (model === "" || control.test(model))
        throw new StartValuesError(
          "The model's name must be one line of text, not empty.",
        );
      return model;
    }
  }
}
