import { useEffect, useState, type ReactNode } from "react";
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
import { ChevronDown, Search, UserRoundSearch } from "lucide-react";
import { isLogin } from "@commitscape/data";
import { Avatar, Kbd } from "@commitscape/ui/sheet";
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
      <div className="flex h-9 items-center gap-2 rounded-lg border border-rule-strong bg-canvas px-2.5 shadow-xs focus-within:border-ink">
        <Search size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-3" />
        <CommandInput
          aria-label="Someone on GitHub"
          placeholder={placeholder}
          autoFocus={autoFocus}
          className="h-full min-w-0 flex-1 bg-transparent t-body text-ink outline-none placeholder:text-ink-3"
        />
        <Kbd>↵</Kbd>
      </div>
      <CommandEmpty className="px-2 py-3 t-small text-ink-3 not-data-empty:hidden">
        {query.trim()
          ? "Nobody by that name yet. Type their whole GitHub username."
          : "Type a GitHub username."}
      </CommandEmpty>
      <CommandList className="flex max-h-72 flex-col overflow-y-auto">
        {groups.map((g) => (
          <CommandGroup key={g.group} className="flex flex-col py-1">
            <CommandGroupLabel className="px-2 py-1 t-small-m text-ink-3">
              {g.group}
            </CommandGroupLabel>
            {g.people.map((p) => (
              <CommandItem
                key={p.login}
                value={p.login}
                className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 data-highlighted:bg-sunken"
              >
                <Avatar login={p.login} name={p.login} size={20} />
                <span className="min-w-0 flex-1 truncate t-body-m text-ink">@{p.login}</span>
                {p.note && <span className="shrink-0 t-small text-ink-3">{p.note}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );
}

/** The top bar's person picker: who is on the other side, and a search to put someone else there. */
export function PersonPicker({
  label,
  current,
  onPick,
  suggestions,
  not,
  title = "Put someone else here",
}: {
  label: ReactNode;
  current?: string;
  onPick: (login: string) => void;
  suggestions?: readonly Suggestion[];
  not?: readonly string[];
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={(o) => setOpen(o)}>
      <PopoverTrigger className="plain-button press focus-ring inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-lg border border-rule-strong bg-canvas px-3 t-body-m text-ink shadow-xs hover:bg-hover">
        <UserRoundSearch size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-2" />
        <span className="truncate">{label}</span>
        <ChevronDown size={14} aria-hidden className="shrink-0 text-ink-3" />
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={6}
        className="z-(--z-overlay) flex w-[300px] max-w-[calc(100vw-24px)] flex-col gap-2 rounded-xl border border-rule bg-canvas p-2 shadow-overlay outline-none"
      >
        <PopoverTitle className="px-1 pt-1 t-small-m text-ink-2">{title}</PopoverTitle>
        <PersonSearch
          autoFocus
          suggestions={suggestions}
          not={[...(not ?? []), ...(current ? [current] : [])]}
          onPick={(login) => {
            setOpen(false);
            onPick(login);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
