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
        "group flex h-10.5 shrink-0 cursor-pointer items-center gap-3 rounded-md px-3 data-highlighted:bg-surface-selected data-selected:bg-surface-selected max-sm:h-15 max-sm:gap-3.5 max-sm:px-4",
        className,
      )}
    >
      <span className="grid w-6 shrink-0 place-items-center text-tertiary">{lead}</span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2 max-sm:flex-col max-sm:items-stretch max-sm:gap-0">
        <span className="truncate type-body-14 text-primary group-data-highlighted:type-body-14-medium group-data-selected:type-body-14-medium max-sm:type-body-16-medium">
          {title}
        </span>
        {detail !== undefined && (
          <span className="min-w-0 truncate type-small-13 text-tertiary max-sm:type-body-14">
            {detail}
          </span>
        )}
      </span>
      {kind && <span className="shrink-0 type-small-13 text-secondary max-sm:hidden">{kind}</span>}
      <span aria-hidden className="max-sm:hidden">
        <Shortcut className="invisible group-data-highlighted:visible group-data-selected:visible">
          Enter
        </Shortcut>
      </span>
    </div>
  );
}
