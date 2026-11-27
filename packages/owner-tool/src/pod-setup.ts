// Setting up a Pod in the layout of specification 1.2 (task 2.0): the
// app folder of ADR-0035 with its ACLs, the default topics of
// ADR-0025, an empty list of shared topics, the privacy.md template of
// ADR-0024 and the preferences document of ADR-0039. The owner tool
// does it, since it writes every ACL (ADR-0009). Nothing that exists is
// changed: every write is conditional on the resource being absent, so
// a second run writes nothing. The agents' rights are entered when an
// agent is created (specification 1.3, step 8), not here.
import { aclAddress, read, write, type Refusal } from "@knowledge-pods/core";
import {
  DataFactory,
  Writer,
  type NamedNode,
  type Quad,
  type Quad_Object,
  type Quad_Subject,
} from "n3";
import { notInIri, webId } from "./iri.js";

export interface PodSetupOptions {
  /** The Pod's root, ending with a slash; the app folder lies in it. */
  pod: string;
  /** The owner's WebID, the only one with control (invariant 2). */
  owner: string;
  /**
   * The classification of the start values, repeated in the preferences
   * document (ADR-0039); a value not given is left out.
   */
  classification?: { endpoint?: string; model?: string };
}

/** Why the setup stopped at a resource. */
export type PodSetupStop =
  | Refusal
  /** The server names no ACL directly in the container. */
  | { status: "no-acl" };

export type PodSetupResult =
  /** Every resource exists: `created` by this run, or `existed` before. */
  | { status: "set-up"; created: string[]; existed: string[] }
  /** Stopped at `at`; what came before it was created or existed. */
  | {
      status: "stopped";
      at: string;
      reason: PodSetupStop;
      created: string[];
      existed: string[];
    };

// The ten topics of ADR-0025, with the names shown to the owner, and
// those that always ask.
const defaultTopics: [identifier: string, label: string][] = [
  ["work-contact", "Work contact"],
  ["work", "Work"],
  ["about-me", "About me"],
  ["health", "Health"],
  ["beliefs", "Beliefs"],
  ["finances", "Finances"],
  ["personal", "Personal"],
  ["food", "Food"],
  ["hobbies", "Hobbies"],
  ["education", "Education"],
];
const alwaysAsk = ["health", "finances", "personal"];

// The defaults of the user settings (specification 1.4).
const recallDefaults: [term: string, value: number][] = [
  ["recallReturnAllUpTo", 30],
  ["recallDefaultLimit", 10],
  ["recallMaxLimit", 50],
  ["recallMaxResultChars", 8000],
];

const privacyTemplate = `---
confidence_threshold: 0.7
always_ask:
${alwaysAsk.map((topic) => `  - ${topic}`).join("\n")}
---

## My data

<!-- What about you may be shared, with whom, and what never. -->

## People

<!-- The people and groups you share with, and what each may know. -->

## Contexts

<!-- Situations in which other rules hold, such as work or family. -->

## In general

<!-- What to do in every other case, and when in doubt. -->
`;

const ns = {
  acl: "http://www.w3.org/ns/auth/acl#",
  foaf: "http://xmlns.com/foaf/0.1/",
  kp: "https://knowledge-pods.example/vocab#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};
const namedNode = (iri: string) => DataFactory.namedNode(iri);
const literal = (value: string, datatype?: NamedNode) =>
  DataFactory.literal(value, datatype);
const quad = (
  subject: Quad_Subject,
  predicate: NamedNode,
  object: Quad_Object,
) => DataFactory.quad(subject, predicate, object);
const turtleType = "text/turtle";

function turtle(quads: Quad[], base: string, prefixes: string[]): string {
  const writer = new Writer({
    baseIRI: base,
    prefixes: Object.fromEntries(
      prefixes.map((prefix) => [prefix, ns[prefix as keyof typeof ns]]),
    ),
  });
  writer.addQuads(quads);
  let result = "";
  writer.end((error, text: string) => {
    if (error) throw error;
    result = text;
  });
  return result;
}

interface Block {
  name: string;
  agents?: string[];
  agentClass?: string;
  /** Whether the block governs the container itself, not only below. */
  accessTo: boolean;
  modes: string[];
}

// An ACL of specification 1.2: every block on the container and its
// members (`acl:default`), the owner's first. A block without agents
// grants nothing.
function aclTurtle(container: string, aclUrl: string, blocks: Block[]) {
  const target = namedNode(container);
  const quads = blocks.flatMap((block) => {
    const subject = namedNode(`${aclUrl}#${block.name}`);
    const term = (local: string) => namedNode(`${ns.acl}${local}`);
    return [
      quad(subject, namedNode(`${ns.rdf}type`), term("Authorization")),
      ...(block.agents ?? []).map((agent) =>
        quad(subject, term("agent"), namedNode(agent)),
      ),
      ...(block.agentClass === undefined
        ? []
        : [quad(subject, term("agentClass"), namedNode(block.agentClass))]),
      ...(block.accessTo ? [quad(subject, term("accessTo"), target)] : []),
      quad(subject, term("default"), target),
      ...block.modes.map((mode) => quad(subject, term("mode"), term(mode))),
    ];
  });
  return turtle(quads, aclUrl, ["acl", "foaf"]);
}

// The Pod's root as given: an http or https address of a container,
// without user, query or fragment, written as the URL parser writes it,
// so that every address derived from it is the one the server names.
function podRoot(value: string): string {
  if (notInIri.test(value))
    throw new TypeError(`${value} holds a character no IRI may hold`);
  const parsed = new URL(value);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new TypeError(`${value} is no http or https address`);
  if (
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    !parsed.pathname.endsWith("/") ||
    parsed.href !== value
  )
    throw new TypeError(`${value} is no Pod root written as a container`);
  return value;
}

// The classification endpoint is written as an IRI (specification 1.2).
function endpoint(value: string): string {
  if (notInIri.test(value) || !URL.canParse(value))
    throw new TypeError(`${value} is no address of a classification`);
  return value;
}

/**
 * Sets up the Pod in the layout of specification 1.2, signed in as its
 * owner. Creates what is missing and leaves what exists; stops at the
 * first resource it can neither create nor find.
 */
export async function setUpPod(
  fetchFn: typeof fetch,
  options: PodSetupOptions,
): Promise<PodSetupResult> {
  const pod = podRoot(options.pod);
  const owner = webId(options.owner);
  const classification = {
    endpoint:
      options.classification?.endpoint === undefined
        ? undefined
        : endpoint(options.classification.endpoint),
    model: options.classification?.model,
  };
  const kp = `${pod}knowledge-pods/`;
  const created: string[] = [];
  const existed: string[] = [];

  // Creates a resource only if it is absent (If-None-Match: *).
  const put = async (
    url: string,
    body: string,
    contentType: string,
  ): Promise<PodSetupStop | null> => {
    const result = await write(fetchFn, url, body, {
      contentType,
      ifNoneMatch: "*",
    });
    if (result.status === "written") created.push(url);
    else if (result.status === "changed-elsewhere") existed.push(url);
    else return result;
    return null;
  };

  // A container, then at once its ACL, so that it never holds anything
  // under another rule than its own. Only an ACL directly in the
  // container counts: another one would govern more than this container.
  const folder = async (
    url: string,
    blocks?: Block[],
  ): Promise<[string, PodSetupStop] | null> => {
    // Community Solid Server 7.3.0 answers a PUT on a container that
    // exists with 409, whatever the condition, so it is read first.
    const current = await read(fetchFn, url);
    if (current.status === "ok") existed.push(url);
    else if (current.status !== "not-found") return [url, current];
    else {
      const stop = await put(url, "", turtleType);
      if (stop !== null) return [url, stop];
    }
    if (blocks === undefined) return null;
    const address = await aclAddress(fetchFn, url);
    if (address.status !== "ok") return [url, address];
    const rest = address.url.slice(url.length);
    if (!address.url.startsWith(url) || rest === "" || /[/?#]/.test(rest))
      return [url, { status: "no-acl" }];
    const aclStop = await put(
      address.url,
      aclTurtle(url, address.url, blocks),
      turtleType,
    );
    return aclStop === null ? null : [address.url, aclStop];
  };

  const ownerBlock: Block = {
    name: "owner",
    agents: [owner],
    accessTo: true,
    modes: ["Read", "Write", "Control"],
  };
  const agentsBlock = (modes: string[]): Block => ({
    name: "agents",
    agents: [],
    accessTo: true,
    modes,
  });

  const topicsUrl = `${kp}settings/topics.ttl`;
  const sharedUrl = `${kp}settings/shared-topics.ttl`;
  const preferencesUrl = `${kp}settings/preferences.ttl`;
  const topicQuads = defaultTopics.flatMap(([identifier, label]) => {
    const subject = namedNode(`${topicsUrl}#${identifier}`);
    return [
      quad(subject, namedNode(`${ns.rdf}type`), namedNode(`${ns.kp}Topic`)),
      quad(subject, namedNode(`${ns.kp}topicIdentifier`), literal(identifier)),
      quad(subject, namedNode(`${ns.rdfs}label`), literal(label)),
    ];
  });
  const preferences = namedNode(preferencesUrl);
  const preferenceQuads = [
    ...recallDefaults.map(([term, value]) =>
      quad(
        preferences,
        namedNode(`${ns.kp}${term}`),
        literal(String(value), namedNode(`${ns.xsd}integer`)),
      ),
    ),
    ...(classification.endpoint === undefined
      ? []
      : [
          quad(
            preferences,
            namedNode(`${ns.kp}classificationEndpoint`),
            namedNode(classification.endpoint),
          ),
        ]),
    ...(classification.model === undefined
      ? []
      : [
          quad(
            preferences,
            namedNode(`${ns.kp}classificationModel`),
            literal(classification.model),
          ),
        ]),
  ];

  // The order of specification 1.2: the app folder, memory/, settings/
  // and agents/ with their ACLs, the topics, then the documents of
  // settings/. A topic's container comes before its entry in the list,
  // and the list before privacy.md names topics of it (ADR-0024).
  const steps: (() => Promise<[string, PodSetupStop] | null>)[] = [
    () => folder(kp, [ownerBlock]),
    () => folder(`${kp}memory/`, [ownerBlock, agentsBlock(["Read", "Write"])]),
    () => folder(`${kp}settings/`, [ownerBlock, agentsBlock(["Read"])]),
    () =>
      folder(`${kp}agents/`, [
        ownerBlock,
        // Everyone reads agent documents, nobody else lists them
        // (specification 1.3): no acl:accessTo on the container.
        {
          name: "public",
          agentClass: `${ns.foaf}Agent`,
          accessTo: false,
          modes: ["Read"],
        },
      ]),
    ...defaultTopics.map(
      ([identifier]) =>
        () =>
          folder(`${kp}memory/${identifier}/`),
    ),
    () => folder(`${kp}memory/private/`),
    async () => {
      const stop = await put(
        topicsUrl,
        turtle(topicQuads, topicsUrl, ["kp", "rdfs"]),
        turtleType,
      );
      return stop === null ? null : [topicsUrl, stop];
    },
    async () => {
      const stop = await put(
        sharedUrl,
        turtle([], sharedUrl, ["kp"]),
        turtleType,
      );
      return stop === null ? null : [sharedUrl, stop];
    },
    async () => {
      const url = `${kp}settings/privacy.md`;
      const stop = await put(url, privacyTemplate, "text/markdown");
      return stop === null ? null : [url, stop];
    },
    async () => {
      const stop = await put(
        preferencesUrl,
        turtle(preferenceQuads, preferencesUrl, ["kp", "xsd"]),
        turtleType,
      );
      return stop === null ? null : [preferencesUrl, stop];
    },
    // Folders of later tasks, inheriting the app folder's ACL.
    () => folder(`${kp}owner/`),
    () => folder(`${kp}grants/`),
    () => folder(`${kp}role-views/`),
  ];

  for (const step of steps) {
    const stopped = await step();
    if (stopped !== null)
      return {
        status: "stopped",
        at: stopped[0],
        reason: stopped[1],
        created,
        existed,
      };
  }
  return { status: "set-up", created, existed };
}
