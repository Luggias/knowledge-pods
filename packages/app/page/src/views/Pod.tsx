// The Pod (specification of the app, "The views") as the Finder's column
// view: the topics, the memories of the chosen topic, the chosen memory.
// Search and filters narrow the memories; a menu (⋯ or a right click)
// moves, keeps private, withdraws and deletes them, one or several; a
// memory is dragged onto a topic to move it. Menus and popovers are
// Radix's (ADR-0067); a memory is rendered as Markdown (ADR-0069).
import { ContextMenu, DropdownMenu, Popover } from "radix-ui";
import {
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { identifierOf, nameProblem } from "../../../src/topic-name.ts";
import { readersOf } from "../../../src/topic-readers.ts";
import type { Item, Topic } from "../api.ts";
import { useDialog } from "../dialog.tsx";
import { Markdown } from "../markdown.tsx";
import { Select } from "../select.tsx";
import { useApp, useMoveItem, useSaveEdit } from "../state.tsx";
import { Avatar, Icon } from "../ui.tsx";
import { notRead } from "./WhenRead.tsx";

// CodeMirror loads when a memory is first edited, not with the page.
const MarkdownEditor = lazy(() => import("../editor.tsx"));

/** Who can read a memory, as the list shows it. */
type Kind = "shared" | "private" | "waiting";
type Seg = "all" | Kind;

const segs: [Seg, string][] = [
  ["all", "All"],
  ["shared", "Shared"],
  ["private", "Only you"],
  ["waiting", "Waiting"],
];

interface Filters {
  type: string;
  by: string;
  when: string;
  reader: string;
}
const noFilters: Filters = {
  type: "any",
  by: "any",
  when: "any",
  reader: "any",
};

/** The first line of the text without its Markdown marks. */
export function titleOf(content: string): string {
  return (
    content
      .split("\n")
      .map((l) =>
        l
          .replace(/^\s*(#+|>|[-*+]|\d+\.)\s*(\[[ xX]\]\s*)?/, "")
          .replace(/[*_`]/g, "")
          .replace(/\[(.+?)\]\(.+?\)/g, "$1")
          .trim(),
      )
      .find(Boolean) ?? content
  );
}

const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const daysAgo = (iso: string) => (Date.now() - Date.parse(iso)) / 86_400_000;
const isToday = (iso: string) =>
  new Date(iso).toDateString() === new Date().toDateString();
const plural = (n: number, one: string, many: string) =>
  `${String(n)} ${n === 1 ? one : many}`;

/** The text with each place the search found marked. */
function Marked({ text, q }: { text: string; q: string }) {
  if (q === "") return <>{text}</>;
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  let at = 0;
  for (let i = lower.indexOf(needle); i >= 0; i = lower.indexOf(needle, at)) {
    parts.push(
      text.slice(at, i),
      <mark key={i}>{text.slice(i, i + q.length)}</mark>,
    );
    at = i + q.length;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

// The parts of a menu, the same in the ⋯ menu and in the right click's.
type Kit = {
  Item: typeof DropdownMenu.Item;
  Sub: typeof DropdownMenu.Sub;
  SubTrigger: typeof DropdownMenu.SubTrigger;
  SubContent: typeof DropdownMenu.SubContent;
  Separator: typeof DropdownMenu.Separator;
  Portal: typeof DropdownMenu.Portal;
};
const dropKit: Kit = DropdownMenu;
const contextKit: Kit = ContextMenu;

const more = (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="5" cy="10" r="1.3" />
    <circle cx="10" cy="10" r="1.3" />
    <circle cx="15" cy="10" r="1.3" />
  </svg>
);
const search = (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="9" cy="9" r="5" />
    <path d="m13 13 3.5 3.5" />
  </svg>
);
const filter = (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M3.5 6h13M6 10h8M8.5 14h3" />
  </svg>
);
const waitIcon = (
  <svg viewBox="0 0 14 14" aria-hidden="true">
    <circle cx="7" cy="7" r="5" />
    <path d="M7 4.3V7l1.8 1.2" />
  </svg>
);
const stateIcon = (k: Kind) =>
  k === "waiting" ? waitIcon : k === "shared" ? Icon.eye : Icon.lock;

/** Share a topic: pick a contact (specification of the app). */
function SharePanel({ topic, close }: { topic: Topic; close: () => void }) {
  const app = useApp();
  const [chosen, setChosen] = useState<string | null>(null);
  const readers = new Set(topic.readers.people);
  const candidates = app.contacts.filter((c) => !readers.has(c.person));
  const share = async () => {
    if (chosen === null) return;
    close();
    // No roles are shown in the prototype, so a contact reads in every
    // role (ADR-0006, ADR-0007).
    const done = await app.run("share add", {
      topic: topic.identifier,
      contact: chosen,
      "every-role": true,
    });
    if (!done.ok && done.error.code === "decision-needed") {
      const items = Array.isArray(done.error.items)
        ? (done.error.items as string[])
        : [];
      app.setPending((all) => [
        ...all.filter(
          (p) => p.topic !== topic.identifier || p.contact !== chosen,
        ),
        { topic: topic.identifier, contact: chosen, items },
      ]);
      app.go("review");
    }
    await app.refresh();
  };
  return (
    <>
      <h3>Share {topic.label}</h3>
      {app.reads.contacts !== "read" ? (
        <p className="pnone err">{notRead.contacts}.</p>
      ) : candidates.length === 0 ? (
        <p className="quiet">Everyone in your address book reads it.</p>
      ) : (
        <div className="plist" role="listbox" aria-label="Contacts">
          {candidates.map((c) => (
            <button
              type="button"
              role="option"
              aria-selected={chosen === c.handle}
              key={c.handle}
              className={`p${chosen === c.handle ? " sel" : ""}`}
              onClick={() => {
                setChosen(c.handle);
              }}
            >
              <Avatar webId={c.person} name={c.name} fallback={c.handle} />
              <span className="nm">{c.name ?? c.handle}</span>
              {chosen === c.handle && Icon.check}
            </button>
          ))}
        </div>
      )}
      <div className="acts">
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="btn yes"
          disabled={chosen === null}
          onClick={() => void share()}
        >
          Share
        </button>
      </div>
    </>
  );
}

/** A reader of a topic, with "Stop sharing" behind a click. */
function Reader({ topic, person }: { topic: Topic; person: string }) {
  const app = useApp();
  const ask = useDialog();
  const [open, setOpen] = useState(false);
  const contact = app.contacts.find((c) => c.person === person);
  const name = contact?.name ?? contact?.handle ?? person;
  const stop = async () => {
    if (contact === undefined) return;
    setOpen(false);
    const yes = await ask({
      title: `Stop sharing ${topic.label} with ${name}?`,
      lines: [
        `${name} can no longer read ${topic.label}: ${plural(topic.items, "memory", "memories")}.`,
        `Their agents stop finding it at their next recall.`,
        `What they already read stays with them.`,
      ],
      confirm: "Stop sharing",
      danger: true,
      typed: contact.handle,
    });
    if (!yes) return;
    await app.run("share remove", {
      topic: topic.identifier,
      contact: contact.handle,
    });
    await app.refresh();
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="reader" title={name}>
        <Avatar
          webId={person}
          name={contact?.name ?? null}
          fallback="?"
          size={20}
        />
        <span>{name}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="pop"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
        >
          <div className="who">
            <Avatar webId={person} name={contact?.name ?? null} fallback="?" />
            <b>{name}</b>
          </div>
          <p className="quiet">Reads {topic.label}.</p>
          {app.reads.contacts !== "read" && (
            <p className="pnone err">{notRead.contacts}.</p>
          )}
          {contact && (
            <div className="acts">
              <button
                type="button"
                className="btn danger"
                onClick={() => void stop()}
              >
                Stop sharing
              </button>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** What the right click was on. */
type Target = { kind: "mem"; id: string } | { kind: "topic"; id: string };

export function PodView() {
  const app = useApp();
  const ask = useDialog();
  const saveEdit = useSaveEdit();
  const moveItem = useMoveItem();
  const root = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const topics = app.pod?.topics ?? [];
  const items = (app.pod?.items ?? []).filter((i) => i.topic !== null);
  const me = app.me?.webId;

  // A view that sent the person here may name the topic to open.
  const [topicId, setTopicId] = useState<string | null>(() => app.aim);
  const { clearAim } = app;
  useEffect(() => {
    clearAim();
  }, [clearAim]);
  const [sel, setSelState] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [col, setCol] = useState(0);
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState<Seg>("all");
  const [f, setF] = useState<Filters>(noFilters);
  const [widths, setWidths] = useState<[number, number]>([250, 390]);
  const [sharing, setSharing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [dragging, setDragging] = useState<string[]>([]);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const grip = useRef<{ i: 0 | 1; x: number; w: number } | null>(null);

  const topicOf = (id: string | null) =>
    topics.find((t) => t.identifier === id);
  const itemOf = (id: string) => items.find((i) => i.identifier === id);
  const topic = topicOf(topicId);
  const inTopic = (t: Topic) => items.filter((i) => i.topic === t.identifier);
  const whoReads = (t: Topic) =>
    readersOf(
      t,
      app.pod?.sharing.find((s) => s.topic === t.identifier),
      app.nameOf,
    );
  const names = (t: Topic) =>
    whoReads(t)
      .map((r) => r.name)
      .join(", ");
  /** A memory is read by the topic's readers unless it waits or was kept. */
  const kindOf = (item: Item, t: Topic | undefined): Kind => {
    if (item.state === "waiting") return "waiting";
    if (item.state === "declined") return "private";
    return t !== undefined && whoReads(t).length > 0 ? "shared" : "private";
  };

  const passes = (i: Item, withSeg: boolean) => {
    const t = topicOf(i.topic);
    const k = kindOf(i, t);
    if (q !== "" && !i.content.toLowerCase().includes(q.toLowerCase()))
      return false;
    if (withSeg && seg !== "all" && k !== seg) return false;
    if (f.type !== "any" && i.memoryType !== f.type) return false;
    if (f.by === "you" && i.attributedTo !== me) return false;
    if (f.by === "agent" && i.attributedTo === me) return false;
    if (f.when === "0" && !isToday(i.generatedAtTime)) return false;
    if (
      f.when !== "any" &&
      f.when !== "0" &&
      daysAgo(i.generatedAtTime) > Number(f.when)
    )
      return false;
    if (f.reader === "me" && k === "shared") return false;
    if (
      f.reader !== "any" &&
      f.reader !== "me" &&
      !(
        k === "shared" &&
        t !== undefined &&
        whoReads(t).some((r) => (r.person ?? r.name) === f.reader)
      )
    )
      return false;
    return true;
  };

  // The memories of the chosen topic in the order the list shows them:
  // with many, those that wait first, then the shared, then the private.
  const list = topic ? inTopic(topic).filter((i) => passes(i, true)) : [];
  const grouped = seg === "all" && list.length > 12;
  const groups: [Kind, string][] = [
    ["waiting", "Waits for review"],
    ["shared", "Shared"],
    ["private", "Only you"],
  ];
  const ordered = grouped
    ? groups.flatMap(([k]) => list.filter((i) => kindOf(i, topic) === k))
    : list;

  // A selection keeps only what is still in the list.
  const shownIds = new Set(ordered.map((i) => i.identifier));
  const chosen = sel.filter((id) => shownIds.has(id));
  const one = chosen.length === 1 ? itemOf(chosen[0] ?? "") : undefined;
  // Another selection ends the editing.
  const select = (ids: string[]) => {
    setSelState(ids);
    setEditing(false);
  };
  // A changed draft is dropped only after the person agreed (ADR-0068).
  const guard = (then: () => void) => {
    if (!editing || !changed) {
      then();
      return;
    }
    void ask({
      title: "Discard your changes?",
      lines: ["The memory stays as it was."],
      confirm: "Discard",
      danger: true,
    }).then((yes) => {
      if (yes) then();
    });
  };
  const save = async (item: Item, text: string) => {
    const done = await saveEdit(item.identifier, text);
    if (!done.ok) return false;
    await app.refresh();
    select([done.body.identifier]);
    setAnchor(done.body.identifier);
    return true;
  };

  const shownTopics =
    q === ""
      ? topics
      : topics.filter(
          (t) =>
            inTopic(t).some((i) => passes(i, false)) ||
            t.label.toLowerCase().includes(q.toLowerCase()),
        );
  // By WebID, or by name for a group: once each, over all topics.
  const readersAll = new Map(
    topics.flatMap(whoReads).map((r) => [r.person ?? r.name, r.name]),
  );
  const fields: [keyof Filters, string, [string, string][]][] = [
    [
      "type",
      "Type",
      [
        ["any", "Any type"],
        ["semantic", "Semantic"],
        ["episodic", "Episodic"],
        ["procedural", "Procedural"],
      ],
    ],
    [
      "by",
      "Remembered by",
      [
        ["any", "Anyone"],
        ["agent", "Your agents"],
        ["you", "You, by hand"],
      ],
    ],
    [
      "when",
      "Remembered",
      [
        ["any", "Any time"],
        ["0", "Today"],
        ["7", "Last 7 days"],
        ["30", "Last 30 days"],
      ],
    ],
    [
      "reader",
      "Can read",
      [["any", "Anyone"], ["me", "Only you"], ...readersAll],
    ],
  ];
  const active = Object.values(f).filter((v) => v !== "any").length;

  const openTopic = (id: string | null) => {
    guard(() => {
      setTopicId(id);
      select([]);
      setAnchor(null);
      setCol(0);
    });
  };
  const clickMemory = (
    id: string,
    e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean },
  ) => {
    const plain = !e.metaKey && !e.ctrlKey && !e.shiftKey;
    if (plain && chosen.length === 1 && chosen[0] === id) {
      setCol(1);
      return;
    }
    guard(() => {
      chooseMemory(id, e);
    });
  };
  const chooseMemory = (
    id: string,
    e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean },
  ) => {
    const ids = ordered.map((i) => i.identifier);
    if (e.metaKey || e.ctrlKey) {
      select(
        chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id],
      );
      setAnchor(id);
    } else if (e.shiftKey && anchor !== null && ids.includes(anchor)) {
      const a = ids.indexOf(anchor);
      const b = ids.indexOf(id);
      select(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else {
      select([id]);
      setAnchor(id);
    }
    setCol(1);
  };

  // The commands, one memory after another, then the Pod read again.
  const runEach = async (
    ids: string[],
    words: string,
    args: (id: string) => Record<string, string | boolean>,
  ) => {
    for (const id of ids) {
      const done = await app.run(words, args(id));
      if (!done.ok) break;
    }
    await app.refresh();
  };
  const readersOfAll = (ids: string[]) => {
    const shared = ids
      .map(itemOf)
      .filter(
        (i): i is Item =>
          i !== undefined && kindOf(i, topicOf(i.topic)) === "shared",
      );
    // Once each, by WebID: two people may have the same name.
    return [
      ...new Map(
        shared.flatMap((i) => {
          const t = topicOf(i.topic);
          return t === undefined
            ? []
            : whoReads(t).map((r) => [r.person ?? r.name, r.name] as const);
        }),
      ).values(),
    ].join(", ");
  };
  const moveTo = async (ids: string[], to: string) => {
    select([]);
    // The waiting and declined ones first: what one would replace is
    // looked for in the topic it leaves, so it must still lie there.
    const waits = (id: string) =>
      ["waiting", "declined"].includes(itemOf(id)?.state ?? "");
    for (const id of [
      ...ids.filter(waits),
      ...ids.filter((one) => !waits(one)),
    ])
      if (!(await moveItem(id, to))) break;
    await app.refresh();
  };
  const keepPrivate = (ids: string[]) =>
    runEach(
      ids.filter((id) => itemOf(id)?.state === "waiting"),
      "item keep-private",
      (id) => ({ id }),
    );
  const withdraw = async (ids: string[]) => {
    const readers = readersOfAll(ids);
    const yes = await ask({
      title:
        ids.length === 1
          ? "Withdraw this memory?"
          : `Withdraw ${String(ids.length)} memories?`,
      lines: [
        "No agent uses it any more, yours or a reader's.",
        "It stays in your Pod as an earlier version.",
        ...(readers === ""
          ? []
          : [`Readers who no longer find it: ${readers}.`]),
      ],
      confirm: "Withdraw",
    });
    if (!yes) return;
    select([]);
    await runEach(ids, "item withdraw", (id) => ({ id }));
  };
  const remove = async (ids: string[]) => {
    const readers = readersOfAll(ids);
    const yes = await ask({
      title:
        ids.length === 1
          ? "Delete this memory for good?"
          : `Delete ${String(ids.length)} memories for good?`,
      lines: [
        "It is deleted from your Pod with its earlier versions, except one still in use.",
        ...(readers === ""
          ? []
          : [`Readers who no longer find it: ${readers}.`]),
        "This cannot be undone.",
      ],
      confirm: "Delete",
      danger: true,
    });
    if (!yes) return;
    select([]);
    await runEach(ids, "item delete", (id) => ({ id, "confirm-delete": id }));
  };
  const renameTopic = async (t: Topic) => {
    setRenaming(null);
    const to = newName.trim();
    if (to === "" || to === t.identifier) return;
    const done = await app.run("topic rename", { old: t.identifier, new: to });
    if (done.ok && topicId === t.identifier) setTopicId(to);
    await app.refresh();
  };
  const removeTopic = async (t: Topic) => {
    const yes = await ask({
      title: `Remove the topic ${t.label}?`,
      lines: [
        "The topic and its container leave your Pod.",
        ...(whoReads(t).length > 0
          ? [`Readers who lose access: ${names(t)}.`]
          : []),
        "Your agents can no longer put memories into it.",
      ],
      confirm: "Remove topic",
      danger: true,
      typed: t.identifier,
    });
    if (!yes) return;
    await app.run("topic remove", { id: t.identifier });
    if (topicId === t.identifier) openTopic(null);
    await app.refresh();
  };
  // A new topic: its name, and the identifier the name gives.
  const label = draft.trim();
  const newId = identifierOf(label);
  const idProblem = nameProblem(
    label,
    topics.map((t) => t.identifier),
  );
  const stopAdding = () => {
    setAdding(false);
    setDraft("");
  };
  const addTopic = async () => {
    if (label === "" || idProblem !== null) return;
    const done = await app.run("topic add", {
      id: newId,
      ...(label === newId ? {} : { label }),
    });
    if (done.ok) {
      stopAdding();
      await app.refresh();
      openTopic(newId);
    }
  };

  const memoryItems = (M: Kit, ids: string[]) => {
    const from = itemOf(ids[0] ?? "")?.topic ?? null;
    const waiting = ids.filter((id) => itemOf(id)?.state === "waiting").length;
    const n = ids.length > 1 ? ` ${String(ids.length)}` : "";
    const editable = ids.length === 1 ? itemOf(ids[0] ?? "") : undefined;
    return (
      <>
        {editable && (
          <M.Item
            className="mi"
            onSelect={() => {
              select([editable.identifier]);
              setAnchor(editable.identifier);
              setEditing(true);
            }}
          >
            {Icon.edit}Edit Markdown<kbd>↵</kbd>
          </M.Item>
        )}
        <M.Sub>
          <M.SubTrigger className="mi">
            {Icon.move}Move to<span className="chv">{Icon.chevron}</span>
          </M.SubTrigger>
          <M.Portal>
            <M.SubContent className="menu" sideOffset={4} collisionPadding={12}>
              {topics
                .filter((t) => t.identifier !== from)
                .map((t) => (
                  <M.Item
                    className="mi"
                    key={t.identifier}
                    onSelect={() => void moveTo(ids, t.identifier)}
                  >
                    {t.label}
                  </M.Item>
                ))}
            </M.SubContent>
          </M.Portal>
        </M.Sub>
        {waiting > 0 && (
          <M.Item className="mi" onSelect={() => void keepPrivate(ids)}>
            {Icon.lock}Keep private{ids.length > 1 ? ` ${String(waiting)}` : ""}
          </M.Item>
        )}
        <M.Item className="mi" onSelect={() => void withdraw(ids)}>
          {Icon.withdraw}Withdraw{n}
        </M.Item>
        <M.Separator className="msep" />
        <M.Item className="mi danger" onSelect={() => void remove(ids)}>
          {Icon.trash}Delete
          {ids.length > 1 ? ` ${String(ids.length)} memories` : ""}
        </M.Item>
      </>
    );
  };
  const topicItems = (M: Kit, t: Topic) => (
    <>
      <M.Item
        className="mi"
        onSelect={() => {
          openTopic(t.identifier);
        }}
      >
        {Icon.chevron}Open
      </M.Item>
      <M.Item
        className="mi"
        onSelect={() => {
          openTopic(t.identifier);
          setSharing(true);
        }}
      >
        {Icon.share}Share…
      </M.Item>
      <M.Item
        className="mi"
        onSelect={() => {
          setNewName(t.identifier);
          setRenaming(t.identifier);
        }}
      >
        {Icon.edit}Rename
      </M.Item>
      {inTopic(t).length === 0 && (
        <>
          <M.Separator className="msep" />
          <M.Item className="mi danger" onSelect={() => void removeTopic(t)}>
            {Icon.trash}Remove topic
          </M.Item>
        </>
      )}
    </>
  );
  const moreMenu = (label: string, content: ReactNode, trigger?: ReactNode) => (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        {trigger ?? (
          <button type="button" className="ib" aria-label={label} title={label}>
            {more}
          </button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="menu"
          align="end"
          sideOffset={6}
          collisionPadding={12}
        >
          {content}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );

  // The Finder's keys: up and down in a column, left and right between
  // them; ⌘F searches, ⌘A chooses every memory of the list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === "f") {
        e.preventDefault();
        searchField.current?.focus();
        return;
      }
      const el = e.target as HTMLElement;
      if (el === searchField.current) {
        if (e.key === "Escape") setQ("");
        return;
      }
      if (el.closest("input, textarea, [contenteditable]") !== null) return;
      // A key in a menu or a dialog is theirs, and so is one in the editor.
      if (el !== document.body && !root.current?.contains(el)) return;
      if (editing) return;
      const ids = ordered.map((i) => i.identifier);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        if (col === 0 || topic === undefined) {
          const i = shownTopics.findIndex((t) => t.identifier === topicId);
          const next =
            shownTopics[
              Math.min(shownTopics.length - 1, Math.max(0, i + step))
            ];
          if (next) openTopic(next.identifier);
        } else {
          const i = anchor === null ? -1 : ids.indexOf(anchor);
          const next = ids[Math.min(ids.length - 1, Math.max(0, i + step))];
          if (next !== undefined) {
            select([next]);
            setAnchor(next);
          }
        }
      } else if (e.key === "ArrowRight" && col === 0 && ids.length > 0) {
        e.preventDefault();
        setCol(1);
        if (chosen.length === 0 && ids[0] !== undefined) {
          select([ids[0]]);
          setAnchor(ids[0]);
        }
      } else if (e.key === "ArrowLeft" && col > 0) {
        e.preventDefault();
        setCol(0);
        select([]);
      } else if (mod && e.key === "a" && topic !== undefined) {
        e.preventDefault();
        select(ids);
        setCol(1);
      } else if (e.key === "Enter" && one !== undefined) {
        e.preventDefault();
        setEditing(true);
      } else if (e.key === "Escape" && chosen.length > 0) {
        select([]);
      } else if (e.key === "n" && !mod && !e.altKey) {
        e.preventDefault();
        setAdding(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  });

  // Keep the chosen row in sight while the arrows move it.
  useEffect(() => {
    root.current
      ?.querySelector(".mrow.sel")
      ?.scrollIntoView({ block: "nearest" });
  }, [anchor]);

  const crumbs = (
    <>
      <button
        type="button"
        className={`c${topic ? "" : " here"}`}
        onClick={() => {
          openTopic(null);
        }}
      >
        {Icon.pod}Pod
      </button>
      {topic && (
        <>
          {Icon.chevron}
          <button
            type="button"
            className={`c${chosen.length > 0 ? "" : " here"}`}
            onClick={() => {
              select([]);
              setCol(0);
            }}
          >
            {topic.label}
          </button>
        </>
      )}
      {one ? (
        <>
          {Icon.chevron}
          <span className="c here">{titleOf(one.content)}</span>
        </>
      ) : chosen.length > 1 ? (
        <>
          {Icon.chevron}
          <span className="c here">{chosen.length} selected</span>
        </>
      ) : null}
    </>
  );
  const stats = (t: Topic) => {
    const all = inTopic(t);
    const n = (k: Kind) => all.filter((i) => kindOf(i, t) === k).length;
    return `${plural(all.length, "memory", "memories")} · ${String(n("shared"))} shared · ${String(n("waiting"))} waiting`;
  };
  const readersLine = (t: Topic) =>
    whoReads(t).length === 0 ? (
      <span>Only you</span>
    ) : (
      <span className="readers">
        {whoReads(t).map((r) =>
          r.person !== undefined ? (
            <Reader key={r.person} topic={t} person={r.person} />
          ) : (
            // Shown only: the page does not manage groups.
            <span className="reader still" key={r.name}>
              {Icon.people}
              {r.name}
            </span>
          ),
        )}
      </span>
    );

  const topicRow = (t: Topic) => {
    const count = inTopic(t).length;
    const hits =
      q === "" ? 0 : inTopic(t).filter((i) => passes(i, false)).length;
    if (renaming === t.identifier)
      return (
        <form
          key={t.identifier}
          className="crow rename"
          onSubmit={(e) => {
            e.preventDefault();
            void renameTopic(t);
          }}
        >
          <input
            className="input"
            aria-label="New identifier"
            autoFocus
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setRenaming(null);
            }}
            onBlur={() => {
              setRenaming(null);
            }}
          />
        </form>
      );
    return (
      <button
        type="button"
        key={t.identifier}
        className={`crow trow${t.identifier === topicId ? " sel" : ""}${count === 0 ? " none" : ""}${dropOn === t.identifier ? " drop" : ""}`}
        onClick={() => {
          openTopic(t.identifier);
        }}
        onContextMenu={() => {
          setTarget({ kind: "topic", id: t.identifier });
        }}
        onDragOver={(e) => {
          if (dragging.length === 0 || t.identifier === topicId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDropOn(t.identifier);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setDropOn(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const ids = dragging;
          setDropOn(null);
          setDragging([]);
          void moveTo(ids, t.identifier);
        }}
      >
        <span className="name">
          <Marked text={t.label} q={q} />
        </span>
        <span className="mini" title={names(t) || undefined}>
          {whoReads(t).map(
            (r) =>
              r.person !== undefined && (
                <Avatar
                  key={r.person}
                  webId={r.person}
                  name={app.nameOf(r.person)}
                  fallback="?"
                  size={16}
                />
              ),
          )}
          {whoReads(t).some((r) => r.person === undefined) && Icon.people}
        </span>
        {q !== "" ? (
          <span className={hits > 0 ? "hit" : ""}>{hits > 0 ? hits : ""}</span>
        ) : (
          <span className="tally">{count > 0 ? count : ""}</span>
        )}
        <span className="go">{Icon.chevron}</span>
      </button>
    );
  };

  const memoryRow = (i: Item) => {
    const k = kindOf(i, topic);
    return (
      <button
        type="button"
        key={i.identifier}
        className={`crow mrow${chosen.includes(i.identifier) ? " sel" : ""}${dragging.includes(i.identifier) ? " dragging" : ""}`}
        draggable
        onClick={(e) => {
          clickMemory(i.identifier, e);
        }}
        onContextMenu={() => {
          if (!chosen.includes(i.identifier)) {
            select([i.identifier]);
            setAnchor(i.identifier);
          }
          setCol(1);
          setTarget({ kind: "mem", id: i.identifier });
        }}
        onDragStart={(e) => {
          const ids = chosen.includes(i.identifier) ? chosen : [i.identifier];
          if (!chosen.includes(i.identifier)) {
            select(ids);
            setAnchor(i.identifier);
          }
          setDragging(ids);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", ids.join("\n"));
        }}
        onDragEnd={() => {
          setDragging([]);
          setDropOn(null);
        }}
      >
        <i className={`sdot ${k}`} />
        <span className="t">
          <Marked text={titleOf(i.content)} q={q} />
        </span>
        <span className="when">{shortDay(i.generatedAtTime)}</span>
        <span
          className={`st ${k}`}
          title={
            k === "waiting"
              ? "Waits for review"
              : k === "shared"
                ? `${names(topic as Topic)} can read`
                : "Only you"
          }
        >
          {stateIcon(k)}
        </span>
      </button>
    );
  };

  let third: ReactNode;
  if (!topic) {
    third = (
      <div className="dempty">
        <div>
          <b>Your Pod</b>
          {plural(topics.length, "topic", "topics")} ·{" "}
          {plural(items.length, "memory", "memories")}
          <br />
          Choose a topic on the left.
        </div>
      </div>
    );
  } else if (chosen.length > 1) {
    const ms = chosen.map(itemOf).filter((i): i is Item => i !== undefined);
    const n = (k: Kind) => ms.filter((i) => kindOf(i, topic) === k).length;
    third = (
      <div className="bulk">
        <div className="pile">
          <span />
          <span />
          <span>{chosen.length}</span>
        </div>
        <h3>{chosen.length} memories selected</h3>
        <div className="quiet">
          {n("shared")} shared · {n("private")} only you · {n("waiting")}{" "}
          waiting
        </div>
        <div className="quiet">Drag them onto a topic to move them, or</div>
        {moreMenu(
          "Actions",
          memoryItems(dropKit, chosen),
          <button type="button" className="btn">
            {more}Actions
          </button>,
        )}
      </div>
    );
  } else if (one) {
    const k = kindOf(one, topic);
    const by =
      one.attributedTo === me
        ? "you, by hand"
        : one.attributedTo === app.me?.defaultAgent
          ? "your agent"
          : (app.nameOf(one.attributedTo) ?? one.attributedTo);
    third = (
      <div className="preview">
        <div className="meta">
          <span className="pill">{one.memoryType}</span>
          <span className={`pill ${k}`}>
            {stateIcon(k)}
            {k === "waiting"
              ? "Waits for review"
              : k === "shared"
                ? `${names(topic)} can read`
                : "Only you"}
          </span>
          <span className="grow" />
          {moreMenu("More", memoryItems(dropKit, [one.identifier]))}
        </div>
        {editing ? (
          <Suspense
            fallback={<div className="memdoc quiet">Opening the editor…</div>}
          >
            <MarkdownEditor
              key={one.identifier}
              initial={one.content}
              onSave={(text) => save(one, text)}
              onCancel={() => {
                setEditing(false);
              }}
              onChange={setChanged}
            />
          </Suspense>
        ) : (
          <div className="memdoc">
            <Markdown text={one.content} />
            <button
              type="button"
              className="ib pen"
              aria-label="Edit the Markdown"
              title="Edit the Markdown (↵)"
              onClick={() => {
                setEditing(true);
              }}
            >
              {Icon.edit}
            </button>
          </div>
        )}
        <dl className="dfacts">
          <dt>Topic</dt>
          <dd>{topic.label}</dd>
          <dt>Can read</dt>
          <dd>{k === "shared" ? readersLine(topic) : "Only you"}</dd>
          <dt>Remembered</dt>
          <dd>
            {longDay(one.generatedAtTime)}, by {by}
          </dd>
        </dl>
      </div>
    );
  } else {
    const all = inTopic(topic);
    const last = all.reduce<Item | undefined>(
      (a, i) =>
        a === undefined || i.generatedAtTime > a.generatedAtTime ? i : a,
      undefined,
    );
    third = (
      <div className="preview">
        <div className="meta">
          <span className="pill">Topic</span>
          <span className="grow" />
          {moreMenu("More", topicItems(dropKit, topic))}
        </div>
        <h2>{topic.label}</h2>
        <div className="quiet">{stats(topic)}</div>
        <dl className="dfacts">
          <dt>Can read</dt>
          <dd>{readersLine(topic)}</dd>
          <dt>Last memory</dt>
          <dd>{last ? longDay(last.generatedAtTime) : "None yet"}</dd>
        </dl>
        <p className="quiet hint">
          Choose a memory to read it. ⌘-click or ⇧-click chooses several.
        </p>
      </div>
    );
  }

  const counted = (s: Seg) =>
    topic
      ? inTopic(topic).filter(
          (i) => passes(i, false) && (s === "all" || kindOf(i, topic) === s),
        ).length
      : 0;
  const targetTopic = target?.kind === "topic" ? topicOf(target.id) : undefined;

  return (
    <div className="vd" ref={root}>
      <div className="dtools">
        <div className="crumb">{crumbs}</div>
        <span className="grow" />
        <label className="search">
          {search}
          <input
            ref={searchField}
            placeholder="Search memories"
            aria-label="Search memories"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
            }}
          />
          <kbd>⌘F</kbd>
        </label>
        <Popover.Root>
          <Popover.Trigger className="ib" aria-label="Filters" title="Filters">
            {filter}
            {active > 0 && <span className="nbadge">{active}</span>}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="pop filters"
              align="end"
              sideOffset={6}
              collisionPadding={12}
            >
              <h3>
                Filters
                <button
                  type="button"
                  className="reset"
                  onClick={() => {
                    setF(noFilters);
                  }}
                >
                  Reset
                </button>
              </h3>
              {fields.map(([key, label, choices]) => (
                <div className="frow" key={key}>
                  <span>{label}</span>
                  <Select
                    label={label}
                    value={f[key]}
                    choices={choices.map(([value, l]) => ({ value, label: l }))}
                    onChange={(v) => {
                      setF({ ...f, [key]: v });
                    }}
                  />
                </div>
              ))}
              {topic && (
                <p className="quiet">
                  {inTopic(topic).filter((i) => passes(i, false)).length} of{" "}
                  {plural(inTopic(topic).length, "memory", "memories")} in{" "}
                  {topic.label}
                </p>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <Popover.Root
          open={sharing && topic !== undefined}
          onOpenChange={setSharing}
        >
          <Popover.Trigger
            className="ib"
            aria-label={
              topic ? `Share ${topic.label}` : "Choose a topic to share"
            }
            title={topic ? `Share ${topic.label}` : "Choose a topic to share"}
            disabled={!topic}
          >
            {Icon.share}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="pop share"
              align="end"
              sideOffset={6}
              collisionPadding={12}
            >
              {topic && (
                <SharePanel
                  topic={topic}
                  close={() => {
                    setSharing(false);
                  }}
                />
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      <ContextMenu.Root
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <ContextMenu.Trigger asChild>
          <div
            className="cols"
            style={{
              gridTemplateColumns: `${String(widths[0])}px ${String(widths[1])}px minmax(0, 1fr)`,
            }}
            onContextMenu={(e) => {
              // Only a row has a menu.
              if ((e.target as HTMLElement).closest(".crow") === null)
                e.preventDefault();
            }}
          >
            <div className={`col${col === 0 ? " active" : ""}`}>
              <div className="colhead">
                <span className="label">Topics</span>
                <button
                  type="button"
                  className="ib sm addtopic"
                  aria-label="New topic"
                  title="New topic (N)"
                  onClick={() => {
                    setAdding(true);
                  }}
                >
                  {Icon.plus}
                </button>
              </div>
              {adding && (
                <form
                  className="crow newtopic"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addTopic();
                  }}
                >
                  <span className="ntag">{Icon.tag}</span>
                  <span className="nfields">
                    <input
                      aria-label="Name of the new topic"
                      placeholder="Name"
                      autoFocus
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") stopAdding();
                      }}
                      onBlur={() => {
                        if (label === "") stopAdding();
                      }}
                    />
                    <span
                      className={`nid${idProblem === null ? "" : " bad"}`}
                      aria-live="polite"
                    >
                      {label === ""
                        ? "Enter to add, Esc to cancel"
                        : (idProblem ?? newId)}
                    </span>
                  </span>
                </form>
              )}
              {shownTopics.map(topicRow)}
            </div>
            <div className={`col${col === 1 ? " active" : ""}`}>
              {!topic ? (
                <div className="dempty">Choose a topic.</div>
              ) : (
                <>
                  <div className="colhead">
                    <div
                      className="seg"
                      role="tablist"
                      aria-label="Who can read"
                    >
                      {segs.map(([s, label]) => (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={seg === s}
                          key={s}
                          className={seg === s ? "on" : ""}
                          onClick={() => {
                            setSeg(s);
                          }}
                        >
                          {label}
                          <span className="n">{counted(s)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  {list.length === 0 ? (
                    <div className="dempty">
                      {inTopic(topic).length > 0 ? (
                        "No memory matches."
                      ) : (
                        <div>
                          Nothing here yet.
                          <br />
                          Your agents put memories into this topic when they
                          fit.
                        </div>
                      )}
                    </div>
                  ) : grouped ? (
                    groups.map(([k, label]) => {
                      const g = list.filter((i) => kindOf(i, topic) === k);
                      return g.length === 0 ? null : (
                        <Fragment key={k}>
                          <div className="grouplabel">
                            {label} · {g.length}
                          </div>
                          {g.map(memoryRow)}
                        </Fragment>
                      );
                    })
                  ) : (
                    list.map(memoryRow)
                  )}
                </>
              )}
            </div>
            <div className={`col${col === 2 ? " active" : ""}`}>{third}</div>
            {([0, 1] as const).map((i) => (
              <div
                key={i}
                className="grip"
                role="separator"
                aria-orientation="vertical"
                aria-label="Column width"
                style={{ left: i === 0 ? widths[0] : widths[0] + widths[1] }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  grip.current = { i, x: e.clientX, w: widths[i] };
                }}
                onPointerMove={(e) => {
                  const g = grip.current;
                  if (g === null) return;
                  const [min, max] = g.i === 0 ? [180, 420] : [260, 620];
                  const w = Math.max(min, Math.min(max, g.w + e.clientX - g.x));
                  setWidths(g.i === 0 ? [w, widths[1]] : [widths[0], w]);
                }}
                onPointerUp={() => {
                  grip.current = null;
                }}
              />
            ))}
          </div>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className="menu" collisionPadding={12}>
            {target?.kind === "mem" &&
              memoryItems(
                contextKit,
                chosen.includes(target.id) ? chosen : [target.id],
              )}
            {targetTopic && topicItems(contextKit, targetTopic)}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>

      <div className="pathbar">
        {crumbs}
        <span className="grow" />
        {topic && (
          <span>
            {stats(topic)} · read by{" "}
            {whoReads(topic).length > 0 ? names(topic) : "nobody"}
          </span>
        )}
      </div>
    </div>
  );
}
