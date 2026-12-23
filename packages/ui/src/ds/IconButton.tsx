import type { Icon } from "./Button";
import { cx, ring, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type IconButtonProps = Omit<PressableProps, "aria-label" | "children"> & {
  icon: Icon;
  label: string;
  size?: "xs" | "sm" | "touch";
  variant?: "tertiary" | "secondary";
};

/** A button that is only an icon, named for screen readers and on hover. */
export function IconButton({
  icon: Mark,
  label,
  size = "sm",
  variant = "tertiary",
  className,
  ...rest
}: IconButtonProps) {
  return (
    <Pressable
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "grid shrink-0 cursor-pointer place-items-center rounded-md no-underline disabled:cursor-default disabled:opacity-50",
        size === "xs" ? "size-7" : size === "sm" ? "size-8" : "size-11",
        variant === "secondary"
          ? cx(
              "border border-line-strong bg-surface-sheet text-secondary shadow-[0_1px_2px_#0000000d] hov:bg-surface-hover",
              ring,
            )
          : cx("text-tertiary hov:bg-surface-hover hov:text-primary", ringInside),
        className,
      )}
    >
      <Mark size={size === "xs" ? 16 : size === "sm" ? 20 : 22} aria-hidden />
    </Pressable>
  );
}
