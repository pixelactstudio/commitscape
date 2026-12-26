import { cx, ringInside } from "./cx";
import { Segments, type Segment } from "./Segments";

export type ChoiceProps<T extends string> = {
  label: string;
  value: T;
  options: readonly Segment<T>[];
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
    <Segments
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      className={cx(
        "inline-flex rounded-md",
        bare ? "flex-wrap gap-2" : "gap-0.5 bg-surface-sunken p-0.5",
        className,
      )}
      itemClassName={cx(
        "h-6.5 cursor-pointer rounded-sm border border-transparent px-2.5 type-small-13 whitespace-nowrap text-secondary hov:text-primary",
        "data-checked:border-line-strong data-checked:bg-surface-current data-checked:type-small-13-medium data-checked:text-primary",
        ringInside,
      )}
    />
  );
}
