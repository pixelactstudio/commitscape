import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { cx, ringInside } from "./cx";

export type ChoiceProps<T extends string> = {
  label: string;
  value: T;
  options: readonly { value: T; label: string; preview?: string }[];
  onChange: (value: T) => void;
  bare?: boolean;
  className?: string;
};

/** A few views of one thing, one of them current. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  bare = false,
  className,
}: ChoiceProps<T>) {
  return (
    <SegmentedControl
      aria-label={label}
      value={value}
      onValueChange={(next) => next !== null && onChange(next as T)}
      className={cx(
        "inline-flex rounded-md",
        bare ? "flex-wrap gap-2" : "gap-0.5 bg-surface-sunken p-0.5",
        className,
      )}
    >
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          data-preview={option.preview}
          className={cx(
            "h-6.5 cursor-pointer rounded-sm border border-transparent px-2.5 type-small-13 whitespace-nowrap text-secondary hov:text-primary",
            "data-checked:border-line-strong data-checked:bg-surface-current data-checked:type-small-13-medium data-checked:text-primary",
            ringInside,
          )}
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
