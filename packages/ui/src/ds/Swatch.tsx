import type { ButtonHTMLAttributes, Ref } from "react";
import { cx, ring } from "./cx";

const RAMPS = {
  land: ["bg-data-amount-2", "bg-data-amount-4", "bg-data-amount-5", "bg-data-amount-7"],
  sea: ["bg-data-you-soft", "bg-data-you", "bg-data-you", "bg-data-you-line"],
  ink: ["bg-data-track", "bg-data-rest", "bg-tertiary", "bg-primary"],
} as const;

export type Ramp = keyof typeof RAMPS;

const NAMES: Record<Ramp, string> = { land: "Land", sea: "Sea", ink: "Ink" };

export type SwatchProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  ramp: Ramp;
  chosen?: boolean;
  ref?: Ref<HTMLButtonElement>;
  "data-preview"?: string;
};

/** One set of colours a drawing can be made with. */
export function Swatch({ ramp, chosen = false, className, ...rest }: SwatchProps) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      {...rest}
      className={cx(
        "inline-flex h-9 cursor-pointer items-center gap-2.5 rounded-md border pr-3 pl-2",
        chosen
          ? "border-primary bg-surface-selected shadow-[inset_0_0_0_0.5px_var(--text-primary)]"
          : "border-line-strong hov:bg-surface-hover",
        ring,
        className,
      )}
    >
      <span aria-hidden className="flex overflow-hidden rounded-[2px]">
        {RAMPS[ramp].map((tone, i) => (
          <span key={i} className={cx("h-5 w-2", tone)} />
        ))}
      </span>
      <span className={cx(chosen ? "type-body-14-medium" : "type-body-14", "text-primary")}>
        {NAMES[ramp]}
      </span>
    </button>
  );
}
