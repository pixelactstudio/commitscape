import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

export type OptionProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "title"> & {
  title: ReactNode;
  reason?: ReactNode;
  ref?: Ref<HTMLInputElement>;
  "data-preview"?: string;
};

/** One choice of a few, with the reason to take it. Options with one `name` are a group. */
export function Option({
  title,
  reason,
  className,
  "data-preview": preview,
  ...rest
}: OptionProps) {
  return (
    <label
      data-preview={preview}
      className={cx(
        "flex w-full max-w-[380px] cursor-pointer gap-3 rounded-lg border border-line-default py-3 pr-3.5 pl-3 hov:bg-surface-hover",
        "has-checked:border-primary has-checked:shadow-[inset_0_0_0_0.5px_var(--text-primary)]",
        "has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-primary",
        "has-disabled:cursor-default has-disabled:text-disabled has-disabled:opacity-60",
        className,
      )}
    >
      <input type="radio" {...rest} className="peer sr-only" />
      <span
        aria-hidden
        className="mt-0.5 size-4 shrink-0 rounded-full border border-line-control peer-checked:border-[5px] peer-checked:border-action-fill"
      />
      <span className="flex min-w-0 flex-col">
        <span className="type-body-14-medium text-primary">{title}</span>
        {reason !== undefined && (
          <span className="type-small-13 text-secondary max-sm:type-body-14">{reason}</span>
        )}
      </span>
    </label>
  );
}
