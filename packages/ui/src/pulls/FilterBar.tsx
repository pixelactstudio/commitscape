import { useState, type ReactNode, type Ref } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Check, ChevronDown } from "@untitledui/icons";
import { PULL_SIZES, type PullReviewFilter } from "@commitscape/data";
import { cx, Filter, MenuItem, ringInside, SearchField } from "../ds";
import type { BoardFilter } from "./board";

export type Choice = { value: string; label: string; hint?: string };

const MENU =
  "z-50 flex w-64 flex-col gap-1.5 rounded-xl border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden";

const FEW = 8;

function Options({
  value,
  options,
  onPick,
  label,
}: {
  value: string | undefined;
  options: readonly Choice[];
  onPick: (value: string) => void;
  label?: string;
}) {
  const [find, setFind] = useState("");
  const wanted = find.trim().toLowerCase();
  const shown = options.filter((o) => o.label.toLowerCase().includes(wanted));
  return (
    <>
      {label && <p className="px-2.5 pt-1.5 type-small-13 text-tertiary">{label}</p>}
      {options.length > FEW && (
        <SearchField value={find} onChange={setFind} label="Find" className="w-full!" />
      )}
      <ul className="flex max-h-[min(50vh,24rem)] min-h-0 flex-col overflow-y-auto">
        {shown.map((o) => (
          <li key={o.value}>
            <MenuItem
              label={o.label}
              hint={o.hint}
              icon={o.value === value ? Check : undefined}
              aria-pressed={o.value === value}
              onClick={() => onPick(o.value)}
            />
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-2.5 py-2 type-small-13 text-tertiary">Nothing by that name</li>
        )}
      </ul>
    </>
  );
}

function Pick({
  name,
  value,
  options,
  onChange,
  also,
}: {
  name: string;
  value: string | undefined;
  options: readonly Choice[];
  onChange: (value: string | undefined) => void;
  also?: {
    label: string;
    value: string | undefined;
    options: readonly Choice[];
    onChange: (value: string) => void;
  };
}) {
  const [open, setOpen] = useState(false);
  const chosen =
    value === undefined ? null : (options.find((o) => o.value === value)?.label ?? value);
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger
        render={
          <Filter
            name={name}
            value={chosen}
            onClear={value === undefined ? undefined : () => onChange(undefined)}
          />
        }
      />
      <PopoverContent side="bottom" align="start" sideOffset={6} className={MENU}>
        <Options
          value={value}
          options={options}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
        />
        {also && (
          <Options
            label={also.label}
            value={also.value}
            options={also.options}
            onPick={(v) => {
              also.onChange(v);
              setOpen(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

export function SortMenu({
  value,
  options,
  onChange,
}: {
  value: string;
  options: readonly Choice[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Order: ${options.find((o) => o.value === value)?.label ?? value}`}
            className={cx(
              "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 type-body-14 whitespace-nowrap text-secondary hov:bg-surface-hover hov:text-primary",
              ringInside,
            )}
          />
        }
      >
        {options.find((o) => o.value === value)?.label ?? value}
        <ChevronDown size={14} className="text-tertiary" aria-hidden />
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" sideOffset={6} className={MENU}>
        <Options
          value={value}
          options={options}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

const REVIEW_CHOICES: { value: PullReviewFilter; label: string }[] = [
  { value: "none", label: "Not reviewed" },
  { value: "reviewed", label: "Reviewed" },
  { value: "approved", label: "Approved" },
  { value: "changes", label: "Changes requested" },
];

export type FilterOptions = {
  authors: readonly Choice[];
  reviewers: readonly Choice[];
  labels: readonly Choice[];
};

export type FilterBarProps = {
  filter: BoardFilter;
  onFilter: (change: BoardFilter) => void;
  options: FilterOptions;
  placeholder?: string;
  search?: Ref<HTMLInputElement>;
  end?: ReactNode;
};

/** The words and the menus that narrow a list of pull requests, with its order at the end. */
export function FilterBar({
  filter,
  onFilter,
  options,
  placeholder = "Filter by title, person, label or folder",
  search,
  end,
}: FilterBarProps) {
  return (
    <div
      role="search"
      className="flex min-h-13 flex-wrap items-center gap-2 px-6 py-2.5 max-sm:hidden"
    >
      <SearchField
        ref={search}
        value={filter.q ?? ""}
        onChange={(q) => onFilter({ q: q || undefined })}
        label={placeholder}
        className="min-w-40 flex-1"
      />
      <Pick
        name="Author"
        value={filter.author}
        options={options.authors}
        onChange={(author) => onFilter({ author })}
      />
      <Pick
        name="Reviewer"
        value={filter.reviewer}
        options={options.reviewers}
        onChange={(reviewer) => onFilter({ reviewer })}
        also={{
          label: "Where its review stands",
          value: filter.review,
          options: REVIEW_CHOICES,
          onChange: (review) => onFilter({ review: review as PullReviewFilter }),
        }}
      />
      <Pick
        name="Label"
        value={filter.label}
        options={options.labels}
        onChange={(label) => onFilter({ label })}
      />
      <Pick
        name="Size"
        value={filter.size}
        options={PULL_SIZES.map((s) => ({ value: s.id, label: s.label }))}
        onChange={(size) => onFilter({ size: size as BoardFilter["size"] })}
      />
      {filter.review && (
        <Filter
          name="Review"
          value={REVIEW_CHOICES.find((c) => c.value === filter.review)?.label}
          onClear={() => onFilter({ review: undefined })}
        />
      )}
      {filter.stale && (
        <Filter name="Idle" value="90 days" onClear={() => onFilter({ stale: undefined })} />
      )}
      {filter.draft !== undefined && (
        <Filter
          name="Drafts"
          value={filter.draft ? "Only" : "Left out"}
          onClear={() => onFilter({ draft: undefined })}
        />
      )}
      {end}
    </div>
  );
}

/** On a phone, where there is no filter bar, what narrows the list and how to take it off. */
export function PhoneFilters({
  filter,
  onFilter,
}: {
  filter: BoardFilter;
  onFilter: (change: BoardFilter) => void;
}) {
  const set = (Object.entries(filter) as [keyof BoardFilter, unknown][]).filter(
    ([, v]) => v !== undefined && v !== "",
  );
  if (set.length === 0) return null;
  const names: Record<keyof BoardFilter, string> = {
    q: "Words",
    author: "Author",
    reviewer: "Reviewer",
    label: "Label",
    size: "Size",
    review: "Review",
    stale: "Idle",
    draft: "Drafts",
  };
  return (
    <div className="flex flex-wrap gap-2 px-4 py-2 sm:hidden">
      {set.map(([key, value]) => (
        <Filter
          key={key}
          name={names[key]}
          value={String(value === true ? "Yes" : value === false ? "No" : value)}
          onClear={() => onFilter({ [key]: undefined })}
          onClick={() => onFilter({ [key]: undefined })}
          className="h-11!"
        />
      ))}
    </div>
  );
}
