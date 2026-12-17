// The page's one dropdown, in place of the browser's own select: the
// chevron beside the text, the list in the glass of the popovers. Built
// on Radix's Select (ADR-0067), which gives the keys of a listbox, the
// focus, the place at the edge of the window and the roles; the look is
// the page's. At the list's foot stand its keys.
import { Select as Radix } from "radix-ui";
import { Fragment, useId, useRef, type ReactNode } from "react";
import { Icon } from "./ui.tsx";

export interface Choice {
  value: string;
  label: string;
  /** Shown before the label, such as an avatar or a dot. */
  icon?: ReactNode;
  /** Shown after the label, quieter: such as who reads a topic. */
  hint?: string;
  /** The heading the choice stands under; choices of one group follow each other. */
  group?: string;
}

// The value of the closing action: no identifier has a space.
const ACTION = " action";

export function Select({
  label,
  value = null,
  choices,
  onChange,
  disabled,
  icon,
  action,
  open,
  onOpenChange,
  refocus = true,
  title,
}: {
  /** The name of the field, shown while nothing is chosen. */
  label: string;
  /** An icon in place of the text: the dropdown of an action. */
  icon?: ReactNode;
  value?: string | null;
  choices: Choice[];
  onChange: (value: string) => void;
  disabled?: boolean;
  /** A last entry that does something instead of choosing, such as "New topic…". */
  action?: { label: string; onSelect: () => void };
  /** Open from outside, such as by a key of the view. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Whether the focus goes back to the dropdown when its list closes;
   * not when a key of the view opened it, so the view's keys go on.
   */
  refocus?: boolean;
  /** The tooltip, such as with the key that opens the list; else the label. */
  title?: string;
}) {
  const chosen = choices.find((c) => c.value === value);
  // The action runs once the list is closed: while it is open, the list
  // keeps the focus, and the action may want it (a field to type in).
  const acted = useRef(false);
  // A screen reader reads the label of a choice; the hint is tied to it.
  const hints = useId();
  const groups: [string | undefined, Choice[]][] = [];
  for (const c of choices) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last[0] === c.group) last[1].push(c);
    else groups.push([c.group, [c]]);
  }
  const item = (c: Choice) => (
    <Radix.Item
      className="sopt"
      value={c.value}
      key={c.value}
      {...(c.hint === undefined
        ? {}
        : { "aria-describedby": `${hints}-${c.value}` })}
    >
      {c.icon}
      {/* Radix drops a class on ItemText: the space is taken around it. */}
      <span className="stext">
        <Radix.ItemText>
          <span className="sval">{c.label}</span>
        </Radix.ItemText>
      </span>
      {c.hint !== undefined && (
        <span className="shint" id={`${hints}-${c.value}`}>
          {c.hint}
        </span>
      )}
      <Radix.ItemIndicator className="scheck">{Icon.check}</Radix.ItemIndicator>
    </Radix.Item>
  );
  return (
    <Radix.Root
      // An action keeps no value: each choice is new.
      value={icon === undefined ? (value ?? "") : ""}
      onValueChange={(v) => {
        if (v === ACTION) acted.current = true;
        else onChange(v);
      }}
      disabled={
        disabled === true || (choices.length === 0 && action === undefined)
      }
      {...(open === undefined ? {} : { open })}
      onOpenChange={(o) => {
        if (o) acted.current = false;
        onOpenChange?.(o);
      }}
    >
      <Radix.Trigger
        className={
          icon === undefined
            ? `strigger${chosen ? "" : " empty"}`
            : "ib strigger-icon"
        }
        aria-label={label}
        title={title ?? label}
        // A letter on the closed dropdown would choose at once (Radix's
        // typeahead), unseen: only the open list jumps by letter.
        onKeyDown={(e) => {
          if (
            e.key.length === 1 &&
            e.key !== " " &&
            !e.metaKey &&
            !e.ctrlKey &&
            !e.altKey
          )
            e.preventDefault();
        }}
      >
        {icon ?? (
          <>
            {chosen?.icon}
            <span className="sval">{chosen?.label ?? label}</span>
            <Radix.Icon className="schev">{Icon.chevron}</Radix.Icon>
          </>
        )}
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          className="slist"
          position="popper"
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onCloseAutoFocus={(e) => {
            if (!refocus) e.preventDefault();
            if (!acted.current) return;
            acted.current = false;
            e.preventDefault();
            action?.onSelect();
          }}
        >
          <Radix.Viewport>
            {groups.map(([name, list], n) =>
              name === undefined ? (
                <Fragment key={n}>{list.map(item)}</Fragment>
              ) : (
                <Radix.Group key={n}>
                  <Radix.Label className="sgroup">{name}</Radix.Label>
                  {list.map(item)}
                </Radix.Group>
              ),
            )}
            {action !== undefined && (
              <>
                {choices.length > 0 && <Radix.Separator className="ssep" />}
                <Radix.Item className="sopt saction" value={ACTION}>
                  {Icon.plus}
                  <Radix.ItemText>
                    <span className="sval">{action.label}</span>
                  </Radix.ItemText>
                </Radix.Item>
              </>
            )}
          </Radix.Viewport>
          <div className="skeys" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> move
            </span>
            <span>
              <kbd>↵</kbd> choose
            </span>
            <span>
              <kbd>esc</kbd> close
            </span>
            <span>
              <kbd>a–z</kbd> jump
            </span>
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
