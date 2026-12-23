import type { ReactNode } from "react";
import { cx } from "../cx";

/** One part of a page's sheet. Panes are divided by lines, never boxed. */
export function Pane({
  children,
  className,
  labelledBy,
}: {
  children: ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cx("flex min-w-0 flex-col gap-5 p-6 *:max-w-375 max-sm:p-4", className)}
    >
      {children}
    </section>
  );
}

/** Panes side by side, divided by a line; they stand on each other when the room is narrow. */
export function PaneRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        "flex flex-col divide-line-default border-b border-line-default max-lg:divide-y lg:flex-row lg:divide-x lg:*:flex-1",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A page's main column with the column beside it, 340 wide. The main column stops growing on a wide screen. */
export function SideColumn({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col xl:flex-row">
      <div className="flex min-w-0 flex-1 flex-col divide-y divide-line-default min-[105rem]:max-w-290">
        {children}
      </div>
      <aside className="flex shrink-0 flex-col divide-y divide-line-default border-line-default max-xl:border-t xl:ml-auto xl:w-85 xl:border-l">
        {aside}
      </aside>
    </div>
  );
}
