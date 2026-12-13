import type { ComponentType, ReactNode } from "react";
import { Search, type LucideProps } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  type CommandActionDetails,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Badge, Kbd, cx } from "./atoms";

export type CommandHint = { keys: readonly string[]; label: string; wide?: boolean };

const HINTS: readonly CommandHint[] = [
  { keys: ["↑", "↓"], label: "move" },
  { keys: ["↵"], label: "open" },
];

/** The command menu: a search over grouped results in a dialog 120 from the top, the scope on the right of the search, the keys at the foot. The caller filters: what it renders is what shows. */
export function CommandMenu({
  open,
  onOpenChange,
  title,
  placeholder,
  scope,
  query,
  onQueryChange,
  onAction,
  hints = [],
  empty,
  loading = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  placeholder: string;
  scope?: ReactNode;
  query: string;
  onQueryChange: (query: string) => void;
  onAction: (value: string, details: CommandActionDetails) => void;
  hints?: readonly CommandHint[];
  empty?: ReactNode;
  loading?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogBackdrop className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-scrim) transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent className="fixed top-3 left-1/2 z-(--z-overlay) flex max-h-[calc(100dvh-24px)] w-[640px] max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col overflow-hidden rounded-[14px] bg-canvas shadow-overlay outline-none transition-[opacity,translate] duration-150 data-ending-style:-translate-y-1 data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0 sm:top-[120px] sm:max-h-[calc(100dvh-160px)]">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <Command
          filter={false}
          query={query}
          onQueryChange={(q) => onQueryChange(q)}
          onAction={onAction}
          status={loading ? "loading" : "idle"}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex h-14 shrink-0 items-center gap-2.5 px-5">
            <Search size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-3" />
            <CommandInput
              aria-label={title}
              placeholder={placeholder}
              className="h-full min-w-0 flex-1 bg-transparent text-[15px] leading-5 text-ink outline-none placeholder:text-ink-3"
            />
            {scope && (
              <Badge outline className="hidden sm:inline-flex">
                {scope}
              </Badge>
            )}
          </div>
          <div className="h-px shrink-0 bg-rule" />
          <CommandEmpty className="flex min-h-24 items-center justify-center px-5 py-6 text-center t-body text-ink-3 not-data-empty:hidden">
            {loading ? "Looking…" : empty}
          </CommandEmpty>
          <CommandList className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {children}
          </CommandList>
          <div className="flex h-10 shrink-0 items-center gap-4 border-t border-rule bg-sunken px-5">
            {[...HINTS, ...hints].map((h) => (
              <span
                key={h.label}
                className={cx("items-center gap-1.5", h.wide ? "hidden sm:flex" : "flex")}
              >
                {h.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
                <span className="t-small whitespace-nowrap text-ink-3">{h.label}</span>
              </span>
            ))}
            <span className="flex-1" />
            <span className="flex items-center gap-1.5">
              <Kbd>esc</Kbd>
              <span className="t-small text-ink-3">close</span>
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** A group of results under its label; a rule separates it from the group above. */
export function CommandMenuGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <CommandGroup className="flex flex-col border-rule px-2 py-1.5 [&+&]:border-t">
      <CommandGroupLabel className="px-3 py-1.5 t-small-m text-ink-3">{label}</CommandGroupLabel>
      {children}
    </CommandGroup>
  );
}

/** One result: its icon, its name, what it is in grey, a number on the right, and the ↵ key while it is highlighted. */
export function CommandMenuRow({
  value,
  icon: Icon,
  lead,
  name,
  meta,
  right,
}: {
  value: string;
  icon?: ComponentType<LucideProps>;
  lead?: ReactNode;
  name: ReactNode;
  meta?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <CommandItem
      value={value}
      className="group flex h-10 shrink-0 cursor-pointer items-center gap-3 rounded-lg px-3 data-highlighted:bg-sunken"
    >
      <span aria-hidden className="grid size-5 shrink-0 place-items-center text-ink-3">
        {lead ?? (Icon && <Icon size={16} strokeWidth={1.75} />)}
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden whitespace-nowrap">
        <span className="min-w-0 shrink truncate t-body-m text-ink">{name}</span>
        {meta && <span className="min-w-0 shrink-[2] truncate t-small text-ink-3">{meta}</span>}
      </span>
      {right && (
        <span className="shrink-0 t-small whitespace-nowrap text-ink-3 tabular-nums">{right}</span>
      )}
      <span aria-hidden className="hidden shrink-0 group-data-highlighted:inline-flex">
        <Kbd>↵</Kbd>
      </span>
    </CommandItem>
  );
}
