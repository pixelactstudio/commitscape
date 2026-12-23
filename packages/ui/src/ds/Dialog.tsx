import type { ReactNode } from "react";
import { XClose } from "@untitledui/icons";
import { Button } from "./Button";
import { cx } from "./cx";
import { IconButton } from "./IconButton";

/** The head of a dialog: what it is, why, and the way out. */
export function DialogHeader({
  title,
  reason,
  onClose,
  titleId,
  className,
}: {
  title: ReactNode;
  reason?: ReactNode;
  onClose: () => void;
  titleId?: string;
  className?: string;
}) {
  return (
    <div className={cx("flex items-start gap-3 pt-5 pr-4 pl-6", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 id={titleId} className="type-heading-20 text-balance text-primary">
          {title}
        </h2>
        {reason !== undefined && <p className="type-body-14 text-secondary">{reason}</p>}
      </div>
      <IconButton icon={XClose} label="Close" size="xs" onClick={onClose} />
    </div>
  );
}

export type DialogAction = {
  label: string;
  onClick: () => void;
  harm?: boolean;
  disabled?: boolean;
  loading?: boolean;
};

/** The foot of a dialog: a note, the way back and the one thing to do; with no `main`, only "Done". */
export function DialogFooter({
  note,
  cancel,
  main,
  onDone,
  className,
}: {
  note?: ReactNode;
  cancel?: () => void;
  main?: DialogAction;
  onDone?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex flex-wrap items-center gap-2 border-t border-line-default px-6 pt-4 pb-5",
        className,
      )}
    >
      <span className="min-w-0 flex-1 type-small-13 text-tertiary">{note}</span>
      {cancel && (
        <Button size="sm" onClick={cancel}>
          Cancel
        </Button>
      )}
      {main ? (
        main.harm ? (
          <Button
            variant="harm"
            size="md"
            onClick={main.onClick}
            disabled={main.disabled}
            loading={main.loading}
            className="disabled:border disabled:border-line-default disabled:bg-surface-sunken disabled:opacity-100"
          >
            {main.label}
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={main.onClick}
            disabled={main.disabled}
            loading={main.loading}
          >
            {main.label}
          </Button>
        )
      ) : (
        onDone && (
          <Button size="sm" onClick={onDone}>
            Done
          </Button>
        )
      )}
    </div>
  );
}
