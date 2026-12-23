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
import { ChevronSelectorVertical, SearchMd } from "@untitledui/icons";
import { isLogin } from "@commitscape/data";
import { Avatar, cx, ringInside, WaitMark } from "@commitscape/ui/ds";
import { PersonSearch } from "#/components/PersonPicker";
import { useLookupSource, type Item } from "#/lib/lookup";

export type SubjectKind = "repository" | "organisation" | "person";

export type SubjectOption = { value: string; label: string; hint?: string };

const NOUN: Record<SubjectKind, string> = {
  repository: "repository",
  organisation: "organisation",
  person: "person",
};

function useFound(kind: SubjectKind, query: string, open: boolean): Item[] | null {
  const { user } = useRouteContext({ from: "__root__" });
  const lookup = useLookupSource(user?.login ?? null);
  const [found, setFound] = useState<{ query: string; items: Item[] } | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (!open || q.length < 2) return;
    let live = true;
    void Promise.resolve(lookup.search(q)).then(
      (items) => live && setFound({ query: q, items: items as Item[] }),
      () => live && setFound({ query: q, items: [] }),
    );
    return () => {
      live = false;
    };
  }, [open, q, lookup]);
  if (q.length < 2) return [];
  const items = found?.query === q ? found.items : null;
  if (items === null) return null;
  return items.filter((i) =>
    kind === "repository"
      ? i.auxiliaryData?.icon === "repo"
      : i.auxiliaryData?.hint === "Organization",
  );
}

/** Which repository, organisation or person a group of Cards is about: its name as a field, and a list that opens under it with the ones that are yours first, then a search of GitHub. */
export function SubjectPicker({
  kind,
  name,
  given,
  options,
  onPick,
  waiting = false,
}: {
  kind: SubjectKind;
  name: string | null;
  /** Whether the address chose it; otherwise it is the one the person works in most. */
  given: boolean;
  options: readonly SubjectOption[];
  onPick: (value: string) => void;
  waiting?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const found = useFound(kind === "person" ? "repository" : kind, query, open && kind !== "person");
  const close = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  const q = query.trim().toLowerCase();
  const yours = options.filter(
    (o) => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q),
  );
  const taken = new Set(yours.map((o) => o.value.toLowerCase()));
  const matches = (found ?? []).filter((i) => !taken.has(i.label.toLowerCase()));
  const typed =
    kind === "repository" && /^[\w.-]+\/[\w.-]+$/.test(query.trim())
      ? query.trim()
      : kind !== "repository" && kind !== "person" && isLogin(query.trim())
        ? query.trim()
        : null;
  const pick = (value: string) => {
    close(false);
    onPick(value);
  };
  return (
    <div className="flex flex-col gap-1">
      <Popover open={open} onOpenChange={close} modal>
        <PopoverTrigger
          render={
            <button
              type="button"
              className={cx(
                "flex h-9 w-full cursor-pointer items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2.5 text-left hov:border-tertiary max-sm:h-11",
                ringInside,
              )}
            >
              {kind !== "repository" && name && <Avatar login={name} name={name} size={18} />}
              <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
                {name ?? `Choose a ${NOUN[kind]}`}
              </span>
              <WaitMark waiting={waiting} label="Reading" size={14} />
              <ChevronSelectorVertical size={16} aria-hidden className="shrink-0 text-tertiary" />
            </button>
          }
        />
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={6}
          className="z-50 flex w-80 max-w-[calc(100vw-24px)] flex-col gap-2 rounded-lg border border-line-strong bg-surface-raised p-2 shadow-pop outline-none data-closed:hidden"
        >
          <PopoverTitle className="px-1 pt-1 type-small-13 text-secondary">
            {kind === "person"
              ? "Whose Versus"
              : kind === "repository"
                ? "Which repository"
                : "Which organisation"}
          </PopoverTitle>
          {kind === "person" ? (
            <PersonSearch
              autoFocus
              suggestions={options.map((o) =>
                o.hint ? { login: o.value, note: o.hint } : { login: o.value },
              )}
              onPick={pick}
            />
          ) : (
            <Command
              filter={false}
              query={query}
              onQueryChange={setQuery}
              onAction={pick}
              className="flex min-w-0 flex-col gap-1"
            >
              <div className="flex h-9 items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2.5 focus-within:border-primary max-sm:h-11">
                <SearchMd size={16} aria-hidden className="shrink-0 text-tertiary" />
                <CommandInput
                  aria-label={`Search a ${NOUN[kind]}`}
                  placeholder={kind === "repository" ? "Owner and name" : "A GitHub organisation"}
                  autoFocus
                  className="h-full min-w-0 flex-1 bg-transparent type-body-14 text-primary outline-none placeholder:text-tertiary"
                />
              </div>
              <CommandEmpty className="px-2 py-3 type-small-13 text-tertiary not-data-empty:hidden">
                {found === null ? "Searching GitHub…" : `No ${NOUN[kind]} by that name.`}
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
          )}
        </PopoverContent>
      </Popover>
      {name && !given && (
        <p className="type-small-13 text-tertiary">
          {kind === "person"
            ? "Somebody you work with often"
            : `The ${NOUN[kind]} you work in most`}
        </p>
      )}
    </div>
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
