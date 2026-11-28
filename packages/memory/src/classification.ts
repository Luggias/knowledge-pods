// The classification of `remember` (task 3.2): the classifier's input
// and output, the check of what it returns, and the placeholder that
// holds every item back. Specification 1.4, "The classification";
// ADR-0013, ADR-0014, ADR-0045 and ADR-0046.
import { isTopicIdentifier } from "@knowledge-pods/core";
import { z } from "zod";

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

/** Why a fact carries the cautious values instead of the classifier's. */
export type Uncertainty =
  | "no-answer"
  | "split-unusable"
  | "fact-invalid"
  | "topic-not-in-list"
  | "no-topic";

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
  /** Null when the values are the classifier's. */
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
 * whatever cannot be used is held back with the cautious values.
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

  return facts.data.facts.map(({ content }, index) => {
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

    return {
      ...values,
      topic,
      proposedTopic: null,
      ...(occurredAt === undefined ? {} : { occurredAt }),
      uncertain: null,
    };
  });
}

/**
 * The placeholder of task 3.2 until the model of task 5.2: it never
 * answers, so every content is held back as one fact without a topic.
 */
export const placeholderClassifier: Classifier = () =>
  Promise.resolve(undefined);
