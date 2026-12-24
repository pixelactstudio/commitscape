import type { Icon } from "./Button";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type MenuItemProps = Omit<PressableProps, "children"> & {
  label: string;
  icon?: Icon;
  hint?: string;
  harm?: boolean;
  "data-preview"?: string;
};

/** One thing to do from a menu. Stands on its own, or is what a headless menu item renders. */
export function MenuItem({
  label,
  icon: Mark,
  hint,
  harm = false,
  className,
  ...rest
}: MenuItemProps) {
  return (
    <Pressable
      {...rest}
      className={cx(
        "flex h-8.5 w-full min-w-0 shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left no-underline outline-none max-sm:h-11",
        "hov:bg-surface-selected data-highlighted:bg-surface-selected disabled:cursor-default",
        ringInside,
        className,
      )}
    >
      {Mark && (
        <Mark
          size={16}
          className={cx(
            "shrink-0",
            rest.disabled ? "text-disabled" : harm ? "text-act" : "text-secondary",
          )}
          aria-hidden
        />
      )}
      <span
        className={cx(
          "min-w-0 flex-1 truncate type-body-14",
          rest.disabled ? "text-disabled" : harm ? "text-act" : "text-primary",
        )}
      >
        {label}
      </span>
      {hint && <span className="shrink-0 type-small-13 text-tertiary">{hint}</span>}
    </Pressable>
  );
}
