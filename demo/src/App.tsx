import { useEffect, useState } from "react";
import { Session } from "@inrupt/solid-client-authn-browser";

// The local Solid server (ADR-0021) and the three sign-ins of the core
// flow (ADR-0038): A's agent stores, A as the person shares, B's agent
// reads. The agents' WebIDs are chosen at the server's consent page.
const solidServer = "http://localhost:3000/";

interface Role {
  name: string;
  /**
   * What this role's "Read Pod" reads: the app folder in its person's
   * Pod. The Pod's root is public on this server; the folder below it
   * is the owner's until the owner grants more.
   */
  folder: string;
}

const roles: Role[] = [
  { name: "Ana's agent", folder: `${solidServer}ana/knowledge-pods/` },
  { name: "Ana", folder: `${solidServer}ana/knowledge-pods/` },
  { name: "Ben's agent", folder: `${solidServer}ben/knowledge-pods/` },
];

// One session per role, each under an id of its own, held in this page
// for as long as it is open.
const sessions = new Map(
  roles.map((role) => [role.name, new Session({}, `demo ${role.name}`)]),
);

// The sign-in takes place in a window of its own, so that this page and
// the sessions it holds stay. The server sends that window back here
// with the answer in its address; the window passes the address on and
// closes, and this page completes the sign-in.
const message = "solid-sign-in";
let waiting: ((url: string) => void) | undefined;

window.addEventListener("message", (event: MessageEvent) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data as { type?: string; url?: string };
  if (data.type === message && typeof data.url === "string") {
    waiting?.(data.url);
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

async function signIn(session: Session): Promise<void> {
  // Opened on the click itself, so that the browser does not block it.
  const popup = window.open("", message, "popup,width=480,height=720");
  if (!popup) throw new Error("The browser blocked the sign-in window.");
  const answered = new Promise<string>((resolve) => {
    waiting = resolve;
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
  } finally {
    waiting = undefined;
  }
}

interface Read {
  status: string;
  body: string;
}

function RolePanel({ role }: { role: Role }) {
  const session = sessions.get(role.name)!;
  const [webId, setWebId] = useState<string>();
  const [read, setRead] = useState<Read>();
  const [error, setError] = useState<string>();

  const onSignIn = () => {
    setError(undefined);
    signIn(session).then(
      () => setWebId(session.info.webId),
      (reason: unknown) => setError(String(reason)),
    );
  };

  const onRead = async () => {
    const response = await session.fetch(role.folder);
    setRead({
      status: `GET ${role.folder}: ${response.status}`,
      body: await response.text(),
    });
  };

  return (
    <section aria-label={role.name}>
      <h2>{role.name}</h2>
      {webId ? (
        <p>
          Signed in as <span data-testid="webid">{webId}</span>
        </p>
      ) : (
        <button type="button" onClick={onSignIn}>
          Sign in
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {webId && (
        <button type="button" onClick={() => void onRead()}>
          Read Pod
        </button>
      )}
      {read && (
        <>
          <p data-testid="status">{read.status}</p>
          <pre data-testid="body">{read.body}</pre>
        </>
      )}
    </section>
  );
}

export function App() {
  useEffect(() => {
    document.title = "Pods of Knowledge";
  }, []);
  return (
    <main>
      <h1>Pods of Knowledge</h1>
      {roles.map((role) => (
        <RolePanel key={role.name} role={role} />
      ))}
    </main>
  );
}
