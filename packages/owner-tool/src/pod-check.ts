// What the answer of a Pod's root says about it, for step 6 of
// `kp owner login` (specification 1.5): its status, the `Link` header
// (RFC 8288; the Solid Protocol marks a storage with the type
// pim:Storage) and the `WAC-Allow` header (Web Access Control: the modes
// the signed-in user holds). The server sets all three, so the check
// catches mistakes on an honest server, not a server that lies.

export type PodRootVerdict =
  | { status: "ok" }
  | { status: "pod-not-found" }
  | { status: "pod-not-root" }
  | { status: "pod-not-yours" }
  | { status: "login-check-failed"; httpStatus: number };

const storage = "http://www.w3.org/ns/pim/space#Storage";

// Splits a header at a separator that is neither inside <...> nor inside
// a quoted string.
function split(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let angle = false;
  let quote = false;
  for (const char of text) {
    if (char === '"' && !angle) quote = !quote;
    else if (char === "<" && !quote) angle = true;
    else if (char === ">" && !quote) angle = false;
    if (char === separator && !angle && !quote) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts;
}

const unquote = (value: string) => {
  const trimmed = value.trim();
  return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
    ? trimmed.slice(1, -1)
    : trimmed;
};

// The target addresses of the links whose relations include `type`.
function typesOf(link: string): string[] {
  const types: string[] = [];
  for (const value of split(link, ",")) {
    const [target = "", ...parameters] = split(value, ";");
    const address = /^\s*<([^>]*)>\s*$/.exec(target)?.[1];
    if (address === undefined) continue;
    for (const parameter of parameters) {
      const sign = parameter.indexOf("=");
      if (sign < 0) continue;
      if (parameter.slice(0, sign).trim().toLowerCase() !== "rel") continue;
      const relations = unquote(parameter.slice(sign + 1))
        .toLowerCase()
        .split(/\s+/);
      if (relations.includes("type")) types.push(address);
    }
  }
  return types;
}

// The modes of the `user` group, or null when the header names none.
function userModes(allow: string): string[] | null {
  for (const part of split(allow, ",")) {
    const sign = part.indexOf("=");
    if (sign < 0) continue;
    if (part.slice(0, sign).trim().toLowerCase() !== "user") continue;
    return unquote(part.slice(sign + 1))
      .toLowerCase()
      .split(/\s+/)
      .filter((mode) => mode !== "");
  }
  return null;
}

/**
 * Whether the answer of a Pod's root, asked with HEAD as the person,
 * shows the person's own Pod: 200, the type pim:Storage, and `control`
 * for the user in WAC-Allow; a server that sends no WAC-Allow is judged
 * by the first two.
 */
export function podRootVerdict(
  status: number,
  link: string | null,
  allow: string | null,
): PodRootVerdict {
  if (status === 404) return { status: "pod-not-found" };
  if (status !== 200)
    return { status: "login-check-failed", httpStatus: status };
  if (!typesOf(link ?? "").includes(storage)) return { status: "pod-not-root" };
  if (allow === null) return { status: "ok" };
  const modes = userModes(allow);
  return modes?.includes("control") === true
    ? { status: "ok" }
    : { status: "pod-not-yours" };
}
