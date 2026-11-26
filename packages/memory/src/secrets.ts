// The secret check of `remember` (specification 1.4, "The secret
// check"; ADR-0032). Fixed patterns, no model and no dependency; a match
// refuses the whole call, so every pattern is bounded.

/** The kind of secret, as the error `secret-found` names it. */
export type SecretKind =
  "password" | "key or token" | "private key" | "card number" | "IBAN";

// Not preceded by a letter, a digit or `_`.
const start = "(?<![A-Za-z0-9_])";

const patterns: [SecretKind, RegExp][] = [
  [
    "password",
    new RegExp(
      `${start}(?:password|passwort|passphrase|kennwort|pwd|pw|pin)[ \\t]*[:=][ \\t]*\\S{4,}`,
      "i",
    ),
  ],
  ["password", new RegExp(`${start}pin[ \\t:]*\\d{4,8}(?!\\d)`, "i")],
  ["key or token", new RegExp(`${start}sk-[A-Za-z0-9_-]{20,}`)],
  ["key or token", new RegExp(`${start}AKIA[A-Z0-9]{16}(?![A-Z0-9])`)],
  ["key or token", new RegExp(`${start}ghp_[A-Za-z0-9]{36}(?![A-Za-z0-9])`)],
  ["key or token", new RegExp(`${start}github_pat_[A-Za-z0-9_]{22,}`)],
  ["key or token", new RegExp(`${start}xox[bp]-[A-Za-z0-9-]{10,}`)],
  ["key or token", new RegExp(`${start}glpat-[A-Za-z0-9_-]{20,}`)],
  [
    "key or token",
    new RegExp(
      `${start}eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}`,
    ),
  ],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

/**
 * The pieces of every candidate in `text`, split at its separators:
 * a candidate starts where `run` matches and must not be followed by a
 * digit; a secret may start and end at any piece within it.
 */
function windows(text: string, run: RegExp, separator: RegExp): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(run)) {
    const pieces = match[0].split(separator);
    for (let from = 0; from < pieces.length; from += 1) {
      for (let to = from + 1; to <= pieces.length; to += 1) {
        // A window that ends inside the candidate is followed by a
        // separator, not by a digit.
        found.push(pieces.slice(from, to).join(""));
      }
    }
  }
  return found;
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// ISO 13616: the country code and check digits moved to the end,
// letters as numbers from 10, the whole modulo 97 is 1.
function passesIbanCheck(iban: string): boolean {
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const c of moved) {
    const value = /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c;
    for (const digit of value) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

const cardRun = new RegExp(`${start}\\d(?:[ -]?\\d)*(?!\\d)`, "g");
const ibanRun = new RegExp(`${start}[A-Z]{2}\\d{2}(?: ?[A-Z0-9])+(?!\\d)`, "g");

const isCard = (digits: string) =>
  digits.length >= 13 &&
  digits.length <= 19 &&
  /^[2-6]/.test(digits) &&
  passesLuhn(digits);

const isIban = (value: string) =>
  /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value) && passesIbanCheck(value);

/** The first kind of secret in `text`, or null. */
export function findSecret(text: string): SecretKind | null {
  for (const [kind, pattern] of patterns) {
    if (pattern.test(text)) return kind;
  }
  if (windows(text, cardRun, /[ -]/).some(isCard)) return "card number";
  // An IBAN starts with its country code, so only windows from the start
  // of a run count.
  for (const match of text.matchAll(ibanRun)) {
    const pieces = match[0].split(" ");
    for (let to = 1; to <= pieces.length; to += 1) {
      if (isIban(pieces.slice(0, to).join(""))) return "IBAN";
    }
  }
  return null;
}
