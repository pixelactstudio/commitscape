import type { ReactNode } from "react";
import { cx } from "./cx";

/** A key of the keyboard. */
export function Shortcut({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cx(
        "inline-grid h-4.5 min-w-4.5 shrink-0 place-items-center rounded-sm border border-line-default bg-surface-sheet px-1.25 type-label-12-medium text-secondary",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
