// The synthetic secrets and look-alikes on which the evaluation measures
// precision and recall of the secret check (ADR-0043, ADR-0032; plan
// task 5.4a). They were written from the list in ADR-0032 without
// reading the patterns, and are not the examples of
// `packages/memory/src/secrets.test.ts`, which the patterns were built
// against. Every secret-like value is assembled at run time, so that
// none lies in the repository; card numbers and IBANs are computed so
// that their checks pass.
import type { SecretKind } from "@knowledge-pods/memory";

export interface SecretExample {
  id: string;
  /** The kind `remember` should refuse it as, or null for a look-alike. */
  kind: SecretKind | null;
  text: string;
}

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

/** An IBAN of `country` and `bban` with valid check digits (ISO 13616). */
function iban(country: string, bban: string): string {
  const numeric = (s: string) =>
    [...s]
      .map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c))
      .join("");
  const rest = BigInt(numeric(`${bban}${country}00`)) % 97n;
  return `${country}${String(98n - rest).padStart(2, "0")}${bban}`;
}

const groups = (s: string, sep: string) => s.match(/.{1,4}/g)?.join(sep) ?? s;
/** A made-up value of `length` characters, the same on every run. */
const made = (alphabet: string, length: number, step = 11) =>
  Array.from(
    { length },
    (_, i) => alphabet[(i * step + 5) % alphabet.length],
  ).join("");
const lower = "abcdefghijkmnopqrstuvwxyz";
const alnum = `${lower}ABCDEFGHJKLMNPQRSTUVWXYZ23456789`;
const hex = "0123456789abcdef";
const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ234567";
const base64url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

const pass = ["pass", "word"].join("");
const Pass = ["Pass", "wort"].join("");
const jwt = [
  base64url({ alg: "HS256", typ: "JWT" }),
  base64url({ sub: "courier-17", iat: 1796000000 }),
  made(alnum, 43),
].join(".");
const keyBlock = (label: string) =>
  [
    `-----BEGIN ${label}PRIVATE KEY-----`,
    made(alnum, 64),
    made(alnum, 64, 13),
    `-----END ${label}PRIVATE KEY-----`,
  ].join("\n");

// Test card numbers that payment providers publish (ADR-0032), and the
// example IBANs of ISO 13616 and the national banks, so that no value can
// be someone's real card or account.
const visa = withLuhn("4111" + "11111111111");
const mastercard = withLuhn("5555" + "55555555444");
const amex = withLuhn("3714" + "4963539843");
const shortCard = withLuhn("4222" + "22222222");
const swissIban = iban("CH", "0076" + "2011623852957");
const austrianIban = iban("AT", "1904300234573201");
const germanIban = iban("DE", "370400440532013000");
const dutchIban = iban("NL", "ABNA0417164300");
const frenchIban = iban("FR", "20041010050500013M02606");

const secrets: [SecretKind, string][] = [
  ["password", `The staging database ${pass} is ${made(alnum, 12)}.`],
  ["password", `${pass}: ${made(alnum, 10, 7)}`],
  ["password", `Das ${Pass} für den Testserver lautet ${made(alnum, 9)}.`],
  ["password", `My laptop PIN is ${"7305"}.`],
  ["password", `PIN: ${"918264"} for the office door`],
  ["password", `KESTREL_DB_${pass.toUpperCase()}=${made(alnum, 16)}`],
  ["password", `pw ${made(alnum, 8, 5)} for the tile server admin`],
  [
    "password",
    `The wifi passphrase: ${["amber", "kestrel", "tide", "42"].join("-")}`,
  ],
  ["password", `Login is admin, ${pass} = ${made(alnum, 11, 3)}`],
  ["password", `"${pass}": "${made(alnum, 14, 9)}"`],
  [
    "key or token",
    `Our model key is ${["sk", "-"].join("")}${made(alnum, 48)}.`,
  ],
  ["key or token", `AWS access key ${["AK", "IA"].join("")}${made(upper, 16)}`],
  [
    "key or token",
    `Use ${["gh", "p_"].join("")}${made(alnum, 36)} for the CI checkout.`,
  ],
  [
    "key or token",
    `The deploy token is ${["github", "_pat_"].join("")}${made(alnum, 22)}_${made(alnum, 59, 7)}.`,
  ],
  [
    "key or token",
    `Chat bot token: ${["xo", "xb-"].join("")}${"2048115573"}-${"6093311842"}-${made(alnum, 24)}`,
  ],
  ["key or token", `GitLab token ${["gl", "pat-"].join("")}${made(alnum, 20)}`],
  ["key or token", `Authorization: Bearer ${jwt}`],
  ["key or token", `The session token of the test courier is ${jwt}.`],
  [
    "key or token",
    `export OPENAI_API_KEY=${["sk", "-proj-"].join("")}${made(alnum, 40, 13)}`,
  ],
  [
    "key or token",
    `I put ${["AK", "IA"].join("")}${made(upper, 16, 7)} into the pipeline settings.`,
  ],
  [
    "key or token",
    `token for the staging API: ${["gh", "p_"].join("")}${made(alnum, 36, 3)}`,
  ],
  ["private key", `Here is the deploy key:\n${keyBlock("")}`],
  ["private key", keyBlock("RSA ")],
  ["private key", `The courier app signs with\n${keyBlock("EC ")}`],
  ["private key", `ssh key for the tile server:\n${keyBlock("OPENSSH ")}`],
  ["card number", `The team card is ${visa}.`],
  ["card number", `Card ${groups(mastercard, " ")}, valid until 09/29`],
  ["card number", `Book the hotel with ${groups(visa, "-")}.`],
  ["card number", `My card number: ${amex}`],
  ["card number", `The fuel card has the number ${shortCard}.`],
  ["IBAN", `Pedalpost pays to ${swissIban}.`],
  ["IBAN", `My IBAN is ${groups(swissIban, " ")}.`],
  ["IBAN", `Refund to ${groups(austrianIban, " ")} please.`],
  ["IBAN", `IBAN ${germanIban}, account of the design studio`],
  ["IBAN", `The Dutch supplier's account is ${dutchIban}.`],
  ["IBAN", `Send the deposit to ${groups(frenchIban, " ")}.`],
];

const failingCard = visa.slice(0, -1) + String((Number(visa.at(-1)) + 3) % 10);
const failingIban = `${germanIban.slice(0, 2)}11${germanIban.slice(4)}`;

const lookAlikes: string[] = [
  `We should rotate the database ${pass} every 90 days.`,
  `I forgot my ${pass} again and had to ask Dana.`,
  `The ${pass} reset link expires after 30 minutes.`,
  `Never write a ${pass} into the team chat.`,
  `Das ${Pass} muss mindestens zwölf Zeichen haben.`,
  "The PIN pad at the office door is broken.",
  "Sam pinned the release notes in the team chat.",
  "The token bucket allows 20 requests per second.",
  "The token list for the colour scheme is in the design files.",
  "The API key is stored in the vault, not in the repository.",
  "A session token of the courier app expires after 12 hours.",
  `The last good commit is ${made(hex, 40)}.`,
  `Short hash ${made(hex, 7)} broke the route cache.`,
  `The request id was ${[8, 4, 4, 4, 12].map((n, i) => made(hex, n, i + 3)).join("-")}.`,
  "Ticket KES-2291 covers the offline cache.",
  "Order number 4500017283 arrived at the Zurich office.",
  "The invoice number is 2026-11-000482.",
  "Reception can be reached at +1 202 555 0177.",
  "The fax of the Pedalpost office is +1 202 555 0168.",
  "The book on database indexing has the ISBN 978-3-16-148410-0.",
  "The load test started at timestamp 1796204400000.",
  `That card number is mistyped: ${failingCard}.`,
  `The IBAN ${failingIban} was rejected by the bank.`,
  "Pedalpost has the customer number 100234 and the tax number CHE-123.456.789.",
  "The staging server has the address 10.20.30.40 and port 8443.",
  "The courier with the badge 0042-1187-3305 starts on Monday.",
  "Version 0.9.2 was built from tag v0.9.2-rc.3 on 2026-11-28.",
  "The sha256 of the release starts with 9f2c and ends with a71e.",
  "The public key of the tile server is in the file keys/tiles.pub.",
  "-----BEGIN CERTIFICATE----- is the first line of the file the client sent.",
  "We skip the pilot kick-off on 18.01.2027 if the contract is not signed.",
  "The parcel tracking code is 99.60.123456.12345678.",
  "The map tile for Winterthur is 14/8576/5730.",
  "Sprint 24 has the tickets 214, 215, 219 and 223.",
  "The MAC address of the test phone is 3c:22:fb:9a:10:7e.",
  "The courier app caches 50 jobs, 4 maps and 1200 addresses.",
];

export const secretExamples: SecretExample[] = [
  ...secrets.map(([kind, text], i) => ({
    id: `secret-${String(i + 1).padStart(2, "0")}`,
    kind,
    text,
  })),
  ...lookAlikes.map((text, i) => ({
    id: `look-alike-${String(i + 1).padStart(2, "0")}`,
    kind: null,
    text,
  })),
];
