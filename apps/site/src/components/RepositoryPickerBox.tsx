import { useEffect, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { useRouteContext } from "@tanstack/react-router";
import { SearchLg } from "@untitledui/icons";
import { Avatar, DialogHeader, PaletteRow } from "@commitscape/ui/ds";
import { useLookupSource, type Item } from "#/lib/lookup";

export type RepositoryPickerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (name: string) => void;
  taken: readonly string[];
};

/** The dialog that adds a repository to a comparison: the person's recent ones, matches on GitHub, or any owner/name typed. */
export function RepositoryPickerBox({ open, onOpenChange, onPick, taken }: RepositoryPickerProps) {
  const { user } = useRouteContext({ from: "__root__" });
  const lookup = useLookupSource(user?.login ?? null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; items: Item[] } | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const answer = (items: Item[]) => {
      if (live) setFound({ query, items });
    };
    void Promise.resolve(query.trim() ? lookup.search(query) : lookup.bootstrap()).then(
      (list) => answer(list as Item[]),
      () => answer([]),
    );
    return () => {
      live = false;
    };
  }, [open, query, lookup]);
  const items = found?.query === query ? found.items : null;
  const used = new Set(taken.map((n) => n.toLowerCase()));
  const repositories = (items ?? []).filter(
    (i) => i.auxiliaryData?.icon === "repo" && !used.has(i.label.toLowerCase()),
  );
  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) setQuery("");
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogBackdrop className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-scrim)" />
      <DialogContent className="fixed top-[12vh] left-1/2 z-(--z-overlay) flex w-[min(520px,calc(100vw-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line-strong bg-surface-raised shadow-pop outline-none">
        <DialogTitle className="sr-only">Add a repository</DialogTitle>
        <DialogHeader
          title="Add a repository"
          reason="Any public one, or a private one that GitHub lets us read."
          onClose={() => close(false)}
        />
        <Command
          filter={false}
          query={query}
          onQueryChange={(q) => setQuery(q)}
          onAction={(value) => {
            close(false);
            onPick(value);
          }}
          className="flex flex-col gap-3 px-6 pt-5 pb-5"
        >
          <span className="flex h-9 items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2.5 has-[input:focus-visible]:border-primary has-[input:focus-visible]:shadow-[0_0_0_1px_var(--text-primary)]">
            <SearchLg size={16} aria-hidden className="shrink-0 text-tertiary" />
            <CommandInput
              aria-label="Search a repository"
              placeholder="An address, or owner and name"
              autoFocus
              className="h-full min-w-0 flex-1 bg-transparent type-body-14 text-primary outline-none placeholder:text-tertiary"
            />
          </span>
          <CommandEmpty className="px-3 py-4 text-center type-small-13 text-tertiary">
            {items === null
              ? "Searching GitHub…"
              : "No repository by that name. Type owner and name."}
          </CommandEmpty>
          <CommandList className="flex max-h-[45vh] flex-col overflow-y-auto">
            {repositories.map((i) => (
              <CommandItem
                key={i.id}
                value={i.label}
                label={i.label}
                render={
                  <PaletteRow
                    lead={<Avatar login={i.auxiliaryData?.face ?? null} name={i.label} size={20} />}
                    title={i.label}
                    detail={i.auxiliaryData?.hint}
                  />
                }
              />
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
