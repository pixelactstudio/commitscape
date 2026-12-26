import { useId } from "react";
import { Check, Minus } from "@untitledui/icons";
import { cx, ringAround } from "./cx";
import { keepEnter } from "./keyboard";

export type CheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** Some of what it stands for is picked: shown as a dash, and a press picks all. */
  mixed?: boolean;
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
  "data-preview"?: string;
};

/** One thing picked or not, with its words. */
export function Checkbox({
  checked,
  onChange,
  label,
  mixed = false,
  hideLabel = false,
  disabled = false,
  className,
  "data-preview": preview,
}: CheckboxProps) {
  const id = useId();
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <button
        id={id}
        type="button"
        role="checkbox"
        aria-checked={mixed ? "mixed" : checked}
        disabled={disabled}
        onClick={() => onChange(mixed || !checked)}
        onKeyDown={keepEnter}
        aria-label={hideLabel ? label : undefined}
        data-checked={checked && !mixed ? "" : undefined}
        data-disabled={disabled ? "" : undefined}
        data-preview={preview}
        className={cx(
          "grid size-4 shrink-0 cursor-pointer place-items-center rounded-[4px] border border-line-control hov:border-tertiary",
          "data-checked:border-action-fill data-checked:bg-action-fill data-disabled:cursor-default data-disabled:opacity-50",
          "data-disabled:not-data-checked:border-line-default data-disabled:not-data-checked:bg-surface-sunken",
          mixed && "border-action-fill bg-action-fill",
          ringAround,
        )}
      >
        {(mixed || checked) && (
          <span className="grid place-items-center text-inverse">
            {mixed ? (
              <Minus size={12} strokeWidth={3} aria-hidden />
            ) : (
              <Check size={12} strokeWidth={3} aria-hidden />
            )}
          </span>
        )}
      </button>
      {!hideLabel && (
        <label htmlFor={id} className="type-body-14 text-primary">
          {label}
        </label>
      )}
    </span>
  );
}
