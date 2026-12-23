import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type PhoneMetricProps = Omit<PressableProps, "children" | "value"> & {
  label: string;
  value: string | null;
  change?: string | null;
  current?: boolean;
  /** Why there is no number. */
  none?: string;
};

/** A number over the drawing on a phone, two by two; the chosen one is what the drawing shows. */
export function PhoneMetric({
  label,
  value,
  change,
  current = false,
  none = "None yet",
  className,
  ...rest
}: PhoneMetricProps) {
  return (
    <Pressable
      aria-pressed={rest.href === undefined ? current : undefined}
      {...rest}
      className={cx(
        "flex h-21 min-w-0 cursor-pointer flex-col gap-0.5 px-4 pt-3 text-left no-underline",
        current ? "border-b-2 border-primary" : "border-b border-line-default",
        ringInside,
        className,
      )}
    >
      <span
        className={cx(
          "truncate",
          current ? "type-small-13-medium text-primary" : "type-small-13 text-secondary",
        )}
      >
        {label}
      </span>
      {value === null ? (
        <span className="type-body-16 text-tertiary">{none}</span>
      ) : (
        <span className="flex items-baseline gap-2 whitespace-nowrap">
          <span className={cx("type-figure-28", current ? "text-primary" : "text-secondary")}>
            {value}
          </span>
          {change && <span className="type-small-13 text-secondary">{change}</span>}
        </span>
      )}
    </Pressable>
  );
}
