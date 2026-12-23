import { useId, type InputHTMLAttributes, type Ref } from "react";
import { AlertCircle } from "@untitledui/icons";
import { cx } from "./cx";

export type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  help?: string;
  error?: string;
  ref?: Ref<HTMLInputElement>;
};

/** A labelled input, with its help under it and its error in the help's place. */
export function TextField({ label, help, error, className, id, ...rest }: TextFieldProps) {
  const own = useId();
  const input = id ?? own;
  const note = `${input}-note`;
  return (
    <div className={cx("flex w-full max-w-[380px] flex-col gap-1.5", className)}>
      <label htmlFor={input} className="type-body-14-medium text-primary">
        {label}
      </label>
      <input
        {...rest}
        id={input}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || help ? note : undefined}
        className={cx(
          "h-9 rounded-md border bg-surface-sunken px-3 type-body-14 text-primary outline-none placeholder:text-tertiary disabled:border-line-default disabled:text-disabled",
          error
            ? "border-[1.5px] border-status-act"
            : "border-line-control focused:border-primary focused:shadow-[0_0_0_1px_var(--text-primary)]",
        )}
      />
      {error ? (
        <p id={note} className="flex items-center gap-1.5 type-small-13 text-act">
          <AlertCircle size={14} className="shrink-0" aria-hidden />
          {error}
        </p>
      ) : (
        help && (
          <p id={note} className="type-small-13 text-secondary">
            {help}
          </p>
        )
      )}
    </div>
  );
}
