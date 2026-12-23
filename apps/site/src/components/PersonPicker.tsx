import { useEffect, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { useRouteContext } from "@tanstack/react-router";
import { SearchMd, SwitchHorizontal01 } from "@untitledui/icons";
import { isLogin } from "@commitscape/data";
import { Avatar, Button } from "@commitscape/ui/ds";
import { useLookupSource } from "#/lib/lookup";

export type Suggestion = { login: string; note?: string };

function usePeople(
  query: string,
  suggestions: readonly Suggestion[],
  not: readonly string[],
): { group: string; people: Suggestion[] }[] {
  const { user } = useRouteContext({ from: "__root__" });
  const source = useLookupSource(user?.login ?? null);
  const [found, setFound] = useState<Suggestion[]>([]);
  const q = query.trim().replace(/^@/, "");
  useEffect(() => {
    let live = true;
    if (q.length < 2) return;
    void Promise.resolve(source.search(q)).then((items) => {
      if (!live) return;
      setFound(
        items
          .filter(
            (i) => i.auxiliaryData?.to.startsWith("/u/") && i.auxiliaryData.hint !== "Organization",
          )
          .map((i) => ({ login: (i.auxiliaryData?.to ?? "").slice(3), note: "on GitHub" })),
      );
    });
    return () => {
      live = false;
    };
  }, [q, source]);
  const skip = new Set(not.map((n) => n.toLowerCase()));
  const fresh = (list: readonly Suggestion[]) => {
    const seen = new Set<string>();
    return list.filter((s) => {
      const k = s.login.toLowerCase();
      if (!k || skip.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  if (!q) return [{ group: "Suggested", people: fresh(suggestions) }];
  const direct = isLogin(q) ? [{ login: q, note: "this username" }] : [];
  const matched = suggestions.filter((s) => s.login.toLowerCase().includes(q.toLowerCase()));
  return [
    { group: "Go to", people: fresh(direct) },
    {
      group: "People",
      people: fresh([...matched, ...(q.length < 2 ? [] : found)]).filter(
        (s) => s.login.toLowerCase() !== q.toLowerCase(),
      ),
    },
  ];
}

/** A search for a person: suggestions first, then any GitHub username typed and matches on GitHub; picking one runs `onPick`. */
export function PersonSearch({
  onPick,
  suggestions = [],
  not = [],
  placeholder = "A GitHub username",
  autoFocus = false,
}: {
  onPick: (login: string) => void;
  suggestions?: readonly Suggestion[];
  not?: readonly string[];
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const groups = usePeople(query, suggestions, not).filter((g) => g.people.length > 0);
  return (
    <Command
      filter={false}
      query={query}
      onQueryChange={(q) => setQuery(q)}
      onAction={(v) => onPick(v)}
      className="flex min-w-0 flex-col gap-1"
    >
      <div className="flex h-9 items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2.5 focus-within:border-primary max-sm:h-11">
        <SearchMd size={16} aria-hidden className="shrink-0 text-tertiary" />
        <CommandInput
          aria-label="Someone on GitHub"
          placeholder={placeholder}
          autoFocus={autoFocus}
          className="h-full min-w-0 flex-1 bg-transparent type-body-14 text-primary outline-none placeholder:text-tertiary max-sm:type-body-16"
        />
      </div>
      <CommandEmpty className="px-2 py-3 type-small-13 text-tertiary not-data-empty:hidden">
        {query.trim()
          ? "Nobody by that name yet. Type their whole GitHub username."
          : "Type a GitHub username."}
      </CommandEmpty>
      <CommandList className="flex max-h-72 flex-col overflow-y-auto">
        {groups.map((g) => (
          <CommandGroup key={g.group} className="flex flex-col py-1">
            <CommandGroupLabel className="px-2 py-1 type-small-13 text-tertiary">
              {g.group}
            </CommandGroupLabel>
            {g.people.map((p) => (
              <CommandItem
                key={p.login}
                value={p.login}
                className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 data-highlighted:bg-surface-hover max-sm:h-11"
              >
                <Avatar login={p.login} name={p.login} size={20} />
                <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
                  @{p.login}
                </span>
                {p.note && <span className="shrink-0 type-small-13 text-tertiary">{p.note}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );
}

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
    <Popover open={open} onOpenChange={change} modal>
      <PopoverTrigger
        render={
          <Button icon={SwitchHorizontal01} className="max-sm:h-11">
            {label}
          </Button>
        }
      />
      <PopoverContent
        side="bottom"
        align="center"
        sideOffset={6}
        className="z-50 flex w-75 max-w-[calc(100vw-24px)] flex-col gap-2 rounded-lg border border-line-strong bg-surface-raised p-2 shadow-pop outline-none data-closed:hidden"
      >
        <PopoverTitle className="px-1 pt-1 type-small-13 text-secondary">{title}</PopoverTitle>
        <PersonSearch
          autoFocus
          suggestions={suggestions}
          not={not}
          onPick={(login) => {
            setOpen(false);
            onPick(login);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
