import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Check, ChevronDown, Search, X, type LucideProps } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectEmpty,
  SelectInput,
  SelectItem,
  SelectItemIndicator,
  SelectList,
  SelectTrigger,
} from "@ui-sdk/react/select";
import { cx } from "./atoms";

type Icon = ComponentType<LucideProps>;

export type FilterOption = { value: string; label: string; hint?: ReactNode; lead?: ReactNode };

/** A filter as a 26 px outlined button, "Kind All", that opens its choices; a search field on top when the list is long, and "All" to clear it. */
export function FilterSelect({
  label,
  icon: IconC,
  value,
  options,
  onChange,
  all = "All",
  search,
  className,
}: {
  label: string;
  icon?: Icon;
  value: string | null;
  options: readonly FilterOption[];
  onChange: (value: string | null) => void;
  all?: string;
  search?: string;
  className?: string;
}) {
  const chosen = options.find((o) => o.value === value);
  const ALL = "\u0000all";
  const items = [
    { value: ALL, label: all },
    ...options.map((o) => ({ value: o.value, label: o.label })),
  ];
  return (
    <Select<string>
      items={items}
      value={value ?? ALL}
      onValueChange={(v) => onChange(v === ALL || v === null ? null : (v as string))}
      filter={search ? "contains" : undefined}
    >
      <SelectTrigger
        aria-label={`${label}: ${chosen?.label ?? all}`}
        className={cx(
          "plain-button focus-ring inline-flex h-[26px] max-w-full shrink-0 items-center gap-1.5 rounded-md border border-rule-strong bg-canvas px-[9px] t-small-m text-ink shadow-xs hover:bg-hover data-open:bg-hover",
          chosen && "border-ink-4",
          className,
        )}
      >
        {IconC && <IconC size={14} strokeWidth={1.75} aria-hidden className="text-ink-2" />}
        <span>{label}</span>
        <span className={cx("min-w-0 truncate font-normal", chosen ? "text-ink-2" : "text-ink-3")}>
          {chosen?.label ?? all}
        </span>
        <ChevronDown size={14} strokeWidth={1.75} aria-hidden className="text-ink-3" />
      </SelectTrigger>
      <SelectContent
        align="start"
        sideOffset={6}
        className="z-50 flex max-h-[min(360px,var(--available-height))] w-[260px] flex-col overflow-hidden rounded-lg bg-canvas p-1 shadow-overlay outline-none data-closed:hidden"
      >
        {search && (
          <SelectInput
            aria-label={search}
            placeholder={search}
            className="mb-1 h-8 w-full shrink-0 rounded-md border border-rule bg-sunken px-2.5 t-body text-ink outline-none placeholder:text-ink-3 focus:border-rule-strong"
          />
        )}
        {search && (
          <SelectEmpty className="px-2.5 py-2 t-small text-ink-3">Nothing matches.</SelectEmpty>
        )}
        <SelectList className="min-h-0 overflow-y-auto">
          {items.map((item) => {
            const o = options.find((x) => x.value === item.value);
            return (
              <SelectItem
                key={item.value}
                value={item.value}
                label={item.label}
                className="flex h-8 cursor-default items-center gap-2 rounded-md px-2 t-body text-ink outline-none data-highlighted:bg-hover"
              >
                {o?.lead}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {o?.hint && (
                  <span className="shrink-0 t-small text-ink-3 tabular-nums">{o.hint}</span>
                )}
                <SelectItemIndicator className="inline-flex w-3.5 shrink-0 text-ink">
                  <Check size={14} strokeWidth={2} aria-hidden />
                </SelectItemIndicator>
              </SelectItem>
            );
          })}
        </SelectList>
      </SelectContent>
    </Select>
  );
}

/** A filter's text field: 28 high, a search icon, the words typed and a clear button; it answers as you type, a moment after the last key. */
export function FilterField({
  label,
  value,
  onChange,
  placeholder,
  width = 260,
  delay = 200,
  name,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  width?: number;
  delay?: number;
  name?: string;
}) {
  const [text, setText] = useState(value);
  const [given, setGiven] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  if (value !== given) {
    setGiven(value);
    setText(value);
  }
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const ask = (next: string) => {
    setText(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(next), delay);
  };
  return (
    <label
      data-filter-field={name}
      className="relative flex h-7 w-full min-w-0 items-center sm:w-auto"
      style={{ maxWidth: "100%", flexBasis: width }}
    >
      <Search
        size={14}
        strokeWidth={1.75}
        aria-hidden
        className="pointer-events-none absolute start-2.5 text-ink-3"
      />
      <input
        type="search"
        aria-label={label}
        value={text}
        placeholder={placeholder}
        onChange={(e) => ask(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && text) {
            e.stopPropagation();
            ask("");
          }
        }}
        className="h-7 w-full min-w-0 rounded-md border border-rule-strong bg-canvas ps-8 pe-7 t-small text-ink shadow-xs outline-none placeholder:text-ink-3 focus:border-ink-4 [&::-webkit-search-cancel-button]:hidden"
        style={{ width: "100%" }}
      />
      {text && (
        <button
          type="button"
          aria-label="Clear"
          onClick={() => ask("")}
          className="plain-button absolute end-1.5 grid size-5 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink"
        >
          <X size={12} aria-hidden />
        </button>
      )}
    </label>
  );
}

/** A filter that came from a click elsewhere (a day, an hour, a folder), shown as a chip with a button that drops it. */
export function FilterChip({
  icon: IconC,
  children,
  onClear,
  label,
}: {
  icon?: Icon;
  children: ReactNode;
  onClear: () => void;
  label: string;
}) {
  return (
    <span className="inline-flex h-[26px] max-w-full items-center gap-1.5 rounded-md bg-hover ps-2 pe-1 t-small-m text-ink">
      {IconC && <IconC size={13} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-2" />}
      <span className="min-w-0 truncate">{children}</span>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={onClear}
        className="plain-button grid size-5 shrink-0 place-items-center rounded text-ink-3 hover:bg-canvas hover:text-ink"
      >
        <X size={12} aria-hidden />
      </button>
    </span>
  );
}
