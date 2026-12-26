import type { KeyboardEvent } from "react";
import { stepOf } from "./keyboard";

export type Segment<T extends string> = { value: T; label: string; preview?: string };

/** Buttons that shut each other out: Tab reaches the chosen one, and the arrows choose the next. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  itemClassName,
}: {
  label: string;
  value: T;
  options: readonly Segment<T>[];
  onChange: (value: T) => void;
  className: string;
  itemClassName: string;
}) {
  const stop = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const choose = (next: T) => {
    if (next !== value) onChange(next);
  };
  const move = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const to = stepOf(event.key, at, options.length);
    if (to === null) return;
    event.preventDefault();
    const button = event.currentTarget.parentElement?.children[to];
    if (button instanceof HTMLElement) button.focus();
    choose(options[to]!.value);
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-orientation="horizontal"
      data-orientation="horizontal"
      className={className}
    >
      {options.map((option, at) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={at === stop ? 0 : -1}
          data-checked={option.value === value ? "" : undefined}
          data-unchecked={option.value === value ? undefined : ""}
          data-preview={option.preview}
          onClick={() => choose(option.value)}
          onKeyDown={(event) => move(event, at)}
          className={itemClassName}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
