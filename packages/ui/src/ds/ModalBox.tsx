import { useId, useRef, type CSSProperties } from "react";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { cx } from "./cx";
import { DialogFooter, DialogHeader } from "./Dialog";
import type { ModalProps } from "./Modal";

const VEIL =
  "fixed inset-0 z-50 bg-surface-canvas/80 transition-opacity duration-(--move-calm) data-ending-style:opacity-0 data-starting-style:opacity-0";

const BOX = cx(
  "fixed z-50 flex flex-col border border-line-strong bg-surface-raised shadow-pop outline-none",
  "max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[calc(100dvh-4rem)] max-sm:rounded-t-xl max-sm:border-b-0",
  "sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100dvh-3rem)] sm:w-[min(var(--modal),calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl",
  "transition-[opacity,transform,translate] duration-(--move-calm) ease-(--ease-arrive) data-ending-style:opacity-0 data-ending-style:duration-(--move-quick) data-starting-style:opacity-0",
  "max-sm:data-ending-style:translate-y-6 max-sm:data-starting-style:translate-y-6 motion-reduce:transition-opacity motion-reduce:duration-(--move-quick) motion-reduce:max-sm:data-ending-style:translate-y-0 motion-reduce:max-sm:data-starting-style:translate-y-0",
);

/** What `Modal` puts over the page once it opens. */
export function ModalBox({
  open,
  onOpenChange,
  title,
  reason,
  width = 520,
  closable = true,
  note,
  main,
  cancel,
  onDone,
  children,
  bodyClassName,
}: ModalProps) {
  const titleId = useId();
  const reasonId = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = () => onOpenChange(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next: boolean) => {
        if (!next && !closable) {
          box.current?.querySelector<HTMLElement>("[data-modal-foot] button:last-of-type")?.focus();
          return;
        }
        onOpenChange(next);
      }}
    >
      <DialogBackdrop className={VEIL} />
      <DialogContent
        ref={box}
        initialFocus={() =>
          box.current?.querySelector<HTMLElement>("[data-autofocus]") ?? box.current
        }
        aria-labelledby={titleId}
        aria-describedby={reason === undefined ? undefined : reasonId}
        className={BOX}
        style={{ "--modal": `${width}px` } as CSSProperties}
      >
        <span
          aria-hidden
          className="mt-2 h-1 w-9 shrink-0 self-center rounded-[2px] bg-line-strong sm:hidden"
        />
        <DialogHeader
          title={title}
          reason={reason}
          titleId={titleId}
          reasonId={reasonId}
          onClose={closable ? close : undefined}
        />
        <div
          className={cx(
            "flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pt-5 pb-6 max-sm:px-4 max-sm:pt-3 max-sm:pb-4",
            bodyClassName,
          )}
        >
          {children}
        </div>
        {(main || onDone || note !== undefined) && (
          <DialogFooter
            note={note}
            cancel={cancel ? close : undefined}
            main={main}
            onDone={onDone}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
