// The secret check of `remember` (specification 1.4, "The secret
// check"; ADR-0032). Every secret-like value is assembled at run time
// from a prefix and a made-up rest, so that none lies in the repository;
// card numbers and IBANs are computed so that their checks pass.
import { describe, expect, it } from "vitest";
import { findSecret } from "./secrets.js";

/** `digits` with the Luhn check digit appended. */
function withLuhn(digits: string): string {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return digits + String((10 - (sum % 10)) % 10);
}

/** An IBAN of `country` and `bban` with valid check digits. */
function iban(country: string, bban: string): string {
  const numeric = (s: string) =>
    [...s]
      .map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c))
      .join("");
  const rest = BigInt(numeric(`${bban}${country}00`)) % 97n;
  const check = String(98n - rest).padStart(2, "0");
  return `${country}${check}${bban}`;
}

const groups = (s: string, sep: string) => s.match(/.{1,4}/g)?.join(sep) ?? s;
const made = (alphabet: string, length: number) =>
  Array.from(
    { length },
    (_, i) => alphabet[(i * 7 + 3) % alphabet.length],
  ).join("");
const alnum = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ234567";
const word = ["pass", "word"].join("");

const card16 = withLuhn("452301" + "123456789");
const card15 = withLuhn("37" + "123456789012");
const card13 = withLuhn("4" + "12345678901");
const card14 = withLuhn("4" + "123456789012");
const card18 = withLuhn("4" + "1234567890123456");
const germanIban = iban("DE", "370400440532013000");
const britishIban = iban("GB", "NWBK60161331926819");

const secrets: [string, string, string][] = [
  ["password", "a password after a colon", `My ${word}: Tr${"0ub4"}dor`],
  ["password", "a password after an equals sign", `pw=${"abcd1"}`],
  ["password", "a Passwort in German", `Passwort = ${"geheim12"}`],
  ["password", "a PIN with digits", `Die PIN ${"4821"} ist neu.`],
  ["password", "a PIN after a colon", `pin:${"482193"}`],
  [
    "password",
    "a variable of a config",
    `DB_${word.toUpperCase()}=${"supersecret1"}`,
  ],
  ["password", "a key in JSON", `{"${word}": "${"hunter22"}"}`],
  ["password", "a key in single quotes", `'pwd': '${"x1y2z3"}'`],
  ["password", "a passphrase", `passphrase: ${"correct horse"}`],
  ["password", "a Kennwort", `Kennwort=${"abc12345"}`],
  [
    "password",
    "a camelCase key in JSON",
    `{"db${"Password"}": "${"s3cr3tvalue"}"}`,
  ],
  [
    "password",
    "a prefixed variable in capitals",
    `PG${word.toUpperCase()}=${"supersecret1"}`,
  ],
  ["password", "a camelCase Pwd", `adminPwd: ${"x1y2z3w"}`],
  ["password", "a camelCase Pin", `userPin: ${"482193"}`],
  ["password", "a YAML value on the next line", `${word}:\n  ${"hunter22"}`],
  ["password", "a key in mixed case", `PassWord: ${"Tr0ub4dor"}`],
  ["password", "a pin in lower case with a colon", `pin: ${"4821"}`],
  ["key or token", "an sk- key", `key sk-${made(alnum, 24)} here`],
  ["key or token", "an AKIA key", `AKIA${made(upper, 16)}`],
  ["key or token", "a ghp_ token", `ghp_${made(alnum, 36)}`],
  ["key or token", "a github_pat_ token", `github_pat_${made(alnum, 30)}`],
  ["key or token", "an xoxb- token", `xoxb-${made(alnum, 12)}`],
  ["key or token", "an xoxp- token", `xoxp-${made(alnum, 12)}`],
  ["key or token", "a glpat- token", `glpat-${made(alnum, 22)}`],
  [
    "key or token",
    "a JSON Web Token",
    `eyJ${made(alnum, 12)}.${made(alnum, 14)}.${made(alnum, 16)}`,
  ],
  [
    "private key",
    "a private key block",
    `-----BEGIN ${"RSA PRIVATE"} KEY-----\n${made(alnum, 40)}`,
  ],
  [
    "private key",
    "a PGP private key block",
    `-----BEGIN ${"PGP PRIVATE"} KEY BLOCK-----\n${made(alnum, 40)}`,
  ],
  [
    "private key",
    "a private key in a JSON string",
    `{"key": "x\\n-----BEGIN ${"RSA PRIVATE"} KEY-----\\n${made(alnum, 20)}"}`,
  ],
  ["card number", "16 digits", `Card ${card16}.`],
  ["card number", "16 digits in groups of four", groups(card16, " ")],
  ["card number", "16 digits with dashes", groups(card16, "-")],
  ["card number", "16 digits followed by a year", `${card16} 2026`],
  ["card number", "15 digits", card15],
  ["card number", "13 digits beginning with 4", card13],
  ["card number", "13 digits in fours with one left over", groups(card13, " ")],
  ["card number", "14 digits in fours with two left over", groups(card14, " ")],
  ["card number", "18 digits in fours with two left over", groups(card18, "-")],
  ["IBAN", "an IBAN", `IBAN ${germanIban}`],
  ["IBAN", "an IBAN in groups of four", groups(germanIban, " ")],
  ["IBAN", "a British IBAN", britishIban],
  [
    "IBAN",
    "an IBAN after a token like a country code",
    `Ref AB12 ${groups(germanIban, " ")}`,
  ],
];

const timestamp = withLuhn("176423" + "456789"); // 13 digits, begins with 1
const failingCard =
  card16.slice(0, -1) + String((Number(card16.at(-1)) + 1) % 10);
const wrongIban = germanIban.slice(0, 2) + "00" + germanIban.slice(4);

const lookAlikes: [string, string][] = [
  ["a sentence about a password", `I forgot my ${word} yesterday.`],
  ["a password with 'is'", `The ${word} is reset monthly.`],
  ["pwd as a command", "The pwd-Befehl prints the folder."],
  ["risk-based", "We take a risk-based approach."],
  ["task-list", "See the task-list for today."],
  ["sk- too short", "We use sk-learn for this."],
  ["an order number", "Order 12345678 arrives on Monday."],
  ["a phone number", "Call +41 79 123 45 67."],
  ["an ISBN", "ISBN 978-3-16-148410-0"],
  ["a UUID", "urn:uuid:5f0c9b1e-7a24-4d83-b6f1-2e8a4c7d9035"],
  ["a date", "The release is planned for 2026-03-03."],
  ["a timestamp in milliseconds that passes Luhn", `at ${timestamp}`],
  ["16 digits failing Luhn", failingCard],
  ["an IBAN with wrong check digits", wrongIban],
  ["a card number inside a longer number", `${card16}0000`],
  // Both pass Luhn as one window of their digits.
  ["two dates separated by a space", "From 2026-01-18 2026-01-19 on."],
  ["a list of scores", "Scores: 10 23 36 49 62 75 88 12"],
  ["pin as a verb with a year", "We pin 2024 versions of our deps."],
  ["a password heading followed by text", `${word}:\nI forgot it again.`],
];

describe("findSecret", () => {
  it.each(secrets)("finds a %s: %s", (kind, _, text) => {
    expect(findSecret(text)).toBe(kind);
  });

  it.each(lookAlikes)("finds nothing in %s", (_, text) => {
    expect(findSecret(text)).toBeNull();
  });

  it("finds nothing in plain text", () => {
    expect(findSecret("The release is planned for 3 March.")).toBeNull();
  });

  it("checks 8000 characters of digits and spaces in bounded time", () => {
    // One run of 4000 single digits: every window of it would be cubic.
    const digits = Array.from({ length: 4000 }, (_, i) => String(i % 10));
    const letters = Array.from({ length: 4000 }, () => "A");
    const started = performance.now();

    findSecret(digits.join(" "));
    findSecret(`DE00 ${letters.join(" ")}`);

    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("checks the examples' own checks", () => {
    // The look-alikes rely on these, so the test fails if a helper is wrong.
    expect(timestamp).toHaveLength(13);
    expect(card16).toHaveLength(16);
    expect(card15).toHaveLength(15);
    expect(card13).toHaveLength(13);
  });
});
