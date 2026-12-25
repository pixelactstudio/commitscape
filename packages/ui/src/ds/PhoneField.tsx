import type { InputHTMLAttributes, Ref } from "react";
import { SearchMd } from "@untitledui/icons";
import { cx } from "./cx";
import { useTypedAhead } from "./typed";

export type PhoneFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onChange: (value: string) => void;
  label: string;
  ref?: Ref<HTMLInputElement>;
};

/** Where a name is typed on a phone, at 16 so the phone does not zoom when it is touched. */
export function PhoneField({
  value,
  onChange,
  label,
  placeholder = label,
  className,
  ...rest
}: PhoneFieldProps) {
  const around = useTypedAhead(value, onChange);
  return (
    <span
      ref={around}
      className={cx(
        "flex h-12 w-full items-center gap-2.5 rounded-xl border px-3.5 has-[input:focus-visible]:border-primary has-[input:focus-visible]:shadow-[0_0_0_1px_var(--text-primary)]",
        value === ""
          ? "border-line-control bg-surface-sunken"
          : "border-primary bg-surface-raised shadow-[0_0_0_1px_var(--text-primary)]",
        className,
      )}
    >
      <SearchMd
        size={20}
        className={cx("shrink-0", value === "" ? "text-secondary" : "text-primary")}
        aria-hidden
      />
      <input
        type="search"
        data-filter=""
        aria-label={label}
        placeholder={placeholder}
        {...rest}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent type-body-16 text-primary outline-none placeholder:text-tertiary"
      />
    </span>
  );
}
