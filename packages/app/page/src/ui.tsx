// The building blocks of the page (specification of the app, "Design"):
// the orb, the avatars in each person's colour, the memory dots, the
// icons and the icon buttons.
import { useEffect, useState, type ReactNode } from "react";

// Six gradients; a person gets one by the SHA-256 of their WebID, so the
// same person has the same colour on every screen.
const gradients = [
  ["#ffb347", "#ff6f61"], // amber to coral
  ["#5ec8c0", "#8fe3b0"], // teal to mint
  ["#b9a2ff", "#8fb8ff"], // violet to sky
  ["#ff9fb6", "#b9a2ff"], // rose to violet
  ["#8fb8ff", "#5ec8c0"], // sky to teal
  ["#8fe3b0", "#ffb347"], // mint to amber
] as const;

const known = new Map<string, number>();

async function colourIndex(webId: string): Promise<number> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(webId),
  );
  return (new Uint8Array(digest)[0] ?? 0) % gradients.length;
}

/** The person's gradient as CSS, once its digest is known. */
export function useColour(webId: string | null | undefined): string {
  const [index, setIndex] = useState(() =>
    webId ? (known.get(webId) ?? 0) : 0,
  );
  useEffect(() => {
    if (!webId) return;
    let live = true;
    void colourIndex(webId).then((i) => {
      known.set(webId, i);
      if (live) setIndex(i);
    });
    return () => {
      live = false;
    };
  }, [webId]);
  const [a, b] = gradients[index] ?? gradients[0];
  return `linear-gradient(135deg, ${a}, ${b})`;
}

export function initialsOf(name: string | null, fallback: string): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return fallback.slice(0, 2).toUpperCase();
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

export function Avatar({
  webId,
  name,
  fallback,
  size = 26,
}: {
  webId: string | null | undefined;
  name: string | null;
  fallback: string;
  size?: number;
}) {
  const colour = useColour(webId);
  return (
    <span
      className="av"
      title={name ?? fallback}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.42),
        background: colour,
      }}
    >
      {initialsOf(name, fallback)}
    </span>
  );
}

export function Orb({ size, busy }: { size: number; busy?: boolean }) {
  return (
    <span
      className={`orb${busy ? " busy" : ""}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={busy ? "Agent at work" : "Agent"}
    />
  );
}

/** A memory dot in its owner's colour; a ring while it waits. */
export function Dot({
  webId,
  ring,
  badge,
}: {
  webId: string | null | undefined;
  ring?: boolean;
  badge?: "eye" | "lock" | undefined;
}) {
  const colour = useColour(webId);
  return (
    <i
      className={`dot${ring ? " ring" : ""}`}
      style={{ background: ring ? "transparent" : colour }}
    >
      {badge && <span className="badge">{Icon[badge]}</span>}
    </i>
  );
}

const svg = (children: ReactNode, viewBox = "0 0 20 20") => (
  <svg viewBox={viewBox} aria-hidden="true">
    {children}
  </svg>
);

export const Icon = {
  chat: svg(
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v5A2.5 2.5 0 0 1 13.5 13H9l-3.5 3v-3h0A1.5 1.5 0 0 1 4 11.5z" />,
  ),
  pod: svg(
    <>
      <rect x="3.5" y="3.5" width="13" height="13" rx="3.5" />
      <path d="M6.5 8h7M6.5 12h4" />
    </>,
  ),
  review: svg(
    <>
      <path d="M3.5 10.5l2.2-6A1.5 1.5 0 0 1 7.1 3.5h5.8a1.5 1.5 0 0 1 1.4 1l2.2 6v4a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2z" />
      <path d="M3.5 10.5h3.5l1 2h4l1-2h3.5" />
    </>,
  ),
  shared: svg(
    <>
      <path d="M10 16.5V8" />
      <path d="M6.5 11.5 10 8l3.5 3.5" />
      <path d="M4 7V5.5A2 2 0 0 1 6 3.5h8a2 2 0 0 1 2 2V7" />
    </>,
  ),
  people: svg(
    <>
      <circle cx="7.5" cy="7.5" r="2.6" />
      <path d="M3 16a4.5 4.5 0 0 1 9 0" />
      <circle cx="14" cy="8.5" r="2" />
      <path d="M13 12.2a3.8 3.8 0 0 1 4.5 3.8" />
    </>,
  ),
  agents: svg(
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path
        d="M6.8 8.2c1.6-1.6 4.8-1.6 6.4 0M6.8 11.8c1.6 1.6 4.8 1.6 6.4 0"
        opacity=".7"
      />
    </>,
  ),
  privacy: svg(
    <>
      <path d="M10 2.8 4 5v4.6c0 3.7 2.6 6.3 6 7.6 3.4-1.3 6-3.9 6-7.6V5z" />
      <path d="m7.4 10 1.8 1.8 3.5-3.6" />
    </>,
  ),
  sidebar: svg(
    <>
      <rect x="3" y="4" width="14" height="12" rx="2.5" />
      <path d="M8 4v12" />
    </>,
  ),
  plus: svg(<path d="M10 4.5v11M4.5 10h11" />),
  share: svg(
    <>
      <circle cx="8" cy="7" r="2.8" />
      <path d="M2.8 16a5.2 5.2 0 0 1 10.4 0" />
      <path d="M15.5 6.5v5M13 9h5" />
    </>,
  ),
  edit: svg(<path d="M4 16l1-4 8.5-8.5a2.1 2.1 0 0 1 3 3L8 15z" />),
  trash: svg(
    <>
      <path d="M4 6h12M8 6V4.5h4V6M5.5 6l.8 10h7.4l.8-10" />
    </>,
  ),
  move: svg(
    <>
      <path d="M4 10h11M11.5 6.5 15 10l-3.5 3.5" />
    </>,
  ),
  withdraw: svg(
    <>
      <path d="M5 8h7a4 4 0 0 1 0 8H9" />
      <path d="M8 4.5 4.5 8 8 11.5" />
    </>,
  ),
  check: svg(<path d="m4.5 10.5 3.5 3.5 7.5-8" />),
  close: svg(<path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />),
  alert: svg(
    <>
      <path d="M10 3.2 2.8 16h14.4z" />
      <path d="M10 8.2v3.6M10 14v.01" />
    </>,
  ),
  chevron: svg(<path d="m7 4.5 5.5 5.5L7 15.5" />),
  send: svg(<path d="M10 16V4M5 9l5-5 5 5" />),
  stop: svg(<rect x="6" y="6" width="8" height="8" rx="1.6" />),
  compose: svg(
    <>
      <path d="M9 3.5H6A2.5 2.5 0 0 0 3.5 6v8A2.5 2.5 0 0 0 6 16.5h8a2.5 2.5 0 0 0 2.5-2.5v-3" />
      <path d="M9 11l.6-2.6 5.6-5.6a1.4 1.4 0 0 1 2 2l-5.6 5.6z" />
    </>,
  ),
  mic: svg(
    <>
      <rect x="7.5" y="3" width="5" height="9" rx="2.5" />
      <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
    </>,
  ),
  eye: svg(
    <>
      <path d="M1 7c1.6-2.6 3.6-3.8 6-3.8S11.4 4.4 13 7c-1.6 2.6-3.6 3.8-6 3.8S2.6 9.6 1 7z" />
      <circle cx="7" cy="7" r="1.8" />
    </>,
    "0 0 14 14",
  ),
  lock: svg(
    <>
      <rect x="2.5" y="6" width="9" height="6.5" rx="1.8" />
      <path d="M4.6 6V4.4a2.4 2.4 0 0 1 4.8 0V6" />
    </>,
    "0 0 14 14",
  ),
  info: svg(
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 9v4.6M10 6.4v.01" />
    </>,
  ),
  settings: svg(
    <>
      <circle cx="10" cy="10" r="2.3" />
      <path d="M8.48 4.51L8.81 2.6L11.19 2.6L11.52 4.51A5.7 5.7 0 0 1 12.81 5.04L14.39 3.92L16.08 5.61L14.96 7.19A5.7 5.7 0 0 1 15.49 8.48L17.4 8.81L17.4 11.19L15.49 11.52A5.7 5.7 0 0 1 14.96 12.81L16.08 14.39L14.39 16.08L12.81 14.96A5.7 5.7 0 0 1 11.52 15.49L11.19 17.4L8.81 17.4L8.48 15.49A5.7 5.7 0 0 1 7.19 14.96L5.61 16.08L3.92 14.39L5.04 12.81A5.7 5.7 0 0 1 4.51 11.52L2.6 11.19L2.6 8.81L4.51 8.48A5.7 5.7 0 0 1 5.04 7.19L3.92 5.61L5.61 3.92L7.19 5.04A5.7 5.7 0 0 1 8.48 4.51z" />
    </>,
  ),
  logout: svg(
    <>
      <path d="M8 3.5H5.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2H8" />
      <path d="M12.5 6.5 16 10l-3.5 3.5M16 10H8" />
    </>,
  ),
  keyboard: svg(
    <>
      <rect x="2.5" y="5" width="15" height="10" rx="2.2" />
      <path d="M5.5 8h.01M8.5 8h.01M11.5 8h.01M14.5 8h.01M5.5 11h.01M14.5 11h.01M8 11.5h4" />
    </>,
  ),
  copy: svg(
    <>
      <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
      <path d="M13 7V5.5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
    </>,
  ),
  search: svg(
    <>
      <circle cx="9" cy="9" r="5" />
      <path d="m16 16-3.4-3.4" />
    </>,
  ),
  arrowUp: svg(<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9" />),
  undo: svg(
    <>
      <path d="M7.5 5 4 8.5 7.5 12" />
      <path d="M4 8.5h7.5a4.5 4.5 0 0 1 0 9H9" />
    </>,
  ),
  tag: svg(
    <>
      <path d="M3.5 10.6V4.5a1 1 0 0 1 1-1h6.1l6 6a1.4 1.4 0 0 1 0 2l-5.1 5.1a1.4 1.4 0 0 1-2 0z" />
      <path d="M7 7h.01" />
    </>,
  ),
  globe: svg(
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M3 10h14M10 3c2 2.2 2.8 4.5 2.8 7s-.8 4.8-2.8 7c-2-2.2-2.8-4.5-2.8-7S8 5.2 10 3z" />
    </>,
  ),
  sparkle: svg(
    <path d="M10 3.5c.5 3.3 3.2 6 6.5 6.5-3.3.5-6 3.2-6.5 6.5-.5-3.3-3.2-6-6.5-6.5 3.3-.5 6-3.2 6.5-6.5z" />,
  ),
  book: svg(
    <>
      <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H15v12.5H5.5A1.5 1.5 0 0 0 4 17z" />
      <path d="M4 17a1.5 1.5 0 0 1 1.5-1.5H15V17" />
    </>,
  ),
};

/** Copies text to the clipboard; true if the browser allowed it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A short "copied" tick after a copy, for one button. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => {
      setDone(false);
    }, 1400);
    return () => {
      clearTimeout(t);
    };
  }, [done]);
  return (
    <button
      type="button"
      className={`ib copy${done ? " done" : ""}`}
      aria-label={done ? "Copied" : label}
      title={done ? "Copied" : label}
      onClick={() =>
        void copyText(text).then((ok) => {
          setDone(ok);
        })
      }
    >
      {done ? Icon.check : Icon.copy}
    </button>
  );
}

/** A button that is an icon, with its name as label and tooltip. */
export function IconButton({
  icon,
  label,
  onClick,
  danger,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ib${danger ? " danger" : ""}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}
