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
      // `_` may stand before the word (`DB_PASSWORD=`), and a quote after
      // it (`"password": "…"`), as in pasted configuration.
      `(?<![A-Za-z0-9])(?:password|passwort|passphrase|kennwort|pwd|pw|pin)["']?[ \\t]*[:=][ \\t]*\\S{4,}`,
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
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/],
];

interface Windows {
  run: RegExp;
  separator: RegExp;
  /** Windows longer than this are not built. */
  longest: number;
  /** A piece a window may start with. */
  startsWith: (piece: string) => boolean;
  /** Pieces shorter than this end a window: they belong to no secret. */
  shortest: number;
}

/**
 * Whether some window of a run in `text` passes `test`. A run is split
 * at its separators; a window starts and ends at a piece within it, so
 * it is followed by a separator or by the end of the run, never by a
 * digit. Windows longer than `longest` characters are not built, so the
 * work grows with the length of the text, not with its cube.
 */
function anyWindow(
  text: string,
  { run, separator, longest, startsWith, shortest }: Windows,
  test: (window: string) => boolean,
): boolean {
  for (const match of text.matchAll(run)) {
    const pieces = match[0].split(separator);
    for (let from = 0; from < pieces.length; from += 1) {
      if (!startsWith(pieces[from] ?? "")) continue;
      let window = "";
      for (let to = from; to < pieces.length; to += 1) {
        const piece = pieces[to] ?? "";
        if (piece.length < shortest) break;
        window += piece;
        if (window.length > longest) break;
        if (test(window)) return true;
      }
    }
  }
  return false;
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
  // Card numbers are written in groups of at least 3 digits, so shorter
  // groups (the parts of a date, a list of scores) end a window.
  const cards: Windows = {
    run: cardRun,
    separator: /[ -]/,
    longest: 19,
    startsWith: () => true,
    shortest: 3,
  };
  if (anyWindow(text, cards, isCard)) return "card number";
  // An IBAN starts with its country code and check digits and has at
  // most 34 characters; it may follow a token that looks like a start.
  const ibans: Windows = {
    run: ibanRun,
    separator: / /,
    longest: 34,
    startsWith: (piece) => /^[A-Z]{2}\d{2}/.test(piece),
    shortest: 1,
  };
  if (anyWindow(text, ibans, isIban)) return "IBAN";
  return null;
}
