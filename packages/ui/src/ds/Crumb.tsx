import { ChevronLeft } from "@untitledui/icons";
import { cx, ringInside } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type CrumbProps = Omit<PressableProps, "children"> & {
  page: string;
  "data-preview"?: string;
};

/** The way back to the page this one was opened from. */
export function Crumb({ page, className, ...rest }: CrumbProps) {
  return (
    <Pressable
      title={page}
      {...rest}
      className={cx(
        "group flex h-7 min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md pr-1.5 pl-0.5 no-underline max-sm:h-8",
        ringInside,
        className,
      )}
    >
      <ChevronLeft
        size={16}
        className="shrink-0 text-tertiary max-sm:size-5 max-sm:text-secondary"
        aria-hidden
      />
      <span className="max-w-60 truncate type-body-14 text-secondary group-hover:text-primary group-data-[preview~=hover]:text-primary">
        {page}
      </span>
    </Pressable>
  );
}
