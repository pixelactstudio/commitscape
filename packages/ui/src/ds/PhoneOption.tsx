import type { InputHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export type PhoneOptionProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "title"> & {
  title: ReactNode;
  reason?: ReactNode;
};

/** One of a few choices in a sheet; the whole row is touched. */
export function PhoneOption({ title, reason, className, ...rest }: PhoneOptionProps) {
  return (
    <label
      className={cx(
        "flex cursor-pointer gap-3 rounded-xl border border-line-default p-3.5",
        "has-checked:border-primary has-checked:shadow-[inset_0_0_0_1px_var(--text-primary)]",
        "has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-primary",
        className,
      )}
    >
      <input type="radio" {...rest} className="peer sr-only" />
      <span
        aria-hidden
        className="mt-0.5 size-5 shrink-0 rounded-full border-[1.5px] border-line-control peer-checked:border-2 peer-checked:border-primary peer-checked:bg-primary peer-checked:shadow-[inset_0_0_0_3px_var(--surface-raised)]"
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="type-body-16-medium text-primary">{title}</span>
        {reason !== undefined && <span className="type-body-14 text-secondary">{reason}</span>}
      </span>
    </label>
  );
}
