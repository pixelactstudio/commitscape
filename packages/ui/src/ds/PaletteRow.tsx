import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";
import { Shortcut } from "./Shortcut";

export type PaletteRowProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  lead: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  kind?: string;
  selected?: boolean;
  ref?: Ref<HTMLDivElement>;
};

/** One thing the search found. The headless command item renders it and says which is selected. */
export function PaletteRow({
  lead,
  title,
  detail,
  kind,
  selected = false,
  className,
  ...rest
}: PaletteRowProps) {
  return (
    <div
      {...rest}
      data-selected={selected || undefined}
      className={cx(
        "group flex h-10.5 cursor-pointer items-center gap-3 rounded-md px-3 data-highlighted:bg-surface-selected data-selected:bg-surface-selected",
        className,
      )}
    >
      <span className="grid w-6 shrink-0 place-items-center text-tertiary">{lead}</span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="truncate type-body-14 text-primary group-data-highlighted:type-body-14-medium group-data-selected:type-body-14-medium">
          {title}
        </span>
        {detail !== undefined && (
          <span className="min-w-0 truncate type-small-13 text-tertiary">{detail}</span>
        )}
      </span>
      {kind && <span className="shrink-0 type-small-13 text-secondary">{kind}</span>}
      <Shortcut className="invisible group-data-highlighted:visible group-data-selected:visible">
        ↵
      </Shortcut>
    </div>
  );
}
