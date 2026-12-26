import type { ReactElement } from "react";
import { later } from "../later";
import { Filter } from "./Filter";
import { Waking } from "./Waking";

export type FilterChoice = {
  value: string;
  label: string;
  hint?: string;
  person?: { name: string; login?: string | null };
};

export type FilterMenuProps = {
  name: string;
  value: string | null;
  options: readonly FilterChoice[];
  onChange: (value: string | null) => void;
  search?: string;
  className?: string;
  /** Fetches the choices, once somebody reaches for the button. */
  onWake?: () => Promise<unknown>;
};

const FilterPopup = later<FilterMenuProps & { face: ReactElement }>(() =>
  import("./FilterPopup").then((m) => m.FilterPopup),
);

const shownOf = (value: string, options: readonly FilterChoice[]) =>
  options.find((o) => o.value === value)?.label ?? value;

/** What a Filter's button says to a screen reader: its name, and what is chosen. */
export const namedFilter = (
  name: string,
  value: string | null,
  options: readonly FilterChoice[],
): string => (value === null ? name : `${name}: ${shownOf(value, options)}`);

/** A Filter with its choices: a press opens them, a field on top finds one among many, and the cross takes the filter off. */
export function FilterMenu(props: FilterMenuProps) {
  const { name, value, options, onChange, className, onWake } = props;
  return (
    <Waking
      has="listbox"
      load={async () => void (await Promise.all([FilterPopup.load(), onWake?.()]))}
      face={
        <Filter
          name={name}
          aria-label={namedFilter(name, value, options)}
          value={value === null ? null : shownOf(value, options)}
          onClear={value === null ? undefined : () => onChange(null)}
          className={className}
        />
      }
    >
      {(face) => <FilterPopup {...props} face={face} />}
    </Waking>
  );
}
