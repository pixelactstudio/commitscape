import { cx, ringInside } from "./cx";
import { Segments, type Segment } from "./Segments";

/** A few that shut each other out, side by side, as high as a finger. */
export function PhoneChoice<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly Segment<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Segments
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      className={cx("flex w-full gap-1", className)}
      itemClassName={cx(
        "h-11 min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-transparent px-3 type-body-16 text-secondary",
        "data-checked:border-line-strong data-checked:bg-surface-raised data-checked:type-body-16-medium data-checked:text-primary",
        ringInside,
      )}
    />
  );
}
