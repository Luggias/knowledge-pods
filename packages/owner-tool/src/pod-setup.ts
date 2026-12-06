// Setting up a Pod in the layout of specification 1.2 (task 2.0): the
// app folder of ADR-0035 with its ACLs, the default topics of
// ADR-0025, an empty list of shared topics, the privacy.md template of
// ADR-0024 and the preferences document of ADR-0039. The owner tool
// does it, since it writes every ACL (ADR-0009). Nothing that exists is
// changed: every write is conditional on the resource being absent, so
// a second run writes nothing. The agents' rights are entered when an
// agent is created (specification 1.3, step 8), not here.
import {
  aclAddress,
  classificationEndpoint,
  notInIri,
  read,
  webId,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import {
  DataFactory,
  Parser,
  Writer,
  type NamedNode,
  type Quad,
  type Quad_Object,
  type Quad_Subject,
} from "n3";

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
  | { status: "no-acl" }
  /** The owner's topic list is no Turtle, so no topic of it is known. */
  | { status: "topic-list-invalid" }
  /**
   * `owner` is not the WebID the fetch is signed in as: the app folder's
   * ACL just written would have handed the folder to that WebID, so it
   * was deleted again.
   */
  | { status: "owner-mismatch" };

export type PodSetupResult =
  /**
   * Every resource the setup looked at exists: `created` by this run, or
   * `existed` before. With a topic list in place no topic container is
   * created: those of its topics are only looked at, and
   * `listedWithoutFolder` names the topics whose container is missing,
   * which a removal stopped halfway leaves (ADR-0024) and a later run
   * completes (task 5.1). `aclDiffers` names the ACLs that existed and
   * hold other blocks or rules than the setup would write, the owner's
   * agents in `#agents` aside; they are left unchanged, and task 5.1
   * compares them on every run.
   */
  | {
      status: "set-up";
      created: string[];
      existed: string[];
      listedWithoutFolder: string[];
      aclDiffers: string[];
    }
  /** Stopped at `at`; what came before it was created or existed. */
  | {
      status: "stopped";
      at: string;
      reason: PodSetupStop;
      created: string[];
      existed: string[];
      listedWithoutFolder: string[];
      aclDiffers: string[];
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

/**
 * The free text of the template of ADR-0024, below its front matter:
 * the four sections, each with its guidance and an example as a
 * comment, so that nothing in it is a wish the person did not write.
 * The app offers it to a person whose file still holds the short one.
 */
export const privacyTemplateBody = `
# My privacy policy

<!--
In your own words: how your agents should treat what they remember
about you. They read this when they decide whether something is worth
keeping, how sensitive it is, and whether to ask you first. It grants
and removes no access: who reads what is set only by sharing topics.

Write in any language. The comments are guidance; delete them as you
fill in a section, or leave them.
-->

## My data

<!--
What about you may be shared, with whom, and what never. Say why you
treat a kind of data as you do, and any nuance.

For example: Diagnoses are private. Allergies may be shared with
anyone I cook with.
-->

## People

<!--
Whom you are comfortable sharing which kinds of data with: groups
(family, close friends, colleagues), people from your address book,
and kinds of people (doctors, clients). Naming someone here grants
them nothing, and your agents can read what you write.

For example: The closer someone is to me, the more I share.
Colleagues only learn about our projects.
-->

## Contexts

<!--
Situations in which other rules hold, such as work or family: your
role, their role, the project and its kind (for a client, internal,
open source), and what is confidential. Anything confidential belongs
in a topic of its own, since sharing is decided per topic.

For example: In a client project, nothing about other clients and
nothing about my private life.
-->

## In general

<!--
What to do in every case the sections above do not cover: your
overall stance, what to do when in doubt, people, contexts and topics
you have not described, information about others, passing on, time,
combining and inferring, how often to ask you, exceptions.

For example: When in doubt, keep it private and ask me later, not
while I am busy. Do not store guesses about my relationships.
-->
`;

// The template of ADR-0024; `always_ask` names only topics of the list.
const privacyTemplate = (ask: string[]) => `---
confidence_threshold: 0.7
always_ask:${ask.length === 0 ? " []" : ask.map((topic) => `\n  - ${topic}`).join("")}
---
${privacyTemplateBody}`;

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
// The value is never repeated in a message: it may hold a password.
function podRoot(value: string): string {
  const parsed = URL.canParse(value) ? new URL(value) : null;
  if (
    notInIri.test(value) ||
    parsed === null ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    // An empty query or fragment keeps its sign in `href`.
    value.includes("?") ||
    value.includes("#") ||
    !parsed.pathname.endsWith("/") ||
    parsed.href !== value
  )
    throw new TypeError(
      "the Pod root must be an http or https address of a container, written as the URL parser writes it, without a user, query or fragment",
    );
  return value;
}

// The topic rule of specification 1.2; `private` is never a topic.
const topicIdentifier = /^[a-z][a-z0-9-]{0,39}$/;

// The identifiers a topic list names, each once; null for a list that
// is no Turtle or names one that breaks the topic rule, for which no
// container can exist (specification 1.2, "Names").
function listedTopics(turtle: string, url: string): string[] | null {
  let found: string[];
  try {
    found = new Parser({ baseIRI: url })
      .parse(turtle)
      .filter((q) => q.predicate.value === `${ns.kp}topicIdentifier`)
      .map((q) => q.object.value);
  } catch {
    return null;
  }
  if (
    found.some((topic) => !topicIdentifier.test(topic) || topic === "private")
  )
    return null;
  return [...new Set(found)];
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
        : classificationEndpoint(options.classification.endpoint),
    model: options.classification?.model,
  };
  const kp = `${pod}knowledge-pods/`;
  const created: string[] = [];
  const existed: string[] = [];
  const listedWithoutFolder: string[] = [];
  const aclDiffers: string[] = [];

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
    // exists with 409, whatever the condition, so it is looked at first,
    // with the HEAD that also names its ACL.
    let address = await aclAddress(fetchFn, url);
    if (address.status === "not-found") {
      const stop = await put(url, "", turtleType);
      if (stop !== null) return [url, stop];
      if (blocks === undefined) return null;
      address = await aclAddress(fetchFn, url);
    } else if (address.status === "ok" || address.status === "no-acl")
      existed.push(url);
    else return [url, address];
    if (blocks === undefined) return null;
    if (address.status !== "ok") return [url, address];
    const rest = address.url.slice(url.length);
    if (!address.url.startsWith(url) || rest === "" || /[/?#]/.test(rest))
      return [url, { status: "no-acl" }];
    const aclStop = await put(
      address.url,
      aclTurtle(url, address.url, blocks),
      turtleType,
    );
    if (aclStop !== null) return [address.url, aclStop];
    if (existed.includes(address.url)) {
      const differs = await aclDiffersFrom(address.url, url, blocks);
      if (differs) aclDiffers.push(address.url);
    }
    if (url === kp && created.includes(address.url)) {
      const mismatch = await ownerCheck(url, address.url);
      if (mismatch !== null) return mismatch;
    }
    return null;
  };

  // Whether an ACL that existed holds other statements than the one the
  // setup would write; the agents in `#agents` are not counted, since
  // creating an agent enters them (specification 1.3, step 8). An ACL
  // that cannot be read as Turtle differs.
  const aclDiffersFrom = async (
    aclUrl: string,
    container: string,
    blocks: Block[],
  ): Promise<boolean> => {
    const current = await read(fetchFn, aclUrl, { accept: turtleType });
    if (current.status !== "ok" || !current.contentType.includes(turtleType))
      return true;
    const statements = (turtle: string): Set<string> | null => {
      try {
        return new Set(
          new Parser({ baseIRI: aclUrl })
            .parse(turtle)
            .filter(
              (q) =>
                !(
                  q.subject.value === `${aclUrl}#agents` &&
                  q.predicate.value === `${ns.acl}agent`
                ),
            )
            .map(
              (q) =>
                `${q.subject.value} ${q.predicate.value} ${q.object.termType}:${q.object.value}`,
            ),
        );
      } catch {
        return null;
      }
    };
    const found = statements(current.body);
    const wanted = statements(aclTurtle(container, aclUrl, blocks));
    if (found === null || wanted === null) return true;
    return (
      found.size !== wanted.size || [...found].some((line) => !wanted.has(line))
    );
  };

  // The app folder's ACL names `owner` alone. If that is not the WebID
  // the fetch is signed in as, the folder now belongs to someone else,
  // and no later run could rewrite the ACL (Amelia's review of PR #160).
  // The signed-in person still owns the Pod and may delete the ACL, on
  // Community Solid Server 7.3.0 (specification 1.2), which brings back
  // the Pod's own rule.
  const ownerCheck = async (
    url: string,
    aclUrl: string,
  ): Promise<[string, PodSetupStop] | null> => {
    const head = await aclAddress(fetchFn, url);
    if (head.status !== "forbidden" && head.status !== "unauthorized")
      return null;
    try {
      const removed = await fetchFn(aclUrl, {
        method: "DELETE",
        redirect: "manual",
      });
      await removed.body?.cancel();
      if (removed.ok) created.splice(created.indexOf(aclUrl), 1);
    } catch {
      // Reported as the mismatch; the ACL may remain, which the message
      // of the caller has to say.
    }
    return [url, { status: "owner-mismatch" }];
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
  // The topics of the list, once it is read or written.
  let listed = defaultTopics.map(([identifier]) => identifier);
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
    // A topic list the owner has is kept, and no default topic comes
    // back that it lacks: a removed topic loses its container before its
    // entry (ADR-0024), and a topic is listed exactly when its container
    // exists (specification 1.2, invariant 4). Without a list, the
    // containers come first, then their entries.
    async () => {
      // The owner's list, as it is now; null when it is missing. Any
      // format is accepted, Turtle first, so that a list the server
      // cannot turn into Turtle comes back as it is (Community Solid
      // Server 7.3.0 would answer 501) and counts, like one that does not
      // parse, as invalid.
      const ownList = async (): Promise<
        { list: string[] } | { stop: [string, PodSetupStop] } | null
      > => {
        const current = await read(fetchFn, topicsUrl, {
          accept: `${turtleType}, */*;q=0.1`,
        });
        if (current.status === "not-found") return null;
        const invalid = {
          stop: [topicsUrl, { status: "topic-list-invalid" }] as [
            string,
            PodSetupStop,
          ],
        };
        if (current.status !== "ok") return { stop: [topicsUrl, current] };
        if (!current.contentType.includes(turtleType)) return invalid;
        const found = listedTopics(current.body, topicsUrl);
        return found === null ? invalid : { list: found };
      };
      // Reports the topics of the owner's list whose container is
      // missing, and never creates one.
      const keep = async (
        found: string[],
      ): Promise<[string, PodSetupStop] | null> => {
        listed = found;
        for (const topic of found) {
          const url = `${kp}memory/${topic}/`;
          const address = await aclAddress(fetchFn, url);
          if (address.status === "not-found") listedWithoutFolder.push(topic);
          else if (address.status === "ok" || address.status === "no-acl")
            existed.push(url);
          else return [url, address];
        }
        return null;
      };

      const before = await ownList();
      if (before !== null && "stop" in before) return before.stop;
      if (before !== null) {
        existed.push(topicsUrl);
        return keep(before.list);
      }
      for (const [identifier] of defaultTopics) {
        const stopped = await folder(`${kp}memory/${identifier}/`);
        if (stopped !== null) return stopped;
      }
      const stop = await put(
        topicsUrl,
        turtle(topicQuads, topicsUrl, ["kp", "rdfs"]),
        turtleType,
      );
      if (stop !== null) return [topicsUrl, stop];
      if (existed.includes(topicsUrl)) {
        // Written elsewhere since it was read: that list is the owner's.
        // The default containers created above stay, also those it does
        // not name; only a second run of the owner tool at the same time
        // gets here, which the prototype does not support (ADR-0044,
        // one device at a time).
        const now = await ownList();
        if (now === null) return [topicsUrl, { status: "not-found" }];
        if ("stop" in now) return now.stop;
        return keep(now.list);
      }
      return null;
    },
    () => folder(`${kp}memory/private/`),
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
      const ask = alwaysAsk.filter((topic) => listed.includes(topic));
      const stop = await put(url, privacyTemplate(ask), "text/markdown");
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
        listedWithoutFolder,
        aclDiffers,
      };
  }
  return {
    status: "set-up",
    created,
    existed,
    listedWithoutFolder,
    aclDiffers,
  };
}
