// The Review (specification of the app, "The views"): what waits for
// the person before anyone else may read it. Grouped by where it waits:
// an unfinished review before a topic's first reader, then the waiting
// memories per topic with the readers who would see them, then those
// without a topic. Each memory says why it waits (the rules of ADR-0014
// it meets) and is decided with `item release` or `item keep-private`;
// it can be edited (`item edit`), moved or deleted first. When a
// review before a first reader has none left, `share add` runs again,
// as for a person without a terminal (specification 1.5).
import { DropdownMenu } from "radix-ui";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { topicChoices } from "../../../src/topic-choices.ts";
import { identifierOf, nameProblem } from "../../../src/topic-name.ts";
import type { Item, Pod, Topic } from "../api.ts";
import { useDialog } from "../dialog.tsx";
import { Markdown } from "../markdown.tsx";
import { Select } from "../select.tsx";
import { useApp, useSaveEdit, type PendingShare } from "../state.tsx";
import { Avatar, Icon } from "../ui.tsx";
import { plural, relativeDay } from "../when.ts";

const MarkdownEditor = lazy(() => import("../editor.tsx"));

/** What waits for the person, for the sidebar's count. */
export function reviewCount(pod: Pod | null, pending: PendingShare[]): number {
  if (pod === null) return 0;
  const named = new Set(pending.flatMap((p) => p.items));
  const waiting = pod.items.filter(
    (i) => i.state === "waiting" && !named.has(i.identifier),
  ).length;
  const open = pod.sharing.filter(
    (s) => s.review && !pending.some((p) => p.topic === s.topic),
  ).length;
  return waiting + named.size + open;
}

const more = (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="5" cy="10" r="1.3" />
    <circle cx="10" cy="10" r="1.3" />
    <circle cx="15" cy="10" r="1.3" />
  </svg>
);

/** Why a memory waits, as short chips with the long form as tooltip. */
function Reasons({ item, topic }: { item: Item; topic: string }) {
  const pct = Math.round(item.confidence * 100);
  const chips = item.rules.map((rule) => {
    switch (rule) {
      case "always-ask":
        return {
          rule,
          icon: Icon.lock,
          text: "Always asks",
          title: `${topic} always asks you first. Change it in Privacy.`,
        };
      case "sensitivity":
        return {
          rule,
          icon: Icon.eye,
          text: item.sensitivity === "high" ? "Very sensitive" : "Sensitive",
          title: `Your agent rated it ${item.sensitivity} in sensitivity.`,
        };
      case "confidence":
        return {
          rule,
          icon: Icon.sparkle,
          text: `${String(pct)}% sure`,
          title: `Your agent was ${String(pct)}% sure of how to file it, less than your threshold.`,
        };
      case "about-other-person":
        return {
          rule,
          icon: Icon.people,
          text: "About someone else",
          title: "It says something about another person.",
        };
      case "uncertain-classification":
        return {
          rule,
          icon: Icon.info,
          text: "Agent unsure",
          title: "Your agent could not judge it reliably, so it asks you.",
        };
      // A rule this page does not know yet is still named: the list
      // comes from the Pod's side and may grow.
      default: {
        const name: string = rule;
        return {
          rule: name,
          icon: Icon.info,
          text: name,
          title: "A rule of your privacy settings holds it back.",
        };
      }
    }
  });
  return (
    <>
      {chips.map((c) => (
        <span className={`why ${c.rule}`} key={c.rule} title={c.title}>
          {c.icon}
          {c.text}
        </span>
      ))}
    </>
  );
}

/** The people (and groups) who read a topic, as a stack of avatars. */
function Readers({ topic }: { topic: Topic | undefined }) {
  const app = useApp();
  if (topic === undefined) return null;
  const people = topic.readers.people;
  const groups = topic.readers.groups.length;
  if (people.length === 0 && groups === 0)
    return <span className="rnone">Not shared</span>;
  const names = people.map((p) => app.nameOf(p) ?? p);
  return (
    <span
      className="rstack"
      title={`Read by ${[...names, ...(groups > 0 ? [plural(groups, "group", "groups")] : [])].join(", ")}`}
    >
      {people.slice(0, 4).map((p) => (
        <Avatar key={p} webId={p} name={app.nameOf(p)} fallback="?" size={20} />
      ))}
      {people.length > 4 && (
        <span className="rmore">+{String(people.length - 4)}</span>
      )}
      {groups > 0 && (
        <span className="rmore">{plural(groups, "group", "groups")}</span>
      )}
    </span>
  );
}

function Card({
  item,
  focused,
  leaving,
  editing,
  onFocus,
  onDecide,
  onEdit,
  onSaved,
  onCancelEdit,
  children,
  below,
}: {
  item: Item;
  focused: boolean;
  leaving: boolean;
  editing: boolean;
  onFocus: () => void;
  onDecide?: (words: "item release" | "item keep-private") => void;
  onEdit: () => void;
  onSaved: (text: string) => Promise<boolean>;
  onCancelEdit: () => void;
  /** In place of the two decisions: the topic picker. */
  children?: ReactNode;
  /** A row across the card under the rest: the name of a new topic. */
  below?: ReactNode;
}) {
  const app = useApp();
  const ask = useDialog();
  const [open, setOpen] = useState(false);
  const self = useRef<HTMLLIElement>(null);
  const long = item.content.length > 280 || item.content.split("\n").length > 4;
  useEffect(() => {
    if (focused) self.current?.scrollIntoView({ block: "nearest" });
  }, [focused]);
  const topics = (app.pod?.topics ?? []).filter(
    (t) => t.identifier !== item.topic,
  );
  const remove = async () => {
    const yes = await ask({
      title: "Delete this memory for good?",
      lines: [
        "It leaves your Pod with its earlier versions.",
        "This cannot be undone.",
      ],
      confirm: "Delete",
      danger: true,
    });
    if (!yes) return;
    const done = await app.run("item delete", {
      id: item.identifier,
      "confirm-delete": item.identifier,
    });
    if (done.ok) await app.refresh();
  };
  const move = async (topic: string) => {
    const done = await app.run("item move", { id: item.identifier, topic });
    if (done.ok) await app.refresh();
  };
  return (
    <li
      ref={self}
      className={`rcard${focused ? " focus" : ""}${leaving ? " leaving" : ""}`}
      onMouseDown={onFocus}
    >
      <div className="rbody">
        {editing ? (
          <Suspense fallback={<div className="quiet">Opening the editor…</div>}>
            <MarkdownEditor
              key={item.identifier}
              initial={item.content}
              onSave={onSaved}
              onCancel={onCancelEdit}
              onChange={() => {}}
            />
          </Suspense>
        ) : (
          <div
            className={`rtext${long && !open ? " clamp" : ""}`}
            onDoubleClick={onEdit}
          >
            <Markdown text={item.content} />
          </div>
        )}
        {!editing && (
          <div className="rmeta">
            {long && (
              <button
                type="button"
                className="rlink"
                onClick={() => {
                  setOpen(!open);
                }}
              >
                {open ? "Less" : "More"}
              </button>
            )}
            <span className="rwhen">{relativeDay(item.generatedAtTime)}</span>
            <Reasons item={item} topic={app.labelOf(item.topic)} />
          </div>
        )}
      </div>
      {!editing && (
        <div className="racts">
          {children ??
            (onDecide && (
              <>
                <button
                  type="button"
                  className="btn yes"
                  title="Include (I)"
                  onClick={() => {
                    onDecide("item release");
                  }}
                >
                  Include
                </button>
                <button
                  type="button"
                  className="btn"
                  title="Keep private (P)"
                  onClick={() => {
                    onDecide("item keep-private");
                  }}
                >
                  Keep private
                </button>
              </>
            ))}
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
                sideOffset={4}
                collisionPadding={12}
              >
                <DropdownMenu.Item className="mi" onSelect={onEdit}>
                  {Icon.edit}Edit
                  <kbd className="mk">E</kbd>
                </DropdownMenu.Item>
                {item.topic !== null && topics.length > 0 && (
                  <DropdownMenu.Sub>
                    <DropdownMenu.SubTrigger className="mi">
                      {Icon.move}Move to
                      <span className="chv">{Icon.chevron}</span>
                    </DropdownMenu.SubTrigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.SubContent
                        className="menu"
                        sideOffset={4}
                        collisionPadding={12}
                      >
                        {topics.map((t) => (
                          <DropdownMenu.Item
                            className="mi"
                            key={t.identifier}
                            onSelect={() => void move(t.identifier)}
                          >
                            {t.label}
                          </DropdownMenu.Item>
                        ))}
                      </DropdownMenu.SubContent>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Sub>
                )}
                <DropdownMenu.Separator className="msep" />
                <DropdownMenu.Item
                  className="mi danger"
                  onSelect={() => void remove()}
                >
                  {Icon.trash}Delete for good
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      )}
      {!editing && below}
    </li>
  );
}

export function Review() {
  const app = useApp();
  const ask = useDialog();
  const saveEdit = useSaveEdit();
  const [focus, setFocus] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const [others, setOthers] = useState<string | null>(null);
  // The item whose topic list is open, and the one that takes the name
  // of a new topic, with the name so far.
  const [picking, setPicking] = useState<string | null>(null);
  // Opened by the key T: on closing, the focus stays with the view.
  const [byKey, setByKey] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // The topic a row added whose assignment then failed: Enter assigns
  // it again instead of adding it a second time.
  const [made, setMade] = useState<{ item: string; id: string } | null>(null);
  // An item assigned a topic and its neighbour, which takes the ring
  // when the item leaves the view, as after a decision.
  const [after, setAfter] = useState<{ from: string; to: string } | null>(null);
  // The ring shows once the keys are used, not on every visit.
  const [keyed, setKeyed] = useState(false);
  const pod = app.pod;

  const named = new Set(app.pending.flatMap((p) => p.items));
  const items = pod?.items ?? [];
  const itemOf = (id: string) => items.find((i) => i.identifier === id);
  const waiting = items.filter(
    (i) =>
      i.state === "waiting" && i.topic !== null && !named.has(i.identifier),
  );
  const loose = items.filter((i) => i.state === "waiting" && i.topic === null);
  const byTopic = new Map<string, Item[]>();
  for (const i of waiting)
    byTopic.set(i.topic ?? "", [...(byTopic.get(i.topic ?? "") ?? []), i]);
  // A review the window does not hold (opened in another window or by
  // the command line): share add again names its items.
  const open = (pod?.sharing ?? []).filter(
    (s) => s.review && !app.pending.some((p) => p.topic === s.topic),
  );

  // The order the keys walk through.
  const order = [
    ...app.pending.flatMap((p) => p.items),
    ...[...byTopic.values()].flat().map((i) => i.identifier),
    ...loose.map((i) => i.identifier),
  ].filter((id) => !leaving.has(id));
  const current =
    focus !== null && order.includes(focus)
      ? focus
      : after !== null && focus === after.from && order.includes(after.to)
        ? after.to
        : order[0];

  // A decision on an item of a review before a first reader: when none
  // is left, share add again, which now gives the access. Read from the
  // latest list: other decisions may have changed it since.
  const decidedInShare = async (identifier: string) => {
    const share = app.pendingNow().find((p) => p.items.includes(identifier));
    if (share === undefined) return;
    const same = (p: PendingShare) =>
      p.topic === share.topic && p.contact === share.contact;
    app.setPending((all) =>
      all.map((p) =>
        same(p)
          ? { ...p, items: p.items.filter((id) => id !== identifier) }
          : p,
      ),
    );
    if (app.pendingNow().find(same)?.items.length !== 0) return;
    const done = await app.run("share add", {
      topic: share.topic,
      contact: share.contact,
      "every-role": true,
    });
    if (done.ok) app.setPending((all) => all.filter((p) => !same(p)));
    else if (done.error.code === "decision-needed") {
      const items = Array.isArray(done.error.items)
        ? (done.error.items as string[])
        : [];
      app.setPending((all) => all.map((p) => (same(p) ? { ...p, items } : p)));
    }
  };

  const decide = async (
    item: Item,
    words: "item release" | "item keep-private",
  ) => {
    setLeaving((s) => new Set(s).add(item.identifier));
    const at = order.indexOf(item.identifier);
    setFocus(order[at + 1] ?? order[at - 1] ?? null);
    const done = await app.run(words, { id: item.identifier });
    if (done.ok) {
      await decidedInShare(item.identifier);
      await app.refresh();
    }
    setLeaving((s) => {
      const next = new Set(s);
      next.delete(item.identifier);
      return next;
    });
  };

  const decideAll = async (
    topic: Topic | undefined,
    list: Item[],
    words: "item release" | "item keep-private",
  ) => {
    const label = topic?.label ?? "";
    const readers = (topic?.readers.people ?? []).map(
      (p) => app.nameOf(p) ?? p,
    );
    const yes = await ask(
      words === "item release"
        ? {
            title: `Include ${plural(list.length, "memory", "memories")} in ${label}?`,
            lines: [
              readers.length > 0
                ? `${readers.join(", ")} will be able to read them.`
                : `The readers of ${label} will be able to read them.`,
            ],
            confirm: "Include all",
          }
        : {
            title: `Keep ${plural(list.length, "memory", "memories")} private?`,
            lines: [`They stay in ${label}, for you and your agents only.`],
            confirm: "Keep all private",
          },
    );
    if (!yes) return;
    setLeaving(new Set(list.map((i) => i.identifier)));
    for (const i of list) {
      const done = await app.run(words, { id: i.identifier });
      if (!done.ok) break;
    }
    await app.refresh();
    setLeaving(new Set());
  };

  const save = async (item: Item, text: string) => {
    const done = await saveEdit(item.identifier, text);
    if (!done.ok) return false;
    // A review before a first reader names the new version from now on.
    app.setPending((all) =>
      all.map((p) => ({
        ...p,
        items: p.items.map((id) =>
          id === item.identifier ? done.body.identifier : id,
        ),
      })),
    );
    // A row open on the item stays with its new version.
    const renamed = (id: string | null) =>
      id === item.identifier ? done.body.identifier : id;
    setNaming(renamed);
    setPicking(renamed);
    setMade((m) =>
      m?.item === item.identifier ? { ...m, item: done.body.identifier } : m,
    );
    setEditing(null);
    setFocus(done.body.identifier);
    await app.refresh();
    return true;
  };

  const resume = async (topic: string, contact: string) => {
    const done = await app.run("share add", {
      topic,
      contact,
      "every-role": true,
    });
    if (!done.ok && done.error.code === "decision-needed")
      app.setPending((all) => [
        ...all.filter((p) => p.topic !== topic || p.contact !== contact),
        {
          topic,
          contact,
          items: Array.isArray(done.error.items)
            ? (done.error.items as string[])
            : [],
        },
      ]);
    await app.refresh();
  };

  // The keys: ↑ ↓ (or J K) walk, I includes, P keeps private, E edits,
  // T opens the topic list of an item without a topic.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (
      editing !== null ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.defaultPrevented ||
      el.closest(
        "input, textarea, [contenteditable], [role=dialog], [role=menu], [role=listbox], [role=combobox]",
      ) !== null
    )
      return;
    const at = current === undefined ? -1 : order.indexOf(current);
    const item = current === undefined ? undefined : itemOf(current);
    const k = e.key.toLowerCase();
    if (["arrowdown", "arrowup", "j", "k", "i", "p", "e", "t"].includes(k))
      setKeyed(true);
    if (k === "arrowdown" || k === "j") {
      e.preventDefault();
      setFocus(order[Math.min(at + 1, order.length - 1)] ?? null);
    } else if (k === "arrowup" || k === "k") {
      e.preventDefault();
      setFocus(order[Math.max(at - 1, 0)] ?? null);
    } else if (item === undefined) {
      return;
    } else if (k === "i" && item.topic !== null) {
      e.preventDefault();
      void decide(item, "item release");
    } else if (k === "p" && item.topic !== null) {
      e.preventDefault();
      void decide(item, "item keep-private");
    } else if (k === "e") {
      e.preventDefault();
      setEditing(item.identifier);
    } else if (k === "t" && item.topic === null) {
      e.preventDefault();
      setByKey(true);
      setPicking(item.identifier);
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

  const assign = async (item: Item, topic: string) => {
    const at = order.indexOf(item.identifier);
    const next = order[at + 1] ?? order[at - 1];
    setFocus(item.identifier);
    setAfter(next === undefined ? null : { from: item.identifier, to: next });
    const done = await app.run("item assign-topic", {
      id: item.identifier,
      topic,
      "move-if-unread": true,
    });
    // A topic assigned ends this item's row, not another item's; one
    // that failed keeps it, with its name, to try again. A row opened
    // again later starts empty, so its name needs no clearing here.
    if (done.ok) {
      setNaming((n) => (n === item.identifier ? null : n));
      setMade((m) => (m?.item === item.identifier ? null : m));
    }
    await app.refresh();
  };
  const label = draft.trim();
  // The topic this row added already is no clash with its own name.
  const again = made !== null && made.item === naming ? made.id : null;
  const problem = nameProblem(
    label,
    (pod?.topics ?? []).map((t) => t.identifier).filter((t) => t !== again),
  );
  const stopNaming = () => {
    setNaming(null);
    setDraft("");
    setMade(null);
  };
  // A new topic, named in the card, and the item assigned to it; a
  // second Enter while it runs adds nothing. Holds the item it runs for.
  const adding = useRef<string | null>(null);
  // The row's field, focused again when "New topic…" is chosen for the
  // item whose row is open already (the field then stays mounted).
  const nameField = useRef<HTMLInputElement>(null);
  const addTopic = async (item: Item) => {
    if (
      label === "" ||
      problem !== null ||
      adding.current !== null ||
      item.topic !== null
    )
      return;
    adding.current = item.identifier;
    try {
      const id = identifierOf(label);
      if (id !== again) {
        const added = await app.run("topic add", {
          id,
          ...(label === id ? {} : { label }),
        });
        if (!added.ok) return;
        setMade({ item: item.identifier, id });
      }
      await assign(item, id);
    } finally {
      adding.current = null;
    }
  };

  if (pod === null) return null;
  const topicOf = (id: string | null) =>
    pod.topics.find((t) => t.identifier === id);

  const card = (
    i: Item,
    extra: { onDecide?: boolean; picker?: boolean } = { onDecide: true },
  ) => (
    <Card
      key={i.identifier}
      item={i}
      focused={keyed && current === i.identifier}
      leaving={leaving.has(i.identifier)}
      editing={editing === i.identifier}
      onFocus={() => {
        setFocus(i.identifier);
        setKeyed(false);
      }}
      {...(extra.onDecide === true
        ? { onDecide: (words) => void decide(i, words) }
        : {})}
      onEdit={() => {
        setEditing(i.identifier);
      }}
      onSaved={(text) => save(i, text)}
      onCancelEdit={() => {
        setEditing(null);
      }}
      below={
        extra.picker === true && naming === i.identifier ? (
          <form
            className="crow newtopic"
            onSubmit={(e) => {
              e.preventDefault();
              void addTopic(i);
            }}
          >
            <span className="ntag">{Icon.tag}</span>
            <span className="nfields">
              <input
                ref={nameField}
                aria-label="Name of the new topic"
                placeholder="Name of the new topic"
                autoFocus
                // A topic added already keeps its name: a new one would
                // add a second topic.
                readOnly={again !== null}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                }}
                onKeyDown={(e) => {
                  // Not while the topic is being added: it is assigned
                  // anyway, so the row stays until it is done.
                  if (e.key === "Escape" && adding.current !== i.identifier)
                    stopNaming();
                }}
                onBlur={() => {
                  if (label === "") stopNaming();
                }}
              />
              <span
                className={`nid${problem === null ? "" : " bad"}`}
                aria-live="polite"
              >
                {label === ""
                  ? "Enter to add, Esc to cancel"
                  : again !== null
                    ? `${again} is added; Enter assigns it, Esc cancels`
                    : (problem ?? identifierOf(label))}
              </span>
            </span>
          </form>
        ) : undefined
      }
    >
      {extra.picker === true ? (
        <Select
          label="Choose a topic"
          choices={topicChoices(pod.topics, app.nameOf, (id) =>
            pod.sharing.some((s) => s.topic === id),
          ).map((c) => ({
            ...c,
            icon: c.shared ? Icon.people : Icon.lock,
          }))}
          title="Choose a topic (T)"
          onChange={(topic) => {
            // Not while a new topic is being added for this item.
            if (adding.current !== i.identifier) void assign(i, topic);
          }}
          action={{
            label: "New topic…",
            onSelect: () => {
              // Again on the same item: the name typed so far stays,
              // and the field takes the focus back.
              if (naming === i.identifier) nameField.current?.focus();
              else setDraft("");
              setNaming(i.identifier);
            },
          }}
          open={picking === i.identifier}
          onOpenChange={(o) => {
            if (o) setByKey(false);
            setPicking(o ? i.identifier : null);
          }}
          refocus={!byKey}
        />
      ) : undefined}
    </Card>
  );

  const nothing =
    app.pending.length === 0 &&
    open.length === 0 &&
    waiting.length === 0 &&
    loose.length === 0;
  if (nothing)
    return (
      <div className="page review">
        <div className="caught">
          <span className="ring">{Icon.check}</span>
          <b>All caught up</b>
        </div>
      </div>
    );

  return (
    <div className="page review">
      {app.pending.map((share) => {
        const contact = app.contacts.find((c) => c.handle === share.contact);
        const name = contact?.name ?? share.contact;
        const key = `${share.topic} ${share.contact}`;
        const rest = items.filter(
          (i) =>
            i.topic === share.topic &&
            i.state !== "declined" &&
            !share.items.includes(i.identifier),
        );
        return (
          <section className="rsec first" key={key}>
            <header className="rhead">
              <span className="rtag">{app.labelOf(share.topic)}</span>
              <span className="rarrow">{Icon.move}</span>
              <Avatar
                webId={contact?.person}
                name={contact?.name ?? null}
                fallback={share.contact}
                size={22}
              />
              <b>{name}</b>
              <span className="rcount">
                {plural(share.items.length, "to decide", "to decide")}
              </span>
            </header>
            <ul className="rcards">
              {share.items.flatMap((id) => {
                const i = itemOf(id);
                return i === undefined ? [] : [card(i)];
              })}
            </ul>
            {rest.length > 0 && (
              <>
                <button
                  type="button"
                  className="rlink alsoread"
                  aria-expanded={others === key}
                  onClick={() => {
                    setOthers(others === key ? null : key);
                  }}
                >
                  {others === key ? "Hide" : "Show"} the{" "}
                  {plural(rest.length, "memory", "memories")} {name} will read
                  as well
                </button>
                {others === key && (
                  <ul className="ralso">
                    {rest.map((i) => (
                      <li key={i.identifier}>
                        <Markdown text={i.content} />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        );
      })}

      {open.flatMap((s) =>
        s.readers
          .filter((r) => r.state === "adding" && r.handle !== null)
          .map((r) => (
            <section className="rsec paused" key={`${s.topic} ${r.person}`}>
              <header className="rhead">
                <span className="rtag">{app.labelOf(s.topic)}</span>
                <span className="rarrow">{Icon.move}</span>
                <Avatar
                  webId={r.person}
                  name={app.nameOf(r.person)}
                  fallback={r.handle ?? "?"}
                  size={22}
                />
                <b>{app.nameOf(r.person) ?? r.handle}</b>
                <button
                  type="button"
                  className="btn yes go"
                  onClick={() => void resume(s.topic, r.handle ?? "")}
                >
                  Continue sharing
                </button>
              </header>
            </section>
          )),
      )}

      {[...byTopic.entries()].map(([id, list]) => {
        const topic = topicOf(id);
        return (
          <section className="rsec" key={id}>
            <header className="rhead">
              <span className="rtag">{topic?.label ?? id}</span>
              <Readers topic={topic} />
              <span className="rcount">{String(list.length)}</span>
              {list.length > 1 && (
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger
                    className="ib"
                    aria-label={`All in ${topic?.label ?? id}`}
                    title="All at once"
                  >
                    {more}
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="menu"
                      align="end"
                      sideOffset={4}
                      collisionPadding={12}
                    >
                      <DropdownMenu.Item
                        className="mi"
                        onSelect={() =>
                          void decideAll(topic, list, "item release")
                        }
                      >
                        {Icon.check}Include all {String(list.length)}
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className="mi"
                        onSelect={() =>
                          void decideAll(topic, list, "item keep-private")
                        }
                      >
                        {Icon.lock}Keep all {String(list.length)} private
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              )}
            </header>
            <ul className="rcards">{list.map((i) => card(i))}</ul>
          </section>
        );
      })}

      {loose.length > 0 && (
        <section className="rsec">
          <header className="rhead">
            <span className="rtag none">No topic yet</span>
            <span className="rcount">{String(loose.length)}</span>
          </header>
          <ul className="rcards">
            {loose.map((i) => card(i, { picker: true }))}
          </ul>
        </section>
      )}
    </div>
  );
}
