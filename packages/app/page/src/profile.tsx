// The person at the foot of the sidebar (Lukas, 2026-12-06): a click on
// the name or the avatar opens a menu upwards with Settings, the
// keyboard shortcuts and Log out. Log out is confirmed twice, then does
// what `kp owner logout` does and stops the app.
import { DropdownMenu } from "radix-ui";
import { useState, type ReactNode } from "react";
import { logout } from "./api.ts";
import { useDialog } from "./dialog.tsx";
import { Info } from "./info.tsx";
import { Sheet } from "./sheet.tsx";
import { useApp } from "./state.tsx";
import { Avatar, CopyButton, Icon, Orb } from "./ui.tsx";

export function Field({
  label,
  value,
  info,
}: {
  label: string;
  value: string | null;
  info?: ReactNode;
}) {
  return (
    <div className="field-row">
      <span className="fl">
        {label}
        {info}
      </span>
      <span className="fv mono" title={value ?? undefined}>
        {value ?? "None"}
      </span>
      {value !== null && <CopyButton text={value} label={`Copy ${label}`} />}
    </div>
  );
}

function Settings({
  open,
  setOpen,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const app = useApp();
  const me = app.me;
  if (me === null) return null;
  const model = !me.chat.configured
    ? "Not set up"
    : me.chat.local
      ? "On this computer"
      : "At a remote service";
  return (
    <Sheet title="Settings" open={open} setOpen={setOpen}>
      <div className="me-card">
        <Avatar webId={me.webId} name={me.name} fallback="Me" size={52} />
        <span>
          <b>{me.name ?? "You"}</b>
          <span className="sub">
            {[me.role, me.organization].filter(Boolean).join(" · ") ||
              "No role or organisation in your profile"}
          </span>
        </span>
      </div>
      <section className="sset">
        <h3>
          Identity
          <Info title="Identity">
            <p>
              Your WebID names you on the Solid web; your Pod holds your
              memories. Both come from your Solid profile.
            </p>
            <p>Name, role and organisation are read from the same profile.</p>
          </Info>
        </h3>
        <Field label="WebID" value={me.webId} />
        <Field label="Pod" value={me.pod} />
      </section>
      <section className="sset">
        <h3>
          Agent
          <Info title="Your default agent">
            <p>
              The agent that acts for you in every harness. It signs in with its
              own WebID, so your Pod records which memories it wrote.
            </p>
          </Info>
        </h3>
        <Field label="Default agent" value={me.defaultAgent} />
        <div className="field-row">
          <span className="fl">
            Chat model
            <Info title="The chat's model">
              <p>
                The model that answers in Chat. A model on this computer sees
                nothing outside it.
              </p>
              <p>
                It is set with <code>kp config set chat.endpoint</code> and{" "}
                <code>chat.model</code>.
              </p>
            </Info>
          </span>
          <span className="fv">
            <i className={`led${me.chat.configured ? " on" : ""}`} />
            {model}
          </span>
        </div>
      </section>
    </Sheet>
  );
}

const shortcuts: [string, [string, string][]][] = [
  [
    "Everywhere",
    [
      ["⌘ F", "Search in Pod"],
      ["Esc", "Close, clear or cancel"],
    ],
  ],
  [
    "Pod",
    [
      ["↑ ↓ ← →", "Move between topics and memories"],
      ["⇧ ↑ ↓", "Select several memories"],
      ["⌘ A", "Select all memories"],
      ["↵", "Edit the memory"],
      ["N", "New topic"],
    ],
  ],
  [
    "Review",
    [
      ["↑ ↓", "Next or previous memory"],
      ["I", "Include"],
      ["P", "Keep private"],
      ["E", "Edit"],
    ],
  ],
  [
    "Editor",
    [
      ["⌘ B / ⌘ I", "Bold, italic"],
      ["⌘ K", "Link"],
      ["⌘ E", "Code"],
      ["⌘ ⇧ 8 / 7", "Bulleted or numbered list"],
      ["⌘ ⇧ .", "Quote"],
      ["⌘ ⇧ L", "Task list"],
      ["⌘ S", "Save"],
    ],
  ],
];

function Shortcuts({
  open,
  setOpen,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  return (
    <Sheet title="Keyboard shortcuts" open={open} setOpen={setOpen}>
      <div className="keys">
        {shortcuts.map(([group, list]) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>
              {list.map(([k, what]) => (
                <div key={what}>
                  <dt>{what}</dt>
                  <dd>
                    {k.split(" ").map((part, i) => (
                      <kbd key={i}>{part}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Sheet>
  );
}

/** The person at the sidebar's foot, with the menu that opens upwards. */
export function Profile({ onSignedOut }: { onSignedOut: () => void }) {
  const app = useApp();
  const ask = useDialog();
  const [settings, setSettings] = useState(false);
  const [keys, setKeys] = useState(false);
  const me = app.me;
  if (me === null) return null;

  const signOut = async () => {
    const first = await ask({
      title: "Log out?",
      lines: [
        "Your sign-in leaves this computer's keychain, and the app stops.",
        "Your Pod and your memories stay as they are.",
      ],
      confirm: "Continue",
    });
    if (!first) return;
    const second = await ask({
      title: "Log out now?",
      lines: [
        <>
          To come back, run <code>kp owner login</code> and then{" "}
          <code>kp app</code>.
        </>,
      ],
      confirm: "Log out",
      danger: true,
    });
    if (!second) return;
    const done = await logout();
    if (done.ok) onSignedOut();
    else app.notify(done.error.message);
  };

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className="who" aria-label="Your profile">
          <Avatar webId={me.webId} name={me.name} fallback="Me" size={34} />
          <span className="label">
            <b>{me.name ?? "You"}</b>
            {me.organization !== null && (
              <span className="org">{me.organization}</span>
            )}
          </span>
          <span className="label updown">{Icon.chevron}</span>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="menu profile"
            side="top"
            align="start"
            sideOffset={8}
            collisionPadding={12}
          >
            <div className="phead">
              <Avatar webId={me.webId} name={me.name} fallback="Me" size={30} />
              <span>
                <b>{me.name ?? "You"}</b>
                <span className="sub mono" title={me.webId}>
                  {me.webId.replace(/^https?:\/\//, "")}
                </span>
              </span>
            </div>
            <div className="msep" />
            <DropdownMenu.Item
              className="mi"
              onSelect={() => {
                setSettings(true);
              }}
            >
              {Icon.settings}Settings
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="mi"
              onSelect={() => {
                app.go("privacy");
              }}
            >
              {Icon.privacy}Privacy
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="mi"
              onSelect={() => {
                setKeys(true);
              }}
            >
              {Icon.keyboard}Keyboard shortcuts
            </DropdownMenu.Item>
            <div className="msep" />
            <DropdownMenu.Item
              className="mi danger"
              onSelect={() => void signOut()}
            >
              {Icon.logout}Log out
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Settings open={settings} setOpen={setSettings} />
      <Shortcuts open={keys} setOpen={setKeys} />
    </>
  );
}

/** What the tab shows once the person logged out. */
export function SignedOut() {
  return (
    <div className="signedout">
      <Orb size={56} />
      <h1>You are logged out</h1>
      <p>
        Run <code>kp owner login</code>, then <code>kp app</code>, to come back.
      </p>
    </div>
  );
}
