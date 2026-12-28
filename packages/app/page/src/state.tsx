// What the views share: the reads of the interface, kept only for the
// open window (specification of the app, "The views"), the owner
// commands with their errors, and which shared memories were seen.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  command,
  get,
  type Answer,
  type Contact,
  type Me,
  type Pod,
  type SharedPod,
} from "./api.ts";
import { useDialog } from "./dialog.tsx";

export type View =
  "chat" | "pod" | "review" | "shared" | "people" | "agents" | "privacy";

/** A review before the first reader that waits for the person. */
export interface PendingShare {
  topic: string;
  contact: string;
  /** The items share add named; empty once all are decided. */
  items: string[];
}

/**
 * How far a read is: under way for the first time, done (a later one
 * that fails keeps what was read), or failed, with why.
 */
export type Read = "reading" | "read" | { failed: string };

/** The reads the views show, each on its own. */
export interface Reads {
  pod: Read;
  shared: Read;
  contacts: Read;
}

const readAfter = (before: Read, answer: Answer<unknown>): Read =>
  answer.ok || before === "read" ? "read" : { failed: answer.error.message };

interface AppState {
  view: View;
  /** Opens a view; `aim` names what it opens at (a person, a topic). */
  go: (view: View, aim?: string) => void;
  /** What the last `go` aimed at, until the view has used it. */
  aim: string | null;
  clearAim: () => void;
  me: Me | null;
  pod: Pod | null;
  shared: SharedPod[];
  contacts: Contact[];
  /** Whether `pod`, `shared` and `contacts` hold what was read. */
  reads: Reads;
  /** A command or the chat runs: the orb turns faster. */
  busy: boolean;
  setChatBusy: (busy: boolean) => void;
  /**
   * The person read that the chat's model is not on this computer.
   * Held here, not in the chat, so that it is asked once per start of
   * the app and not at every return to the chat.
   */
  remoteRead: boolean;
  readRemote: () => void;
  /** What failed, newest first, until the person closes it. */
  notes: Note[];
  notify: (text: string) => void;
  dismiss: (id: number) => void;
  refresh: () => Promise<void>;
  /** Runs an owner command one at a time; its error is shown. */
  run: <T = Record<string, unknown>>(
    words: string,
    args?: Record<string, string | boolean | string[]>,
  ) => Promise<Answer<T>>;
  pending: PendingShare[];
  /**
   * Changes the reviews before a first reader from the latest list, also
   * after an await, when the `pending` of the render is old.
   */
  setPending: (next: (all: PendingShare[]) => PendingShare[]) => void;
  /** The latest list, with the changes not yet rendered. */
  pendingNow: () => PendingShare[];
  unseen: Set<string>;
  markSeen: () => void;
  /** A person's name by WebID, from the address book, or null. */
  nameOf: (webId: string) => string | null;
  labelOf: (topic: string | null) => string;
}

export interface Note {
  id: number;
  text: string;
}

let nextNote = 0;

const Context = createContext<AppState | null>(null);

export function useApp(): AppState {
  const state = useContext(Context);
  if (state === null) throw new Error("No app state.");
  return state;
}

/**
 * Saves a memory's new text. In a topic others read, the new text
 * reaches them at once, so they are named and the person asked first
 * (ADR-0070); a no leaves the draft open.
 */
export function useSaveEdit() {
  const app = useApp();
  const ask = useDialog();
  return async (
    id: string,
    text: string,
  ): Promise<Answer<{ identifier: string }>> => {
    let answer = await app.run<{ identifier: string }>("item edit", {
      id,
      text,
    });
    // Asked again if the readers changed meanwhile: the release goes
    // only to the readers the person was shown.
    while (!answer.ok && answer.error.code === "decision-needed") {
      const readers = Array.isArray(answer.error.readers)
        ? (answer.error.readers as string[])
        : [];
      const topic =
        typeof answer.error.topic === "string" ? answer.error.topic : null;
      const yes = await ask({
        title: "Save it for your readers too?",
        lines: [
          `${app.labelOf(topic)} is read by ${readers.length === 0 ? "others" : readers.join(", ")}.`,
          "They see the new text at once.",
        ],
        confirm: "Save",
      });
      if (!yes) return answer;
      answer = await app.run<{ identifier: string }>("item edit", {
        id,
        text,
        release: true,
        reader: readers,
      });
    }
    return answer;
  };
}

/**
 * Moves a memory into another topic. One that waited may no longer
 * replace what it would have replaced in the topic it leaves (ADR-0084);
 * the person is told, since both then stay.
 */
export function useMoveItem() {
  const app = useApp();
  return async (id: string, topic: string): Promise<boolean> => {
    const done = await app.run<{ dropped?: string[] }>("item move", {
      id,
      topic,
    });
    if (done.ok && (done.body.dropped ?? []).length > 0)
      app.notify(
        "The memory you moved no longer replaces the earlier one in the topic it waited for. Withdraw the earlier one if it is out of date.",
      );
    return done.ok;
  };
}

const seenKey = (webId: string) => `kp-seen:${webId}`;

function readSeen(webId: string): Set<string> {
  try {
    const raw = localStorage.getItem(seenKey(webId));
    const list = raw === null ? [] : (JSON.parse(raw) as unknown);
    return new Set(
      Array.isArray(list) ? list.filter((x) => typeof x === "string") : [],
    );
  } catch {
    return new Set();
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>("chat");
  const [aim, setAim] = useState<string | null>(null);
  const go = useCallback((next: View, at?: string) => {
    setAim(at ?? null);
    setView(next);
  }, []);
  const clearAim = useCallback(() => {
    setAim(null);
  }, []);
  const [me, setMe] = useState<Me | null>(null);
  const [pod, setPod] = useState<Pod | null>(null);
  const [shared, setShared] = useState<SharedPod[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [reads, setReads] = useState<Reads>({
    pod: "reading",
    shared: "reading",
    contacts: "reading",
  });
  const [running, setRunning] = useState(0);
  const [chatBusy, setChatBusy] = useState(false);
  const [remoteRead, setRemoteRead] = useState(false);
  const readRemote = useCallback(() => {
    setRemoteRead(true);
  }, []);
  const [notes, setNotes] = useState<Note[]>([]);
  const notify = useCallback((text: string) => {
    nextNote += 1;
    const id = nextNote;
    setNotes((list) => [{ id, text }, ...list.filter((n) => n.text !== text)]);
  }, []);
  const dismiss = useCallback((id: number) => {
    setNotes((list) => list.filter((n) => n.id !== id));
  }, []);
  const [pending, setPendingState] = useState<PendingShare[]>([]);
  const latest = useRef<PendingShare[]>([]);
  const setPending = useCallback(
    (next: (all: PendingShare[]) => PendingShare[]) => {
      latest.current = next(latest.current);
      setPendingState(latest.current);
    },
    [],
  );
  const pendingNow = useCallback(() => latest.current, []);
  const [seen, setSeen] = useState<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    const [m, p, s, c] = await Promise.all([
      get<Me>("/api/me"),
      get<Pod>("/api/pod"),
      get<{ pods: SharedPod[] }>("/api/shared"),
      command<{ contacts: Contact[] }>("contact list"),
    ]);
    if (m.ok) {
      setMe(m.body);
      setSeen(readSeen(m.body.webId));
    }
    if (p.ok) setPod(p.body);
    if (s.ok) setShared(s.body.pods);
    if (c.ok) setContacts(c.body.contacts);
    setReads((before) => ({
      pod: readAfter(before.pod, p),
      shared: readAfter(before.shared, s),
      contacts: readAfter(before.contacts, c),
    }));
    const failed = [m, p, s, c].find((a) => !a.ok);
    if (failed !== undefined && !failed.ok) notify(failed.error.message);
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = useCallback(
    async <T,>(
      words: string,
      args: Record<string, string | boolean | string[]> = {},
    ) => {
      setRunning((n) => n + 1);
      try {
        const answer = await command<T>(words, args);
        if (!answer.ok && answer.error.code !== "decision-needed")
          notify(answer.error.message);
        return answer;
      } finally {
        setRunning((n) => n - 1);
      }
    },
    [notify],
  );

  const sharedIds = useMemo(
    () =>
      shared.flatMap((p) =>
        p.status === "ok" ? p.items.map((i) => i.item.identifier) : [],
      ),
    [shared],
  );
  const unseen = useMemo(
    () => new Set(sharedIds.filter((id) => !seen.has(id))),
    [sharedIds, seen],
  );

  const markSeen = useCallback(() => {
    if (me === null || unseen.size === 0) return;
    const next = new Set([...seen, ...sharedIds]);
    setSeen(next);
    try {
      localStorage.setItem(seenKey(me.webId), JSON.stringify([...next]));
    } catch {
      // Storage refused: the marks last for this window.
    }
  }, [me, seen, sharedIds, unseen]);

  const nameOf = useCallback(
    (webId: string) =>
      webId === me?.webId
        ? me.name
        : (contacts.find((c) => c.person === webId)?.name ?? null),
    [contacts, me],
  );
  const labelOf = useCallback(
    (topic: string | null) =>
      topic === null
        ? ""
        : (pod?.topics.find((t) => t.identifier === topic)?.label ?? topic),
    [pod],
  );

  const state: AppState = {
    view,
    go,
    aim,
    clearAim,
    me,
    pod,
    shared,
    contacts,
    reads,
    busy: running > 0 || chatBusy,
    setChatBusy,
    remoteRead,
    readRemote,
    notes,
    notify,
    dismiss,
    refresh,
    run,
    pending,
    setPending,
    pendingNow,
    unseen,
    markSeen,
    nameOf,
    labelOf,
  };
  return <Context.Provider value={state}>{children}</Context.Provider>;
}
