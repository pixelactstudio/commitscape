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
import { useRouteContext } from "@tanstack/react-router";
import { SearchMd } from "@untitledui/icons";
import { isLogin } from "@commitscape/data";
import { Avatar } from "@commitscape/ui/ds";
import { useLookupSource, type Item } from "#/lib/lookup";

export type SubjectOption = { value: string; label: string; hint?: string };

export type SubjectSearchProps = {
  kind: "repository" | "organisation";
  options: readonly SubjectOption[];
  onPick: (value: string) => void;
};

function useFound(kind: SubjectSearchProps["kind"], query: string): Item[] | null {
  const { user } = useRouteContext({ from: "__root__" });
  const lookup = useLookupSource(user?.login ?? null);
  const [found, setFound] = useState<{ query: string; items: Item[] } | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    void Promise.resolve(lookup.search(q)).then(
      (items) => live && setFound({ query: q, items: items as Item[] }),
      () => live && setFound({ query: q, items: [] }),
    );
    return () => {
      live = false;
    };
  }, [q, lookup]);
  if (q.length < 2) return [];
  const items = found?.query === q ? found.items : null;
  if (items === null) return null;
  return items.filter((i) =>
    kind === "repository"
      ? i.auxiliaryData?.icon === "repo"
      : i.auxiliaryData?.hint === "Organization",
  );
}

/** A search for a repository or an organisation: the ones that are yours first, then GitHub's, and whatever was typed whole. */
export function SubjectSearch({ kind, options, onPick }: SubjectSearchProps) {
  const [query, setQuery] = useState("");
  const found = useFound(kind, query);
  const q = query.trim().toLowerCase();
  const yours = options.filter(
    (o) => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q),
  );
  const taken = new Set(yours.map((o) => o.value.toLowerCase()));
  const matches = (found ?? []).filter((i) => !taken.has(i.label.toLowerCase()));
  const typed =
    kind === "repository" && /^[\w.-]+\/[\w.-]+$/.test(query.trim())
      ? query.trim()
      : kind === "organisation" && isLogin(query.trim())
        ? query.trim()
        : null;
  return (
    <Command
      filter={false}
      query={query}
      onQueryChange={setQuery}
      onAction={onPick}
      className="flex min-w-0 flex-col gap-1"
    >
      <div className="flex h-9 items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2.5 focus-within:border-primary max-sm:h-11">
        <SearchMd size={16} aria-hidden className="shrink-0 text-tertiary" />
        <CommandInput
          aria-label={`Search a ${kind}`}
          placeholder={kind === "repository" ? "Owner and name" : "A GitHub organisation"}
          autoFocus
          className="h-full min-w-0 flex-1 bg-transparent type-body-14 text-primary outline-none placeholder:text-tertiary"
        />
      </div>
      <CommandEmpty className="px-2 py-3 type-small-13 text-tertiary not-data-empty:hidden">
        {found === null ? "Searching GitHub…" : `No ${kind} by that name.`}
      </CommandEmpty>
      <CommandList className="flex max-h-72 flex-col overflow-y-auto">
        {typed && !taken.has(typed.toLowerCase()) && (
          <CommandGroup className="flex flex-col py-1">
            <CommandGroupLabel className="px-2 py-1 type-small-13 text-tertiary">
              Go to
            </CommandGroupLabel>
            <Row value={typed} label={typed} login={typed.split("/")[0]!} />
          </CommandGroup>
        )}
        {yours.length > 0 && (
          <CommandGroup className="flex flex-col py-1">
            <CommandGroupLabel className="px-2 py-1 type-small-13 text-tertiary">
              Yours
            </CommandGroupLabel>
            {yours.map((o) => (
              <Row
                key={o.value}
                value={o.value}
                label={o.label}
                hint={o.hint}
                login={o.value.split("/")[0]!}
              />
            ))}
          </CommandGroup>
        )}
        {matches.length > 0 && (
          <CommandGroup className="flex flex-col py-1">
            <CommandGroupLabel className="px-2 py-1 type-small-13 text-tertiary">
              On GitHub
            </CommandGroupLabel>
            {matches.map((i) => (
              <Row
                key={i.id}
                value={i.label}
                label={i.label}
                hint={i.auxiliaryData?.hint}
                login={i.auxiliaryData?.face ?? i.label}
              />
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

function Row({
  value,
  label,
  hint,
  login,
}: {
  value: string;
  label: string;
  hint?: string | undefined;
  login: string;
}) {
  return (
    <CommandItem
      value={value}
      className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 data-highlighted:bg-surface-hover max-sm:h-11"
    >
      <Avatar login={login} name={login} size={20} />
      <span className="min-w-0 flex-1 truncate type-body-14 text-primary">{label}</span>
      {hint && <span className="shrink-0 type-small-13 text-tertiary">{hint}</span>}
    </CommandItem>
  );
}
