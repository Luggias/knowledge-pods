// Shared with me (specification of the app, "The views"): per owner, the
// memories their Pod lets the person's default agent read, read signed in
// as the person (ADR-0055). Shown only; none of it reaches the chat's
// model. The owners as a list, their memories beside it by topic, or all
// of them newest first; unseen ones are marked until the view is left.
import { useEffect, useState } from "react";
import type { SharedItem } from "../api.ts";
import { Markdown } from "../markdown.tsx";
import { useApp } from "../state.tsx";
import { Avatar, Icon } from "../ui.tsx";
import { plural, relativeDay } from "../when.ts";

const label = (topic: string) =>
  topic.charAt(0).toUpperCase() + topic.slice(1).replace(/-/g, " ");

function Memory({
  entry,
  owner,
  unseen,
  showOwner,
}: {
  entry: SharedItem;
  owner: string;
  unseen: boolean;
  showOwner: boolean;
}) {
  const app = useApp();
  const name = app.nameOf(owner);
  return (
    <li className={`scard${unseen ? " unseen" : ""}`}>
      <div className="smeta">
        {showOwner && (
          <>
            <Avatar webId={owner} name={name} fallback="?" size={18} />
            <b>{name ?? owner}</b>
          </>
        )}
        <span className="rtag sm">{label(entry.topic)}</span>
        <span className="grow" />
        {unseen && <span className="new" title="New since you last looked" />}
        <span className="rwhen">
          {relativeDay(entry.item["prov:generatedAtTime"])}
        </span>
      </div>
      <Markdown text={entry.item.content} />
    </li>
  );
}

export function Shared() {
  const app = useApp();
  // The marks as they were on opening; seen from then on.
  const [unseen] = useState(() => new Set(app.unseen));
  const { markSeen, aim, clearAim } = app;
  const [who, setWho] = useState<string | null>(() =>
    aim !== null && app.shared.some((p) => p.owner === aim) ? aim : null,
  );
  const [q, setQ] = useState("");
  useEffect(() => {
    markSeen();
    clearAim();
  }, [markSeen, clearAim]);

  if (app.shared.length === 0)
    return (
      <div className="page">
        <div className="caught">
          <span className="ring neutral">{Icon.shared}</span>
          <b>Nothing shared with you yet</b>
        </div>
      </div>
    );

  const needle = q.trim().toLowerCase();
  const match = (e: SharedItem) =>
    needle === "" ||
    e.item.content.toLowerCase().includes(needle) ||
    e.topic.includes(needle);
  const pods = app.shared;
  const chosen = pods.find((p) => p.owner === who) ?? null;
  const all = pods
    .flatMap((p) =>
      p.status === "ok" ? p.items.map((e) => ({ owner: p.owner, e })) : [],
    )
    .filter(({ e }) => match(e))
    .sort((a, b) =>
      b.e.item["prov:generatedAtTime"].localeCompare(
        a.e.item["prov:generatedAtTime"],
      ),
    );
  const count = (owner: string) => all.filter((x) => x.owner === owner).length;
  const fresh = (owner: string) => {
    const p = pods.find((x) => x.owner === owner);
    return (
      p?.status === "ok" && p.items.some((e) => unseen.has(e.item.identifier))
    );
  };

  const byTopic = new Map<string, SharedItem[]>();
  if (chosen?.status === "ok")
    for (const e of chosen.items.filter(match))
      byTopic.set(e.topic, [...(byTopic.get(e.topic) ?? []), e]);

  return (
    <div className="split">
      <aside className="slist2">
        <div className="sbar">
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
        <ul className="plist2" role="listbox" aria-label="People who share">
          <li>
            <button
              type="button"
              role="option"
              aria-selected={who === null}
              className={who === null ? "sel" : ""}
              onClick={() => {
                setWho(null);
              }}
            >
              <span className="allic">{Icon.shared}</span>
              <span className="tl">
                <b>Everyone</b>
                <span className="sub">
                  {plural(all.length, "memory", "memories")}
                </span>
              </span>
            </button>
          </li>
          {pods.map((p) => {
            const name = app.nameOf(p.owner);
            return (
              <li key={p.owner}>
                <button
                  type="button"
                  role="option"
                  aria-selected={who === p.owner}
                  className={who === p.owner ? "sel" : ""}
                  onClick={() => {
                    setWho(p.owner);
                  }}
                >
                  <Avatar webId={p.owner} name={name} fallback="?" />
                  <span className="tl">
                    <b>{name ?? p.owner}</b>
                    <span className={`sub${p.status === "ok" ? "" : " err"}`}>
                      {p.status === "ok"
                        ? plural(count(p.owner), "memory", "memories")
                        : "Cannot be reached"}
                    </span>
                  </span>
                  {fresh(p.owner) && <span className="new" aria-label="New" />}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="sdetail">
        {chosen === null ? (
          <ul className="scards">
            {all.map(({ owner, e }) => (
              <Memory
                key={e.item.identifier}
                entry={e}
                owner={owner}
                unseen={unseen.has(e.item.identifier)}
                showOwner
              />
            ))}
            {all.length === 0 && <li className="pnone">No match.</li>}
          </ul>
        ) : chosen.status !== "ok" ? (
          <div className="caught">
            <span className="ring neutral">{Icon.alert}</span>
            <b>{app.nameOf(chosen.owner) ?? "Their"} Pod cannot be reached</b>
            <button
              type="button"
              className="btn"
              onClick={() => void app.refresh()}
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="sgroups">
            <header className="phero">
              <Avatar
                webId={chosen.owner}
                name={app.nameOf(chosen.owner)}
                fallback="?"
                size={48}
              />
              <span className="pname">
                <b>{app.nameOf(chosen.owner) ?? chosen.owner}</b>
                <span className="sub">
                  {plural(chosen.items.length, "memory", "memories")} in{" "}
                  {plural(
                    new Set(chosen.items.map((e) => e.topic)).size,
                    "topic",
                    "topics",
                  )}
                </span>
              </span>
            </header>
            {[...byTopic.entries()].map(([topic, list]) => (
              <section className="rsec" key={topic}>
                <header className="rhead">
                  <span className="rtag">{label(topic)}</span>
                  <span className="rcount">{String(list.length)}</span>
                </header>
                <ul className="scards">
                  {list.map((e) => (
                    <Memory
                      key={e.item.identifier}
                      entry={e}
                      owner={chosen.owner}
                      unseen={unseen.has(e.item.identifier)}
                      showOwner={false}
                    />
                  ))}
                </ul>
              </section>
            ))}
            {byTopic.size === 0 && <p className="pnone">No match.</p>}
          </div>
        )}
      </section>
    </div>
  );
}
