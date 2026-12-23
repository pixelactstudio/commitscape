import { Check } from "@untitledui/icons";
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
import { Avatar } from "./Avatar";
import { Filter } from "./Filter";

export type FilterChoice = {
  value: string;
  label: string;
  hint?: string;
  person?: { name: string; login?: string | null };
};

/** A Filter with its choices: a press opens them, a field on top finds one among many, and the cross takes the filter off. */
export function FilterMenu({
  name,
  value,
  options,
  onChange,
  search,
  className,
}: {
  name: string;
  value: string | null;
  options: readonly FilterChoice[];
  onChange: (value: string | null) => void;
  search?: string;
  className?: string;
}) {
  const chosen = options.find((o) => o.value === value);
  return (
    <Select<string>
      modal
      items={options.map((o) => ({ value: o.value, label: o.label }))}
      value={value}
      onValueChange={(next) => onChange((next as string | null) ?? null)}
      filter={search ? "contains" : undefined}
    >
      <SelectTrigger
        aria-label={value === null ? name : `${name}: ${chosen?.label ?? value}`}
        render={
          <Filter
            name={name}
            value={value === null ? null : (chosen?.label ?? value)}
            onClear={value === null ? undefined : () => onChange(null)}
            className={className}
          />
        }
      />
      <SelectContent
        align="start"
        sideOffset={6}
        className="z-50 flex max-h-[min(22.5rem,var(--available-height))] w-65 flex-col overflow-hidden rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden"
      >
        {search && (
          <>
            <SelectInput
              aria-label={search}
              placeholder={search}
              className="mb-1 h-8 max-sm:h-11 w-full shrink-0 rounded-md border border-line-control bg-surface-sunken px-2.5 type-body-14 text-primary outline-none placeholder:text-tertiary focus:border-primary"
            />
            <SelectEmpty className="px-2.5 py-2 type-small-13 text-tertiary">
              Nothing matches.
            </SelectEmpty>
          </>
        )}
        <SelectList className="min-h-0 overflow-y-auto">
          {options.map((o) => (
            <SelectItem
              key={o.value}
              value={o.value}
              label={o.label}
              className="flex min-h-8.5 cursor-pointer items-center gap-2.5 rounded-md px-2.5 outline-none data-highlighted:bg-surface-selected max-sm:min-h-11"
            >
              {o.person && <Avatar login={o.person.login} name={o.person.name} size={20} />}
              <span className="min-w-0 flex-1 truncate type-body-14 text-primary">{o.label}</span>
              {o.hint && <span className="shrink-0 type-small-13 text-tertiary">{o.hint}</span>}
              <SelectItemIndicator className="inline-flex w-4 shrink-0 text-primary">
                <Check size={16} aria-hidden />
              </SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectList>
      </SelectContent>
    </Select>
  );
}
