// What the views share: the reads of the interface, kept only for the
// open window (specification of the app, "The views"), the owner
// commands with their errors, and which shared memories were seen.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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

export type View =
  "chat" | "pod" | "review" | "shared" | "people" | "agents" | "privacy";

/** A review before the first reader that waits for the person. */
export interface PendingShare {
  topic: string;
  contact: string;
  /** The items share add named; empty once all are decided. */
  items: string[];
}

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
  /** A command or the chat runs: the orb turns faster. */
  busy: boolean;
  setChatBusy: (busy: boolean) => void;
  /** What failed, newest first, until the person closes it. */
  notes: Note[];
  notify: (text: string) => void;
  dismiss: (id: number) => void;
  refresh: () => Promise<void>;
  /** Runs an owner command one at a time; its error is shown. */
  run: <T = Record<string, unknown>>(
    words: string,
    args?: Record<string, string | boolean>,
  ) => Promise<Answer<T>>;
  pending: PendingShare[];
  setPending: (pending: PendingShare[]) => void;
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
  const [running, setRunning] = useState(0);
  const [chatBusy, setChatBusy] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const notify = useCallback((text: string) => {
    nextNote += 1;
    const id = nextNote;
    setNotes((list) => [{ id, text }, ...list.filter((n) => n.text !== text)]);
  }, []);
  const dismiss = useCallback((id: number) => {
    setNotes((list) => list.filter((n) => n.id !== id));
  }, []);
  const [pending, setPending] = useState<PendingShare[]>([]);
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
    const failed = [m, p, s, c].find((a) => !a.ok);
    if (failed !== undefined && !failed.ok) notify(failed.error.message);
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = useCallback(
    async <T,>(words: string, args: Record<string, string | boolean> = {}) => {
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
    busy: running > 0 || chatBusy,
    setChatBusy,
    notes,
    notify,
    dismiss,
    refresh,
    run,
    pending,
    setPending,
    unseen,
    markSeen,
    nameOf,
    labelOf,
  };
  return <Context.Provider value={state}>{children}</Context.Provider>;
}
