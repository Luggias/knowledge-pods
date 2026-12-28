// The app across the whole tab (specification of the app, "Design"): the
// sidebar, which folds to its icons, and the view beside it.
import { useState, type ReactNode } from "react";
import { hasToken } from "./api.ts";
import { DialogProvider } from "./dialog.tsx";
import { AppProvider, useApp, type View } from "./state.tsx";
import { Info } from "./info.tsx";
import { Profile, SignedOut } from "./profile.tsx";
import { Icon, IconButton, Orb } from "./ui.tsx";
import { Agents } from "./views/Agents.tsx";
import { Chat } from "./views/Chat.tsx";
import { People } from "./views/People.tsx";
import { PodView } from "./views/Pod.tsx";
import { Privacy } from "./views/Privacy.tsx";
import { Review, reviewCount } from "./views/Review.tsx";
import { Shared } from "./views/Shared.tsx";
import { WhenRead } from "./views/WhenRead.tsx";

const titles: Record<View, string> = {
  chat: "Chat",
  pod: "Pod",
  review: "Review",
  shared: "Shared with me",
  people: "People",
  agents: "Agents",
  privacy: "Privacy",
};

// What each view is for, behind the (i) beside its title.
const about: Record<View, ReactNode> = {
  chat: (
    <>
      <p>
        Talk with your agent. It recalls what it needs from your Pod and from
        what others share with you, and remembers what is worth keeping in the
        topic it fits.
      </p>
      <p>The chips under a reply show what it recalled and remembered.</p>
    </>
  ),
  pod: (
    <>
      <p>
        Everything your agents remember, stored in your own Solid Pod. Topics
        are folders: whoever reads a topic reads its memories.
      </p>
      <p>
        Select a memory to read it, press ↵ to edit it, drag it onto another
        topic to move it. Right-click for more.
      </p>
    </>
  ),
  review: (
    <>
      <p>
        Memories wait here before anyone else may read them: when their topic
        always asks, when they are sensitive, when your agent was unsure, or
        when they are about someone else.
      </p>
      <p>
        <b>Include</b> lets the topic's readers see it. <b>Keep private</b>{" "}
        keeps it for you and your agents only.
      </p>
    </>
  ),
  shared: (
    <>
      <p>
        What other people share with you. Your agents may recall it when it
        helps; none of it is copied into your Pod.
      </p>
      <p>If someone stops sharing, it is gone from here as well.</p>
    </>
  ),
  people: (
    <>
      <p>
        Your address book. Add a person by their WebID to share topics with
        them, and choose whether your agents read what they share with you.
      </p>
      <p>Adding someone gives them nothing until you share a topic.</p>
    </>
  ),
  agents: (
    <>
      <p>
        The agents that act for you. Each signs in with an identity of its own,
        so your Pod records which agent wrote which memory.
      </p>
    </>
  ),
  privacy: (
    <>
      <p>
        How your agents should treat what they remember: which topics always ask
        you, how sure an agent must be, and your wishes in your own words in
        privacy.md.
      </p>
      <p>
        Who may read what is set only by sharing topics; this page grants
        nothing.
      </p>
    </>
  ),
};

function Sidebar({
  folded,
  fold,
  onSignedOut,
}: {
  folded: boolean;
  fold: () => void;
  onSignedOut: () => void;
}) {
  const app = useApp();
  const entry = (view: View, count = 0): ReactNode => (
    <button
      type="button"
      className={`item${app.view === view ? " on" : ""}`}
      aria-current={app.view === view ? "page" : undefined}
      aria-label={titles[view]}
      title={folded ? titles[view] : undefined}
      onClick={() => {
        app.go(view);
      }}
    >
      {Icon[view]}
      <span className="label">{titles[view]}</span>
      {count > 0 && <span className="count">{count}</span>}
    </button>
  );
  return (
    <aside className={`sidebar${folded ? " folded" : ""}`}>
      <div className="top">
        <span className="brand">
          <Orb size={24} busy={app.busy} />
          <b className="label">Pods of Knowledge</b>
        </span>
        <IconButton
          icon={Icon.sidebar}
          label={folded ? "Open sidebar" : "Fold sidebar"}
          onClick={fold}
        />
      </div>
      <nav className="nav">
        {entry("chat")}
        {entry("pod")}
        {entry("review", reviewCount(app.pod, app.pending))}
        {entry("shared", app.unseen.size)}
        {entry("people")}
        {entry("agents")}
      </nav>
      <div className="spacer" />
      <nav className="nav">{entry("privacy")}</nav>
      <Profile onSignedOut={onSignedOut} />
    </aside>
  );
}

// What failed, as notifications in the manner of macOS: a stack at the
// top right that fans out under the pointer, each closed by the (x) at
// its top left.
function Notes() {
  const app = useApp();
  if (app.notes.length === 0) return null;
  return (
    <section
      className="notes"
      aria-label="Notifications"
      style={{ ["--n" as string]: Math.min(app.notes.length, 4) }}
    >
      {app.notes.map((note, i) => (
        <div
          className="note"
          role="alert"
          key={note.id}
          style={{ ["--i" as string]: i, zIndex: 100 - i }}
          aria-hidden={i > 3 ? true : undefined}
        >
          <button
            type="button"
            className="x"
            aria-label="Close"
            title="Close"
            onClick={() => {
              app.dismiss(note.id);
            }}
          >
            {Icon.close}
          </button>
          <span className="nicon">{Icon.alert}</span>
          <span className="ntext">{note.text}</span>
        </div>
      ))}
    </section>
  );
}

function Main() {
  const app = useApp();
  // A new key starts a new conversation: the chat is made again, empty,
  // and a reply under way is stopped.
  const [conversation, setConversation] = useState(0);
  return (
    <section className="main">
      <header className="head">
        <h1>
          {titles[app.view]}
          <Info title={titles[app.view]}>{about[app.view]}</Info>
        </h1>
        <span className="hacts">
          {app.view === "chat" && (
            <IconButton
              icon={Icon.compose}
              label="New conversation"
              onClick={() => {
                setConversation((n) => n + 1);
              }}
            />
          )}
        </span>
      </header>
      <div className="body">
        {/* The chat stays mounted, so its conversation lasts the window. */}
        <div hidden={app.view !== "chat"} className="fill">
          <Chat key={conversation} />
        </div>
        {app.view === "pod" && (
          <WhenRead of="pod">
            <PodView />
          </WhenRead>
        )}
        {app.view === "review" && (
          <WhenRead of="pod">
            <Review />
          </WhenRead>
        )}
        {app.view === "shared" && (
          <WhenRead of="shared">
            <Shared />
          </WhenRead>
        )}
        {app.view === "people" && (
          <WhenRead of="contacts">
            <People />
          </WhenRead>
        )}
        {app.view === "agents" && (
          <WhenRead of="pod">
            <Agents />
          </WhenRead>
        )}
        {app.view === "privacy" && <Privacy />}
      </div>
    </section>
  );
}

export function App() {
  const [folded, setFolded] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  if (signedOut) return <SignedOut />;
  if (!hasToken)
    return (
      <div className="app">
        <section className="main">
          <header className="head">
            <h1>Open the address kp app printed</h1>
          </header>
        </section>
      </div>
    );
  return (
    <AppProvider>
      <DialogProvider>
        <div className={`app${folded ? " folded" : ""}`}>
          <Sidebar
            folded={folded}
            fold={() => {
              setFolded(!folded);
            }}
            onSignedOut={() => {
              setSignedOut(true);
            }}
          />
          <Main />
          <Notes />
        </div>
      </DialogProvider>
    </AppProvider>
  );
}
