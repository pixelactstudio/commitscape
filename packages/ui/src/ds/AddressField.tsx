import { useId, type FormEvent, type InputHTMLAttributes, type Ref } from "react";
import { Button } from "./Button";
import { cx } from "./cx";

export type AddressFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "onSubmit" | "size"
> & {
  value: string;
  onChange: (value: string) => void;
  onOpen: (value: string) => void;
  size?: "md" | "lg";
  error?: string;
  busy?: boolean;
  ref?: Ref<HTMLInputElement>;
};

/** The field a repository on GitHub is opened from. */
export function AddressField({
  value,
  onChange,
  onOpen,
  size = "md",
  error,
  busy = false,
  className,
  ...rest
}: AddressFieldProps) {
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim()) onOpen(value.trim());
  };
  return (
    <form
      onSubmit={submit}
      className={cx(
        "flex w-full flex-col gap-1.5",
        size === "lg" ? "max-w-140" : "max-w-110",
        className,
      )}
    >
      <span
        className={cx(
          "flex items-center gap-3 rounded-xl border bg-surface-raised pr-2",
          size === "lg" ? "h-16 pr-2.5 pl-5" : "h-13 pl-4",
          error
            ? "border-2 border-status-act"
            : "border-line-control has-[input:focus-visible]:border-primary has-[input:focus-visible]:shadow-[0_0_0_1px_var(--text-primary)]",
        )}
      >
        <label
          htmlFor={id}
          className={cx("shrink-0 text-tertiary", size === "lg" ? "type-body-18" : "type-body-16")}
        >
          github.com/
          <span className="sr-only"> repository to open</span>
        </label>
        <input
          id={id}
          type="text"
          placeholder="owner/repository"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          {...rest}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cx(
            "-ml-3 min-w-0 flex-1 bg-transparent text-primary outline-none placeholder:text-tertiary",
            size === "lg" ? "type-body-18" : "type-body-16",
          )}
        />
        <Button type="submit" variant="primary" size={size === "lg" ? "lg" : "md"} loading={busy}>
          Open
        </Button>
      </span>
      {error && (
        <p id={`${id}-error`} role="alert" className="type-small-13 text-act">
          {error}
        </p>
      )}
    </form>
  );
}
