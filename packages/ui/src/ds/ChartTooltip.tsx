import type { ReactNode } from "react";
import { cx } from "./cx";
import { Key, type KeyTone } from "./Key";

/** What a drawing says about the place under the pointer. */
export function ChartTooltip({
  title,
  rows,
  className,
}: {
  title: ReactNode;
  rows: readonly { tone: KeyTone; label: string; value: string }[];
  className?: string;
}) {
  return (
    <div
      role="tooltip"
      className={cx(
        "flex w-54 flex-col gap-2 rounded-lg border border-line-strong bg-surface-raised px-3 py-2.5 shadow-pop",
        className,
      )}
    >
      <span className="type-small-13 text-tertiary">{title}</span>
      {rows.map((row) => (
        <span key={row.label} className="flex items-center justify-between gap-3">
          <Key tone={row.tone}>{row.label}</Key>
          <span className="type-label-12-medium whitespace-nowrap text-primary">{row.value}</span>
        </span>
      ))}
    </div>
  );
}
