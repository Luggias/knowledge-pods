// A sheet: a dialog with a title and a close button, for content longer
// than a confirmation (settings, the shortcuts, a guide). Radix's Dialog
// (ADR-0067) keeps the focus inside and closes on Escape.
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { Icon } from "./ui.tsx";

export function Sheet({
  title,
  open,
  setOpen,
  wide,
  children,
}: {
  title: ReactNode;
  open: boolean;
  setOpen: (open: boolean) => void;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="scrim">
          <Dialog.Content
            className={`dialog sheet${wide ? " wide" : ""}`}
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => {
              // Not the close button: a field marked autoFocus keeps the
              // focus, else the sheet itself takes it, without a ring.
              e.preventDefault();
              const sheet = e.currentTarget as HTMLElement;
              if (!sheet.contains(document.activeElement)) sheet.focus();
            }}
          >
            <div className="sheethead">
              <Dialog.Title asChild>
                <h2>{title}</h2>
              </Dialog.Title>
              <Dialog.Close className="ib" aria-label="Close" title="Close">
                {Icon.close}
              </Dialog.Close>
            </div>
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
