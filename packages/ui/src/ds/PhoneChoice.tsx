import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { cx, ringInside } from "./cx";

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
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <SegmentedControl
      aria-label={label}
      value={value}
      onValueChange={(next) => next !== null && onChange(next as T)}
      className={cx("flex w-full gap-1", className)}
    >
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          className={cx(
            "h-11 min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-transparent px-3 type-body-16 text-secondary",
            "data-checked:border-line-strong data-checked:bg-surface-raised data-checked:type-body-16-medium data-checked:text-primary",
            ringInside,
          )}
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
