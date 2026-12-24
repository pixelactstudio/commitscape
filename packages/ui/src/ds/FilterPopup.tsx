import type { ReactElement } from "react";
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
import { namedFilter, type FilterMenuProps } from "./FilterMenu";

/** What `FilterMenu` puts behind its Filter once it is used. */
export function FilterPopup({
  name,
  value,
  options,
  onChange,
  search,
  face,
}: FilterMenuProps & { face: ReactElement }) {
  return (
    <Select<string>
      modal
      items={options.map((o) => ({ value: o.value, label: o.label }))}
      value={value}
      onValueChange={(next) => onChange((next as string | null) ?? null)}
      filter={search ? "contains" : undefined}
    >
      <SelectTrigger
        aria-label={namedFilter(name, value, options)}
        render={face}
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
