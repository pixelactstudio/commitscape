import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { ChevronDown, ChevronRight } from "@untitledui/icons";
import { short } from "../format";
import { cx, rowRing } from "./cx";
import { Stretch } from "./Stretch";

export type GroupHeaderProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> & {
  title: string;
  count: number;
  note?: ReactNode;
  aside?: ReactNode;
  open: boolean;
  ref?: Ref<HTMLButtonElement>;
  "data-preview"?: string;
};

/** Names a group of rows and how many it holds; it stays at the top while its rows scroll, and folds them. A link in its note or what stands aside still works. */
export function GroupHeader({
  title,
  count,
  note,
  aside,
  open,
  className,
  ref,
  "data-preview": preview,
  ...rest
}: GroupHeaderProps) {
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <div
      data-preview={preview}
      className={cx(
        "group sticky top-0 z-10 flex h-10 w-full items-center gap-2 border-b border-line-subtle bg-surface-sunken pr-6 pl-5 hov:bg-surface-selected",
        rowRing,
        className,
      )}
    >
      <Stretch
        {...rest}
        ref={ref as Ref<HTMLElement>}
        aria-expanded={open}
        className="flex shrink-0 items-center gap-2"
      >
        <Arrow
          size={16}
          className="shrink-0 text-tertiary group-hover:text-primary group-data-[preview~=hover]:text-primary"
          aria-hidden
        />
        <span className="type-body-14-medium whitespace-nowrap text-primary">{title}</span>
        <span className="type-body-14 text-secondary">{short(count)}</span>
      </Stretch>
      {note !== undefined && (
        <span className="pointer-events-none min-w-0 flex-1 truncate pl-1 type-small-13 text-tertiary group-hover:text-secondary group-data-[preview~=hover]:text-secondary [&_a]:pointer-events-auto [&_a]:relative [&_a]:text-inherit [&_a]:underline-offset-2">
          {note}
        </span>
      )}
      {aside !== undefined && <span className="pointer-events-none ml-auto shrink-0">{aside}</span>}
    </div>
  );
}
