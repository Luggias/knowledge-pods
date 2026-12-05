// The stage of the demo (task D.2): the core flow live, in the design
// language of the specification "Demo and interface design". Richard's
// agent, his memory server, his Pod, the reader's memory server and the
// reader's agent sit on one horizontal axis. Every change on screen
// follows the result of a call of the adapter (Principle 1); the drops
// and the orbs' motion of task D.2b are not part of it yet.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { OtherItem } from "@knowledge-pods/memory";
import type {
  AddressBookEntry,
  Decision,
  ReviewItem,
  ShareAddResult,
} from "@knowledge-pods/owner-tool";
import {
  askedTopic,
  owner,
  readContacts,
  readPod,
  recallFor,
  rememberMessage,
  replyTo,
  shareTopic,
  type PodMemory,
  type PodView,
} from "./adapter.ts";
import { classification } from "./classification.ts";
import { people, personByWebId, type Person } from "./people.ts";
import { reader, readerRole, sessions } from "./signin.ts";

const ownerRole = "Richard";
const ownerAgentRole = "Richard's agent";

// Every request goes to the Pod: the browser's HTTP cache would answer
// a read right after a write with the version before it, and the
// libraries read back what they wrote (Node's fetch has no such cache).
const fetchOf =
  (role: string): typeof fetch =>
  (input, init) =>
    sessions.get(role)!.fetch(input, { ...init, cache: "no-store" });

const message = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

// One tone per memory, from its owner's warm family.
const tones = ["amber", "coral", "rose"] as const;
type Tone = (typeof tones)[number] | "cool";

function tonesOf(pod: PodView | null): Map<string, Tone> {
  const map = new Map<string, Tone>();
  if (pod === null) return map;
  for (const memories of [...pod.topics.map((t) => t.memories), pod.heldBack])
    memories.forEach((m, i) => map.set(m.identifier, tones[i % tones.length]));
  return map;
}

// The axis: the first topic row of the Pod, the agents and the memory
// servers at one height, so that every line is straight.
const axis = 250;
const podLeft = 425;
const podWidth = 230;

interface ChatMessage {
  id: number;
  from: "person" | "agent";
  text: string;
  /** 1: sent; 2: the agent has read it. */
  ticks?: 1 | 2;
  chip?: { content: string; tone: Tone };
}

interface Review {
  topic: string;
  label: string;
  contact: Person;
  /** What the review before the first reader returned; null: not asked. */
  items: ReviewItem[] | null;
  decisions: Record<string, Decision>;
  resolve?: (decisions: Record<string, Decision>) => void;
  result: ShareAddResult | { status: "failed"; message: string } | null;
}

interface Popover {
  topic: string;
  label: string;
  contacts: AddressBookEntry[] | null;
  chosen: string | null;
  error?: string;
}

let nextId = 0;

export function Stage({ signedIn }: { signedIn: Record<string, boolean> }) {
  const readerPerson = people[reader];
  const [pod, setPod] = useState<PodView | null>(null);
  const [podError, setPodError] = useState<string>();
  const [ownerChat, setOwnerChat] = useState<ChatMessage[]>([]);
  const [readerChat, setReaderChat] = useState<ChatMessage[]>([]);
  const [ownerWorking, setOwnerWorking] = useState(false);
  const [readerWorking, setReaderWorking] = useState(false);
  const [classified, setClassified] = useState<string[] | null>(null);
  const [ownerAgentLabel, setOwnerAgentLabel] = useState<string>();
  const [podLabel, setPodLabel] = useState<string>();
  const [readerLabel, setReaderLabel] = useState<string>();
  const [popover, setPopover] = useState<Popover | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [context, setContext] = useState<
    { items: OtherItem[]; refused: string | null } | { error: string } | null
  >(null);
  // A share runs until its result: one at a time, so that a pending
  // review is never left without its answer.
  const sharing = review !== null && review.result === null;

  const ownerSignedIn = signedIn[ownerRole] === true;
  // Only the latest read is shown: an earlier one that ends later would
  // show the Pod as it was before.
  const latestRead = useRef(0);
  const refreshPod = useCallback(async (): Promise<PodView | null> => {
    const read = ++latestRead.current;
    if (!ownerSignedIn) {
      setPod(null);
      setPodError(undefined);
      return null;
    }
    try {
      const view = await readPod(fetchOf(ownerRole));
      // A read that a later one overtook is not used at all.
      if (read !== latestRead.current) return null;
      setPod(view);
      setPodError(undefined);
      return view;
    } catch (reason) {
      if (read === latestRead.current) setPodError(message(reason));
      return null;
    }
  }, [ownerSignedIn]);

  useEffect(() => {
    void refreshPod();
  }, [refreshPod]);

  const tone = tonesOf(pod);
  const labels = new Map(pod?.topics.map((t) => [t.identifier, t.label]));
  const readerCanRead =
    pod?.topics
      .find((t) => t.identifier === askedTopic)
      ?.readers.some((r) => personByWebId(r)?.handle === reader) === true;

  // Steps 1 and 2: Richard tells his agent something to remember.
  const remember = async (text: string) => {
    const id = ++nextId;
    setOwnerChat((c) => [...c, { id, from: "person", text, ticks: 1 }]);
    setClassified(null);
    setOwnerWorking(true);
    setOwnerAgentLabel("remembers something");
    const answer = rememberMessage(fetchOf(ownerAgentRole), text);
    // The adapter has taken the message and started `remember`.
    setOwnerChat((c) => c.map((m) => (m.id === id ? { ...m, ticks: 2 } : m)));
    let reply: ChatMessage;
    try {
      const result = await answer;
      if (result.status !== "ok") {
        reply = { id: ++nextId, from: "agent", text: result.message };
      } else {
        const view = await refreshPod();
        const first = result.remembered[0];
        const known = new Map(
          view?.topics.map((t) => [t.identifier, t.label]) ?? labels,
        );
        if (first !== undefined)
          setClassified([
            first.fact.topic === null
              ? "No topic could be chosen"
              : (known.get(first.fact.topic) ?? first.fact.topic),
            ...(first.aboutOtherPerson ? ["about another person"] : []),
          ]);
        reply = {
          id: ++nextId,
          from: "agent",
          text: replyTo(result.remembered, known),
          ...(first === undefined
            ? {}
            : {
                chip: {
                  content: first.fact.content,
                  tone: tonesOf(view).get(first.fact.identifier) ?? "amber",
                },
              }),
        };
      }
    } catch (reason) {
      reply = { id: ++nextId, from: "agent", text: message(reason) };
    }
    setOwnerWorking(false);
    setOwnerAgentLabel(undefined);
    setOwnerChat((c) => [...c, reply]);
  };

  // Step 4: "Share <topic> with…" on a topic row.
  const openPopover = (topic: string, label: string) => {
    if (sharing) return;
    setPopover({ topic, label, contacts: null, chosen: null });
    readContacts(fetchOf(ownerRole)).then(
      (contacts) =>
        setPopover((p) => (p?.topic === topic ? { ...p, contacts } : p)),
      (reason: unknown) =>
        setPopover((p) =>
          p?.topic === topic
            ? { ...p, contacts: [], error: message(reason) }
            : p,
        ),
    );
  };

  // Steps 4 to 6: the share, with the review before the first reader as
  // the sheet beside the Pod (ADR-0050).
  const share = async (p: Popover) => {
    const entry = p.contacts?.find((c) => c.handle === p.chosen);
    const contact =
      entry === undefined ? undefined : personByWebId(entry.person);
    if (entry === undefined) return;
    if (contact === undefined) {
      setPopover({
        ...p,
        error: `${entry.name ?? entry.handle} is not one of the story's people.`,
      });
      return;
    }
    setPopover(null);
    setPodLabel(`shares ${p.label} with ${contact.first}`);
    setReview({
      topic: p.topic,
      label: p.label,
      contact,
      items: null,
      decisions: {},
      result: null,
    });
    const decide = (items: ReviewItem[]) =>
      new Promise<Record<string, Decision>>((resolve) => {
        setPodLabel("review before the first reader");
        setReview((r) => (r === null ? r : { ...r, items, resolve }));
      });
    let result: Review["result"];
    try {
      result = await shareTopic(fetchOf(ownerRole), p.topic, entry, decide);
    } catch (reason) {
      result = { status: "failed", message: message(reason) };
    }
    setReview((r) => (r === null ? r : { ...r, result }));
    await refreshPod();
    setPodLabel(
      result.status === "shared"
        ? `${contact.first} can read ${p.label}`
        : undefined,
    );
  };

  // Step 5: each decision; the review goes on once every item has one.
  const choose = (identifier: string, decision: Decision) => {
    if (review?.items == null || review.resolve === undefined) return;
    const decisions = { ...review.decisions, [identifier]: decision };
    const done = review.items.every((i) => decisions[i.identifier]);
    setReview({
      ...review,
      decisions,
      ...(done ? { resolve: undefined } : {}),
    });
    if (done) review.resolve(decisions);
  };

  // Step 7: the reader's agent asks Richard's Pod.
  const ask = async (text: string) => {
    const id = ++nextId;
    setReaderChat((c) => [...c, { id, from: "person", text, ticks: 1 }]);
    setReaderWorking(true);
    setReaderLabel("asks Richard's Pod");
    const answer = recallFor(fetchOf(readerRole.name), reader, text);
    setReaderChat((c) => c.map((m) => (m.id === id ? { ...m, ticks: 2 } : m)));
    try {
      const result = await answer;
      setContext(
        result.status === "ok"
          ? { items: result.items, refused: result.refused }
          : { error: result.message },
      );
    } catch (reason) {
      setContext({ error: message(reason) });
    }
    setReaderWorking(false);
    setReaderLabel(undefined);
  };

  const sheetOpen =
    review !== null &&
    (review.items !== null ||
      (review.result?.status === "shared" && review.result.firstReader) ||
      (review.result !== null && review.result.status !== "shared"));

  return (
    <div className="stage" style={{ height: 640 }}>
      <svg className="lines" width="1080" height="640" aria-hidden="true">
        <line
          x1={120}
          x2={podLeft}
          y1={axis}
          y2={axis}
          className={ownerWorking ? "active" : undefined}
        />
        {readerCanRead && (
          <line
            x1={podLeft + podWidth}
            x2={960}
            y1={axis}
            y2={axis}
            className={readerWorking ? "active" : undefined}
          />
        )}
      </svg>

      <Chat
        side="left"
        name={`Chat of ${ownerAgentRole}`}
        person={people.richard}
        messages={ownerChat}
        disabled={signedIn[ownerAgentRole] !== true || ownerWorking}
        onSend={(text) => void remember(text)}
      />
      <Orb x={90} working={ownerWorking} />
      <ActorLabel
        x={90}
        y={axis + 40}
        name="Richard"
        role="Agent"
        action={ownerAgentLabel}
      />

      <MemoryServer x={(120 + podLeft) / 2} chips={classified} />
      {classification.placeholder && (
        <p
          className="placeholder-note"
          style={{ left: (120 + podLeft) / 2 - 120, top: axis + 26 }}
        >
          Classification: placeholder. Every memory is held back until a model
          classifies.
        </p>
      )}

      <div
        className="pod-place"
        style={{ left: podLeft, top: axis - 31, width: podWidth }}
      >
        <section className="pod" aria-label="Richard's Pod">
          {pod === null ? (
            <p className="pod-empty">
              {podError ??
                (ownerSignedIn
                  ? "Reading the Pod…"
                  : "Sign in as Richard to see his Pod.")}
            </p>
          ) : (
            <>
              {podError && (
                <p className="pod-empty" role="alert">
                  {podError}
                </p>
              )}
              {pod.topics.map((topic) => (
                <TopicRow
                  key={topic.identifier}
                  label={topic.label}
                  memories={topic.memories}
                  readers={topic.readers}
                  tone={tone}
                  reviewing={
                    review?.topic === topic.identifier && review.result === null
                      ? (review.items ?? [])
                          .filter((i) => !review.decisions[i.identifier])
                          .map((i) => i.identifier)
                      : []
                  }
                  onShare={() => openPopover(topic.identifier, topic.label)}
                  shareDisabled={sharing}
                />
              ))}
              {pod.heldBack.length > 0 && (
                <TopicRow
                  label="Held back"
                  memories={pod.heldBack}
                  readers={[]}
                  tone={tone}
                  reviewing={[]}
                />
              )}
            </>
          )}
        </section>
        <ActorLabel name="Richard" role="Pod" action={podLabel} />

        {popover !== null && (
          <SharePopover
            popover={popover}
            onChoose={(chosen) => setPopover({ ...popover, chosen })}
            onShare={() => void share(popover)}
            onClose={() => setPopover(null)}
          />
        )}
        {review !== null && sheetOpen && (
          <ReviewSheet
            review={review}
            memories={
              pod?.topics.find((t) => t.identifier === review.topic)
                ?.memories ?? []
            }
            tone={tone}
            onChoose={choose}
            onClose={() => {
              setReview(null);
              setPodLabel(undefined);
            }}
          />
        )}
      </div>

      <MemoryServer x={(podLeft + podWidth + 960) / 2} chips={null} />

      <Orb x={990} working={readerWorking} />
      <ActorLabel
        x={990}
        y={axis + 40}
        name={readerPerson.first}
        role="Agent"
        action={readerLabel}
      />
      <Chat
        side="right"
        name={`Chat of ${readerRole.name}`}
        person={readerPerson}
        messages={readerChat}
        disabled={signedIn[readerRole.name] !== true || readerWorking}
        onSend={(text) => void ask(text)}
      />
      {/* The chat stands in for a harness and says so (ADR-0051). */}
      <p className="stand-in">
        The chats stand in for any agent harness: no model reads them, each
        message calls the memory library directly.
      </p>
      {context !== null && (
        <ContextCard
          reader={readerPerson}
          topic={labels.get(askedTopic) ?? askedTopic}
          context={context}
          tone={tone}
        />
      )}
    </div>
  );
}

function Orb({ x, working }: { x: number; working: boolean }) {
  return (
    <div
      className={`orb${working ? " working" : ""}`}
      style={{ left: x - 30, top: axis - 30 }}
      aria-hidden="true"
    >
      <div className="orb-core" />
    </div>
  );
}

function ActorLabel({
  x,
  y,
  name,
  role,
  action,
}: {
  x?: number;
  y?: number;
  name: string;
  role: string;
  action?: string;
}) {
  const placed = x !== undefined && y !== undefined;
  return (
    <div
      className={`actor-label${placed ? " placed" : ""}`}
      style={placed ? { left: x - 100, top: y } : undefined}
      aria-live="polite"
    >
      <b>{name}</b>
      <span className={action ? "action" : undefined}>{action ?? role}</span>
    </div>
  );
}

function MemoryServer({ x, chips }: { x: number; chips: string[] | null }) {
  return (
    <>
      <div className="memory-server" style={{ left: x - 80, top: axis - 17 }}>
        <svg viewBox="0 0 18 18" aria-hidden="true">
          <rect x="3" y="3" width="12" height="4.2" rx="1.6" />
          <rect x="3" y="10.8" width="12" height="4.2" rx="1.6" />
          <circle cx="5.6" cy="5.1" r=".9" />
          <circle cx="5.6" cy="12.9" r=".9" />
        </svg>
        Memory server
      </div>
      {chips !== null && (
        <div
          className="classified appear"
          style={{ left: x - 120, top: axis - 52 }}
        >
          {chips.map((chip) => (
            <span key={chip} className="chip">
              {chip}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function Avatar({ person, hidden }: { person: Person; hidden?: boolean }) {
  return (
    <span
      className={`avatar ${person.colour}`}
      role={hidden ? undefined : "img"}
      aria-label={hidden ? undefined : person.name}
      aria-hidden={hidden ? "true" : undefined}
    >
      {person.initials}
    </span>
  );
}

function stateText(memory: PodMemory, readable: boolean): string {
  if (memory.topic === null) return "held back";
  if (memory.state === "declined" || memory.state === "waiting")
    return "only you";
  return readable ? "others can read it" : "not shared";
}

function TopicRow({
  label,
  memories,
  readers,
  tone,
  reviewing,
  onShare,
  shareDisabled,
}: {
  label: string;
  memories: PodMemory[];
  readers: string[];
  tone: Map<string, Tone>;
  reviewing: string[];
  onShare?: () => void;
  shareDisabled?: boolean;
}) {
  const readable = readers.length > 0;
  return (
    <div
      role="group"
      aria-label={label}
      className={`row${memories.length === 0 ? " simple" : ""}`}
    >
      <span className="topic">{label}</span>
      {memories.length > 0 && (
        <ul className="dots">
          {memories.map((m) => {
            const text = stateText(m, readable);
            const badge =
              text === "only you"
                ? "lock"
                : text === "others can read it"
                  ? "eye"
                  : null;
            const ring =
              m.state === "waiting" || reviewing.includes(m.identifier);
            return (
              <li
                key={m.identifier}
                aria-label={`${m.content}, ${text}`}
                title={m.content}
                className={`dot ${tone.get(m.identifier) ?? "amber"}${ring ? " ring" : ""}`}
              >
                {badge && (
                  <span className={`badge ${badge} pop`} aria-hidden="true" />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <span className="sep" aria-hidden="true" />
      <span className="avatars">
        <Avatar person={people.richard} />
        {readers.map((webId) => {
          const person = personByWebId(webId);
          return person === undefined ? null : (
            <Avatar key={webId} person={person} />
          );
        })}
      </span>
      {onShare && (
        <button
          type="button"
          className="share-button"
          aria-label={`Share ${label} with…`}
          onClick={onShare}
          disabled={shareDisabled}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="6.5" cy="5.2" r="2.6" />
            <path d="M1.8 13.5c.7-2.4 2.5-3.7 4.7-3.7 1.2 0 2.2.3 3 .9" />
            <path d="M12.5 8.5v5M10 11h5" />
          </svg>
        </button>
      )}
    </div>
  );
}

function SharePopover({
  popover,
  onChoose,
  onShare,
  onClose,
}: {
  popover: Popover;
  onChoose: (handle: string) => void;
  onShare: () => void;
  onClose: () => void;
}) {
  const title = `Share ${popover.label} with…`;
  return (
    <div className="popover appear" role="dialog" aria-label={title}>
      <h4>{title}</h4>
      {popover.error && <p role="alert">{popover.error}</p>}
      {popover.contacts === null ? (
        <p className="muted">Reading the contacts…</p>
      ) : (
        <div className="contacts" role="radiogroup" aria-label="Contacts">
          {popover.contacts.map((c) => {
            const person = personByWebId(c.person);
            return (
              <label key={c.handle} className="contact">
                <input
                  type="radio"
                  name="contact"
                  value={c.handle}
                  checked={popover.chosen === c.handle}
                  onChange={() => onChoose(c.handle)}
                />
                {person && <Avatar person={person} hidden />}
                <span>{person?.name ?? c.name ?? c.handle}</span>
              </label>
            );
          })}
        </div>
      )}
      <div className="actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={popover.chosen === null}
          onClick={onShare}
        >
          Share
        </button>
      </div>
    </div>
  );
}

// The review's items in the order the Pod shows them, oldest first.
function inPodOrder(items: ReviewItem[], memories: PodMemory[]): ReviewItem[] {
  const at = new Map(memories.map((m, i) => [m.identifier, i]));
  return [...items].sort(
    (a, b) =>
      (at.get(a.identifier) ?? Infinity) - (at.get(b.identifier) ?? Infinity),
  );
}

function ReviewSheet({
  review,
  memories,
  tone,
  onChoose,
  onClose,
}: {
  review: Review;
  memories: PodMemory[];
  tone: Map<string, Tone>;
  onChoose: (identifier: string, decision: Decision) => void;
  onClose: () => void;
}) {
  const title = `Share ${review.label} with ${review.contact.first}`;
  const asked = new Set(review.items?.map((i) => i.identifier));
  const stored = new Map(memories.map((m) => [m.identifier, m]));
  // The topic's other memories need no review; they are listed above.
  const through = memories.filter(
    (m) =>
      !asked.has(m.identifier) &&
      m.state !== "declined" &&
      m.state !== "waiting",
  );
  const result = review.result;
  return (
    <div className="sheet appear" role="dialog" aria-label={title}>
      <h4>{title}</h4>
      {review.items === null || review.items.length === 0 ? (
        result !== null && (
          <p className="sub">Nothing in {review.label} needs a review</p>
        )
      ) : (
        <>
          <p className="sub">
            Decide for each before {review.contact.first} can read{" "}
            {review.label}.
          </p>
          <ul className="review-items">
            {through.map((m) => (
              <li key={m.identifier} className="item through">
                <i
                  className={`dot ${tone.get(m.identifier) ?? "amber"}`}
                  aria-hidden="true"
                />
                <span className="text">{m.content}</span>
                <span className="act note-pass">no review needed</span>
              </li>
            ))}
            {inPodOrder(review.items, memories).map((i) => {
              const decision = review.decisions[i.identifier];
              return (
                <li key={i.identifier} className="item">
                  <i
                    className={`dot ${tone.get(i.identifier) ?? "amber"}`}
                    aria-hidden="true"
                  />
                  <span className="text">{i.content}</span>
                  <span className="act">
                    {decision === undefined ? (
                      <>
                        <button
                          type="button"
                          className="primary"
                          onClick={() => onChoose(i.identifier, "release")}
                        >
                          Include
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => onChoose(i.identifier, "keep-private")}
                        >
                          Keep private
                        </button>
                      </>
                    ) : (
                      <span className="state appear">
                        {decision === "release"
                          ? "Included ✓"
                          : "Stays with you"}
                      </span>
                    )}
                  </span>
                  {stored.get(i.identifier)?.aboutOtherPerson === true && (
                    <span className="chip warm">about another person</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {result !== null && (
        <div className="sheet-end appear">
          <p role="status">
            {result.status === "shared"
              ? `${review.contact.first} can read ${review.label}`
              : result.status === "stopped"
                ? `Sharing stopped at ${result.at} (${result.reason}).`
                : result.status === "failed"
                  ? result.message
                  : "A decision is still needed."}
          </p>
          <button type="button" className="secondary" onClick={onClose}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}

function Chat({
  side,
  name,
  person,
  messages,
  disabled,
  onSend,
}: {
  side: "left" | "right";
  name: string;
  person: Person;
  messages: ChatMessage[];
  disabled: boolean;
  onSend: (text: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || disabled) return;
    setDraft("");
    onSend(text);
  };
  return (
    <section className={`chat ${side}`} aria-label={name}>
      <ol className="bubbles" role="log">
        {messages.map((m) => (
          <li key={m.id} className={`bubble-line ${m.from}`}>
            <div
              className={`bubble appear ${m.from === "person" ? person.colour : "agent"}`}
            >
              {m.text}
              {m.chip && (
                <span className="memchip">
                  <i className={`dot ${m.chip.tone}`} aria-hidden="true" />
                  {m.chip.content}
                </span>
              )}
            </div>
            {m.ticks && (
              <span
                className="ticks"
                aria-label={m.ticks === 2 ? "Read" : "Sent"}
              >
                {m.ticks === 2 ? <b className="read">✓✓</b> : <b>✓</b>}
              </span>
            )}
          </li>
        ))}
      </ol>
      <form className="composer" onSubmit={submit}>
        <input
          type="text"
          aria-label="Message"
          placeholder={`Message ${person.first}'s agent`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="primary" disabled={disabled}>
          Send
        </button>
      </form>
    </section>
  );
}

function ContextCard({
  reader,
  topic,
  context,
  tone,
}: {
  reader: Person;
  topic: string;
  context: { items: OtherItem[]; refused: string | null } | { error: string };
  tone: Map<string, Tone>;
}) {
  const title = `Context of ${reader.first}'s agent`;
  const from = people[owner as Person["handle"]].first;
  return (
    <section className="context appear" aria-label={title}>
      <h4>
        <i className={`dot ${reader.colour}`} aria-hidden="true" />
        {title}
      </h4>
      {"error" in context ? (
        <p role="alert">{context.error}</p>
      ) : context.items.length === 0 ? (
        <p className="muted">{context.refused ?? `Nothing in ${topic} yet`}</p>
      ) : (
        <ul>
          {context.items.map((item) => (
            <li key={item.identifier} className="context-item appear">
              <i
                className={`dot ${tone.get(item.identifier) ?? "cool"}`}
                aria-hidden="true"
              />
              <span className="text">{item.content}</span>
              <span className="chip">from {from}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
