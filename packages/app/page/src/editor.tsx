// The editor of a memory's Markdown (ADR-0068): CodeMirror with the raw
// text highlighted and numbered, Write and Preview, and the toolbar and
// shortcuts of GitHub's comment box. Saving gives the whole text to the
// Pod view, which runs `item edit` (ADR-0070). Loaded only when a memory
// is edited, so CodeMirror is not in the page's first load.
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDialog } from "./dialog.tsx";
import { Markdown } from "./markdown.tsx";

// The page's colours on the dark ground (specification of the app).
const highlight = HighlightStyle.define([
  { tag: tags.heading, color: "#ffb347", fontWeight: "700" },
  { tag: tags.strong, color: "#ffffff", fontWeight: "700" },
  { tag: tags.emphasis, color: "#ffffff", fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "#8fb8ff" },
  { tag: tags.monospace, color: "#5ec8c0" },
  { tag: tags.quote, color: "#8fe3b0" },
  { tag: tags.processingInstruction, color: "#ff9fb6" },
  // A comment is guidance, not text: quiet.
  {
    tag: [tags.comment, tags.blockComment],
    color: "#8e8e93",
    fontStyle: "italic",
  },
]);

const theme = EditorView.theme(
  {
    "&": { color: "rgba(245, 245, 247, 0.86)", backgroundColor: "transparent" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
      fontSize: "13px",
      lineHeight: "1.6",
    },
    ".cm-content": { padding: "12px 0", caretColor: "#ffb347" },
    ".cm-line": { padding: "0 14px" },
    ".cm-cursor": { borderLeftColor: "#ffb347", borderLeftWidth: "2px" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "rgba(255, 179, 71, 0.25)",
    },
    ".cm-gutters": {
      backgroundColor: "rgba(255, 255, 255, 0.02)",
      color: "rgba(245, 245, 247, 0.42)",
      border: "none",
    },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 8px 0 10px" },
    ".cm-placeholder": { color: "rgba(245, 245, 247, 0.42)" },
  },
  { dark: true },
);

/** Puts `before` and `after` around the selection, or takes them away. */
function wrap(view: EditorView, before: string, after: string, hint: string) {
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc;
  const inner = doc.sliceString(from, to) || hint;
  if (
    doc.sliceString(from - before.length, from) === before &&
    doc.sliceString(to, to + after.length) === after
  ) {
    view.dispatch({
      changes: {
        from: from - before.length,
        to: to + after.length,
        insert: inner,
      },
      selection: EditorSelection.range(
        from - before.length,
        from - before.length + inner.length,
      ),
    });
    return;
  }
  view.dispatch({
    changes: { from, to, insert: before + inner + after },
    selection: EditorSelection.range(
      from + before.length,
      from + before.length + inner.length,
    ),
  });
}

const lineMark = /^(#{1,6}\s|>\s|[-*+]\s(\[[ xX]\]\s)?|\d+\.\s)/;

/** Gives each line of the selection a mark, or takes it away from all. */
function prefix(view: EditorView, mark: (i: number) => string) {
  const state = view.state;
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  const lines: string[] = [];
  for (let n = first.number; n <= last.number; n++)
    lines.push(state.doc.line(n).text);
  const all = lines.every((l, i) => l.startsWith(mark(i)));
  const next = lines
    .map((l, i) =>
      all ? l.slice(mark(i).length) : mark(i) + l.replace(lineMark, ""),
    )
    .join("\n");
  view.dispatch({
    changes: { from: first.from, to: last.to, insert: next },
    selection: EditorSelection.range(first.from, first.from + next.length),
  });
}

type Format =
  | "heading"
  | "bold"
  | "italic"
  | "quote"
  | "code"
  | "link"
  | "bullets"
  | "numbers"
  | "tasks";

function format(view: EditorView, f: Format): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.doc.sliceString(from, to);
  if (f === "bold") wrap(view, "**", "**", "bold text");
  else if (f === "italic") wrap(view, "_", "_", "italic text");
  else if (f === "code")
    if (selected.includes("\n")) wrap(view, "```\n", "\n```", "");
    else wrap(view, "`", "`", "code");
  else if (f === "link") {
    const text = selected || "text";
    view.dispatch({
      changes: { from, to, insert: `[${text}](url)` },
      selection: EditorSelection.range(
        from + text.length + 3,
        from + text.length + 6,
      ),
    });
  } else if (f === "heading") prefix(view, () => "### ");
  else if (f === "quote") prefix(view, () => "> ");
  else if (f === "bullets") prefix(view, () => "- ");
  else if (f === "numbers") prefix(view, (i) => `${String(i + 1)}. `);
  else prefix(view, () => "- [ ] ");
  view.focus();
  return true;
}

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
);

// The toolbar, in groups, each button with its shortcut.
const tools: [Format, string, ReactNode, string][][] = [
  [
    ["heading", "Heading", "H", ""],
    ["bold", "Bold", "B", "⌘B"],
    ["italic", "Italic", <i key="i">I</i>, "⌘I"],
  ],
  [
    [
      "quote",
      "Quote",
      svg(
        <path d="M7 17c-2 0-3-1.5-3-3.5C4 10 6 7.5 9 7M17 17c-2 0-3-1.5-3-3.5 0-3.5 2-6 5-6.5" />,
      ),
      "⌘⇧.",
    ],
    ["code", "Code", svg(<path d="M9 7l-5 5 5 5M15 7l5 5-5 5" />), "⌘E"],
    [
      "link",
      "Link",
      svg(
        <>
          <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
          <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
        </>,
      ),
      "⌘K",
    ],
  ],
  [
    [
      "bullets",
      "Bulleted list",
      svg(
        <>
          <path d="M9 6h11M9 12h11M9 18h11" />
          <circle cx="4.5" cy="6" r=".8" />
          <circle cx="4.5" cy="12" r=".8" />
          <circle cx="4.5" cy="18" r=".8" />
        </>,
      ),
      "⌘⇧8",
    ],
    [
      "numbers",
      "Numbered list",
      svg(
        <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v4.5M3.5 13.5c0-1 2.5-1.5 2.5 0 0 1-2.5 2-2.5 3h2.5" />,
      ),
      "⌘⇧7",
    ],
    [
      "tasks",
      "Task list",
      svg(
        <>
          <rect x="3.5" y="4.5" width="6" height="6" rx="1.2" />
          <path d="M5 7.5l1.2 1.2L8.3 6.4M13 7.5h8M13 16.5h8" />
          <rect x="3.5" y="13.5" width="6" height="6" rx="1.2" />
        </>,
      ),
      "⌘⇧L",
    ],
  ],
];

const shortcuts = keymap.of([
  { key: "Mod-b", run: (v) => format(v, "bold") },
  { key: "Mod-i", run: (v) => format(v, "italic") },
  { key: "Mod-k", run: (v) => format(v, "link") },
  { key: "Mod-e", run: (v) => format(v, "code") },
  { key: "Mod-Shift-8", run: (v) => format(v, "bullets") },
  { key: "Mod-Shift-7", run: (v) => format(v, "numbers") },
  { key: "Mod-Shift-.", run: (v) => format(v, "quote") },
  { key: "Mod-Shift-l", run: (v) => format(v, "tasks") },
  { key: "Tab", run: indentMore, shift: indentLess },
]);

export default function MarkdownEditor({
  initial,
  saved = initial,
  placeholder: hint = "Write in Markdown",
  at,
  keeps = "The memory stays as it was.",
  onSave,
  onCancel,
  onChange,
}: {
  initial: string;
  /** The text as stored, when the editor starts from another one. */
  saved?: string;
  placeholder?: string;
  /** Where the cursor starts, as an offset; the end by default. */
  at?: number;
  /** What the question before dropping a draft says stays. */
  keeps?: string;
  /** Saves the text; true once saved, and the editor closes. */
  onSave: (text: string) => Promise<boolean>;
  onCancel: () => void;
  /** Whether the draft differs from the saved text. */
  onChange: (changed: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const ask = useDialog();
  const changed = draft !== saved;

  // Made once; hidden, not removed, under Preview, so its undo stays.
  useEffect(() => {
    if (host.current === null) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: initial,
        selection: EditorSelection.cursor(
          Math.min(at ?? initial.length, initial.length),
        ),
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          EditorView.lineWrapping,
          markdown({ base: markdownLanguage }),
          syntaxHighlighting(highlight),
          placeholder(hint),
          shortcuts,
          keymap.of([...defaultKeymap, ...historyKeymap]),
          theme,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) setDraft(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    editor.focus();
    if (at !== undefined)
      editor.dispatch({
        effects: EditorView.scrollIntoView(editor.state.selection.main.head, {
          y: "start",
          yMargin: 40,
        }),
      });
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [initial, hint, at]);

  useEffect(() => {
    onChange(changed);
  }, [changed, onChange]);

  const save = async () => {
    if (saving) return;
    if (!changed) {
      onCancel();
      return;
    }
    if (draft.trim() === "") return;
    setSaving(true);
    const saved = await onSave(draft);
    if (!saved) setSaving(false);
  };
  const cancel = async () => {
    if (changed) {
      const yes = await ask({
        title: "Discard your changes?",
        lines: [keeps],
        confirm: "Discard",
        danger: true,
      });
      if (!yes) {
        view.current?.focus();
        return;
      }
    }
    onCancel();
  };

  // Escape and ⌘S from the editor, or from the page when nothing has the
  // focus; not from a dialog or a menu, whose keys are theirs.
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el !== document.body && !frame.current?.contains(el)) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        void save();
      } else if (e.key === "Escape") {
        e.preventDefault();
        void cancel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  });

  return (
    <div className="editor" ref={frame}>
      <div className="bar">
        <div className="tabs" role="tablist" aria-label="Editor">
          {(["write", "preview"] as const).map((t) => (
            <button
              type="button"
              role="tab"
              aria-selected={tab === t}
              key={t}
              className={tab === t ? "on" : ""}
              onClick={() => {
                setTab(t);
                if (t === "write")
                  requestAnimationFrame(() => view.current?.focus());
              }}
            >
              {t === "write" ? "Write" : "Preview"}
            </button>
          ))}
        </div>
        {tab === "write" &&
          tools.map((group, i) => (
            <span className="group" key={i}>
              <span className="sep" />
              {group.map(([f, label, icon, key]) => (
                <button
                  type="button"
                  className="tool"
                  key={f}
                  aria-label={label}
                  title={key === "" ? label : `${label} (${key})`}
                  // The editor keeps the focus and its selection.
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  onClick={() => {
                    if (view.current) format(view.current, f);
                  }}
                >
                  {icon}
                </button>
              ))}
            </span>
          ))}
      </div>
      <div className="area" ref={host} hidden={tab !== "write"} />
      {tab === "preview" && (
        <div className="pv">
          {draft.trim() === "" ? (
            <span className="quiet">Nothing to preview.</span>
          ) : (
            <Markdown text={draft} />
          )}
        </div>
      )}
      <div className="foot">
        <span>
          {draft.split("\n").length} lines · {draft.length} characters
        </span>
        <span className="grow" />
        <kbd>Esc</kbd>
        <button type="button" className="btn" onClick={() => void cancel()}>
          Cancel
        </button>
        <kbd>⌘S</kbd>
        <button
          type="button"
          className="btn yes"
          disabled={saving || draft.trim() === ""}
          onClick={() => void save()}
        >
          Save
        </button>
      </div>
    </div>
  );
}
