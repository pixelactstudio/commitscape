import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type MetricProps = Omit<PressableProps, "children" | "value"> & {
  label: string;
  value?: string | null;
  change?: string | null;
  current?: boolean;
  loading?: boolean;
  counted?: number | null;
  /** Why there is no number. */
  none?: string;
  "data-preview"?: string;
};

/** A number over the chart it draws. When it cannot be counted it says why, never zero. */
export function Metric({
  label,
  value = null,
  change,
  current = false,
  loading = false,
  counted = null,
  none = "None yet",
  className,
  ...rest
}: MetricProps) {
  const ink = current
    ? "text-primary"
    : "text-secondary group-hover:text-primary group-focus-visible:text-primary group-data-[preview]:text-primary";
  return (
    <Pressable
      aria-pressed={rest.href === undefined ? current : undefined}
      aria-current={rest.href !== undefined && current ? "true" : undefined}
      {...rest}
      className={cx(
        "group flex h-22 min-w-0 flex-1 cursor-pointer flex-col gap-1 pt-4 pr-0 pl-6 text-left no-underline hov:bg-surface-hover",
        current ? "border-b-2 border-primary" : "border-b border-line-default",
        ringInside,
        className,
      )}
    >
      <span className={cx("truncate", current ? "type-body-14-medium" : "type-body-14", ink)}>
        {label}
      </span>
      {loading ? (
        <span className="flex h-8 items-center">
          <span className="h-4.5 w-21 rounded-sm bg-data-track" />
          <span className="sr-only">Loading</span>
        </span>
      ) : counted !== null ? (
        <span className="flex h-8 items-center gap-2 whitespace-nowrap">
          <span className="type-body-14 text-secondary">Counting</span>
          <span className="type-small-13 text-tertiary">{Math.round(counted)}% read</span>
        </span>
      ) : value === null ? (
        <span className="flex h-8 items-center type-body-14 text-tertiary">{none}</span>
      ) : (
        <span className="flex h-8 items-baseline gap-2 whitespace-nowrap">
          <span className={cx("type-figure-28", ink)}>{value}</span>
          {change && <span className="type-small-13 text-tertiary">{change}</span>}
        </span>
      )}
    </Pressable>
  );
}
