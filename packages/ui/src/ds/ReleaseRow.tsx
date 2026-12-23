import { grouped, many } from "../format";
import { cx, rowRing } from "./cx";
import { Stretch } from "./Stretch";

export type ReleaseRowProps = {
  version: string;
  what: string;
  day: string;
  gap?: string | null;
  commits: number | null;
  yours?: number | null;
  selected?: boolean;
  wide?: boolean;
  href?: string;
  onOpen?: () => void;
  className?: string;
  "data-preview"?: string;
};

/** One release: what it was, when, how long after the one before, and your part in it. */
export function ReleaseRow({
  version,
  what,
  day,
  gap,
  commits,
  yours,
  selected = false,
  wide = false,
  href,
  onOpen,
  className,
  "data-preview": preview,
}: ReleaseRowProps) {
  return (
    <div className="@container">
      <div
        data-preview={preview}
        className={cx(
          "relative flex h-13 items-center gap-4 px-6",
          selected ? "bg-surface-selected" : "hov:bg-surface-hover",
          rowRing,
          className,
        )}
      >
        <Stretch
          href={href}
          onClick={onOpen}
          title={version}
          className={cx(
            "shrink-0 truncate type-body-14-medium text-primary",
            wide ? "w-32" : "w-16",
          )}
        >
          {version}
        </Stretch>
        <span className="min-w-0 flex-1 truncate type-body-14 text-primary" title={what}>
          {what}
        </span>
        <span className="w-21 shrink-0 type-small-13 whitespace-nowrap text-secondary">{day}</span>
        <span className="w-16 shrink-0 text-right type-small-13 whitespace-nowrap text-tertiary @max-2xl:hidden">
          {gap}
        </span>
        <span className="w-24.5 shrink-0 text-right type-small-13 whitespace-nowrap text-secondary @max-xl:hidden">
          {commits === null ? "" : many(commits, "commit", "commits")}
        </span>
        <span className="w-15 shrink-0 text-right type-small-13-medium whitespace-nowrap text-you @max-lg:hidden">
          {yours ? (
            <>
              {grouped(yours)}
              <span className="sr-only"> yours</span>
            </>
          ) : null}
        </span>
      </div>
    </div>
  );
}
