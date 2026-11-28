import { useEffect, useState } from "react";
import { EVENTS, Session } from "@inrupt/solid-client-authn-browser";

// The local Solid server (ADR-0021) and the three sign-ins of the core
// flow (ADR-0038): A's agent stores, A as the person shares, B's agent
// reads. B is Jonas, or Lea for the film run with `?reader=lea`
// (specification "Demo and interface design"), so the page never holds
// more than three sign-ins. The agents' WebIDs are chosen at the
// server's consent page.
const solidServer = "http://localhost:3000/";

interface Role {
  name: string;
  /**
   * The WebID this role signs in as. The consent page lets the person
   * pick any WebID of the account; a panel accepts only its own, so
   * that an agent's panel never acts as the person.
   */
  webId: string;
  /**
   * What this role's "Read Pod" reads. The app folder in its person's
   * Pod is the owner's until the owner grants more (the Pod's root is
   * public on this server); an agent also reads its own document,
   * which is public.
   */
  reads: string[];
}

const folder = (pod: string) => `${solidServer}${pod}/knowledge-pods/`;
const agentDocument = (pod: string) => `${folder(pod)}agents/default`;

const agent = (pod: string): Omit<Role, "name"> => ({
  webId: `${agentDocument(pod)}#id`,
  reads: [agentDocument(pod), folder(pod)],
});

const roles: Role[] = [
  { name: "Richard's agent", ...agent("richard") },
  {
    name: "Richard",
    webId: `${solidServer}richard/profile/card#me`,
    reads: [folder("richard")],
  },
  readerRole(),
];

// The reader is read from the page's own address once, when it loads,
// in any case and without spaces, so that a typed "Lea" does not quietly
// record the film run with Jonas; anything but "lea" keeps Jonas.
function readerRole(): Role {
  const reader = new URLSearchParams(window.location.search).get("reader");
  const lea = reader?.trim().toLowerCase() === "lea";
  return lea
    ? { name: "Lea's agent", ...agent("lea") }
    : { name: "Jonas's agent", ...agent("jonas") };
}

const sessionId = (role: Role) => `demo ${role.name}`;

// One session per role, each under an id of its own, held in this page
// for as long as it is open.
const sessions = new Map(
  roles.map((role) => [role.name, new Session({}, sessionId(role))]),
);

// The sign-in takes place in a window of its own, so that this page and
// the sessions it holds stay. The server sends that window back here
// with the answer in its address; the window passes the address on and
// closes, and this page completes the sign-in. One sign-in runs at a
// time, so that an answer cannot reach the wrong session.
const message = "solid-sign-in";
let waiting: { popup: Window; answer: (url: string) => void } | undefined;

window.addEventListener("message", (event: MessageEvent) => {
  if (event.origin !== window.location.origin) return;
  if (!waiting || event.source !== waiting.popup) return;
  const data = event.data as { type?: string; url?: string };
  if (data.type === message && typeof data.url === "string") {
    waiting.answer(data.url);
  }
});

/** True in the sign-in window when the server has sent it back. */
export function passOnSignIn(): boolean {
  const parameters = new URLSearchParams(window.location.search);
  const opener = window.opener as Window | null;
  if (!opener || !parameters.has("state")) return false;
  opener.postMessage(
    { type: message, url: window.location.href },
    window.location.origin,
  );
  window.close();
  return true;
}

// The window closes itself right after passing the answer on; the
// answer may arrive just after the window is seen closed.
const closedGrace = 1000;

async function signIn(role: Role, session: Session): Promise<string> {
  // The library replaces this page's address with the answer's, cleaned,
  // even when the sign-in fails; that would drop `?reader=lea`, and a
  // reload would show Jonas. The address is put back at the end.
  const address = window.location.href;
  // Opened on the click itself, so that the browser does not block it.
  const popup = window.open("", message, "popup,width=480,height=720");
  if (!popup) throw new Error("The browser blocked the sign-in window.");
  let watch: ReturnType<typeof setInterval> | undefined;
  const answered = new Promise<string>((resolve, reject) => {
    waiting = { popup, answer: resolve };
    watch = setInterval(() => {
      if (!popup.closed) return;
      clearInterval(watch);
      setTimeout(
        () => reject(new Error("The sign-in window was closed.")),
        closedGrace,
      );
    }, 300);
  });
  // login() hands the server's address to handleRedirect and then does
  // not settle, since it expects the page to leave; only its failure is
  // awaited.
  const failed = session
    .login({
      oidcIssuer: solidServer,
      redirectUrl: `${window.location.origin}/`,
      clientName: "Pods of Knowledge demo",
      handleRedirect: (url) => {
        popup.location.href = url;
      },
    })
    .then(() => new Promise<never>(() => undefined));
  try {
    const url = await Promise.race([answered, failed]);
    await session.handleIncomingRedirect(url);
    const answer = new URL(url).searchParams;
    if (!session.info.isLoggedIn) {
      const reason = [answer.get("error"), answer.get("error_description")]
        .filter(Boolean)
        .join(": ");
      throw new Error(`The sign-in failed${reason ? `: ${reason}` : "."}`);
    }
    // The library takes the session from the answer; it has to be this
    // role's.
    if (session.info.sessionId !== sessionId(role)) {
      throw new Error("The sign-in answer belongs to another session.");
    }
    if (session.info.webId !== role.webId) {
      const chosen = session.info.webId;
      await session.logout();
      throw new Error(
        `Signed in as ${chosen}; this panel needs ${role.webId}.`,
      );
    }
    return role.webId;
  } finally {
    clearInterval(watch);
    waiting = undefined;
    if (!popup.closed) popup.close();
    if (window.location.href !== address) {
      window.history.replaceState(window.history.state, "", address);
    }
  }
}

interface Read {
  status: string;
  body: string;
}

function RolePanel({
  role,
  busy,
  setBusy,
}: {
  role: Role;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const session = sessions.get(role.name)!;
  const [webId, setWebId] = useState<string>();
  const [reads, setReads] = useState<Read[]>([]);
  const [error, setError] = useState<string>();

  // A sign-in that ends shows as ended.
  useEffect(() => {
    const ended = () => {
      setWebId(undefined);
      setReads([]);
    };
    session.events.on(EVENTS.LOGOUT, ended);
    session.events.on(EVENTS.SESSION_EXPIRED, ended);
    return () => {
      session.events.off(EVENTS.LOGOUT, ended);
      session.events.off(EVENTS.SESSION_EXPIRED, ended);
    };
  }, [session]);

  const onSignIn = () => {
    setError(undefined);
    setBusy(true);
    signIn(role, session)
      .then(setWebId, (reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => setBusy(false));
  };

  const onRead = async () => {
    setError(undefined);
    try {
      const results: Read[] = [];
      for (const url of role.reads) {
        const response = await session.fetch(url);
        results.push({
          status: `GET ${url}: ${response.status}`,
          body: await response.text(),
        });
      }
      setReads(results);
    } catch (reason) {
      setReads([]);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <section aria-label={role.name}>
      <h2>{role.name}</h2>
      {webId ? (
        <p>
          Signed in as <span data-testid="webid">{webId}</span>
        </p>
      ) : (
        <button type="button" onClick={onSignIn} disabled={busy}>
          Sign in
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {webId && (
        <button type="button" onClick={() => void onRead()}>
          Read Pod
        </button>
      )}
      <ul>
        {reads.map((read) => (
          <li key={read.status}>
            <p data-testid="status">{read.status}</p>
            <pre data-testid="body">{read.body}</pre>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function App() {
  // One sign-in at a time, across all roles.
  const [busy, setBusy] = useState(false);
  return (
    <main>
      <h1>Pods of Knowledge</h1>
      {roles.map((role) => (
        <RolePanel key={role.name} role={role} busy={busy} setBusy={setBusy} />
      ))}
    </main>
  );
}
