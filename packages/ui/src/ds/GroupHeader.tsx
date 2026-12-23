import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { ChevronDown, ChevronRight } from "@untitledui/icons";
import { short } from "../format";
import { cx, ringInside } from "./cx";

export type GroupHeaderProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> & {
  title: string;
  count: number;
  note?: ReactNode;
  open: boolean;
  ref?: Ref<HTMLButtonElement>;
  "data-preview"?: string;
};

/** Names a group of rows and how many it holds; it stays at the top while its rows scroll, and folds them. */
export function GroupHeader({ title, count, note, open, className, ...rest }: GroupHeaderProps) {
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      aria-expanded={open}
      {...rest}
      className={cx(
        "group sticky top-0 z-10 flex h-10 w-full cursor-pointer items-center gap-2 border-b border-line-subtle bg-surface-sunken pr-6 pl-5 text-left hov:bg-surface-selected",
        ringInside,
        className,
      )}
    >
      <Arrow
        size={16}
        className="shrink-0 text-tertiary group-hover:text-primary group-data-[preview~=hover]:text-primary"
        aria-hidden
      />
      <span className="type-body-14-medium whitespace-nowrap text-primary">{title}</span>
      <span className="type-body-14 text-secondary">{short(count)}</span>
      {note !== undefined && (
        <span className="min-w-0 flex-1 truncate pl-1 type-small-13 text-tertiary group-hover:text-secondary group-data-[preview~=hover]:text-secondary">
          {note}
        </span>
      )}
    </button>
  );
}
