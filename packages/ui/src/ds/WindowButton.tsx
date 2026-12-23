import type { ButtonHTMLAttributes, Ref } from "react";
import { Calendar, ChevronDown } from "@untitledui/icons";
import { cx, ring } from "./cx";

export type WindowButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  since?: string;
  fixed?: boolean;
  ref?: Ref<HTMLButtonElement>;
  "data-preview"?: string;
};

/** Opens the Window menu. Fixed is a repository too young for a choice. */
export function WindowButton({
  label,
  since,
  fixed = false,
  className,
  ref,
  ...rest
}: WindowButtonProps) {
  const body = (
    <>
      <Calendar size={16} className="shrink-0 text-tertiary max-sm:hidden" aria-hidden />
      <span className="sr-only">Window: </span>
      <span className={cx("type-body-14-medium", fixed ? "text-secondary" : "text-primary")}>
        {label}
      </span>{" "}
      {since && <span className="type-small-13 text-tertiary max-lg:hidden">{since}</span>}
    </>
  );
  const box =
    "inline-flex h-8 shrink-0 items-center gap-2 rounded-md border px-2.5 whitespace-nowrap max-sm:h-11 max-sm:rounded-xl max-sm:px-3.5";
  if (fixed)
    return (
      <span className={cx(box, "border-line-default bg-surface-sheet", className)}>{body}</span>
    );
  return (
    <button
      type="button"
      ref={ref}
      {...rest}
      className={cx(
        box,
        "cursor-pointer border-line-strong bg-surface-sheet hov:bg-surface-hover opened:border-primary opened:bg-surface-selected",
        ring,
        className,
      )}
    >
      {body}
      <ChevronDown size={16} className="shrink-0 text-tertiary max-sm:size-4.5" aria-hidden />
    </button>
  );
}
