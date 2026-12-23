import type { ButtonHTMLAttributes, Ref } from "react";
import { ChevronDown, XClose } from "@untitledui/icons";
import { cx, ringInside } from "./cx";

export type FilterProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value"> & {
  name: string;
  value?: string | null;
  onClear?: () => void;
  ref?: Ref<HTMLButtonElement>;
};

/** A way to narrow a list: its name, and once set its value and a way to take it off. */
export function Filter({
  name,
  value = null,
  onClear,
  className,
  "data-preview": preview,
  ...rest
}: FilterProps & { "data-preview"?: string }) {
  const set = value !== null;
  return (
    <span
      data-preview={preview}
      className={cx(
        "inline-flex h-7 max-w-full items-center rounded-md border",
        set
          ? "border-secondary bg-surface-selected"
          : "border-line-strong bg-surface-sheet hov:bg-surface-hover",
        "has-[[data-preview~=focus]]:border-primary",
        className,
      )}
    >
      <button
        type="button"
        {...rest}
        data-preview={preview}
        className={cx(
          "flex h-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md pl-2.5",
          set && onClear ? "pr-1.5" : "pr-2",
          ringInside,
        )}
      >
        <span className={cx("type-body-14", set ? "text-secondary" : "text-primary")}>{name}</span>
        {set ? (
          <span className="truncate type-body-14-medium text-primary">{value}</span>
        ) : (
          <ChevronDown size={14} className="shrink-0 text-tertiary" aria-hidden />
        )}
      </button>
      {set && onClear && (
        <button
          type="button"
          aria-label={`Take off the ${name} filter`}
          onClick={onClear}
          className={cx(
            "grid h-full cursor-pointer place-items-center rounded-md pr-2 pl-0.5 text-tertiary hov:text-primary",
            ringInside,
          )}
        >
          <XClose size={14} aria-hidden />
        </button>
      )}
    </span>
  );
}
