// The chat (specification of the app, "The views" and "Design"): the
// person's messages in their colour, the agent's replies with a chip for
// each tool call, and a question of the memory server as a card in place.
// The conversation lives in this window only.
import { BorderBeam } from "border-beam";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { VoiceBeam } from "voice-glow";
import {
  answerQuestion,
  chat,
  speech,
  type ChatMessage,
  type EarlierCall,
  type QuestionSchema,
} from "../api.ts";
import { fitConversation } from "../../../src/conversation.ts";
import { shownText } from "../../../src/shown-text.ts";
import { Markdown } from "../markdown.tsx";
import { canRecord, record, type Recording } from "../recorder.ts";
import { useApp } from "../state.tsx";
import { Dot, Icon, IconButton, Orb, useColour } from "../ui.tsx";

interface Chip {
  text: string;
  /** The memory's content, for a chip about one memory. */
  content?: string;
  owner?: string | null;
  waiting?: boolean;
  error?: boolean;
  /** Found in another's Pod: their WebID, named when shown, so that a
   * contact list that arrives later still names them. */
  from?: string;
  /**
   * A memory held back without a topic for which the classification
   * proposed a new one (specification 1.4): the person may create it.
   */
  propose?: { item: string; topic: string };
}

interface Question {
  id: string;
  message: string;
  schema: QuestionSchema;
  answered: boolean;
}

type Entry =
  | { kind: "user"; text: string }
  | {
      kind: "agent";
      id: number;
      text: string;
      chips: Chip[];
      /** The tool calls made for this reply, sent back with it. */
      calls: EarlierCall[];
      error: string | null;
    }
  | { kind: "question"; question: Question };

let nextId = 0;

interface Fact {
  identifier?: string;
  content: string;
  topic: string | null;
  state: string;
  proposedTopic?: string | null;
  /** What the check before a write did (specification 1.4). */
  outcome?: string;
}

// The chip of a fact that is in a topic: a fact the Pod held already
// wrote nothing, and one that made an item out of date replaced it.
const verbOf = (name: string, outcome: string | undefined) =>
  name === "promote"
    ? "Promoted"
    : outcome === "unchanged"
      ? "Already"
      : outcome === "replaced"
        ? "Replaced"
        : "Remembered";

interface Recalled {
  own?: Record<string, unknown[] | undefined>;
  others?: { owner: string; items: unknown[] }[];
}

function chipsOf(
  name: string,
  result: unknown,
  isError: boolean,
  me: string | undefined,
  labelOf: (topic: string | null) => string,
): Chip[] {
  if (isError || result === null || typeof result !== "object")
    return [{ text: name, error: true }];
  if (name === "remember" || name === "promote") {
    const facts = (result as { facts?: Fact[] }).facts ?? [];
    return facts.map((f) =>
      f.state === "waiting" || f.topic === null
        ? {
            text: "Held back for review",
            content: f.content,
            owner: me,
            waiting: true,
            // Only remember proposes, and only for a fact without a topic.
            ...(name === "remember" &&
            f.topic === null &&
            typeof f.identifier === "string" &&
            typeof f.proposedTopic === "string"
              ? { propose: { item: f.identifier, topic: f.proposedTopic } }
              : {}),
          }
        : {
            text: `${verbOf(name, f.outcome)} in ${labelOf(f.topic)}`,
            content: f.content,
            owner: me,
          },
    );
  }
  if (name === "recall") {
    const r = result as Recalled;
    const own = Object.values(r.own ?? {}).reduce(
      (n, list) => n + (list?.length ?? 0),
      0,
    );
    const chips: Chip[] = [];
    if (own > 0) chips.push({ text: `Found ${own} in your Pod`, owner: me });
    for (const pod of r.others ?? [])
      if (pod.items.length > 0)
        chips.push({
          text: `Found ${pod.items.length} from`,
          owner: pod.owner,
          from: pod.owner,
        });
    return chips.length > 0 ? chips : [{ text: "Found nothing" }];
  }
  return [{ text: name }];
}

function ChipView({
  chip,
  onCreate,
}: {
  chip: Chip;
  /** Creates the proposed topic and files the memory there. */
  onCreate: () => Promise<void>;
}) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const text =
    chip.from === undefined
      ? chip.text
      : `${chip.text} ${app.nameOf(chip.from) ?? chip.from}`;
  return (
    <span className={`memchip${chip.error ? " err" : ""}`}>
      {chip.owner !== undefined && (
        <Dot webId={chip.owner} ring={chip.waiting} />
      )}
      {chip.content !== undefined && (
        <span className="content">{chip.content}</span>
      )}
      <span className="where">{text}</span>
      {chip.propose !== undefined && (
        <button
          type="button"
          className="propose"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onCreate().finally(() => {
              setBusy(false);
            });
          }}
        >
          Create topic {chip.propose.topic}
        </button>
      )}
    </span>
  );
}

// The choices of one field of the form: an enum, a oneOf, or yes and no.
function choicesOf(
  field: QuestionSchema["properties"][string],
): { value: string | boolean; label: string }[] | null {
  if (field.oneOf)
    return field.oneOf.map((o) => ({
      value: o.const,
      label: o.title ?? o.const,
    }));
  if (field.enum)
    return field.enum.map((v, i) => ({
      value: v,
      label: field.enumNames?.[i] ?? v,
    }));
  if (field.type === "boolean")
    return [
      { value: true, label: "Yes" },
      { value: false, label: "No" },
    ];
  return null;
}

function QuestionCard({
  question,
  done,
}: {
  question: Question;
  done: () => void;
}) {
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const fields = Object.entries(question.schema.properties);
  const send = (content: Record<string, string | boolean>) => {
    void answerQuestion(question.id, { action: "accept", content });
    done();
  };
  const complete = (question.schema.required ?? []).every(
    (key) => values[key] !== undefined,
  );
  return (
    <div className="qcard" role="group" aria-label="Question">
      <p>{question.message}</p>
      {fields.map(([key, field]) => {
        const choices = choicesOf(field);
        return (
          <div className="qfield" key={key}>
            {(field.title ?? field.description) && (
              <span className="qlabel">
                {shownText(field.title ?? field.description ?? "")}
              </span>
            )}
            {choices ? (
              <div className="choices">
                {choices.map((c) => (
                  <button
                    type="button"
                    key={String(c.value)}
                    disabled={question.answered}
                    className={`btn${values[key] === c.value ? " on" : ""}`}
                    onClick={() => {
                      const next = { ...values, [key]: c.value };
                      // One question with one choice: the click answers.
                      if (fields.length === 1) send(next);
                      else setValues(next);
                    }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            ) : (
              <input
                className="input"
                aria-label={field.title ?? key}
                disabled={question.answered}
                value={String(values[key] ?? "")}
                onChange={(e) => {
                  setValues({ ...values, [key]: e.target.value });
                }}
              />
            )}
          </div>
        );
      })}
      {!question.answered && (
        <div className="acts">
          {fields.length > 1 && (
            <IconButton
              icon={Icon.check}
              label="Answer"
              disabled={!complete}
              onClick={() => {
                send(values);
              }}
            />
          )}
          <IconButton
            icon={Icon.close}
            label="Decline"
            onClick={() => {
              void answerQuestion(question.id, { action: "decline" });
              done();
            }}
          />
        </div>
      )}
    </div>
  );
}

export function Chat() {
  const app = useApp();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);
  const thread = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // The reply under way, so that Stop and a new conversation end it.
  const current = useRef<AbortController | null>(null);
  // The microphone: off, recording, or its text on the way.
  const [mic, setMic] = useState<"off" | "on" | "busy">("off");
  const recording = useRef<Recording | null>(null);
  const limit = useRef<number | undefined>(undefined);
  const mine = useColour(app.me?.webId);
  // The field grows with its text, up to six lines, and the change of
  // height runs as a transition: from the height it has to the height
  // the text needs, measured at "auto" and set back before painting.
  useLayoutEffect(() => {
    const el = field.current;
    if (el === null) return;
    const from = el.style.height;
    el.style.height = "auto";
    const max = parseFloat(getComputedStyle(el).maxHeight);
    const to = Math.min(el.scrollHeight, Number.isNaN(max) ? Infinity : max);
    el.style.height = from;
    void el.offsetHeight;
    el.style.height = `${String(to)}px`;
    el.style.overflowY = el.scrollHeight > to ? "auto" : "hidden";
  }, [draft]);
  const { setChatBusy, notify } = app;
  // A model that is not on this computer gets the conversation, every
  // memory recall returns (ADR-0062) and the computer's time and time
  // zone: the person reads that before the first message, and nothing
  // is sent until then.
  const remote =
    app.me !== null &&
    app.me.chat.configured &&
    !app.me.chat.local &&
    !app.remoteRead;

  useEffect(
    () => () => {
      current.current?.abort();
      recording.current?.cancel();
      window.clearTimeout(limit.current);
      setChatBusy(false);
    },
    [setChatBusy],
  );

  // The spoken text joins the draft; the person sends it. It reads only
  // refs, so the timer, which keeps the function of when it was set,
  // stops the recording it started.
  const stop = async () => {
    window.clearTimeout(limit.current);
    const done = recording.current;
    recording.current = null;
    if (done === null) return;
    setMic("busy");
    try {
      const said = await speech(await done.stop());
      if (!said.ok) notify(said.error.message);
      else if (said.body.text !== "")
        setDraft((d) =>
          d.trim() === "" ? said.body.text : `${d.trimEnd()} ${said.body.text}`,
        );
    } catch {
      notify("The recording could not be read.");
    } finally {
      setMic("off");
    }
  };
  const listen = async () => {
    if (mic === "busy") return;
    if (mic === "on") {
      await stop();
      return;
    }
    try {
      recording.current = await record();
      setMic("on");
      // The server takes about three minutes of speech.
      limit.current = window.setTimeout(() => void stop(), 170_000);
    } catch {
      notify("The microphone is not available to this page.");
    }
  };

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [entries]);

  const conversation = (list: Entry[]): ChatMessage[] =>
    list.flatMap((e): ChatMessage[] =>
      e.kind === "user"
        ? [{ role: "user", content: e.text }]
        : e.kind === "agent" && (e.text !== "" || e.calls.length > 0)
          ? [
              {
                role: "assistant",
                content: e.text,
                ...(e.calls.length > 0 ? { tools: e.calls } : {}),
              },
            ]
          : [],
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || running || remote) return;
    setDraft("");
    const sent: Entry[] = [...entries, { kind: "user", text }];
    const id = (nextId += 1);
    setEntries([
      ...sent,
      { kind: "agent", id, text: "", chips: [], calls: [], error: null },
    ]);
    setRunning(true);
    app.setChatBusy(true);
    let wrote = false;
    // The reply of this message, changed in place.
    const update = (change: (e: Entry & { kind: "agent" }) => void) => {
      setEntries((list) =>
        list.map((e) => {
          if (e.kind !== "agent" || e.id !== id) return e;
          const copy = { ...e, chips: [...e.chips], calls: [...e.calls] };
          change(copy);
          return copy;
        }),
      );
    };
    const controller = new AbortController();
    current.current = controller;
    try {
      await chat(
        fitConversation(conversation(sent)),
        (event) => {
          if (event.event === "tool") {
            if (event.data.name === "remember" || event.data.name === "promote")
              wrote = true;
            const chips = chipsOf(
              event.data.name,
              event.data.result,
              event.data.isError,
              app.me?.webId,
              app.labelOf,
            );
            const call = {
              name: event.data.name,
              arguments: event.data.arguments,
            };
            // A call that failed is not kept for the history: the model
            // would read it as made and not try again.
            const failed = event.data.isError;
            update((e) => {
              e.chips.push(...chips);
              if (!failed) e.calls.push(call);
            });
          } else if (event.event === "delta")
            update((e) => {
              e.text += event.data.text;
            });
          else if (event.event === "reply")
            update((e) => {
              e.text = event.data.text;
            });
          else if (event.event === "error")
            update((e) => {
              e.error = event.data.message;
            });
          else if (event.event === "question")
            // Before the reply it belongs to, which comes after it.
            setEntries((list) => {
              const at = list.findIndex(
                (e) => e.kind === "agent" && e.id === id,
              );
              const question: Entry = {
                kind: "question",
                question: { ...event.data, answered: false },
              };
              return [...list.slice(0, at), question, ...list.slice(at)];
            });
          else if (event.event === "question-gone") {
            // The memory server gave it up; its items wait for the
            // Review view (specification of the app, "The chat").
            const gone = event.data.id;
            setEntries((list) =>
              list.filter(
                (e) => !(e.kind === "question" && e.question.id === gone),
              ),
            );
          }
        },
        controller.signal,
      );
    } catch {
      // Stopped by the person: what came so far stays.
      update((e) => {
        if (!controller.signal.aborted) e.error = "The chat stopped.";
        else if (e.text === "") e.error = "Stopped.";
      });
    } finally {
      current.current = null;
      setRunning(false);
      app.setChatBusy(false);
      if (wrote) void app.refresh();
    }
  };

  // The person takes the classification's proposal: the topic is added,
  // unless it exists by now, and the memory filed there. Nobody reads a
  // new topic, so no further question follows; if it has readers after
  // all, the memory waits in the Review.
  const createTopic = async (entry: number, index: number, chip: Chip) => {
    if (chip.propose === undefined) return;
    const { item, topic } = chip.propose;
    if (!app.pod?.topics.some((t) => t.identifier === topic)) {
      const added = await app.run("topic add", { id: topic });
      if (!added.ok) return;
    }
    const filed = await app.run<{ status: string }>("item assign-topic", {
      id: item,
      topic,
      "move-if-unread": true,
    });
    await app.refresh();
    if (!filed.ok) return;
    const waits = filed.body.status !== "released";
    setEntries((list) =>
      list.map((e) =>
        e.kind !== "agent" || e.id !== entry
          ? e
          : {
              ...e,
              chips: e.chips.map((c, j) =>
                j !== index
                  ? c
                  : {
                      text: waits
                        ? "Held back for review"
                        : `Remembered in ${topic}`,
                      ...(c.content === undefined
                        ? {}
                        : { content: c.content }),
                      owner: c.owner ?? null,
                      ...(waits ? { waiting: true } : {}),
                    },
              ),
            },
      ),
    );
  };

  return (
    <div className="chat">
      <div className="thread" ref={thread}>
        <div className="col">
          {remote && (
            <div className="qcard" role="group" aria-label="Notice">
              <p>
                Your chat model runs at{" "}
                <b>{app.me?.chat.host ?? "a remote service"}</b>, not on this
                computer. Your messages, every memory your agent finds, others'
                included, and this computer's time and time zone go there.
              </p>
              <div className="choices">
                <button type="button" className="btn" onClick={app.readRemote}>
                  Understood
                </button>
              </div>
            </div>
          )}
          {entries.map((e, i) =>
            e.kind === "user" ? (
              <div className="msg mine" key={i}>
                <div className="bubble" style={{ background: mine }}>
                  {e.text}
                </div>
              </div>
            ) : e.kind === "agent" ? (
              <div className="msg theirs" key={i}>
                <Orb size={30} busy={running && i === entries.length - 1} />
                <div className="stack">
                  {e.text === "" && e.error === null && running && (
                    <div className="typing" aria-label="Typing">
                      <i />
                      <i />
                      <i />
                    </div>
                  )}
                  {e.text !== "" && (
                    <div className="bubble">
                      <Markdown text={e.text} />
                    </div>
                  )}
                  {e.error !== null && (
                    <div className="bubble err" role="alert">
                      {e.error}
                    </div>
                  )}
                  {e.chips.length > 0 && (
                    <div className="chips">
                      {e.chips.map((c, j) => (
                        <ChipView
                          chip={c}
                          key={j}
                          onCreate={() => createTopic(e.id, j, c)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <QuestionCard
                key={e.question.id}
                question={e.question}
                done={() => {
                  setEntries((list) =>
                    list.map((x) =>
                      x === e
                        ? { ...e, question: { ...e.question, answered: true } }
                        : x,
                    ),
                  );
                }}
              />
            ),
          )}
        </div>
      </div>
      <form className="composer" onSubmit={(e) => void submit(e)}>
        <div className="fieldwrap">
          <BorderBeam
            size="md"
            colorVariant="colorful"
            theme="dark"
            active={running}
            borderRadius={28}
          >
            <VoiceBeam
              type="default"
              theme="dark"
              colorVariant="colorful"
              stream={recording.current?.stream ?? null}
              active={mic === "on"}
              idle={0.1}
              style={{ borderRadius: 28 }}
            >
              <div className="field">
                <textarea
                  ref={field}
                  rows={1}
                  aria-label="Message"
                  disabled={remote}
                  placeholder={
                    mic === "on"
                      ? "Listening…"
                      : mic === "busy"
                        ? "Writing it down…"
                        : ""
                  }
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    // Enter sends, Shift-Enter starts a new line; not while
                    // an input method is still composing a character.
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                {canRecord() && !running && !remote && (
                  <button
                    type="button"
                    className={`send mic${mic === "on" ? " live" : ""}`}
                    aria-label={mic === "on" ? "Stop listening" : "Speak"}
                    aria-pressed={mic === "on"}
                    title={mic === "on" ? "Stop listening" : "Speak"}
                    disabled={mic === "busy"}
                    onClick={() => void listen()}
                  >
                    {Icon.mic}
                  </button>
                )}
                {running ? (
                  <button
                    type="button"
                    className="send ready stop"
                    aria-label="Stop"
                    title="Stop"
                    onClick={() => {
                      current.current?.abort();
                    }}
                  >
                    {Icon.stop}
                  </button>
                ) : (
                  <button
                    type="submit"
                    className={`send${draft.trim() !== "" ? " ready" : ""}`}
                    aria-label="Send"
                    title="Send"
                    disabled={draft.trim() === ""}
                  >
                    {Icon.send}
                  </button>
                )}
              </div>
            </VoiceBeam>
          </BorderBeam>
        </div>
      </form>
    </div>
  );
}
