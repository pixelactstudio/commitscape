import { useId } from "react";
import { Checkbox as Root, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Check } from "@untitledui/icons";
import { cx, ringAround } from "./cx";

export type CheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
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
  hideLabel = false,
  disabled = false,
  className,
  "data-preview": preview,
}: CheckboxProps) {
  const id = useId();
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <Root
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        disabled={disabled}
        aria-label={hideLabel ? label : undefined}
        data-preview={preview}
        className={cx(
          "grid size-4 shrink-0 cursor-pointer place-items-center rounded-[4px] border border-line-control hov:border-tertiary",
          "data-checked:border-action-fill data-checked:bg-action-fill data-disabled:cursor-default data-disabled:opacity-50",
          "data-disabled:not-data-checked:border-line-default data-disabled:not-data-checked:bg-surface-sunken",
          ringAround,
        )}
      >
        <CheckboxIndicator className="grid place-items-center text-inverse">
          <Check size={12} strokeWidth={3} aria-hidden />
        </CheckboxIndicator>
      </Root>
      {!hideLabel && (
        <label htmlFor={id} className="type-body-14 text-primary">
          {label}
        </label>
      )}
    </span>
  );
}
