// The page's one dialog, in place of the browser's own: a confirmation
// that says what an action changes, or a notice. `ask` resolves true
// only on the confirm button. With `typed`, the button waits until that
// text is typed (for the changes that are hardest to take back). Built
// on Radix's AlertDialog (ADR-0067), which keeps the focus inside, closes
// on Escape and names itself to screen readers; the look is the page's.
import { AlertDialog } from "radix-ui";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

export interface Ask {
  title: string;
  /** What the action changes, one line each. */
  lines: ReactNode[];
  /** The confirm button; none makes the dialog a notice. */
  confirm?: string;
  danger?: boolean;
  /** Text to type before the confirm button works. */
  typed?: string;
}

type Open = Ask & { answer: (yes: boolean) => void };

const DialogContext = createContext<(ask: Ask) => Promise<boolean>>(() =>
  Promise.resolve(false),
);

export const useDialog = () => useContext(DialogContext);

function Dialog({ open, back }: { open: Open; back: HTMLElement | null }) {
  const [text, setText] = useState("");
  const typedField = useRef<HTMLInputElement>(null);
  const ready = open.typed === undefined || text.trim() === open.typed;

  return (
    <AlertDialog.Root
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) open.answer(false);
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="scrim">
          <AlertDialog.Content
            className="dialog"
            onOpenAutoFocus={(e) => {
              // The field to type into, if there is one; else Cancel,
              // which Radix focuses by itself.
              if (open.typed !== undefined) {
                e.preventDefault();
                typedField.current?.focus();
              }
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              back?.focus();
            }}
          >
            <AlertDialog.Title asChild>
              <h2>{open.title}</h2>
            </AlertDialog.Title>
            <AlertDialog.Description asChild>
              <ul className="dlines">
                {open.lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </AlertDialog.Description>
            {open.typed !== undefined && (
              <label className="dtyped">
                <span>
                  Type <b>{open.typed}</b> to confirm
                </span>
                <input
                  ref={typedField}
                  className="input"
                  aria-label={`Type ${open.typed} to confirm`}
                  autoComplete="off"
                  spellCheck={false}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (ready) open.answer(true);
                    }
                  }}
                />
              </label>
            )}
            <div className="dacts">
              <AlertDialog.Cancel className="btn dno">
                {open.confirm === undefined ? "OK" : "Cancel"}
              </AlertDialog.Cancel>
              {open.confirm !== undefined && (
                <button
                  type="button"
                  className={`btn ${open.danger ? "danger" : "yes"}`}
                  disabled={!ready}
                  onClick={() => {
                    open.answer(true);
                  }}
                >
                  {open.confirm}
                </button>
              )}
            </div>
          </AlertDialog.Content>
        </AlertDialog.Overlay>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const back = useRef<HTMLElement | null>(null);
  const ask = useCallback(
    (question: Ask) =>
      new Promise<boolean>((resolve) => {
        back.current = document.activeElement as HTMLElement | null;
        setOpen({
          ...question,
          answer: (yes) => {
            setOpen(null);
            resolve(yes);
          },
        });
      }),
    [],
  );
  return (
    <DialogContext.Provider value={ask}>
      {children}
      {open !== null && <Dialog open={open} back={back.current} />}
    </DialogContext.Provider>
  );
}
