import type { InputHTMLAttributes, Ref } from "react";
import { SearchLg, XClose } from "@untitledui/icons";
import { cx, ringInside } from "./cx";
import { useTypedAhead } from "./typed";

export type SearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onChange: (value: string) => void;
  label: string;
  ref?: Ref<HTMLInputElement>;
};

/** A field that narrows the list beside it, with one press to empty it. */
export function SearchField({
  value,
  onChange,
  label,
  placeholder = label,
  className,
  ...rest
}: SearchFieldProps) {
  const around = useTypedAhead(value, onChange);
  return (
    <span
      ref={around}
      className={cx(
        "flex h-8 w-[280px] items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2 hov:border-tertiary has-[input:focus-visible]:border-primary has-[input:focus-visible]:shadow-[0_0_0_1px_var(--text-primary)]",
        className,
      )}
    >
      <SearchLg size={16} className="shrink-0 text-tertiary" aria-hidden />
      <input
        type="search"
        data-filter=""
        aria-label={label}
        placeholder={placeholder}
        {...rest}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent type-body-14 text-primary outline-none placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Clear"
          onClick={() => onChange("")}
          className={cx("cursor-pointer rounded-sm text-tertiary hov:text-primary", ringInside)}
        >
          <XClose size={14} aria-hidden />
        </button>
      )}
    </span>
  );
}
