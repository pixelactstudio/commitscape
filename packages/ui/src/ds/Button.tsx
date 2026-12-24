import type { ComponentType, ReactNode } from "react";
import { cx, ring, ringAround, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";
import { Spinner } from "./Spinner";

export type Icon = ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "harm";
export type ButtonSize = "xs" | "sm" | "md" | "lg";

const VARIANT: Record<ButtonVariant, string> = {
  primary: cx(
    "bg-action-fill text-inverse shadow-[0_1px_2px_#0000000d] hov:bg-action-fill-hover",
    ringAround,
  ),
  secondary: cx(
    "border border-line-strong bg-surface-sheet text-primary shadow-[0_1px_2px_#0000000d] hov:bg-surface-hover",
    ring,
  ),
  tertiary: cx("text-secondary hov:bg-surface-hover", ringInside),
  harm: cx("bg-status-act text-inverse shadow-[0_1px_2px_#0000000d]", ringAround),
};

const SIZE: Record<ButtonSize, string> = {
  xs: "h-7 gap-1 px-2.5",
  sm: "h-8 gap-1 px-3",
  md: "h-9 gap-1 px-3.5",
  lg: "h-11 gap-1.5 px-4",
};

export type ButtonProps = PressableProps & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: Icon;
  trailing?: Icon;
  loading?: boolean;
  full?: boolean;
  children?: ReactNode;
};

/** A button, or a link drawn as one. A page has one primary button. */
export function Button({
  variant = "secondary",
  size = "sm",
  icon: Lead,
  trailing: Trail,
  loading = false,
  full = false,
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const icon = size === "xs" ? 16 : 20;
  const quiet = variant === "secondary" ? "text-tertiary" : variant === "primary" && "opacity-60";
  return (
    <Pressable
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md type-body-14-medium whitespace-nowrap no-underline disabled:cursor-default",
        SIZE[size],
        VARIANT[variant],
        !loading && "disabled:text-disabled disabled:opacity-50",
        full && "w-full",
        className,
      )}
    >
      {loading ? (
        <Spinner size={icon} />
      ) : (
        Lead && <Lead size={icon} aria-hidden className={cx(quiet)} />
      )}
      {children !== undefined && <span className="px-0.5">{children}</span>}
      {Trail && <Trail size={icon} aria-hidden className={cx(quiet)} />}
    </Pressable>
  );
}
