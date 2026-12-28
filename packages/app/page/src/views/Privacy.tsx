// Privacy (specification of the app, "The views"; ADR-0024): the topics
// that always ask, as switches, each written with `privacy ask add` or
// `remove`; the confidence threshold as a slider over the memories it
// would have held back, written with `privacy threshold`; and the free
// text below the front matter, shown section by section and edited in
// place as a memory is (ADR-0068), written whole with `privacy edit` on
// the version `privacy show` gave. A file that is not valid is shown
// with what is wrong and not written. Opening the editor the first time
// shows a guide to the file (Lukas, 2026-12-06).
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { density, dots, onTrack } from "../../../src/density.ts";
import { get, type PrivacyFile, type Topic } from "../api.ts";
import { Info } from "../info.tsx";
import { Markdown } from "../markdown.tsx";
import { Sheet } from "../sheet.tsx";
import { useApp } from "../state.tsx";
import { Avatar, Icon } from "../ui.tsx";
import { plural } from "../when.ts";
import { notRead } from "./WhenRead.tsx";

const MarkdownEditor = lazy(() => import("../editor.tsx"));

const frontMatter = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
const comments = /<!--[\s\S]*?-->/g;

interface Front {
  threshold: string;
  ask: string[];
}

// The two values as the file holds them, for the form only; the owner
// tool checks the file (ADR-0024).
function frontOf(content: string): Front {
  const block = frontMatter.exec(content)?.[0] ?? "";
  const threshold = /confidence_threshold:\s*([^\s#]+)/.exec(block)?.[1] ?? "";
  const inline = /always_ask:\s*\[([^\]]*)\]/.exec(block)?.[1];
  const ask =
    inline !== undefined
      ? inline
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [...block.matchAll(/^\s*-\s*([a-z0-9-]+)\s*$/gm)].map(
          (m) => m[1] ?? "",
        );
  return { threshold, ask };
}

// The four sections of ADR-0024, in their order.
const headings = ["My data", "People", "Contexts", "In general"] as const;
const sectionIcon: Record<(typeof headings)[number], keyof typeof Icon> = {
  "My data": "lock",
  People: "people",
  Contexts: "globe",
  "In general": "book",
};

interface Section {
  heading: string;
  /** What is written, without the comments. */
  written: string;
  /** The first paragraph of the section's guidance comment. */
  hint: string;
  /** Where the section starts in the free text. */
  at: number;
}

function sectionsOf(text: string): Section[] {
  const starts = [...text.matchAll(/^## +(.+?)\s*$/gm)];
  return starts.map((m, i) => {
    const at = m.index;
    const end = starts[i + 1]?.index ?? text.length;
    const body = text.slice(at + m[0].length, end);
    const comment = /<!--([\s\S]*?)-->/.exec(body)?.[1] ?? "";
    const hint = (comment.trim().split(/\n\s*\n/)[0] ?? "")
      .replace(/\s+/g, " ")
      .trim();
    return {
      heading: m[1] ?? "",
      written: body.replace(comments, "").trim(),
      hint,
      at,
    };
  });
}

/** Whether the person has written anything yet, comments aside. */
const isBare = (text: string) =>
  sectionsOf(text).every((s) => s.written === "");

function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`switch${on ? " on" : ""}`}
      onClick={() => {
        onChange(!on);
      }}
    >
      <i />
    </button>
  );
}

function TopicReaders({ topic }: { topic: Topic }) {
  const app = useApp();
  const people = topic.readers.people;
  const groups = topic.readers.groups.length;
  if (people.length === 0 && groups === 0) return null;
  return (
    <span
      className="rstack"
      title={`Read by ${people.map((p) => app.nameOf(p) ?? p).join(", ")}`}
    >
      {people.slice(0, 3).map((p) => (
        <Avatar key={p} webId={p} name={app.nameOf(p)} fallback="?" size={18} />
      ))}
      {people.length > 3 && (
        <span className="rmore">+{String(people.length - 3)}</span>
      )}
      {groups > 0 && (
        <span className="rmore">{plural(groups, "group", "groups")}</span>
      )}
    </span>
  );
}

function AlwaysAsk({
  ask,
  onToggle,
}: {
  ask: string[];
  onToggle: (topic: string, on: boolean) => void;
}) {
  const app = useApp();
  const topics = (app.pod?.topics ?? []).filter((t) => !t.renamed);
  return (
    <section className="pcard">
      <header className="phead2">
        <h2>
          Always ask
          <Info title="Always ask">
            <p>
              A memory in one of these topics always waits for you in Review
              before anyone else may read it, however harmless your agent finds
              it.
            </p>
            <p>
              A topic only you read never asks: nobody else could see it anyway.
            </p>
          </Info>
        </h2>
        {app.reads.pod === "read" && (
          <span className="pcount">
            {String(
              ask.filter((a) => topics.some((t) => t.identifier === a)).length,
            )}{" "}
            of {String(topics.length)}
          </span>
        )}
      </header>
      {typeof app.reads.pod === "object" && (
        <p className="pnone err">{notRead.pod}.</p>
      )}
      <ul className="asklist">
        {topics.map((t) => {
          const on = ask.includes(t.identifier);
          return (
            <li
              key={t.identifier}
              className={on ? "on" : ""}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("button") === null)
                  onToggle(t.identifier, !on);
              }}
            >
              <span className="tl">
                <b>{t.label}</b>
                <TopicReaders topic={t} />
              </span>
              <Switch
                on={on}
                label={`Always ask in ${t.label}`}
                onChange={(next) => {
                  onToggle(t.identifier, next);
                }}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Spread({
  confidences,
  threshold,
  fill,
}: {
  confidences: number[];
  threshold: number;
  fill: string;
}) {
  // The curve does not move with the threshold: worked out once per
  // set of memories, not on every move of the slider.
  const line = useMemo(() => {
    if (confidences.length < 8) return null;
    const xs = Array.from({ length: 91 }, (_, i) => 0.05 + i / 100);
    const ys = density(confidences, xs);
    const top = Math.max(...ys);
    if (!(top > 0)) return null;
    return xs
      .map(
        (x, i) =>
          `${String(onTrack(x))},${String(40 - ((ys[i] ?? 0) / top) * 36)}`,
      )
      .join(" L");
  }, [confidences]);
  const cut = `${String(onTrack(threshold))}%`;
  const placed = dots(confidences, threshold);
  // A stack stays in the 46 pixels of the box: a dot is 5 high, and a
  // high stack steps closer than 6.
  const most = placed.reduce((m, d) => Math.max(m, d.up), 0);
  const step = most === 0 ? 6 : Math.min(6, 41 / most);
  return (
    <div className="spread" aria-hidden="true">
      {line !== null && (
        <svg viewBox="0 0 100 40" preserveAspectRatio="none">
          <defs>
            <linearGradient
              id={fill}
              x1="0"
              x2="100"
              gradientUnits="userSpaceOnUse"
            >
              <stop
                offset={cut}
                style={{ stopColor: "var(--warm)" }}
                stopOpacity="0.45"
              />
              <stop offset={cut} stopColor="#fff" stopOpacity="0.1" />
            </linearGradient>
          </defs>
          <path d={`M0,40 L${line} L100,40 Z`} fill={`url(#${fill})`} />
          <path d={`M${line}`} className="sline" />
        </svg>
      )}
      {placed.map((d, i) => (
        <i
          key={i}
          className={d.under ? "under" : ""}
          style={{
            left: `${String(d.left)}%`,
            bottom: `${String(d.up * step)}px`,
          }}
        />
      ))}
    </div>
  );
}

function Threshold({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (value: number) => void;
}) {
  const app = useApp();
  const [v, setV] = useState(value);
  useEffect(() => {
    setV(value);
  }, [value]);
  // Commits a moment after the last change, so a drag writes once.
  useEffect(() => {
    if (Math.abs(v - value) < 0.001) return;
    const t = setTimeout(() => {
      onCommit(v);
    }, 600);
    return () => {
      clearTimeout(t);
    };
  }, [v, value, onCommit]);

  // The memories so far, by how sure their agent was: what this
  // threshold would have held back in a shared topic.
  // One array per set of memories, so the curve is not worked out again
  // on every move of the slider.
  const podItems = app.pod?.items;
  const confidences = useMemo(
    () =>
      (podItems ?? []).filter((i) => i.topic !== null).map((i) => i.confidence),
    [podItems],
  );
  const below = confidences.filter((c) => c < v).length;
  const fill = useId();
  const pct = Math.round(v * 100);
  return (
    <section className="pcard">
      <header className="phead2">
        <h2>
          Ask when unsure
          <Info title="Confidence threshold">
            <p>
              Your agent rates how sure it is when it files a memory. Below this
              value, a memory in a topic others read waits for you in Review.
            </p>
            <p>
              Higher asks more often; lower asks less. The dots show your
              memories so far by how sure their agent was; from 8 memories on, a
              curve as well.
            </p>
          </Info>
        </h2>
        <span className="pcount">{String(pct)}%</span>
      </header>
      <p className="tsent">
        Ask me when my agent is less than <b>{String(pct)}% sure</b>.
      </p>
      <div className="tslider">
        <Spread confidences={confidences} threshold={v} fill={fill} />
        <input
          type="range"
          min={0.05}
          max={0.95}
          step={0.01}
          value={v}
          aria-label="Confidence threshold"
          aria-valuetext={`${String(pct)} percent`}
          // The thumb (18 px) travels 9 px inside each end of the track, as
          // the curve and the dots do, so the warm part ends under its centre.
          style={{
            ["--v" as string]: `calc(9px + (100% - 18px) * ${String((v - 0.05) / 0.9)})`,
          }}
          onChange={(e) => {
            setV(Number(e.target.value));
          }}
        />
        <div className="tends">
          <span>Ask less</span>
          <span
            className="tcount"
            title="Your memories so far that were filed less sure than this"
          >
            {confidences.length > 0 &&
              `${String(below)} of ${plural(confidences.length, "memory", "memories")} below`}
          </span>
          <span>Ask more</span>
        </div>
      </div>
    </section>
  );
}

function Guide({
  open,
  setOpen,
  bare,
  start,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  bare: boolean;
  start: (template: boolean) => void;
}) {
  return (
    <Sheet title="Writing your privacy.md" open={open} setOpen={setOpen} wide>
      <div className="guide">
        <section>
          <h3>{Icon.book}What it is</h3>
          <p>
            Your privacy policy, in your own words. It lives in your Pod at{" "}
            <code>settings/privacy.md</code>, next to your memories, and belongs
            to you alone.
          </p>
        </section>
        <section>
          <h3>{Icon.sparkle}Why it matters</h3>
          <p>
            Your agents remember on their own. This is where you tell them what
            is sensitive for you, who may know what, and when to ask you first.
            The clearer you are, the fewer questions and the fewer surprises.
          </p>
        </section>
        <section>
          <h3>{Icon.pod}What goes where</h3>
          <dl className="gsecs">
            <dt>My data</dt>
            <dd>What about you may be shared, with whom, and what never.</dd>
            <dt>People</dt>
            <dd>Who may know what: groups, contacts, kinds of people.</dd>
            <dt>Contexts</dt>
            <dd>
              When other rules hold: a client project, family, open source.
            </dd>
            <dt>In general</dt>
            <dd>Everything else, and what to do when in doubt.</dd>
          </dl>
        </section>
        <section>
          <h3>{Icon.edit}How to go about it</h3>
          <ol>
            <li>
              Start with In general: your stance in two or three sentences.
            </li>
            <li>Under My data, name what is sensitive for you, and why.</li>
            <li>Add people and contexts as they come up; it can grow.</li>
            <li>
              Write as to a trusted assistant: short sentences, concrete
              examples, any language.
            </li>
          </ol>
        </section>
        <section>
          <h3>{Icon.privacy}What happens with it</h3>
          <p>
            Only you and your agents can read it. It is a wish, not a lock: it
            grants and blocks no access; only sharing a topic does. People you
            name here become known to your agents.
          </p>
          <p>
            Today your agents act on the two exact values on this page, Always
            ask and the threshold. That they also weigh your text when they file
            a memory comes after the prototype.
          </p>
        </section>
        <section>
          <h3>{Icon.check}How it is updated</h3>
          <p>
            You edit it here and save. It is written to your Pod only if nobody
            changed it meanwhile, and only if it is valid; otherwise the app
            names the line. Your agents use the new version from their next
            memory on.
          </p>
        </section>
      </div>
      <div className="dacts">
        {bare && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              start(true);
            }}
          >
            Start from the full template
          </button>
        )}
        <button
          type="button"
          className="btn yes"
          onClick={() => {
            start(false);
          }}
        >
          Start writing
        </button>
      </div>
    </Sheet>
  );
}

export function Privacy() {
  const app = useApp();
  const [file, setFile] = useState<PrivacyFile | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ask, setAsk] = useState<string[]>([]);
  const [editing, setEditing] = useState<{
    initial: string;
    at?: number;
  } | null>(null);
  const [guide, setGuide] = useState(false);
  const [template, setTemplate] = useState<string | null>(null);
  // The section clicked before the guide, where the editor then opens.
  const [afterGuide, setAfterGuide] = useState<number | null>(null);

  const { run } = app;
  const load = useCallback(async () => {
    const shown = await run<PrivacyFile>("privacy show");
    if (!shown.ok) return;
    setFile(shown.body);
    setAsk(frontOf(shown.body.content).ask);
    setProblem(
      shown.body.problem
        ? `${shown.body.problem.line === null ? "" : `Line ${String(shown.body.problem.line)}: `}${shown.body.problem.message}`
        : null,
    );
  }, [run]);

  useEffect(() => {
    void load();
    void get<{ content: string }>("/api/privacy-template").then((t) => {
      if (t.ok) setTemplate(t.body.content);
    });
  }, [load]);

  const commitThreshold = useCallback(
    async (value: number) => {
      await run("privacy threshold", {
        value: String(Math.round(value * 100) / 100),
      });
      await load();
    },
    [run, load],
  );

  if (file === null) return null;
  const front = frontOf(file.content);
  // A file that is not valid opens whole, so what is wrong in its front
  // matter can be repaired here too.
  const head = file.valid ? (frontMatter.exec(file.content)?.[0] ?? "") : "";
  const text = file.content.slice(head.length);
  // The editor starts at the first line of text; saving puts back the
  // empty line after the front matter.
  const lead = /^\n*/.exec(text)?.[0] ?? "";
  const shown = text.slice(lead.length);
  const bare = isBare(text);
  const sections = sectionsOf(text);
  const intro = text
    .slice(0, sections[0]?.at ?? text.length)
    .replace(comments, "")
    .replace(/^# .*$/m, "")
    .trim();
  const seenKey = `kp-privacy-guide:${app.me?.webId ?? ""}`;

  const toggle = async (topic: string, on: boolean) => {
    setAsk((list) => (on ? [...list, topic] : list.filter((t) => t !== topic)));
    await run(on ? "privacy ask add" : "privacy ask remove", { topic });
    await load();
  };

  const open = (at?: number) => {
    let seen = false;
    try {
      seen = localStorage.getItem(seenKey) === "1";
    } catch {
      seen = false;
    }
    if (!seen) {
      setAfterGuide(at ?? null);
      setGuide(true);
      return;
    }
    setEditing({
      initial: shown,
      ...(at === undefined ? {} : { at: Math.max(0, at - lead.length) }),
    });
  };
  const start = (fromTemplate: boolean) => {
    // Opened from the Guide button while writing: the draft stays.
    if (editing !== null) {
      setGuide(false);
      return;
    }
    try {
      localStorage.setItem(seenKey, "1");
    } catch {
      // Storage refused: the guide comes again next time.
    }
    setGuide(false);
    if (fromTemplate && template !== null)
      setEditing({ initial: template.replace(/^\n+/, "") });
    else
      setEditing({
        initial: shown,
        ...(afterGuide === null
          ? {}
          : { at: Math.max(0, afterGuide - lead.length) }),
      });
    setAfterGuide(null);
  };

  const save = async (next: string) => {
    const done = await run<{ status: string }>("privacy edit", {
      content:
        head === "" ? next : `${head}${lead === "" ? "\n" : lead}${next}`,
      version: file.version,
    });
    if (!done.ok) {
      if (typeof done.error.line === "number")
        setProblem(`Line ${String(done.error.line)}: ${done.error.message}`);
      if (done.error.code === "changed-elsewhere") {
        setEditing(null);
        await load();
      }
      return false;
    }
    setEditing(null);
    await load();
    return true;
  };

  return (
    <div className="page privacy">
      {problem !== null && (
        <div className="error" role="alert">
          <span>{problem}</span>
        </div>
      )}
      <div className="pgrid">
        <AlwaysAsk ask={ask} onToggle={(t, on) => void toggle(t, on)} />
        <Threshold
          value={Number(front.threshold) || 0.7}
          onCommit={(v) => void commitThreshold(v)}
        />
      </div>

      <section className="pcard doc">
        <header className="phead2">
          <h2>
            privacy.md
            <Info title="privacy.md">
              <p>
                Your wishes in your own words: what is sensitive, who may know
                what, and what to do when in doubt.
              </p>
              <p>
                It grants no access. Click a section to write in it; the guide
                explains each part.
              </p>
            </Info>
          </h2>
          <span className="grow" />
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setGuide(true);
            }}
          >
            {Icon.book}Guide
          </button>
          {editing === null && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                open();
              }}
            >
              {Icon.edit}Edit
            </button>
          )}
        </header>
        {editing !== null ? (
          <Suspense fallback={<div className="quiet">Opening the editor…</div>}>
            <MarkdownEditor
              key={editing.initial + String(editing.at ?? "")}
              initial={editing.initial}
              saved={shown}
              keeps="privacy.md stays as it was."
              placeholder="Write your wishes in your own words"
              {...(editing.at === undefined ? {} : { at: editing.at })}
              onSave={save}
              onCancel={() => {
                setEditing(null);
              }}
              onChange={() => {}}
            />
          </Suspense>
        ) : (
          <>
            {intro !== "" && (
              <div className="pintro">
                <Markdown text={intro} />
              </div>
            )}
            <div className="psecs">
              {sections.map((s) => {
                const known = headings.find((h) => h === s.heading);
                return (
                  // A div, not a button: it holds the rendered text,
                  // links included.
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Edit ${s.heading}`}
                    className={`psec${s.written === "" ? " empty" : ""}`}
                    key={s.at}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a") === null)
                        open(s.at);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        open(s.at);
                      }
                    }}
                  >
                    <span className="pst">
                      {known !== undefined && Icon[sectionIcon[known]]}
                      {s.heading}
                      <span className="pen">{Icon.edit}</span>
                    </span>
                    {s.written !== "" ? (
                      <Markdown text={s.written} />
                    ) : (
                      <span className="phint">{s.hint || "Nothing yet."}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
      <Guide open={guide} setOpen={setGuide} bare={bare} start={start} />
    </div>
  );
}
