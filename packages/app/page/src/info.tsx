// The (i) beside a title or a control (Lukas, 2026-12-06): what the
// person is doing there, on demand, so that the view itself stays free
// of explaining text. A Radix popover (ADR-0067): opens on click or
// Enter, closes on Escape or outside, and names itself to screen
// readers.
import { Popover } from "radix-ui";
import type { ReactNode } from "react";
import { Icon } from "./ui.tsx";

export function Info({
  title,
  children,
  side = "bottom",
  align = "start",
  label,
}: {
  title: string;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  /** The button's name; "About <title>" by default. */
  label?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className="info"
        aria-label={label ?? `About ${title}`}
        title={label ?? `About ${title}`}
      >
        {Icon.info}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="pop infopop"
          side={side}
          align={align}
          sideOffset={8}
          collisionPadding={14}
        >
          <h3>{title}</h3>
          <div className="itext">{children}</div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
