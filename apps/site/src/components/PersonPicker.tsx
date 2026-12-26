import { useState } from "react";
import { SwitchHorizontal01 } from "@untitledui/icons";
import { later } from "@commitscape/ui";
import { Button, Popped } from "@commitscape/ui/ds";
import type { PersonSearchProps, Suggestion } from "#/components/PersonSearch";

const PersonSearch = later<PersonSearchProps>(() =>
  import("#/components/PersonSearch").then((m) => m.PersonSearch),
);

/** "Somebody else": a search that puts another person on the other side. `suggest` is asked for the suggestions once it is open. */
export function PersonPicker({
  onPick,
  suggest,
  not = [],
  label = "Somebody else",
  title = "Put someone else here",
}: {
  onPick: (login: string) => void;
  suggest?: () => Promise<readonly Suggestion[]>;
  not?: readonly string[];
  label?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<readonly Suggestion[]>([]);
  const change = (next: boolean) => {
    setOpen(next);
    if (next) void suggest?.().then(setSuggestions, () => undefined);
  };
  return (
    <Popped
      open={open}
      onOpenChange={change}
      align="center"
      title={title}
      className="z-50 flex w-75 max-w-[calc(100vw-24px)] flex-col gap-2 rounded-lg border border-line-strong bg-surface-raised p-2 shadow-pop outline-none data-closed:hidden"
      needs={PersonSearch.load}
      face={
        <Button icon={SwitchHorizontal01} className="max-sm:h-11">
          {label}
        </Button>
      }
    >
      {() => (
        <PersonSearch
          autoFocus
          suggestions={suggestions}
          not={not}
          onPick={(login) => {
            setOpen(false);
            onPick(login);
          }}
        />
      )}
    </Popped>
  );
}
