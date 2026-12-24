import type { ReactNode } from "react";
import type { Icon } from "./Button";
import { short } from "../format";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type RailPlaceProps = Omit<PressableProps, "children"> & {
  label: string;
  icon: Icon;
  /** Drawn in place of the icon, such as the hills of a repository. */
  lead?: ReactNode;
  current?: boolean;
  count?: number | null;
  "data-preview"?: string;
};

/** A place on the rail, between phone and desktop: the icon with its name under it. */
export function RailPlace({
  label,
  icon: Mark,
  lead,
  current = false,
  count,
  className,
  ...rest
}: RailPlaceProps) {
  return (
    <Pressable
      aria-current={current ? "page" : undefined}
      title={label}
      {...rest}
      className={cx(
        "flex h-12.5 w-19 shrink-0 cursor-pointer flex-col items-center gap-0.5 rounded-lg px-0.5 pt-1.5 pb-1 no-underline",
        current ? "bg-surface-current text-primary" : "text-secondary hov:bg-surface-selected",
        ringInside,
        className,
      )}
    >
      <span className="flex items-center justify-center gap-0.75">
        {lead ?? <Mark size={20} aria-hidden />}
        {count !== undefined && count !== null && (
          <span className="type-label-12 text-secondary">{short(count)}</span>
        )}
      </span>
      <span className="w-full truncate text-center type-label-12">{label}</span>
    </Pressable>
  );
}
