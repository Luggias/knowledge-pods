// People (specification of the app, "The views"): the address book as a
// list beside the person chosen. For each contact: the topics they read,
// shared and stopped from here (`share add`, `share remove`), what they
// share with the person, and who they are (WebID, Pod, default agent).
// A contact is added by WebID after the person checked the default
// agent the profile names, as `kp contact add` shows it, and removed with
// `contact remove`.
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useState } from "react";
import { handleProblem, identifierOf } from "../../../src/topic-name.ts";
import type { Contact } from "../api.ts";
import { useDialog } from "../dialog.tsx";
import { Info } from "../info.tsx";
import { Sheet } from "../sheet.tsx";
import { useApp } from "../state.tsx";
import { Avatar, CopyButton, Icon } from "../ui.tsx";
import { plural } from "../when.ts";
import { notRead } from "./WhenRead.tsx";

interface Shown {
  name: string | null;
  person: string;
  defaultAgent: string;
  handle: string | null;
  pod: string | null;
}

const more = (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="5" cy="10" r="1.3" />
    <circle cx="10" cy="10" r="1.3" />
    <circle cx="15" cy="10" r="1.3" />
  </svg>
);

function AddPerson({
  open,
  setOpen,
  added,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  added: (handle: string) => void;
}) {
  const app = useApp();
  const [webId, setWebId] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);
  const [handle, setHandle] = useState("");
  // The line under the handle field, read as the field's description.
  const handleLine = useId();
  // Whether the person's agents read what the contact shares: the
  // contact's Pod in the source list (ADR-0055; spec 1.5, `contact add`).
  const [reads, setReads] = useState(true);
  const [pod, setPod] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) return;
    setWebId("");
    setShown(null);
    setHandle("");
    setReads(true);
    setPod("");
    setBusy(false);
  }, [open]);

  const look = async () => {
    if (webId.trim() === "" || busy) return;
    setBusy(true);
    const done = await app.run("contact add", { webid: webId.trim() });
    setBusy(false);
    if (!done.ok && done.error.code === "decision-needed") {
      const e = done.error as unknown as Shown;
      setShown({
        name: e.name,
        person: e.person,
        defaultAgent: e.defaultAgent,
        handle: e.handle,
        pod: e.pod,
      });
      setHandle(e.handle ?? "");
      setPod(e.pod ?? "");
    } else if (done.ok) {
      await app.refresh();
      setOpen(false);
    }
  };
  // What is typed becomes a handle as a topic's name becomes its
  // identifier; the line under the field says which, or what is wrong.
  const typed = handle.trim();
  const id = identifierOf(typed);
  const problem = handleProblem(
    typed,
    app.contacts.map((c) => c.handle),
  );
  const ready =
    typed !== "" && problem === null && (!reads || pod.trim() !== "");
  const confirm = async () => {
    if (shown === null || !ready || busy) return;
    setBusy(true);
    const done = await app.run("contact add", {
      webid: shown.person,
      "confirm-default-agent": shown.defaultAgent,
      handle: id,
      ...(reads && pod.trim() !== "" ? { pod: pod.trim() } : {}),
    });
    setBusy(false);
    if (done.ok) {
      await app.refresh();
      added(id);
      setOpen(false);
    }
  };

  return (
    <Sheet title="Add a person" open={open} setOpen={setOpen}>
      {shown === null ? (
        <form
          className="addp"
          onSubmit={(e) => {
            e.preventDefault();
            void look();
          }}
        >
          <label className="flabel">
            WebID
            <Info title="WebID">
              <p>
                The address that names a person on the Solid web, such as{" "}
                <code>https://pod.example/profile/card#me</code>. Ask them for
                it.
              </p>
              <p>
                The app reads their profile and checks the agent that acts for
                them before anything is saved.
              </p>
            </Info>
          </label>
          <input
            className="input big"
            aria-label="WebID"
            placeholder="https://…/profile/card#me"
            autoFocus
            spellCheck={false}
            value={webId}
            onChange={(e) => {
              setWebId(e.target.value);
            }}
          />
          <div className="dacts">
            <button
              type="button"
              className="btn dno"
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn yes"
              disabled={webId.trim() === "" || busy}
            >
              {busy ? "Looking up…" : "Look up"}
            </button>
          </div>
        </form>
      ) : (
        <form
          className="addp"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <div className="me-card">
            <Avatar
              webId={shown.person}
              name={shown.name}
              fallback="?"
              size={48}
            />
            <span>
              <b>{shown.name ?? "No name in the profile"}</b>
              <span className="sub mono">{shown.person}</span>
            </span>
          </div>
          <div className="agentok">
            {Icon.check}
            <span>
              Acts through <span className="mono">{shown.defaultAgent}</span>
            </span>
            <Info title="Their default agent">
              <p>
                The agent their profile names, checked both ways: their profile
                names it, and it names them.
              </p>
              <p>
                When you share a topic with them, this agent is the one that may
                read it.
              </p>
            </Info>
          </div>
          <label className="flabel">
            Handle
            <Info title="Handle">
              <p>
                A short name of your own for them, unique in your address book,
                such as <code>amelia</code>. Commands use it.
              </p>
            </Info>
          </label>
          <input
            className="input big"
            aria-label="Handle"
            aria-describedby={handleLine}
            autoFocus
            spellCheck={false}
            value={handle}
            onChange={(e) => {
              setHandle(e.target.value);
            }}
          />
          {/* Always there, so that a screen reader reads what changes. */}
          <span
            id={handleLine}
            className={`nid${problem === null ? "" : " bad"}`}
            aria-live="polite"
          >
            {typed === "" ? "" : (problem ?? `Saved as ${id}`)}
          </span>
          <div className="readrow">
            <span className="tl">
              <b>Read what they share with me</b>
              <span className="sub">Your agents may recall it.</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={reads}
              aria-label="Read what they share with me"
              className={`switch${reads ? " on" : ""}`}
              onClick={() => {
                setReads(!reads);
              }}
            >
              <i />
            </button>
          </div>
          {reads && (
            <>
              <label className="flabel">Their Pod</label>
              <input
                className="input big"
                aria-label="Pod"
                placeholder="https://…/"
                spellCheck={false}
                value={pod}
                onChange={(e) => {
                  setPod(e.target.value);
                }}
              />
            </>
          )}
          <div className="dacts">
            <button
              type="button"
              className="btn dno"
              onClick={() => {
                setShown(null);
              }}
            >
              Back
            </button>
            <button type="submit" className="btn yes" disabled={!ready || busy}>
              Add {shown.name ?? "person"}
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

function Detail({ c }: { c: Contact }) {
  const app = useApp();
  const ask = useDialog();
  const who = c.name ?? c.handle;
  const topics = app.pod?.topics ?? [];
  const reads = topics.filter((t) => t.readers.people.includes(c.person));
  const free = topics.filter(
    (t) => !t.renamed && !t.readers.people.includes(c.person),
  );
  const theirs = app.shared.find((p) => p.owner === c.person);
  const sharedItems = theirs?.status === "ok" ? theirs.items : [];
  const sharedTopics = [...new Set(sharedItems.map((i) => i.topic))];

  const share = async (topic: string) => {
    // No roles are shown in the prototype, so a contact reads in every
    // role (ADR-0006, ADR-0007).
    const done = await app.run("share add", {
      topic,
      contact: c.handle,
      "every-role": true,
    });
    if (!done.ok && done.error.code === "decision-needed") {
      app.setPending((all) => [
        ...all.filter((p) => p.topic !== topic || p.contact !== c.handle),
        {
          topic,
          contact: c.handle,
          items: Array.isArray(done.error.items)
            ? (done.error.items as string[])
            : [],
        },
      ]);
      app.go("review");
    }
    await app.refresh();
  };
  const stop = async (topic: string, label: string, items: number) => {
    const yes = await ask({
      title: `Stop sharing ${label} with ${who}?`,
      lines: [
        `${who} can no longer read ${label}: ${plural(items, "memory", "memories")}.`,
        "Their agents stop finding it at their next recall.",
        "What they already read stays with them.",
      ],
      confirm: "Stop sharing",
      danger: true,
      typed: c.handle,
    });
    if (!yes) return;
    await app.run("share remove", { topic, contact: c.handle });
    await app.refresh();
  };
  const remove = async () => {
    // A contact who reads a topic is refused (spec 1.5): say which first.
    if (reads.length > 0) {
      await ask({
        title: `${who} still reads your topics`,
        lines: [
          `${who} reads ${reads.map((t) => t.label).join(", ")}.`,
          "Stop sharing these first, then remove the contact.",
        ],
      });
      return;
    }
    const yes = await ask({
      title: `Remove ${who}?`,
      lines: [
        `${who} leaves your address book.`,
        ...(c.pod !== null
          ? [
              `Your agents stop reading what ${who} shares, from the next recall.`,
            ]
          : []),
        "You can add them again by their WebID.",
      ],
      confirm: "Remove",
      danger: true,
    });
    if (!yes) return;
    await app.run("contact remove", { handle: c.handle });
    await app.refresh();
  };

  return (
    <div className="pdetail">
      <header className="phero">
        <Avatar webId={c.person} name={c.name} fallback={c.handle} size={64} />
        <span className="pname">
          <b>{who}</b>
          <span className="sub">@{c.handle}</span>
        </span>
        <span className="grow" />
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            className="btn yes"
            disabled={free.length === 0}
          >
            {Icon.share}Share a topic
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="menu"
              align="end"
              sideOffset={6}
              collisionPadding={12}
            >
              {free.map((t) => (
                <DropdownMenu.Item
                  className="mi"
                  key={t.identifier}
                  onSelect={() => void share(t.identifier)}
                >
                  {t.label}
                  <span className="mcount">{String(t.items)}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            className="ib"
            aria-label="More actions"
            title="More actions"
          >
            {more}
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="menu"
              align="end"
              sideOffset={6}
              collisionPadding={12}
            >
              <DropdownMenu.Item
                className="mi danger"
                onSelect={() => void remove()}
              >
                {Icon.trash}Remove from address book
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </header>

      <section className="pblock">
        <h3>
          Reads from you
          <Info title="Reads from you">
            <p>
              The topics {who} reads, through their agent. They see every memory
              you included in them.
            </p>
          </Info>
        </h3>
        {app.reads.pod !== "read" ? (
          <p className="pnone err">{notRead.pod}.</p>
        ) : reads.length === 0 ? (
          <p className="pnone">Nothing yet.</p>
        ) : (
          <ul className="plines">
            {reads.map((t) => (
              <li key={t.identifier}>
                <span className="rtag">{t.label}</span>
                <span className="sub">
                  {plural(t.items, "memory", "memories")}
                </span>
                <span className="grow" />
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void stop(t.identifier, t.label, t.items)}
                >
                  Stop sharing
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="pblock">
        <h3>
          Shares with you
          <Info title="Shares with you">
            <p>
              What {who} lets your agent read. Your agents may recall it; it is
              not copied into your Pod.
            </p>
          </Info>
        </h3>
        {c.pod === null ? (
          <p className="pnone">You chose not to read what {who} shares.</p>
        ) : app.reads.shared !== "read" ? (
          <p className="pnone err">{notRead.shared}.</p>
        ) : theirs?.status === "unreachable" ? (
          <p className="pnone err">Their Pod cannot be reached right now.</p>
        ) : sharedItems.length === 0 ? (
          <p className="pnone">Nothing yet.</p>
        ) : (
          <button
            type="button"
            className="pshared"
            onClick={() => {
              app.go("shared", c.person);
            }}
          >
            <b>{plural(sharedItems.length, "memory", "memories")}</b>
            <span className="sub">in {sharedTopics.join(", ")}</span>
            <span className="grow" />
            {Icon.chevron}
          </button>
        )}
      </section>

      <section className="pblock">
        <h3>Identity</h3>
        <div className="field-row">
          <span className="fl">WebID</span>
          <span className="fv mono" title={c.person}>
            {c.person}
          </span>
          <CopyButton text={c.person} label="Copy WebID" />
        </div>
        <div className="field-row">
          <span className="fl">Default agent</span>
          <span className="fv mono" title={c.defaultAgent ?? undefined}>
            {c.defaultAgent ?? "None"}
          </span>
          {c.defaultAgent !== null && (
            <CopyButton text={c.defaultAgent} label="Copy default agent" />
          )}
        </div>
        <div className="field-row">
          <span className="fl">Pod</span>
          <span className="fv mono" title={c.pod ?? undefined}>
            {c.pod ?? "Not read"}
          </span>
          {c.pod !== null && <CopyButton text={c.pod} label="Copy Pod" />}
        </div>
      </section>
    </div>
  );
}

export function People() {
  const app = useApp();
  const [chosen, setChosen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const needle = q.trim().toLowerCase();
  const list = [...app.contacts]
    .sort((a, b) => (a.name ?? a.handle).localeCompare(b.name ?? b.handle))
    .filter(
      (c) =>
        needle === "" ||
        (c.name ?? "").toLowerCase().includes(needle) ||
        c.handle.toLowerCase().includes(needle),
    );
  const current =
    app.contacts.find((c) => c.handle === chosen) ?? list[0] ?? null;
  const readsCount = (c: Contact) =>
    (app.pod?.topics ?? []).filter((t) => t.readers.people.includes(c.person))
      .length;
  const sharesCount = (c: Contact) => {
    const p = app.shared.find((s) => s.owner === c.person);
    return p?.status === "ok" ? p.items.length : 0;
  };

  if (app.contacts.length === 0)
    return (
      <div className="page">
        <div className="caught">
          <span className="ring neutral">{Icon.people}</span>
          <b>No one yet</b>
          <button
            type="button"
            className="btn yes"
            onClick={() => {
              setAdding(true);
            }}
          >
            {Icon.plus}Add a person
          </button>
        </div>
        <AddPerson
          open={adding}
          setOpen={setAdding}
          added={(h) => {
            setChosen(h);
          }}
        />
      </div>
    );

  return (
    <div className="split">
      <aside className="slist2">
        <div className="sbar">
          <label className="search">
            {Icon.search}
            <input
              aria-label="Search people"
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
          <button
            type="button"
            className="ib"
            aria-label="Add a person"
            title="Add a person"
            onClick={() => {
              setAdding(true);
            }}
          >
            {Icon.plus}
          </button>
        </div>
        <ul className="plist2" role="listbox" aria-label="People">
          {list.map((c) => {
            const r = readsCount(c);
            const s = sharesCount(c);
            return (
              <li key={c.handle}>
                <button
                  type="button"
                  role="option"
                  aria-selected={current?.handle === c.handle}
                  className={current?.handle === c.handle ? "sel" : ""}
                  onClick={() => {
                    setChosen(c.handle);
                  }}
                >
                  <Avatar webId={c.person} name={c.name} fallback={c.handle} />
                  <span className="tl">
                    <b>{c.name ?? c.handle}</b>
                    <span className="sub">
                      {[
                        r > 0 ? `reads ${plural(r, "topic", "topics")}` : "",
                        s > 0 ? `shares ${String(s)}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ") || `@${c.handle}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="pnone">No match.</li>}
        </ul>
      </aside>
      <section className="sdetail">
        {current !== null && <Detail key={current.handle} c={current} />}
      </section>
      <AddPerson
        open={adding}
        setOpen={setAdding}
        added={(h) => {
          setChosen(h);
        }}
      />
    </div>
  );
}
