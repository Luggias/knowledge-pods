// The page's one dropdown, in place of the browser's own select: the
// chevron beside the text, the list in the glass of the popovers. Built
// on Radix's Select (ADR-0067), which gives the keys of a listbox, the
// focus, the place at the edge of the window and the roles; the look is
// the page's.
import { Select as Radix } from "radix-ui";
import { type ReactNode } from "react";
import { Icon } from "./ui.tsx";

export interface Choice {
  value: string;
  label: string;
  /** Shown before the label, such as an avatar or a dot. */
  icon?: ReactNode;
}

export function Select({
  label,
  value = null,
  choices,
  onChange,
  disabled,
  icon,
}: {
  /** The name of the field, shown while nothing is chosen. */
  label: string;
  /** An icon in place of the text: the dropdown of an action. */
  icon?: ReactNode;
  value?: string | null;
  choices: Choice[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const chosen = choices.find((c) => c.value === value);
  return (
    <Radix.Root
      // An action keeps no value: each choice is new.
      value={icon === undefined ? (value ?? "") : ""}
      onValueChange={onChange}
      disabled={disabled === true || choices.length === 0}
    >
      <Radix.Trigger
        className={
          icon === undefined
            ? `strigger${chosen ? "" : " empty"}`
            : "ib strigger-icon"
        }
        aria-label={label}
        title={label}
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
        >
          <Radix.Viewport>
            {choices.map((c) => (
              <Radix.Item className="sopt" value={c.value} key={c.value}>
                {c.icon}
                <Radix.ItemText>
                  <span className="sval">{c.label}</span>
                </Radix.ItemText>
                <Radix.ItemIndicator className="scheck">
                  {Icon.check}
                </Radix.ItemIndicator>
              </Radix.Item>
            ))}
          </Radix.Viewport>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
