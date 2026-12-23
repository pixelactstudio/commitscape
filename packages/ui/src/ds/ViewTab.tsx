import { short } from "../format";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./Pressable";

export type ViewTabProps = Omit<PressableProps, "children"> & {
  label: string;
  current?: boolean;
  count?: number | null;
  "data-preview"?: string;
};

/** A view of the same page; the count is what the view holds now. */
export function ViewTab({ label, current = false, count, className, ...rest }: ViewTabProps) {
  return (
    <Pressable
      aria-current={current ? "page" : undefined}
      {...rest}
      className={cx(
        "group flex h-13 shrink-0 cursor-pointer items-center border-b-2 px-0.5 no-underline outline-none",
        current ? "border-primary" : "border-transparent",
        className,
      )}
    >
      <span className="-mx-0.75 flex h-7.5 items-center gap-1.5 rounded-md px-0.75 group-focus-visible:outline-2 group-focus-visible:outline-solid group-focus-visible:outline-primary group-data-[preview~=focus]:outline-2 group-data-[preview~=focus]:outline-solid group-data-[preview~=focus]:outline-primary">
        <span
          className={cx(
            "whitespace-nowrap",
            current
              ? "type-body-14-medium text-primary"
              : "type-body-14 text-secondary group-hover:text-primary group-data-[preview~=hover]:text-primary",
          )}
        >
          {label}
        </span>
        {count !== undefined && count !== null && (
          <span className="type-small-13 text-tertiary">{short(count)}</span>
        )}
      </span>
    </Pressable>
  );
}
