import { cx } from "./cx";

/** A pull request's label. */
export function Label({ name, className }: { name: string; className?: string }) {
  return (
    <span
      title={name}
      className={cx(
        "inline-flex h-5 min-w-0 items-center gap-1.25 rounded-full border border-line-strong px-1.75",
        className,
      )}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-data-rest" />
      <span className="max-w-28 truncate type-label-12 text-secondary">{name}</span>
    </span>
  );
}

/** How many labels did not fit, with their names on hover. */
export function MoreLabels({ names }: { names: readonly string[] }) {
  return (
    <span
      title={names.join(", ")}
      className="inline-flex h-5 shrink-0 items-center px-1.5 type-label-12-medium text-secondary"
    >
      +{names.length}
      <span className="sr-only"> more labels: {names.join(", ")}</span>
    </span>
  );
}
