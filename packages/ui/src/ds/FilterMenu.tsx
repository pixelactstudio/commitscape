import { Menu, MenuContent, MenuItem as Item, MenuTrigger } from "@ui-sdk/react/menu";
import { Check } from "@untitledui/icons";
import { Filter } from "./Filter";
import { MenuItem } from "./MenuItem";

export type FilterOption = { value: string; label: string };

/** A filter that opens its choices; once set it shows the value and a way to take it off. */
export function FilterMenu({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: string | null;
  options: readonly FilterOption[];
  onChange: (value: string | null) => void;
}) {
  const chosen = options.find((o) => o.value === value);
  return (
    <Menu>
      <MenuTrigger
        render={
          <Filter
            name={name}
            value={chosen?.label ?? null}
            {...(chosen ? { onClear: () => onChange(null) } : {})}
          />
        }
      />
      <MenuContent
        side="bottom"
        align="end"
        sideOffset={6}
        className="z-60 flex max-h-80 min-w-44 flex-col overflow-y-auto rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden"
      >
        {options.map((o) => (
          <Item
            key={o.value}
            value={o.value}
            onSelect={() => onChange(o.value)}
            render={<MenuItem label={o.label} {...(o.value === value ? { icon: Check } : {})} />}
          />
        ))}
      </MenuContent>
    </Menu>
  );
}
