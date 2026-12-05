import { useEffect, useMemo, useState } from "react";
import { EVENTS } from "@inrupt/solid-client-authn-browser";
import { roles, sessions, signIn, type Role } from "./signin.ts";
import { Stage } from "./Stage.tsx";

interface Read {
  status: string;
  body: string;
}

function RolePanel({
  role,
  busy,
  setBusy,
  onChange,
}: {
  role: Role;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** Tells the stage whether this role is signed in. */
  onChange: (signedIn: boolean) => void;
}) {
  const session = sessions.get(role.name)!;
  const [webId, setWebId] = useState<string>();

  useEffect(() => onChange(webId !== undefined), [webId, onChange]);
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
  const [signedIn, setSignedIn] = useState<Record<string, boolean>>({});
  const changes = useMemo(
    () =>
      new Map(
        roles.map((role) => [
          role.name,
          (now: boolean) =>
            setSignedIn((all) =>
              all[role.name] === now ? all : { ...all, [role.name]: now },
            ),
        ]),
      ),
    [],
  );
  // The sign-ins are made before a run, off camera (specification "Demo
  // and interface design", "How the demo runs"); the bar folds away.
  return (
    <main className="demo">
      <details className="sign-ins" aria-label="Sign-ins" open>
        <summary>
          <h1>Pods of Knowledge</h1>
          <span>Sign-ins</span>
        </summary>
        <div className="panels">
          {roles.map((role) => (
            <RolePanel
              key={role.name}
              role={role}
              busy={busy}
              setBusy={setBusy}
              onChange={changes.get(role.name)!}
            />
          ))}
        </div>
      </details>
      <Stage signedIn={signedIn} />
    </main>
  );
}
