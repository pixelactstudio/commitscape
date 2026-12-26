import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { SearchMd, XCircle } from "@untitledui/icons";
import { copyText } from "../clipboard";
import { cx, ringInside } from "../ds/cx";
import { PaletteRow } from "../ds/PaletteRow";
import { Shortcut } from "../ds/Shortcut";
import { holdAbove, KIND_LABEL, lit, named } from "./match";
import type { SearchGroup, SearchHit, SearchKindId } from "./model";
import { usePhone } from "./usePhone";

export type SearchDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQuery: (query: string) => void;
  /** What was typed, without the mark that names a kind: the letters that stay dark. */
  typed: string;
  kind: SearchKindId | null;
  onKind: (kind: SearchKindId | null) => void;
  kinds: readonly SearchKindId[];
  groups: readonly SearchGroup[];
  phoneGroups?: readonly SearchGroup[];
  busy?: boolean;
  nothing?: { title: string; text: string } | null;
  preview?: boolean;
  note?: ReactNode;
  onPick: (hit: SearchHit, newTab: boolean) => void;
};

/** The one Search: a box near the top, the whole screen on a phone, with the field under the answers. The arrows move, Enter opens the first line, Tab keeps one kind, Escape closes. */
export function SearchDialog({ open, onOpenChange, preview = false, ...rest }: SearchDialogProps) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-surface-canvas/75" />
      <DialogContent
        ref={box}
        initialFocus={() => box.current?.querySelector("input") ?? box.current}
        aria-label="Search"
        className={cx(
          "fixed z-50 flex flex-col overflow-hidden bg-surface-raised outline-none",
          "max-sm:inset-0 max-sm:h-dvh max-sm:bg-surface-sheet",
          "sm:top-24 sm:left-1/2 sm:max-h-[min(36rem,calc(100dvh-8rem))] sm:-translate-x-1/2 sm:rounded-xl sm:border sm:border-line-strong sm:shadow-pop",
          preview ? "sm:w-[min(940px,calc(100vw-2rem))]" : "sm:w-[min(664px,calc(100vw-2rem))]",
        )}
      >
        <Answers {...rest} preview={preview} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** What stands inside the Search: the field, the answers and the keys. */
export function Answers({
  query,
  onQuery,
  typed,
  kind,
  onKind,
  kinds,
  groups,
  phoneGroups,
  busy = false,
  nothing,
  preview = false,
  note,
  onPick,
  onClose,
}: Omit<SearchDialogProps, "open" | "onOpenChange"> & { onClose: () => void }) {
  const id = useId();
  const phone = usePhone();
  const fresh = phone && phoneGroups ? phoneGroups : groups;
  const [chosen, setChosen] = useState<string | null>(null);
  const words = `${kind ?? ""} ${query.trim()}`;
  const held = useRef<{
    words: string;
    id: string;
    exact: boolean;
    groups: readonly SearchGroup[];
  } | null>(null);
  const last = held.current?.words === words ? held.current : null;
  const top = fresh[0]?.hits[0];
  const better = chosen === null && !!last && !last.exact && !!top && named(top, typed) === 0;
  const keep = better ? null : (chosen ?? last?.id ?? null);
  const shown = last && keep ? holdAbove(last.groups, fresh, keep) : fresh;
  const hits = shown.flatMap((g) => g.hits);
  const active = hits.find((h) => h.id === keep) ?? hits[0] ?? null;
  useLayoutEffect(() => {
    held.current = active
      ? { words, id: active.id, exact: named(active, typed) === 0, groups: shown }
      : null;
  });
  const [waiting, setWaiting] = useState<{ words: string; newTab: boolean } | null>(null);
  useEffect(() => {
    if (!waiting) return;
    if (waiting.words === words && !active && busy) return;
    setWaiting(null);
    if (waiting.words === words && active) onPick(active, waiting.newTab);
  }, [waiting, words, active, busy, onPick]);
  const option = (hit: SearchHit) => `${id}-${hits.indexOf(hit)}`;
  const move = (by: number) => {
    const next = hits[(hits.indexOf(active!) + by + hits.length) % hits.length];
    if (!next) return;
    setChosen(next.id);
    document.getElementById(option(next))?.scrollIntoView({ block: "nearest" });
  };
  const narrow = (next: SearchKindId | null) => {
    setChosen(null);
    onKind(next);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const command = event.metaKey || event.ctrlKey;
    let taken = true;
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === "Enter") {
      if (active) onPick(active, command);
      else if (busy) setWaiting({ words, newTab: command });
    } else if (event.key === "Tab" && !phone && kinds.length > 0) {
      const all = [null, ...kinds];
      narrow(all[(all.indexOf(kind) + (event.shiftKey ? -1 : 1) + all.length) % all.length]!);
    } else if (event.key === "Backspace" && query === "" && kind) narrow(null);
    else if (command && event.key.toLowerCase() === "k") onClose();
    else if (event.altKey && event.code === "KeyM" && active?.map) {
      onClose();
      active.map();
    } else if (event.altKey && event.code === "KeyY" && active?.copy) void copyText(active.copy);
    else taken = false;
    if (taken) event.preventDefault();
  };
  return (
    <>
      <div
        className={cx(
          "flex h-14 shrink-0 items-center gap-3 border-b border-line-default pr-4 pl-5",
          "max-sm:order-last max-sm:h-auto max-sm:gap-2 max-sm:border-t max-sm:border-b-0 max-sm:bg-surface-canvas max-sm:px-3 max-sm:py-2.5",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:h-13 max-sm:gap-2.5 max-sm:rounded-xl max-sm:border-2 max-sm:border-primary max-sm:bg-surface-raised max-sm:px-3.5">
          <SearchMd size={20} aria-hidden className="shrink-0 text-secondary" />
          {kind && (
            <button
              type="button"
              onClick={() => narrow(null)}
              aria-label={`Only ${KIND_LABEL[kind]}. Search everything again`}
              className={cx(
                "h-6 shrink-0 cursor-pointer rounded-md bg-surface-selected px-2 type-small-13-medium whitespace-nowrap text-primary",
                ringInside,
              )}
            >
              {KIND_LABEL[kind]}
            </button>
          )}
          <input
            role="combobox"
            aria-label="Search"
            aria-expanded={hits.length > 0}
            aria-controls={`${id}-list`}
            aria-activedescendant={active ? option(active) : undefined}
            aria-autocomplete="list"
            aria-describedby={`${id}-how`}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder={
              phone ? "A file, a person, a page" : "A file, a person, a pull request, a page"
            }
            value={query}
            onChange={(event) => {
              setChosen(null);
              onQuery(event.target.value);
            }}
            onKeyDown={onKeyDown}
            className="h-full min-w-0 flex-1 bg-transparent type-body-14 text-primary outline-none placeholder:text-tertiary"
          />
          {query !== "" && (
            <button
              type="button"
              aria-label="Clear"
              onClick={() => onQuery("")}
              className="grid size-11 shrink-0 place-items-center text-tertiary sm:hidden"
            >
              <XCircle size={20} aria-hidden />
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className={cx("cursor-pointer rounded-sm max-sm:hidden", ringInside)}
        >
          <Shortcut>Esc</Shortcut>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="h-13 shrink-0 px-2 type-body-16-medium text-primary sm:hidden"
        >
          Close
        </button>
        <p id={`${id}-how`} className="sr-only">
          The arrows move through the answers, Enter opens one, Tab keeps one kind, Escape closes.
        </p>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-0.5 pb-3 max-sm:px-0">
          {nothing && (
            <div className="flex flex-col gap-1 px-3 pt-5 pb-3 max-sm:px-4">
              <p className="type-body-14-medium text-primary">{nothing.title}</p>
              <p className="type-small-13 text-secondary">{nothing.text}</p>
            </div>
          )}
          {busy && hits.length === 0 && !nothing && (
            <p className="px-3 pt-4 type-small-13 text-tertiary max-sm:px-4">Looking…</p>
          )}
          <div id={`${id}-list`} role="listbox" aria-label="Answers" className="flex flex-col">
            {shown.map((group) => (
              <div
                key={group.id}
                role="group"
                aria-label={group.label || undefined}
                className="flex flex-col"
              >
                {group.label && (
                  <div
                    aria-hidden
                    className="flex h-7.5 shrink-0 items-end px-3 pb-1 type-small-13 text-tertiary max-sm:h-9 max-sm:px-4"
                  >
                    {group.label}
                  </div>
                )}
                {group.hits.map((hit) => (
                  <PaletteRow
                    key={hit.id}
                    id={option(hit)}
                    role="option"
                    aria-selected={hit === active}
                    selected={hit === active}
                    onMouseMove={() => setChosen(hit.id)}
                    onClick={(event) => onPick(hit, event.metaKey || event.ctrlKey)}
                    lead={hit.lead ?? (hit.icon && <hit.icon size={16} aria-hidden />)}
                    title={<Lit title={hit.title} typed={typed} />}
                    detail={hit.detail}
                    kind={hit.word}
                  />
                ))}
                {group.note && (
                  <p className="flex h-8.5 items-center px-3 type-small-13 text-tertiary max-sm:px-4">
                    {group.note}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
        {preview && active && (
          <aside
            aria-label="What it is"
            className="flex w-79 shrink-0 flex-col gap-4 overflow-y-auto border-l border-line-default p-5 max-md:hidden"
          >
            {active.preview?.() ?? <About hit={active} />}
          </aside>
        )}
      </div>
      <div className="flex h-10.5 shrink-0 items-center gap-4 border-t border-line-default bg-surface-sunken px-5 max-sm:hidden">
        <Hint keys={["↑", "↓"]} word="move" />
        <Hint keys={["Enter"]} word={active?.enter ?? "open"} />
        {kinds.length > 0 && <Hint keys={["Tab"]} word="one kind" />}
        <span className="min-w-0 flex-1 truncate text-right type-small-13 text-tertiary">
          {note}
        </span>
      </div>
      <p role="status" className="sr-only">
        {!busy && (typed !== "" || kind)
          ? `${hits.length} ${hits.length === 1 ? "answer" : "answers"}${kind ? ` in ${KIND_LABEL[kind]}` : ""}`
          : ""}
      </p>
    </>
  );
}

function Lit({ title, typed }: { title: string; typed: string }) {
  const parts = lit(title, typed);
  if (!parts) return title;
  return (
    <>
      <span className="text-secondary">{parts[0]}</span>
      {parts[1]}
      <span className="text-secondary">{parts[2]}</span>
    </>
  );
}

function About({ hit }: { hit: SearchHit }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="type-heading-16 break-words text-primary">{hit.title}</span>
      {hit.detail && <span className="type-small-13 text-tertiary">{hit.detail}</span>}
    </div>
  );
}

function Hint({ keys, word }: { keys: readonly string[]; word: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 type-small-13 text-tertiary">
      {keys.map((key) => (
        <Shortcut key={key}>{key}</Shortcut>
      ))}
      {word}
    </span>
  );
}
