import type { Icon } from "./Button";
import { short } from "../format";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type PhonePlaceProps = Omit<PressableProps, "children"> & {
  label: string;
  icon: Icon;
  current?: boolean;
  count?: number | null;
};

/** One page in the sheet that opens from the phone bar, two beside each other. */
export function PhonePlace({
  label,
  icon: Mark,
  current = false,
  count,
  className,
  ...rest
}: PhonePlaceProps) {
  return (
    <Pressable
      aria-current={current ? "page" : undefined}
      {...rest}
      className={cx(
        "flex h-12 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg pr-2 pl-1.5 text-left no-underline",
        current && "bg-surface-selected",
        ringInside,
        className,
      )}
    >
      <Mark
        size={20}
        className={cx("shrink-0", current ? "text-primary" : "text-secondary")}
        aria-hidden
      />
      <span
        className={cx(
          "min-w-0 flex-1 truncate text-primary",
          current ? "type-body-16-medium" : "type-body-16",
        )}
      >
        {label}
      </span>
      {count !== undefined && count !== null && (
        <span className="type-body-14 text-secondary">{short(count)}</span>
      )}
    </Pressable>
  );
}
