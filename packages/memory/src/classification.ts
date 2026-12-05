// The classification of `remember` (tasks 3.2 and 5.2): the
// classifier's input and output, the check of what it returns, and the
// placeholder that holds every item back. Specification 1.4, "The
// classification"; ADR-0013, ADR-0014, ADR-0045, ADR-0046 and ADR-0059.
import { isTopicIdentifier } from "@knowledge-pods/core";
import { z } from "zod";
import { cover, wordsOf } from "./sentences.js";

/** A topic the classification may choose (specification 1.2). */
export interface TopicOffer {
  identifier: string;
  label: string;
}

export interface ClassifierInput {
  content: string;
  topics: readonly TopicOffer[];
}

/**
 * Splits and classifies `content`. Returns the parsed JSON output, not
 * the response text, which `classify` checks; `undefined`, `null` or a rejection means no
 * answer. A classifier that calls an endpoint bounds the call in time
 * itself (task 5.2): `classify` waits for it.
 */
export type Classifier = (input: ClassifierInput) => Promise<unknown>;

/**
 * Why `remember` did not trust the classification of a fact, as it is
 * stored in `uncertainty` (specification 1.1, ADR-0059): the cautious
 * values instead of the classifier's, or for `close-call` the
 * classifier's values with an uncertain topic. The last two hold the
 * whole content back without a call (specification 1.4, `remember`).
 */
export type Uncertainty =
  | "no-answer"
  | "split-unusable"
  | "fact-invalid"
  | "topic-not-in-list"
  | "no-topic"
  | "not-in-content"
  | "left-out"
  | "close-call"
  | "classifier-mismatch"
  | "topic-list-unreadable";

export interface ClassifiedFact {
  content: string;
  /** Null only together with an uncertainty (ADR-0045). */
  topic: string | null;
  proposedTopic: string | null;
  memoryType: "semantic" | "episodic" | "procedural";
  occurredAt?: string;
  sensitivity: "low" | "medium" | "high";
  confidence: number;
  aboutOtherPerson: boolean;
  onwardSharing: "allowed" | "ask" | "forbidden";
  tags: string[];
  /** Null when the classification was trusted. */
  uncertain: Uncertainty | null;
}

// Not empty and not only spaces, so that no blank fact comes out of a
// split; the input of `remember` is its own to check (task 3.1).
const factContent = z.string().max(8000).regex(/\S/);

// Only the split: 1 to 20 facts, each with a usable content.
const split = z.object({
  facts: z
    .array(z.object({ content: factContent }))
    .min(1)
    .max(20),
});

// The values of one fact (specification 1.1). Keys not named here are
// dropped; `proposedTopic` is read apart, since a wrong one is dropped
// rather than failing the fact.
const factValues = z
  .object({
    content: factContent,
    topic: z.string().nullable(),
    memoryType: z.enum(["semantic", "episodic", "procedural"]),
    occurredAt: z.iso.datetime().optional(),
    sensitivity: z.enum(["low", "medium", "high"]),
    confidence: z.number().min(0).max(1),
    aboutOtherPerson: z.boolean(),
    onwardSharing: z.enum(["allowed", "ask", "forbidden"]),
    tags: z
      .array(z.string().max(40).regex(/\S/))
      .max(10)
      .refine((tags) => new Set(tags).size === tags.length),
  })
  .refine(
    (fact) => fact.occurredAt === undefined || fact.memoryType === "episodic",
  );

/** The values of a fact nobody could judge (ADR-0045, ADR-0046). */
export const cautiousFact = (
  content: string,
  uncertain: Uncertainty,
  proposedTopic: string | null = null,
): ClassifiedFact => ({
  content,
  topic: null,
  proposedTopic,
  memoryType: "semantic",
  sensitivity: "high",
  confidence: 0,
  aboutOtherPerson: true,
  onwardSharing: "forbidden",
  tags: [],
  uncertain,
});

/** One call; a failure or `null` counts as no answer (`undefined`). */
const ask = async (
  classifier: Classifier,
  input: ClassifierInput,
): Promise<unknown> => {
  try {
    return (await classifier(input)) ?? undefined;
  } catch {
    return undefined;
  }
};

/**
 * Splits and classifies `input.content` with `classifier` and checks the
 * output (specification 1.4, "The classification"). Never rejects:
 * whatever cannot be used is held back with the cautious values. Every
 * fact returned is one or more whole sentences of `input.content`, in
 * its words and in its order, and together they hold every sentence
 * with a letter or a digit (step 5).
 * `listed` names every topic of the topic list, also those not offered
 * (a pending rename), so that no proposal names one of them.
 */
export async function classify(
  classifier: Classifier,
  input: ClassifierInput,
  listed: readonly string[] = [],
): Promise<ClassifiedFact[]> {
  let output = await ask(classifier, input);
  if (output === undefined) output = await ask(classifier, input);
  if (output === undefined) return [cautiousFact(input.content, "no-answer")];

  const facts = split.safeParse(output);
  if (!facts.success) return [cautiousFact(input.content, "split-unusable")];

  const offered = new Set(input.topics.map((topic) => topic.identifier));
  // The split passed, so `output.facts` is an array of objects.
  const raw = (output as { facts: Record<string, unknown>[] }).facts;

  // Step 3, and step 6 on the facts that keep the classifier's values.
  const checked = facts.data.facts.map(({ content }, index): ClassifiedFact => {
    const fact = factValues.safeParse(raw[index]);
    if (!fact.success) return cautiousFact(content, "fact-invalid");

    const { topic, occurredAt, ...values } = fact.data;
    if (topic === null) {
      const proposed = raw[index]?.proposedTopic;
      const keep =
        isTopicIdentifier(proposed) &&
        !offered.has(proposed) &&
        !listed.includes(proposed);
      return cautiousFact(content, "no-topic", keep ? proposed : null);
    }
    if (!offered.has(topic)) return cautiousFact(content, "topic-not-in-list");

    // Any `secondTopic` but null is a close call, also one that names no
    // topic of the list or the same: the model was unsure (ADR-0013).
    const second = raw[index]?.secondTopic;
    return {
      ...values,
      topic,
      proposedTopic: null,
      ...(occurredAt === undefined ? {} : { occurredAt }),
      uncertain: second === undefined || second === null ? null : "close-call",
    };
  });

  // Steps 4 and 5: a fact not found is dropped; what no found fact
  // covers is held back in the words of the content.
  const { found, rest } = cover(
    input.content,
    checked.map((fact) => fact.content),
  );
  const kept: { start: number; fact: ClassifiedFact }[] = [];
  found.forEach((run, index) => {
    const fact = checked[index];
    if (run === null || fact === undefined) return;
    // A tag is the model's own words: kept only when each of its words
    // is a word of the fact as stored, so that it cannot carry what was
    // held back to the readers of the topic; and stored rebuilt from
    // those words, so that no spelling of the model (case, a variant
    // of a letter, an invisible character) can carry anything either.
    const words = new Set(wordsOf(run.content));
    const tags = [
      ...new Set(
        fact.tags.flatMap((tag) => {
          const own = wordsOf(tag);
          const canonical = own.join("-");
          return own.length > 0 &&
            canonical.length <= 40 &&
            own.every((word) => words.has(word))
            ? [canonical]
            : [];
        }),
      ),
    ];
    kept.push({
      start: run.start,
      fact: { ...fact, content: run.content, tags },
    });
  });
  if (kept.length === 0) return [cautiousFact(input.content, "not-in-content")];
  for (const run of rest)
    kept.push({
      start: run.start,
      fact: cautiousFact(
        run.content,
        run.touched ? "not-in-content" : "left-out",
      ),
    });
  return kept.sort((a, b) => a.start - b.start).map(({ fact }) => fact);
}

/**
 * The placeholder of task 3.2, which the model of task 5.2 replaced in
 * the memory server: it never answers, so every content is held back
 * as one fact without a topic. The demo's preparation still passes
 * it, with a mismatch, so it is never called.
 */
export const placeholderClassifier: Classifier = () =>
  Promise.resolve(undefined);
