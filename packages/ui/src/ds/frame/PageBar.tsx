import type { ReactNode, Ref } from "react";
import { cx } from "../cx";
import { Crumb } from "../Crumb";

/** The head of the sheet: the way back, the page's name, its views, and what can be done with it. */
export function PageBar({
  title,
  crumb,
  tabs,
  actions,
  headingRef,
  className,
}: {
  title: ReactNode;
  crumb?: { page: string; href: string };
  tabs?: ReactNode;
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  className?: string;
}) {
  return (
    <header
      className={cx(
        "sticky top-0 z-30 flex min-h-13 flex-wrap items-center gap-x-6 gap-y-1 border-b border-line-default bg-surface-sheet pr-3 max-sm:pl-4",
        crumb ? "pl-4" : "pl-6",
        className,
      )}
    >
      <div className="flex min-h-13 min-w-0 items-center gap-1.5">
        {crumb && (
          <>
            <Crumb page={crumb.page} href={crumb.href} />
            <span aria-hidden className="w-3.5 text-center type-body-14 text-tertiary">
              /
            </span>
          </>
        )}
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="truncate type-body-14-medium text-primary outline-none"
        >
          {title}
        </h1>
      </div>
      {tabs && (
        <nav aria-label="Views" className="flex min-w-0 items-center gap-4 overflow-x-auto">
          {tabs}
        </nav>
      )}
      {actions && (
        <div className="ml-auto flex min-h-13 flex-wrap items-center justify-end gap-2 py-1.5">
          {actions}
        </div>
      )}
    </header>
  );
}
