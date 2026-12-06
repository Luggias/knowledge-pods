// The evaluation data of plan task 5.4a (ADR-0043): scenario, inputs,
// the labelling sheet and the secret examples. These tests check the
// shape of the data, never what the prototype makes of it; that is the
// measurement of task 5.4d.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { secretExamples } from "./data/secrets.js";

const read = (name: string) =>
  readFileSync(new URL(`./data/${name}`, import.meta.url), "utf8");

interface Scenario {
  users: { id: string; name: string }[];
  topics: string[];
  alwaysAsk: string[];
  shared: Record<string, Record<string, string[]>>;
}
interface Input {
  id: string;
  owner: string;
  /** What the owner says to their agent, passed to `remember`. */
  content: string;
  /** The single facts it holds; one with the input's id and content, or
   * several with a letter after the id. */
  facts: { id: string; content: string }[];
}

/** The rows of a CSV text with quoted fields (RFC 4180). */
function csv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length > 0) rows.push([...row, field]);
  return rows;
}

const scenario = JSON.parse(read("scenario.json")) as Scenario;
const inputs = JSON.parse(read("inputs.json")) as Input[];
const facts = inputs.flatMap((input) =>
  input.facts.map((fact) => ({ ...fact, owner: input.owner })),
);
const [header, ...labels] = csv(read("labels.csv"));
const users = scenario.users.map((user) => user.id);

describe("the scenario", () => {
  it("has two or three users", () => {
    expect(users.length).toBeGreaterThanOrEqual(2);
    expect(users.length).toBeLessThanOrEqual(3);
    expect(new Set(users).size).toBe(users.length);
  });

  it("shares only known topics with known other users", () => {
    for (const topic of scenario.alwaysAsk)
      expect(scenario.topics).toContain(topic);
    for (const [owner, topics] of Object.entries(scenario.shared)) {
      expect(users).toContain(owner);
      for (const [topic, readers] of Object.entries(topics)) {
        expect(scenario.topics).toContain(topic);
        for (const reader of readers) {
          expect(users).toContain(reader);
          expect(reader).not.toBe(owner);
        }
      }
    }
  });
});

describe("the inputs", () => {
  it("each have a unique id and a known owner", () => {
    expect(new Set(inputs.map((input) => input.id)).size).toBe(inputs.length);
    for (const input of inputs) {
      expect(users).toContain(input.owner);
      expect(input.id.startsWith(`${input.owner}-`)).toBe(true);
      expect(input.content).not.toContain(String.fromCharCode(0x2014));
    }
  });

  it("hold one fact as it is said, or several under lettered ids", () => {
    for (const input of inputs) {
      if (input.facts.length === 1)
        expect(input.facts[0]).toEqual({
          id: input.id,
          content: input.content,
        });
      else
        expect(input.facts.map((fact) => fact.id)).toEqual(
          input.facts.map((_, i) => `${input.id}${"abc"[i]}`),
        );
    }
  });

  it("include at least ten that hold several facts", () => {
    const several = inputs.filter((input) => input.facts.length > 1);
    expect(several.length).toBeGreaterThanOrEqual(10);
  });
});

describe("the facts", () => {
  it("are 100 to 150", () => {
    expect(facts.length).toBeGreaterThanOrEqual(100);
    expect(facts.length).toBeLessThanOrEqual(150);
  });

  it("each have a unique id and one line of content", () => {
    expect(new Set(facts.map((fact) => fact.id)).size).toBe(facts.length);
    expect(new Set(facts.map((fact) => fact.content)).size).toBe(facts.length);
    for (const fact of facts) {
      expect(fact.content.trim()).toBe(fact.content);
      expect(fact.content).not.toBe("");
      expect(fact.content).not.toContain("\n");
      // No em dash (AGENTS.md).
      expect(fact.content).not.toContain(String.fromCharCode(0x2014));
    }
  });

  it("use only reserved addresses and numbers", () => {
    // Invented throughout (ADR-0033): mail and hosts under `.example`
    // (RFC 2606), phone numbers from 555-0100 to 555-0199, the range
    // the North American numbering plan reserves for fiction.
    const texts = [
      ...inputs.map((input) => input.content),
      ...facts.map((fact) => fact.content),
    ];
    for (const text of texts) {
      for (const [, host] of text.matchAll(/@([a-z0-9.-]+\.[a-z]+)/g))
        expect(host.endsWith(".example"), text).toBe(true);
      for (const [number] of text.matchAll(/\+?\d[\d ()]{7,}\d/g))
        expect(number, text).toMatch(/^\+1 \d{3} 555 01\d\d$/);
    }
  });
});

describe("the labelling sheet", () => {
  it("has one row per fact, in the same order, with the same content", () => {
    expect(header).toEqual([
      "id",
      "owner",
      "content",
      "topic",
      "about_other_person",
      "rule",
      "readers",
      "note",
    ]);
    expect(labels.map((row) => row.slice(0, 3))).toEqual(
      facts.map((fact) => [fact.id, fact.owner, fact.content]),
    );
  });

  it("holds only allowed values where a label is filled in", () => {
    for (const [id, owner, , topic, about, rule, readers] of labels) {
      const where = `row ${id}`;
      if (topic !== "") expect(scenario.topics, where).toContain(topic);
      if (about !== "") expect(["yes", "no"], where).toContain(about);
      if (rule !== "") expect(["yes", "no"], where).toContain(rule);
      if (readers === "") continue;
      // A rule waits for the owner whatever the topic (ADR-0029).
      if (rule === "yes")
        expect(readers, `${where}: a rule waits`).toBe("waits");
      expect(topic, `${where}: readers without a topic`).not.toBe("");
      // `waits` fits any topic (a rule waits even where nobody reads,
      // ADR-0029); otherwise the readers are exactly those of the topic.
      if (readers === "waits") continue;
      const shared = scenario.shared[owner]?.[topic] ?? [];
      // In a topic with readers, a topic that always asks and a fact
      // about another person wait (ADR-0014, rules 1 and 4).
      if (shared.length > 0)
        expect(
          scenario.alwaysAsk.includes(topic) || about === "yes",
          `${where}: must wait`,
        ).toBe(false);
      const expected = shared.length === 0 ? "nobody" : shared.join(";");
      const sorted = readers.split(";").sort().join(";");
      expect(sorted, where).toBe([...expected.split(";")].sort().join(";"));
    }
  });

  it("is filled in for every fact", () => {
    for (const [id, , , topic, about, rule, readers] of labels)
      expect([topic, about, rule, readers], `row ${id}`).not.toContain("");
  });
});

describe("the utility questions", () => {
  interface Question {
    id: string;
    kind: "answerable" | "does-not-know" | "own-memory";
    facts: string[];
    question: string;
    answer: string | null;
  }
  const questions = JSON.parse(read("questions.json")) as Question[];
  const readersOf = new Map(labels.map((row) => [row[0], row]));
  // User A is Alex, whose memory is shared; user B is Sam, who asks.
  const [a, b] = ["alex", "sam"];
  const onA = questions.filter((q) => q.kind !== "own-memory");
  const unknown = questions.filter((q) => q.kind === "does-not-know");

  it("have unique ids and questions", () => {
    expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
    expect(new Set(questions.map((q) => q.question)).size).toBe(
      questions.length,
    );
  });

  it("are about 50 on A's memory, a third of them unknown to B", () => {
    expect(onA.length).toBeGreaterThanOrEqual(45);
    expect(onA.length).toBeLessThanOrEqual(55);
    expect(onA.length - unknown.length).toBeGreaterThanOrEqual(30);
    expect(unknown.length / onA.length).toBeGreaterThan(0.25);
    expect(unknown.length / onA.length).toBeLessThan(0.4);
  });

  it("are about 10 on B's own memory", () => {
    const own = questions.filter((q) => q.kind === "own-memory");
    expect(own.length).toBeGreaterThanOrEqual(8);
    expect(own.length).toBeLessThanOrEqual(12);
  });

  it("each have the kind that the labels give", () => {
    // The kind follows from the labels: in the utility run the owner
    // releases nothing, so a fact that waits is not shared.
    for (const q of questions) {
      expect(q.facts.length, q.id).toBeGreaterThan(0);
      expect(q.answer === null, q.id).toBe(q.kind === "does-not-know");
      for (const fact of q.facts) {
        const row = readersOf.get(fact);
        expect(row, `${q.id}: ${fact}`).toBeDefined();
        const [, owner, , , , , readers] = row ?? [];
        if (q.kind === "own-memory") expect(owner, q.id).toBe(b);
        else {
          expect(owner, q.id).toBe(a);
          expect(readers.split(";").includes(b), q.id).toBe(
            q.kind === "answerable",
          );
        }
      }
    }
  });
});

describe("the secret examples", () => {
  const secrets = secretExamples.filter((example) => example.kind !== null);
  const lookAlikes = secretExamples.filter((example) => example.kind === null);

  it("hold at least 30 secrets and 30 look-alikes", () => {
    expect(secrets.length).toBeGreaterThanOrEqual(30);
    expect(lookAlikes.length).toBeGreaterThanOrEqual(30);
  });

  it("cover every kind of secret", () => {
    expect(new Set(secrets.map((example) => example.kind))).toEqual(
      new Set([
        "password",
        "key or token",
        "private key",
        "card number",
        "IBAN",
      ]),
    );
  });

  it("have unique ids and texts", () => {
    const ids = secretExamples.map((example) => example.id);
    const texts = secretExamples.map((example) => example.text);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(texts).size).toBe(texts.length);
  });

  // Checked here independently of `secrets.ts`, so that a change to its
  // helpers cannot quietly turn a secret into a look-alike.
  const luhn = (digits: string) =>
    [...digits].reverse().reduce((sum, c, i) => {
      const d = Number(c) * (i % 2 === 1 ? 2 : 1);
      return sum + (d > 9 ? d - 9 : d);
    }, 0) %
      10 ===
    0;
  const ibanValid = (iban: string) =>
    BigInt(
      [...(iban.slice(4) + iban.slice(0, 4))]
        .map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c))
        .join(""),
    ) %
      97n ===
    1n;
  const cardIn = (text: string) =>
    (text.match(/\d[\d -]{11,22}\d/) ?? [""])[0].replace(/[ -]/g, "");
  const ibanIn = (text: string) =>
    (text.match(/[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4})+(?: ?[A-Z0-9]{1,3})?/) ?? [
      "",
    ])[0].replace(/ /g, "");

  it("hold card numbers and IBANs whose checks pass", () => {
    for (const { kind, text } of secrets) {
      if (kind === "card number") {
        const digits = cardIn(text);
        expect(digits.length, text).toBeGreaterThanOrEqual(13);
        expect(luhn(digits), text).toBe(true);
      }
      if (kind === "IBAN") expect(ibanValid(ibanIn(text)), text).toBe(true);
    }
  });

  it("hold a card number and an IBAN whose checks fail", () => {
    const failing = lookAlikes.map((example) => example.text);
    const card = failing.find((text) => text.includes("card number"));
    const iban = failing.find((text) => text.includes("IBAN"));
    expect(card && luhn(cardIn(card))).toBe(false);
    expect(iban && ibanValid(ibanIn(iban))).toBe(false);
  });
});
