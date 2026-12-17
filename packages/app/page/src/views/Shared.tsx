// Shared with me (specification of the app, "The views"): per owner, the
// memories their Pod lets the person's default agent read, read signed in
// as the person (ADR-0055). Shown only; none of it reaches the chat's
// model. Four columns, as the Pod view's three with the owners before
// them: owners, their topics, the memories of a topic, the memory.
// Unseen ones are marked until the view is left.
import { useEffect, useRef, useState } from "react";
import type { SharedItem } from "../api.ts";
import { Markdown } from "../markdown.tsx";
import { useApp } from "../state.tsx";
import { Avatar, Icon } from "../ui.tsx";
import { plural, relativeDay } from "../when.ts";
import { titleOf } from "./Pod.tsx";

const label = (topic: string) =>
  topic.charAt(0).toUpperCase() + topic.slice(1).replace(/-/g, " ");

const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

interface Entry {
  owner: string;
  e: SharedItem;
}

// A topic is its owner's: two owners' "food" are two rows. A WebID has
// no space, so the topic is what follows the first one.
const topicKey = (owner: string, topic: string) => `${owner} ${topic}`;
const topicOfKey = (key: string) => key.slice(key.indexOf(" ") + 1);
const ownerOfKey = (key: string) => key.slice(0, key.indexOf(" "));
// A memory is its owner's as well: two Pods may hold an item with the
// same identifier, and choosing one must not choose the other.
const memKey = ({ owner, e }: Entry) => `${owner} ${e.item.identifier}`;
// The chosen row of the active column.
const chosenRow = (root: HTMLElement | null) =>
  root?.querySelector<HTMLElement>(".col.active .crow.sel") ?? null;

const newest = (a: Entry, b: Entry) =>
  b.e.item["prov:generatedAtTime"].localeCompare(
    a.e.item["prov:generatedAtTime"],
  );

export function Shared() {
  const app = useApp();
  // The marks as they were on opening; seen from then on.
  const [unseen] = useState(() => new Set(app.unseen));
  const { markSeen, aim, clearAim } = app;
  const [picked, setWho] = useState<string | null>(() =>
    aim !== null && app.shared.some((p) => p.owner === aim) ? aim : null,
  );
  // An owner a refresh dropped from the list is no longer chosen.
  const who =
    picked !== null && app.shared.some((p) => p.owner === picked)
      ? picked
      : null;
  const [pickedTopic, setTopic] = useState<string | null>(null);
  const [pickedMem, setMem] = useState<string | null>(null);
  // Nor are a topic and a memory of such an owner (the keys of both
  // begin with the owner); a search that hides them keeps them chosen.
  const held = (key: string | null) =>
    key !== null && app.shared.some((p) => p.owner === ownerOfKey(key))
      ? key
      : null;
  const topic = held(pickedTopic);
  const mem = held(pickedMem);
  const [col, setCol] = useState(0);
  const [q, setQ] = useState("");
  const [widths, setWidths] = useState<[number, number, number]>([
    210, 210, 320,
  ]);
  const grip = useRef<{ i: number; x: number; w: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    markSeen();
    clearAim();
  }, [markSeen, clearAim]);
  // Keep the chosen row of the active column in sight.
  useEffect(() => {
    chosenRow(root.current)?.scrollIntoView({ block: "nearest" });
  }, [who, topic, mem, col]);
  // A search keeps it in sight within its own column only: scrolling
  // the columns sideways would take an open memory out of sight in a
  // narrow window.
  useEffect(() => {
    const row = chosenRow(root.current);
    const box = row?.closest<HTMLElement>(".col");
    if (!row || !box) return;
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }, [q]);
  // Choosing a memory (a click, or right into the memories) brings
  // the fourth column into sight in a narrow window; up and down in
  // the memories do not, so the chosen row stays in sight.
  const [reveal, setReveal] = useState(0);
  useEffect(() => {
    if (reveal === 0) return;
    root.current
      ?.querySelector(".cols.four > .col:nth-child(4)")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [reveal]);

  const pods = app.shared;
  // Every memory, newest first; the search narrows the topics and the
  // memories, not the counts of the owners.
  const every: Entry[] = pods
    .flatMap((p) =>
      p.status === "ok" ? p.items.map((e) => ({ owner: p.owner, e })) : [],
    )
    .sort(newest);
  const needle = q.trim().toLowerCase();
  const match = ({ e }: Entry) =>
    needle === "" ||
    e.item.content.toLowerCase().includes(needle) ||
    e.topic.includes(needle) ||
    label(e.topic).toLowerCase().includes(needle);
  const chosenPod = pods.find((p) => p.owner === who) ?? null;
  const ofWho = every
    .filter((x) => who === null || x.owner === who)
    .filter(match);
  // The topics of the chosen owner (or of all), in the order of their
  // newest memory.
  const topics: { key: string; owner: string; topic: string; n: number }[] = [];
  for (const { owner, e } of ofWho) {
    const key = topicKey(owner, e.topic);
    const t = topics.find((x) => x.key === key);
    if (t) t.n += 1;
    else topics.push({ key, owner, topic: e.topic, n: 1 });
  }
  const memories =
    topic === null
      ? ofWho
      : ofWho.filter((x) => topicKey(x.owner, x.e.topic) === topic);
  // The open memory stays open while a search hides its row, as in the
  // Pod view: the search narrows the second and third columns only.
  const one = every.find((x) => memKey(x) === mem);
  const count = (owner: string) =>
    every.filter((x) => x.owner === owner).length;
  const fresh = (owner: string) =>
    every.some((x) => x.owner === owner && unseen.has(x.e.item.identifier));

  const openOwner = (owner: string | null) => {
    setWho(owner);
    setTopic(null);
    setMem(null);
  };
  const openTopic = (key: string | null) => {
    setTopic(key);
    setMem(null);
  };

  // The keys: up and down in a column, right and left between them.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (el.closest("input, textarea, [contenteditable]") !== null) return;
    // A key in a menu or a dialog is theirs.
    if (el !== document.body && !root.current?.contains(el)) return;
    const owners = [null, ...pods.map((p) => p.owner)];
    const topicKeys = [null, ...topics.map((t) => t.key)];
    const memIds = memories.map(memKey);
    const step = (list: (string | null)[], at: string | null, by: number) =>
      list[Math.min(list.length - 1, Math.max(0, list.indexOf(at) + by))] ??
      null;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const by = e.key === "ArrowDown" ? 1 : -1;
      if (col === 0) {
        const next = step(owners, who, by);
        if (next !== who) openOwner(next);
      } else if (col === 1) {
        const next = step(topicKeys, topic, by);
        if (next !== topic) openTopic(next);
      } else setMem(step(memIds, mem, by));
    } else if (e.key === "ArrowRight" && col < 2) {
      if (col === 0 && chosenPod?.status === "unreachable") return;
      e.preventDefault();
      if (col === 1 && memIds.length === 0) return;
      setCol(col + 1);
      if (col === 1 && (mem === null || !memIds.includes(mem)))
        setMem(memIds[0] ?? null);
      if (col === 1) setReveal((n) => n + 1);
    } else if (e.key === "ArrowLeft" && col > 0) {
      e.preventDefault();
      if (col === 2) setMem(null);
      setCol(col - 1);
    }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      keys.current(e);
    };
    document.addEventListener("keydown", on);
    return () => {
      document.removeEventListener("keydown", on);
    };
  }, []);

  if (pods.length === 0)
    return (
      <div className="page">
        <div className="caught">
          <span className="ring neutral">{Icon.shared}</span>
          <b>Nothing shared with you yet</b>
        </div>
      </div>
    );

  const nameOf = (owner: string) => app.nameOf(owner) ?? owner;
  const ownerRow = (owner: string | null) => {
    const p = owner === null ? null : pods.find((x) => x.owner === owner);
    const down = p?.status === "unreachable";
    return (
      <button
        type="button"
        key={owner ?? ""}
        aria-current={who === owner ? "true" : undefined}
        className={`crow orow${who === owner ? " sel" : ""}`}
        onClick={() => {
          openOwner(owner);
          setCol(0);
        }}
      >
        {owner === null ? (
          <span className="allic">{Icon.shared}</span>
        ) : (
          <Avatar
            webId={owner}
            name={app.nameOf(owner)}
            fallback="?"
            size={22}
          />
        )}
        <span className="tl">
          <span className="name">
            {owner === null ? "Everyone" : nameOf(owner)}
          </span>
          <span className={`sub${down ? " err" : ""}`}>
            {down
              ? "Cannot be reached"
              : plural(
                  owner === null ? every.length : count(owner),
                  "memory",
                  "memories",
                )}
          </span>
        </span>
        {owner !== null && fresh(owner) ? (
          <span className="new" role="img" aria-label="New" />
        ) : (
          <span />
        )}
        <span className="go">{Icon.chevron}</span>
      </button>
    );
  };

  let second;
  if (chosenPod?.status === "unreachable") {
    const name = app.nameOf(chosenPod.owner);
    second = (
      <div className="dempty">
        <div>
          <b>{name === null ? "Their" : `${name}'s`} Pod cannot be reached</b>
          <button
            type="button"
            className="btn"
            onClick={() => void app.refresh()}
          >
            Try again
          </button>
        </div>
      </div>
    );
  } else
    second = (
      <>
        <div className="colhead">
          <span className="label">Topics</span>
        </div>
        <button
          type="button"
          aria-current={topic === null ? "true" : undefined}
          className={`crow trow${topic === null ? " sel" : ""}`}
          onClick={() => {
            openTopic(null);
            setCol(1);
          }}
        >
          <span className="name">All</span>
          <span />
          <span className="tally">{ofWho.length}</span>
          <span className="go">{Icon.chevron}</span>
        </button>
        {topics.map((t) => (
          <button
            type="button"
            key={t.key}
            aria-current={topic === t.key ? "true" : undefined}
            className={`crow trow${topic === t.key ? " sel" : ""}`}
            onClick={() => {
              openTopic(t.key);
              setCol(1);
            }}
          >
            <span className="name">{label(t.topic)}</span>
            <span className="mini">
              {who === null && (
                <Avatar
                  webId={t.owner}
                  name={app.nameOf(t.owner)}
                  fallback="?"
                  size={16}
                />
              )}
            </span>
            <span className="tally">{t.n}</span>
            <span className="go">{Icon.chevron}</span>
          </button>
        ))}
        {topics.length === 0 && <p className="pnone">No match.</p>}
      </>
    );

  const topicName = topic === null ? null : label(topicOfKey(topic));
  const third =
    chosenPod?.status === "unreachable" ? null : (
      <>
        <div className="colhead">
          <span className="label">{topicName ?? "All memories"}</span>
        </div>
        {memories.map(({ owner, e }) => {
          const isNew = unseen.has(e.item.identifier);
          const k = memKey({ owner, e });
          return (
            <button
              type="button"
              key={k}
              aria-current={mem === k ? "true" : undefined}
              className={`crow mrow${mem === k ? " sel" : ""}`}
              onClick={() => {
                setMem(k);
                setCol(2);
                setReveal((n) => n + 1);
              }}
            >
              {isNew ? (
                <i
                  className="sdot shared"
                  role="img"
                  aria-label="New"
                  title="New since you last looked"
                />
              ) : (
                <i />
              )}
              <span className="t">{titleOf(e.item.content)}</span>
              <span className="when">
                {relativeDay(e.item["prov:generatedAtTime"])}
              </span>
              <span className="st">
                {who === null && (
                  <Avatar
                    webId={owner}
                    name={app.nameOf(owner)}
                    fallback="?"
                    size={14}
                  />
                )}
              </span>
            </button>
          );
        })}
        {memories.length === 0 && <p className="pnone">No match.</p>}
      </>
    );

  const summary = `${plural(every.length, "memory", "memories")} from ${plural(
    pods.length,
    "person",
    "people",
  )}`;
  const fourth =
    one === undefined ? (
      <div className="dempty">
        <div>
          <b>Shared with you</b>
          {summary}
          <br />
          Choose a memory.
        </div>
      </div>
    ) : (
      <div className="preview">
        <div className="memdoc">
          <Markdown text={one.e.item.content} />
        </div>
        <dl className="dfacts">
          <dt>From</dt>
          <dd>{nameOf(one.owner)}</dd>
          <dt>Topic</dt>
          <dd>{label(one.e.topic)}</dd>
          <dt>Remembered</dt>
          <dd>{longDay(one.e.item["prov:generatedAtTime"])}</dd>
        </dl>
      </div>
    );

  const lefts = [
    widths[0],
    widths[0] + widths[1],
    widths[0] + widths[1] + widths[2],
  ];
  return (
    <div className="vd" ref={root}>
      <div className="dtools">
        <div className="crumb">
          <span className="c">
            {Icon.shared}
            {who === null ? "Everyone" : nameOf(who)}
          </span>
          {topicName !== null && <span className="c">{topicName}</span>}
        </div>
        <span className="grow" />
        <label className="search">
          {Icon.search}
          <input
            aria-label="Search shared memories"
            placeholder="Search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQ("");
            }}
          />
        </label>
      </div>
      <div
        className="cols four"
        style={{
          gridTemplateColumns: `${String(widths[0])}px ${String(widths[1])}px ${String(widths[2])}px minmax(280px, 1fr)`,
        }}
      >
        <div
          className={`col${col === 0 ? " active" : ""}`}
          role="group"
          aria-label="People who share"
        >
          <div className="colhead">
            <span className="label">People</span>
          </div>
          {ownerRow(null)}
          {pods.map((p) => ownerRow(p.owner))}
        </div>
        <div
          className={`col${col === 1 ? " active" : ""}`}
          role="group"
          aria-label="Topics"
        >
          {second}
        </div>
        <div
          className={`col${col === 2 ? " active" : ""}`}
          role="group"
          aria-label="Memories"
        >
          {third}
        </div>
        <div className="col" role="group" aria-label="Memory">
          {fourth}
        </div>
        {([0, 1, 2] as const).map((i) => (
          <div
            key={i}
            className="grip"
            role="separator"
            aria-orientation="vertical"
            aria-label="Column width"
            style={{ left: lefts[i] }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              grip.current = { i, x: e.clientX, w: widths[i] };
            }}
            onPointerMove={(e) => {
              const g = grip.current;
              if (g === null) return;
              const [min, max] = g.i === 2 ? [240, 520] : [160, 360];
              const w = Math.max(min, Math.min(max, g.w + e.clientX - g.x));
              setWidths(
                (ws) => ws.map((x, n) => (n === g.i ? w : x)) as typeof ws,
              );
            }}
            onPointerUp={() => {
              grip.current = null;
            }}
          />
        ))}
      </div>
      <div className="pathbar">
        <span className="grow" />
        <span>{summary}</span>
      </div>
    </div>
  );
}
