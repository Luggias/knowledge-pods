// Agents (specification of the app, "The views"): the person's agents as
// `kp agent list` gives them, with what the default agent wrote into the
// Pod and what its access lets it do (specification of the Pod layout:
// `memory/` and the topics read and write, `settings/` read, never
// control). Role agents come after the prototype (specification 1.3).
import { useEffect, useState } from "react";
import { command, type Item } from "../api.ts";
import { Info } from "../info.tsx";
import { Field } from "../profile.tsx";
import { useApp } from "../state.tsx";
import { Icon, Orb } from "../ui.tsx";
import { plural, relativeDay } from "../when.ts";
import { notRead } from "./WhenRead.tsx";

interface Agent {
  name: string;
  webId: string;
  default: boolean;
  credentialsValid: boolean;
}

const DAYS = 30;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** Memories written per day, the last 30 days, oldest first. */
function perDay(items: Item[]) {
  const counts = new Map<string, number>();
  for (const i of items) {
    const k = i.generatedAtTime.slice(0, 10);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const today = new Date();
  return Array.from({ length: DAYS }, (_, n) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (DAYS - 1 - n));
    return { day: d, count: counts.get(dayKey(d)) ?? 0 };
  });
}

function Activity({ items }: { items: Item[] }) {
  const days = perDay(items);
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((a, d) => a + d.count, 0);
  return (
    <section className="acard">
      <header className="phead2">
        <h2>
          Activity
          <Info title="Activity">
            How many memories the agent wrote into your Pod on each of the last
            30 days, whether you kept them private, shared them or they still
            wait for you.
          </Info>
        </h2>
        <span className="pcount">
          {plural(total, "memory", "memories")} in 30 days
        </span>
      </header>
      <div className="spark" role="img" aria-label="Memories per day">
        {days.map(({ day, count }) => (
          <i
            key={dayKey(day)}
            className={count === 0 ? "zero" : ""}
            style={{
              height: `${String(count === 0 ? 4 : 8 + (count / max) * 92)}%`,
            }}
            title={`${day.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}: ${plural(count, "memory", "memories")}`}
          />
        ))}
      </div>
      <div className="tends">
        <span>30 days ago</span>
        <span>Today</span>
      </div>
    </section>
  );
}

function Topics({ items }: { items: Item[] }) {
  const app = useApp();
  const counts = new Map<string | null, number>();
  for (const i of items) counts.set(i.topic, (counts.get(i.topic) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = Math.max(1, ...top.map(([, n]) => n));
  return (
    <section className="acard">
      <header className="phead2">
        <h2>
          Where it writes
          <Info title="Where it writes">
            The topics the agent filed its memories under, most first. A topic
            decides who reads a memory; open one to see its memories.
          </Info>
        </h2>
      </header>
      {top.length === 0 ? (
        <p className="pnone">Nothing yet.</p>
      ) : (
        <ul className="abars">
          {top.map(([topic, n]) => (
            <li key={topic ?? ""}>
              <button
                type="button"
                onClick={() => {
                  // A memory without a topic is filed in Review.
                  if (topic === null) app.go("review");
                  else app.go("pod", topic);
                }}
              >
                <span className="abl">
                  {topic === null ? "No topic" : app.labelOf(topic)}
                </span>
                <span className="abt">
                  <i style={{ width: `${String((n / max) * 100)}%` }} />
                </span>
                <span className="abn">{String(n)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Recent({ items }: { items: Item[] }) {
  const app = useApp();
  const recent = [...items]
    .sort((a, b) => b.generatedAtTime.localeCompare(a.generatedAtTime))
    .slice(0, 5);
  if (recent.length === 0) return null;
  return (
    <section className="pblock">
      <h3>Latest memories</h3>
      <ul className="arecent">
        {recent.map((i) => (
          <li key={i.identifier}>
            <button
              type="button"
              onClick={() => {
                if (i.state === "waiting" || i.topic === null) app.go("review");
                else app.go("pod", i.topic);
              }}
            >
              <span className="atext">{i.content.replace(/[#*_`>]/g, "")}</span>
              {i.topic !== null && (
                <span className="rtag sm">{app.labelOf(i.topic)}</span>
              )}
              {i.state === "waiting" && <span className="await">Waits</span>}
              <span className="rwhen">{relativeDay(i.generatedAtTime)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const may = [
  {
    icon: Icon.edit,
    title: "Writes memories into your Pod",
    sub: "Into your topics, or without a topic until you file it",
  },
  {
    icon: Icon.privacy,
    title: "Reads your privacy settings",
    sub: "To know when it must ask you first",
  },
  {
    icon: Icon.lock,
    title: "Cannot change who reads",
    sub: "Only you share a topic or decide a memory",
  },
];

export function Agents() {
  const app = useApp();
  const [agents, setAgents] = useState<Agent[] | null>(null);
  useEffect(() => {
    void command<{ agents: Agent[] }>("agent list").then((a) => {
      if (a.ok) setAgents(a.body.agents);
    });
  }, []);

  // Until the list answers, the profile's agent, its sign-in unknown.
  const agent:
    | (Omit<Agent, "credentialsValid"> & {
        credentialsValid: boolean | null;
      })
    | null =
    agents?.find((a) => a.default) ??
    (app.me?.defaultAgent
      ? {
          name: "default",
          webId: app.me.defaultAgent,
          default: true,
          credentialsValid: null,
        }
      : null);

  if (agents !== null && agent === null)
    return (
      <div className="page">
        <div className="caught">
          <span className="ring neutral">{Icon.agents}</span>
          <b>No agent yet</b>
          <span className="sub">
            Create one with <code>kp agent add --default</code>
          </span>
        </div>
      </div>
    );
  if (agent === null) return <div className="page" />;

  const items = (app.pod?.items ?? []).filter(
    (i) => i.attributedTo === agent.webId,
  );
  const waiting = items.filter((i) => i.state === "waiting").length;
  const last = items.reduce<string | null>(
    (a, i) => (a === null || i.generatedAtTime > a ? i.generatedAtTime : a),
    null,
  );
  const readsFrom = app.shared.filter((p) => p.status === "ok").length;
  const away = app.shared.filter((p) => p.status === "unreachable").length;
  // Not read, or not one of their Pods answered: no number to show.
  const known = app.reads.shared === "read" && (readsFrom > 0 || away === 0);
  const ready = agent.credentialsValid;

  return (
    <div className="page agents">
      <header className="ahero">
        <Orb size={56} busy={app.busy} />
        <span className="pname">
          <b>Default agent</b>
          {ready !== null && (
            <span className={`astatus${ready ? "" : " bad"}`}>
              <span className={`led${ready ? " on" : ""}`} />
              {ready
                ? app.busy
                  ? "At work"
                  : "Ready on this computer"
                : "No valid credentials on this computer"}
              <Info title="Its sign-in">
                {ready ? (
                  <>
                    The agent signs in to your Pod with a credentials file on
                    this computer, its own identity apart from yours. Your
                    harness (for example Claude Code) uses it through the memory
                    server.
                  </>
                ) : (
                  <>
                    The agent cannot sign in from this computer. Run{" "}
                    <code>kp agent add --default</code> to create its
                    credentials file here; its memories stay as they are.
                  </>
                )}
              </Info>
            </span>
          )}
        </span>
      </header>

      <div className="astats">
        <div>
          <b>{String(items.length)}</b>
          <span>memories written</span>
        </div>
        <div>
          <b>{last === null ? "None" : relativeDay(last)}</b>
          <span>last memory</span>
        </div>
        <button
          type="button"
          className={waiting > 0 ? "warm" : ""}
          disabled={waiting === 0}
          onClick={() => {
            app.go("review");
          }}
        >
          <b>{String(waiting)}</b>
          <span>waiting for you</span>
        </button>
        <div>
          <b>{known ? String(readsFrom) : "–"}</b>
          <span>
            {readsFrom === 1 ? "person shares" : "people share"} with it
          </span>
        </div>
      </div>

      <div className="agrid">
        <Activity items={items} />
        <Topics items={items} />
      </div>

      <Recent items={items} />

      <section className="pblock">
        <h3>
          What it may do
          <Info title="Its access">
            Your Pod grants the agent reading and writing in your memories and
            reading in your settings, never control over who reads. A Solid
            server enforces this, not the agent&apos;s good behaviour.
          </Info>
        </h3>
        <ul className="amay">
          {may.map((m) => (
            <li key={m.title}>
              <span className="amic">{m.icon}</span>
              <span className="tl">
                <b>{m.title}</b>
                <span className="sub">{m.sub}</span>
              </span>
            </li>
          ))}
          <li>
            <span className="amic">{Icon.shared}</span>
            <span className="tl">
              <b>Reads what others share with you</b>
              <span className="sub">
                {app.reads.shared !== "read"
                  ? `${notRead.shared}.`
                  : !known
                    ? "Their Pods cannot be reached right now."
                    : readsFrom === 0
                      ? "No one shares with you yet"
                      : `From ${plural(readsFrom, "person", "people")}, as they allow${away === 0 ? "" : `. ${plural(away, "Pod", "Pods")} cannot be reached right now.`}`}
              </span>
            </span>
          </li>
        </ul>
      </section>

      <section className="pblock">
        <h3>Identity</h3>
        <Field label="WebID" value={agent.webId} />
        <Field label="Acts for" value={app.me?.webId ?? null} />
      </section>
    </div>
  );
}
