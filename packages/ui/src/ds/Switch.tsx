import { useId } from "react";
import { Switch as Root, SwitchThumb } from "@ui-sdk/react/switch";
import { cx, ringAround } from "./cx";

export type SwitchProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
  "data-preview"?: string;
};

/** A setting that is on or off and takes effect at once. */
export function Switch({
  checked,
  onChange,
  label,
  hideLabel = false,
  disabled = false,
  className,
  "data-preview": preview,
}: SwitchProps) {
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
          "inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full p-0.5 data-disabled:cursor-default data-disabled:opacity-50",
          "bg-line-control hov:bg-tertiary data-disabled:bg-line-default data-checked:bg-action-fill data-checked:hov:bg-action-fill-hover",
          ringAround,
        )}
      >
        <SwitchThumb className="block size-4 rounded-full bg-[var(--text-inverse)] shadow-[0_1px_3px_#0000001a] transition-transform duration-(--move-quick) data-checked:translate-x-4 motion-reduce:transition-none" />
      </Root>
      {!hideLabel && (
        <label htmlFor={id} className="type-body-14 text-primary">
          {label}
        </label>
      )}
    </span>
  );
}
