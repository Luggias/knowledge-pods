// The preferences document, read when a memory server starts
// (specification 1.4, "User settings"; ADR-0039).
import {
  defaultSettings,
  parsePreferences,
  read,
  type RecallSettings,
} from "@knowledge-pods/core";

export type { RecallSettings };

export interface Preferences {
  settings: RecallSettings;
  /** As the document names them; a missing one counts as a difference. */
  classification: { endpoint?: string; model?: string };
  /** `settings-defaults` when the document was missing or invalid. */
  warnings: string[];
}

/** Reads `<kp>settings/preferences.ttl`, with the defaults on any failure. */
export async function readPreferences(
  fetchFn: typeof fetch,
  appFolder: string,
): Promise<Preferences> {
  const url = `${appFolder}settings/preferences.ttl`;
  const answer = await read(fetchFn, url, { accept: "text/turtle" });
  const parsed =
    answer.status === "ok"
      ? parsePreferences(answer.body, url)
      : ({ status: "invalid" } as const);
  if (parsed.status !== "ok")
    return {
      settings: { ...defaultSettings },
      classification: {},
      warnings: ["settings-defaults"],
    };
  return {
    settings: parsed.settings,
    classification: parsed.classification,
    warnings: [],
  };
}
