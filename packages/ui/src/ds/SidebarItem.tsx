import type { ReactNode } from "react";
import type { Icon } from "./Button";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";
import { Shortcut } from "./Shortcut";
import { short } from "../format";

export type SidebarItemProps = Omit<PressableProps, "children"> & {
  label: string;
  icon?: Icon;
  lead?: ReactNode;
  current?: boolean;
  count?: number | null;
  shortcut?: string;
  "data-preview"?: string;
};

/** One place to go. The current one is filled; a count shows only for things that are open now. */
export function SidebarItem({
  label,
  icon: Mark,
  lead,
  current = false,
  count,
  shortcut,
  className,
  ...rest
}: SidebarItemProps) {
  return (
    <Pressable
      aria-current={current ? "page" : undefined}
      {...rest}
      className={cx(
        "group flex h-8 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-left no-underline",
        current ? "bg-surface-current" : "hov:bg-surface-selected",
        ringInside,
        className,
      )}
    >
      {Mark && (
        <Mark
          size={16}
          className={cx(
            "shrink-0",
            current
              ? "text-primary"
              : "text-tertiary group-hover:text-primary group-data-[preview~=hover]:text-primary",
          )}
          aria-hidden
        />
      )}
      {lead}
      <span
        className={cx(
          "min-w-0 flex-1 truncate",
          current
            ? "type-body-14-medium text-primary"
            : "type-body-14 text-secondary group-hover:text-primary group-data-[preview~=hover]:text-primary",
        )}
      >
        {label}
      </span>
      {count !== undefined && count !== null && (
        <span className="shrink-0 type-small-13 text-tertiary">{short(count)}</span>
      )}
      {shortcut && <Shortcut>{shortcut}</Shortcut>}
    </Pressable>
  );
}
