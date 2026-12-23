import type { ReactNode } from "react";
import { Link01 } from "@untitledui/icons";
import { cx } from "../../ds";
import { times } from "../words";

/** Choosing what is on a Proof of Work, beside the page others get; on a phone one at a time, with the two buttons at the foot. */
export function ProofEditor({
  see,
  lead,
  pieces,
  days,
  drawing,
  panel,
  bar,
  missing,
  doc,
}: {
  /** On a phone, whether the page is in view and not the choosing. */
  see: boolean;
  lead: string;
  pieces: number;
  days: number;
  drawing: ReactNode;
  panel: ReactNode;
  bar: ReactNode;
  /** Said above the page when a part of it could not be read. */
  missing?: string | null;
  doc: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col lg:flex-row">
      <aside
        aria-label="What is on it"
        className={cx(
          "flex shrink-0 flex-col border-line-default sm:px-6 sm:pt-7 lg:w-80 lg:border-r",
          see && "max-sm:hidden",
        )}
      >
        <div className="flex flex-col gap-1 pb-5 max-sm:hidden">
          <h2 className="type-heading-20 text-primary">What is on it</h2>
          <p className="type-body-14 text-secondary">{lead}</p>
        </div>
        <div className="flex flex-col gap-2 px-4 pt-4 pb-5 sm:hidden">
          <h2 className="type-title-28 text-balance text-primary">
            {`${times(pieces, "piece of work", "pieces of work")} in ${times(days, "day")}`}
          </h2>
          <p className="type-body-16 text-secondary">
            For a reference or an invoice. Choose what is on it, then look at the page they get.
          </p>
          {drawing}
        </div>
        {panel}
        <div aria-hidden className="h-19 sm:hidden" />
        <div className="fixed inset-x-0 bottom-19 z-30 flex gap-2 border-t border-line-default bg-surface-sheet p-3 sm:hidden">
          {bar}
        </div>
      </aside>
      <div
        className={cx(
          "flex min-w-0 flex-1 flex-col gap-4 bg-surface-canvas p-6 max-sm:p-0",
          !see && "max-sm:hidden",
        )}
      >
        <p className="flex items-center gap-2 type-body-14 text-secondary max-sm:hidden">
          <Link01 size={16} aria-hidden className="shrink-0 text-tertiary" />
          A link keeps this page as it is now. You can take it back at any time.
        </p>
        {missing && (
          <p role="alert" className="type-body-14 text-secondary max-sm:px-4">
            {missing}
          </p>
        )}
        <div className="mx-auto w-full max-w-207">{doc}</div>
      </div>
    </div>
  );
}
