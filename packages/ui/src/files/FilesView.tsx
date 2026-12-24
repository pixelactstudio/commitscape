import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { ChevronDown, ChevronRight, File02, Folder } from "@untitledui/icons";
import type { PersonRef, RowMain } from "@commitscape/data";
import { FolderStrip, SmallHill, smallScale, type StripFolder } from "../drawings";
import { count, num } from "../drawings/format";
import { useShortcuts } from "../keys";
import { Button } from "../ds/Button";
import { Choice } from "../ds/Choice";
import { cx, ringInside } from "../ds/cx";
import { Filter } from "../ds/Filter";
import { useGrowing } from "../ds/growing";
import { Person } from "../ds/Person";
import { useReportClock } from "../ds/now";
import { PhoneChoice } from "../ds/PhoneChoice";
import { PickMenu } from "../ds/PickMenu";
import { Presence } from "../ds/Presence";
import { Pressable } from "../ds/Pressable";
import { SearchField } from "../ds/SearchField";
import { Refreshing, WaitingPane, WaitMark } from "../ds/waiting";
import { OUTSIDE, parentRow, shownLines, type Found, type Row } from "./model";
import { BIG_COMMITS, lastWords, onlyBigCommits } from "./words";

export type FilesMode = "folders" | "hotspots";

export type FilterName = "who" | "lang" | "role";

export type FilterChoice = {
  name: string;
  value: string | null;
  options: readonly { value: string; label: string }[];
};

export type HillPer = "week" | "month";

export type FilesViewProps = {
  title: string;
  note: string;
  strip: StripFolder[] | null;
  /** The folder the strip's folders are inside, "" for the root. */
  place: string;
  selected: string | null;
  mode: FilesMode;
  onMode: (mode: FilesMode) => void;
  hotspots: number | null;
  q: string;
  onFind: (q: string) => void;
  filters: Record<FilterName, FilterChoice>;
  onFilter: (name: FilterName, value: string | null) => void;
  rows: Row[] | null;
  /** The flat list in place of the tree: what a search, a filter or Hotspots leave, and how to read on. */
  found: {
    rows: (Found & { counts: number[] | null })[];
    total: number;
    words: string;
    more?: (() => void) | null;
  } | null;
  /** What stands in place of the list: still coming, could not be read, or not kept. */
  instead: ReactNode;
  columns: string;
  per: HillPer;
  now: number;
  since: number | null;
  busy: boolean;
  isYou: (person: PersonRef) => boolean;
  onOpenFolder: (path: string, open: boolean) => void;
  onMore: (folder: string) => void;
  onRetry: (folder: string) => void;
  onFile: (path: string) => void;
  folderHref: (path: string) => string | undefined;
  fileHref: (path: string) => string | undefined;
  personHref: (id: number) => string | undefined;
};

const RAMP = [2, 3, 4, 5, 6];

const BEYOND = 8;

const modified = (e: MouseEvent) =>
  e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

const rowOf = (rows: Row[] | null, id: string) => rows?.findIndex((r) => r.id === id) ?? -1;

function Columns({ columns, flat }: { columns: string; flat: boolean }) {
  const head = (words: string, className: string) => (
    <span role="columnheader" className={cx("truncate type-small-13 text-tertiary", className)}>
      {words}
    </span>
  );
  return (
    <div
      role="row"
      className="flex h-8 items-center gap-5 border-y border-line-default bg-surface-sunken px-6 @max-4xl:gap-3 @max-2xl:hidden"
    >
      {head("Name", "min-w-0 flex-1")}
      {head("Lines", "w-19 @5xl:w-49 @max-4xl:w-14")}
      {head("Commits", "w-18 text-right @max-4xl:w-14")}
      {head(flat ? "" : columns, "w-40 @max-4xl:w-26 @max-2xl:w-22")}
      {head("Last change", "w-32 @max-5xl:hidden")}
      {head("Who commits most", "w-40 @5xl:w-53 @max-4xl:w-44")}
    </div>
  );
}

function PhoneColumns({ columns }: { columns: string }) {
  return (
    <div className="flex h-9 items-center border-y border-line-default px-4 @2xl:hidden">
      <span className="min-w-0 flex-1 type-body-14 text-tertiary">Who commits most</span>
      <span className="w-22 type-body-14 text-tertiary">{columns}</span>
      <span className="w-10" />
    </div>
  );
}

function Who({
  main,
  isYou,
  href,
}: {
  main: RowMain | null;
  isYou: FilesViewProps["isYou"];
  href: FilesViewProps["personHref"];
}) {
  if (!main)
    return (
      <span className="w-40 type-small-13 text-tertiary @5xl:w-53 @max-4xl:w-44 @max-2xl:hidden" />
    );
  const you = isYou(main.person);
  return (
    <span
      role="gridcell"
      className="flex w-40 items-center gap-2 @5xl:w-53 @max-4xl:w-44 @max-2xl:hidden"
    >
      <Person
        name={main.person.name}
        login={main.person.login}
        who={you ? "you" : "somebody"}
        size={20}
        href={href(main.person.id)}
        className="relative z-10 min-w-0 flex-1"
      />
      {main.state !== "active" && <Presence state={main.state} word={false} />}
      <span
        title="Share of its commits by people"
        className="w-10 text-right type-small-13 text-secondary"
      >
        {Math.round(main.share * 100)}%
      </span>
    </span>
  );
}

const TAIL = 10;

/** A name that keeps its end when it is cut, which is what tells two long names apart. */
function LongName({ name }: { name: string }) {
  const dot = name.lastIndexOf(".");
  const at = name.length > TAIL * 2 ? name.length - TAIL : dot > 0 ? dot : name.length;
  return (
    <>
      <span className="truncate">{name.slice(0, at)}</span>
      <span className="shrink-0 whitespace-pre">{name.slice(at)}</span>
    </>
  );
}

function PhoneWho({
  main,
  lines,
  you,
  hot,
  big,
}: {
  main: RowMain | null;
  lines: number;
  you: boolean;
  hot: boolean;
  big: boolean;
}) {
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 type-body-14 text-secondary @2xl:hidden">
      {main ? (
        <>
          <Person
            name={main.person.name}
            login={main.person.login}
            who={you ? "you" : "somebody"}
            size={20}
            hideName
          />
          <span className={cx("max-w-40 shrink-0 truncate", you && "text-you")}>
            {you ? "You" : main.person.name.split(" ")[0]}, {Math.round(main.share * 100)}%
          </span>
          {main.state !== "active" && <Presence state={main.state} word={false} />}
        </>
      ) : (
        <span className="truncate" title={big ? `Only ${BIG_COMMITS} touched it` : undefined}>
          {lines ? (big ? "Only very big commits" : "Nobody in this time") : ""}
        </span>
      )}
      {hot && <span className="type-small-13 text-watch">Hotspot</span>}
    </span>
  );
}

function Hill({
  counts,
  yours,
  max,
  per,
  name,
  big,
}: {
  counts: number[] | null;
  yours: number[] | null;
  max: number;
  per: HillPer;
  name: string;
  big: boolean;
}) {
  return (
    <span role="gridcell" className="w-40 @max-4xl:w-26 @max-2xl:w-22">
      {big && !counts?.some((c) => c > 0) ? (
        <span
          title={`Only ${BIG_COMMITS} touched it`}
          className="block truncate type-small-13 text-tertiary"
        >
          Only big commits
        </span>
      ) : counts && counts.some((c) => c > 0) ? (
        <SmallHill
          days={counts}
          mine={yours ?? undefined}
          per={per}
          max={max}
          height={38}
          label={`${name}: ${count(
            counts.reduce((a, b) => a + b, 0),
            "commit",
          )} over time`}
          still
        />
      ) : null}
    </span>
  );
}

function FindRow({
  row,
  i,
  cursor,
  ...p
}: {
  row: Found & { counts: number[] | null };
  i: number;
  cursor: boolean;
  isYou: FilesViewProps["isYou"];
  now: number;
  since: number | null;
  per: HillPer;
  max: number;
  onFocus: (i: number) => void;
  onFile: (path: string) => void;
  fileHref: FilesViewProps["fileHref"];
  personHref: FilesViewProps["personHref"];
}) {
  const { offset } = useReportClock();
  const main: RowMain | null = row.owner
    ? {
        person: row.owner.person,
        commits: row.owner.commits,
        share: row.owner.share,
        state: row.owner.state ?? "active",
      }
    : null;
  const name = row.path.slice(row.path.lastIndexOf("/") + 1);
  return (
    <div
      role="row"
      aria-level={1}
      data-row={i}
      tabIndex={cursor ? 0 : -1}
      onFocus={() => p.onFocus(i)}
      className={cx(
        "relative flex h-11.5 items-center gap-5 border-b border-line-subtle px-6 hov:bg-surface-hover @max-4xl:gap-3 @max-2xl:h-auto @max-2xl:min-h-16 @max-2xl:gap-2.5 @max-2xl:px-4 @max-2xl:py-1",
        ringInside,
      )}
    >
      <span role="gridcell" className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <File02 size={16} className="shrink-0 text-secondary @max-2xl:hidden" aria-hidden />
          <Pressable
            href={p.fileHref(row.path)}
            tabIndex={-1}
            title={row.path}
            onClick={(e) => {
              if (modified(e)) return;
              e.preventDefault();
              p.onFile(row.path);
            }}
            className="flex min-w-0 type-body-14 no-underline after:absolute after:inset-0"
          >
            <span className="min-w-0 truncate text-tertiary @max-2xl:hidden">
              {row.path.slice(0, -name.length)}
            </span>
            <span className="flex max-w-full min-w-0 shrink-0 text-primary">
              <LongName name={name} />
            </span>
          </Pressable>
          {row.hot && <span className="type-small-13 text-watch @max-2xl:hidden">Hotspot</span>}
        </span>
        <PhoneWho
          main={main}
          lines={row.lines ?? 0}
          you={!!main && p.isYou(main.person)}
          hot={row.hot}
          big={onlyBigCommits(row.commits, row.last, p.since)}
        />
      </span>
      <span
        role="gridcell"
        className="w-19 type-body-14 text-primary @5xl:w-49 @max-4xl:w-14 @max-2xl:hidden"
      >
        {row.lines === null ? "–" : shownLines(row.lines)}
      </span>
      <span
        role="gridcell"
        className="w-18 text-right type-body-14 text-primary @max-4xl:w-14 @max-2xl:w-10"
      >
        {row.commits === null ? "–" : num(row.commits)}
      </span>
      <Hill
        counts={row.counts}
        yours={null}
        max={p.max}
        per={p.per}
        name={name}
        big={onlyBigCommits(row.commits, row.last, p.since)}
      />
      <span
        role="gridcell"
        className="w-32 type-small-13 whitespace-nowrap text-secondary @max-5xl:hidden"
      >
        {lastWords(row.last, p.now, offset)}
      </span>
      <Who main={main} isYou={p.isYou} href={p.personHref} />
    </div>
  );
}

/** The files of a repository: the whole of it as one strip that is the way in, then its folders, each opened on demand. */
export function FilesView(p: FilesViewProps) {
  const { offset } = useReportClock();
  const [at, setAt] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const tree = p.found ? null : p.rows;
  const size = p.found ? p.found.rows.length : (p.rows?.length ?? 0);
  const cursor = Math.min(at, Math.max(0, size - 1));
  const chosen = p.selected ? rowOf(tree, p.selected) : -1;
  const { count: drawn, rest, room } = useGrowing(size, Math.max(cursor, chosen) + BEYOND);
  const focusRow = (i: number) => {
    const next = Math.max(0, Math.min(size - 1, i));
    flushSync(() => setAt(next));
    grid.current?.querySelector<HTMLElement>(`[data-row="${next}"]`)?.focus();
  };
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!p.selected || seen.current === p.selected) return;
    const i = rowOf(tree, p.selected);
    if (i < 0) return;
    seen.current = p.selected;
    setAt(i);
    grid.current?.querySelector(`[data-row="${i}"]`)?.scrollIntoView({ block: "nearest" });
  }, [p.selected, tree]);
  const move = (by: number) => {
    const inside = grid.current?.contains(document.activeElement);
    focusRow(inside ? cursor + by : cursor);
  };
  useShortcuts({ j: () => move(1), k: () => move(-1) });
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const row = tree?.[cursor];
    const steps: Record<string, () => void> = {
      ArrowDown: () => focusRow(cursor + 1),
      ArrowUp: () => focusRow(cursor - 1),
      Home: () => focusRow(0),
      End: () => focusRow(size - 1),
      ArrowRight: () => {
        if (row?.kind !== "folder") return;
        if (!row.open) p.onOpenFolder(row.id, true);
        else focusRow(cursor + 1);
      },
      ArrowLeft: () => {
        if (!tree) return;
        if (row?.kind === "folder" && row.open) p.onOpenFolder(row.id, false);
        else focusRow(parentRow(tree, cursor));
      },
      Enter: () => {
        const link = grid.current?.querySelector<HTMLElement>(`[data-row="${cursor}"] [data-main]`);
        link?.click();
      },
    };
    const run = steps[e.key];
    if (!run || (e.key === "Enter" && !(e.target as Element).hasAttribute("data-row"))) return;
    e.preventDefault();
    run();
  };
  const max = smallScale(
    (p.found ? p.found.rows.map((r) => r.counts ?? []) : (tree ?? []).map(countsOf)).filter(
      (c) => c.length > 0,
    ),
    p.per,
  );
  const top = Math.max(1, ...(tree ?? []).map((r) => (r.kind === "folder" ? (r.lines ?? 0) : 0)));
  const leftOut = p.found
    ? p.found.rows.some((r) => onlyBigCommits(r.commits, r.last, p.since))
    : (tree ?? []).some(
        (r) =>
          (r.kind === "folder" || r.kind === "file") && onlyBigCommits(r.commits, r.last, p.since),
      );
  const press = (id: string) => {
    if (id !== OUTSIDE) return p.onOpenFolder(id.replace(/\*$/, ""), true);
    if (p.found) return p.onMode("folders");
    const i = tree?.findIndex((r) => !p.strip?.some((f) => f.id.startsWith(r.id))) ?? -1;
    if (i >= 0) focusRow(i);
  };
  const modes = [
    { value: "folders" as const, label: "Folders" },
    {
      value: "hotspots" as const,
      label: p.hotspots === null ? "Hotspots" : `Hotspots ${num(p.hotspots)}`,
    },
  ];
  return (
    <div className="@container flex min-w-0 flex-col">
      <section
        aria-labelledby="files-title"
        className="flex flex-col gap-5 px-6 pt-7 pb-6 @max-2xl:gap-3 @max-2xl:px-4 @max-2xl:pt-4 @max-2xl:pb-3"
      >
        <div className="flex items-end gap-6">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 id="files-title" className="type-title-28 text-balance text-primary">
              {p.title}
            </h2>
            <p className="type-body-14 text-secondary">
              {p.note}{" "}
              {p.strip?.length !== 0 && (
                <>
                  <span className="@max-2xl:hidden">
                    A wider part has more lines, a stronger colour has more commits a file.
                  </span>
                  <span className="@2xl:hidden">Touch a folder to open it.</span>
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 type-small-13 text-tertiary @max-4xl:hidden">
            <span>Fewer</span>
            <span aria-hidden className="flex gap-0.5">
              {RAMP.map((step) => (
                <span
                  key={step}
                  className="h-2 w-4.5 rounded-[1px]"
                  style={{ background: `var(--data-amount-${step})` }}
                />
              ))}
            </span>
            <span>More commits a file</span>
          </div>
        </div>
        {p.strip && (
          <div className="flex flex-col gap-1.5 @max-2xl:hidden">
            {p.place && <p className="type-small-13 text-tertiary">Inside {p.place}</p>}
            <FolderStrip
              folders={p.strip}
              selected={p.strip.find((f) => f.id && p.selected?.startsWith(f.id))?.id}
              label={`${p.title}. A wider part has more lines, a stronger colour has more commits a file.`}
              onSelect={press}
              still
            />
          </div>
        )}
      </section>
      <div className="flex min-h-14 flex-wrap items-center gap-2 border-t border-line-default px-6 py-2 @max-2xl:flex-col @max-2xl:items-stretch @max-2xl:border-t-0 @max-2xl:px-4">
        <SearchField
          label="Find a file by name or path"
          value={p.q}
          onChange={p.onFind}
          className="w-auto min-w-48 flex-1 @max-2xl:h-12 @max-2xl:flex-none"
        />
        <WaitMark waiting={p.busy} label="Reading the files" className="@max-2xl:hidden" />
        <div className="contents @max-2xl:hidden">
          {(Object.keys(p.filters) as FilterName[]).map((name) => (
            <Narrow key={name} choice={p.filters[name]} onPick={(v) => p.onFilter(name, v)} />
          ))}
          <Choice label="What to list" value={p.mode} options={modes} onChange={p.onMode} />
        </div>
        <PhoneChoice
          label="What to list"
          value={p.mode}
          options={modes}
          onChange={p.onMode}
          className="@2xl:hidden"
        />
      </div>
      <Refreshing busy={p.busy} mark={false}>
        <div
          ref={grid}
          role="treegrid"
          aria-label={p.found ? p.found.words : "Folders and files"}
          aria-rowcount={rest > 0 ? size + 1 : undefined}
          onKeyDown={onKey}
        >
          <Columns columns={p.columns} flat={p.mode === "folders" && !!p.found} />
          <PhoneColumns columns={p.columns} />
          {p.instead ??
            (p.found
              ? p.found.rows
                  .slice(0, drawn)
                  .map((row, i) => (
                    <FindRow
                      key={row.path}
                      row={row}
                      i={i}
                      cursor={i === cursor}
                      onFocus={setAt}
                      isYou={p.isYou}
                      now={p.now}
                      since={p.since}
                      per={p.per}
                      max={max}
                      onFile={p.onFile}
                      fileHref={p.fileHref}
                      personHref={p.personHref}
                    />
                  ))
              : (tree ?? []).slice(0, drawn).map((row, i) => {
                  if (row.kind === "more")
                    return (
                      <div
                        key={row.id}
                        role="row"
                        aria-level={row.depth + 1}
                        data-row={i}
                        tabIndex={i === cursor ? 0 : -1}
                        onFocus={() => setAt(i)}
                        className={cx(
                          "flex h-10 items-center border-b border-line-subtle",
                          ringInside,
                        )}
                        style={{ paddingInlineStart: `calc(${indent(row.depth)}px + 3rem)` }}
                      >
                        <span role="gridcell">
                          <button
                            type="button"
                            data-main=""
                            tabIndex={-1}
                            onClick={() => p.onMore(row.folder)}
                            className="flex min-h-8 cursor-pointer items-center gap-1 type-small-13 text-primary hov:underline"
                          >
                            {row.words}
                            <ChevronDown size={14} className="text-tertiary" aria-hidden />
                          </button>
                        </span>
                      </div>
                    );
                  if (row.kind === "note")
                    return (
                      <div
                        key={row.id}
                        role="row"
                        aria-level={row.depth + 1}
                        data-row={i}
                        tabIndex={i === cursor ? 0 : -1}
                        onFocus={() => setAt(i)}
                        className={cx(
                          "flex min-h-10 items-center gap-3 border-b border-line-subtle pr-6",
                          ringInside,
                        )}
                        style={{ paddingInlineStart: `calc(${indent(row.depth)}px + 3rem)` }}
                      >
                        <span role="gridcell" className="flex items-center gap-3">
                          <span className="type-small-13 text-secondary">{row.words}</span>
                          {row.retry !== undefined && (
                            <button
                              type="button"
                              data-main=""
                              tabIndex={-1}
                              onClick={() => p.onRetry(row.retry!)}
                              className="min-h-8 cursor-pointer type-small-13 text-primary hov:underline"
                            >
                              Try again
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  const you = !!row.main && p.isYou(row.main.person);
                  const folder = row.kind === "folder";
                  const href = folder ? p.folderHref(row.id) : p.fileHref(row.id);
                  return (
                    <div
                      key={row.id}
                      role="row"
                      aria-level={row.depth + 1}
                      aria-expanded={folder ? row.open : undefined}
                      data-row={i}
                      tabIndex={i === cursor ? 0 : -1}
                      onFocus={() => setAt(i)}
                      className={cx(
                        "relative flex h-11.5 items-center gap-5 border-b border-line-subtle px-6 hov:bg-surface-hover @max-4xl:gap-3 @max-2xl:h-auto @max-2xl:min-h-16 @max-2xl:gap-2.5 @max-2xl:px-4 @max-2xl:py-1",
                        ringInside,
                      )}
                    >
                      <span role="gridcell" className="flex min-w-0 flex-1 flex-col">
                        <span
                          className={cx("flex min-w-0 items-center gap-2", INDENT)}
                          style={{ "--depth": row.depth } as CSSProperties}
                        >
                          <span className="grid size-4 shrink-0 place-items-center text-tertiary">
                            {folder ? (
                              row.open ? (
                                <ChevronDown size={16} aria-hidden />
                              ) : (
                                <ChevronRight size={16} aria-hidden />
                              )
                            ) : null}
                          </span>
                          {folder ? (
                            <Folder
                              size={16}
                              className={cx(
                                "shrink-0 @max-2xl:hidden",
                                row.depth === 0 ? "text-primary" : "text-secondary",
                              )}
                              aria-hidden
                            />
                          ) : (
                            <File02
                              size={16}
                              className="shrink-0 text-secondary @max-2xl:hidden"
                              aria-hidden
                            />
                          )}
                          <Pressable
                            href={href}
                            data-main=""
                            tabIndex={-1}
                            title={row.id}
                            onClick={(e) => {
                              if (modified(e)) return;
                              e.preventDefault();
                              if (folder) p.onOpenFolder(row.id, !row.open);
                              else p.onFile(row.id);
                            }}
                            className={cx(
                              "flex min-w-0 cursor-pointer text-left text-primary no-underline after:absolute after:inset-0 @max-2xl:max-w-[calc(100%-1.5rem)]",
                              row.depth === 0 ? "type-body-14-medium" : "type-body-14",
                            )}
                          >
                            <LongName name={row.name} />
                          </Pressable>
                          {!folder && row.hot && (
                            <span className="shrink-0 type-small-13 text-watch @max-2xl:hidden">
                              Hotspot
                            </span>
                          )}
                          {row.lines !== null && (
                            <span className="shrink-0 type-body-14 whitespace-nowrap text-tertiary @2xl:hidden">
                              {shownLines(row.lines)} lines
                            </span>
                          )}
                        </span>
                        <span
                          style={{ "--depth": row.depth } as CSSProperties}
                          className="pl-[calc(var(--depth)*12px+1.5rem)] @2xl:hidden"
                        >
                          <PhoneWho
                            main={row.main}
                            lines={row.commits === null ? 0 : (row.lines ?? 0)}
                            you={you}
                            hot={!folder && row.hot}
                            big={onlyBigCommits(row.commits, row.last, p.since)}
                          />
                        </span>
                      </span>
                      <span
                        role="gridcell"
                        className="flex w-19 items-center gap-2.5 @5xl:w-49 @max-4xl:w-14 @max-2xl:hidden"
                      >
                        <span className="w-11 text-right type-body-14 text-primary">
                          {row.lines === null ? "–" : shownLines(row.lines)}
                        </span>
                        {folder && !!row.lines && (
                          <span
                            aria-hidden
                            className="h-1.5 rounded-[1.5px] bg-data-amount-4 @max-5xl:hidden"
                            style={{ width: Math.max(2, (142 * row.lines) / top) }}
                          />
                        )}
                      </span>
                      <span
                        role="gridcell"
                        className="w-18 text-right type-body-14 text-primary @max-4xl:w-14 @max-2xl:order-1 @max-2xl:w-10"
                      >
                        {row.commits === null ? "–" : num(row.commits)}
                      </span>
                      <Hill
                        counts={row.counts}
                        yours={row.yours}
                        max={max}
                        per={p.per}
                        name={row.name}
                        big={onlyBigCommits(row.commits, row.last, p.since)}
                      />
                      <span
                        role="gridcell"
                        className="w-32 type-small-13 whitespace-nowrap text-secondary @max-5xl:hidden"
                      >
                        {lastWords(row.last, p.now, offset)}
                      </span>
                      <Who main={row.main} isYou={p.isYou} href={p.personHref} />
                    </div>
                  );
                }))}
          {!p.instead && rest > 0 && (
            <div
              ref={room}
              role="none"
              style={{ "--rest": rest } as CSSProperties}
              className="h-[calc(var(--rest)*2.875rem)] @max-2xl:h-[calc(var(--rest)*4rem)]"
            />
          )}
        </div>
      </Refreshing>
      {p.found && !p.instead && (
        <div className="flex flex-wrap items-center gap-4 px-6 py-3 @max-2xl:px-4">
          <p role="status" className="type-small-13 text-secondary sm:@max-2xl:type-body-14">
            {p.found.words}
          </p>
          {p.found.more && <Button onClick={p.found.more}>Show more</Button>}
        </div>
      )}
      {leftOut && !p.instead && (
        <p className="px-6 py-3 type-small-13 text-tertiary @max-2xl:px-4">
          Commit counts leave out {BIG_COMMITS}.
        </p>
      )}
    </div>
  );
}

const indent = (depth: number) => depth * 24;

const INDENT =
  "pl-[calc(var(--depth)*24px)] @max-4xl:pl-[calc(var(--depth)*14px)] @max-2xl:pl-[calc(var(--depth)*12px)]";

const countsOf = (row: Row): number[] =>
  row.kind === "folder" || row.kind === "file" ? (row.counts ?? []) : [];

function Narrow({ choice, onPick }: { choice: FilterChoice; onPick: (v: string | null) => void }) {
  return (
    <PickMenu
      align="start"
      className="z-60 flex max-h-80 w-56 flex-col overflow-y-auto rounded-lg border border-line-strong bg-surface-raised p-1.5 shadow-pop outline-none data-closed:hidden"
      options={choice.options}
      none="Nothing to choose yet"
      onPick={onPick}
      face={
        <Filter
          name={choice.name}
          value={choice.options.find((o) => o.value === choice.value)?.label ?? choice.value}
          onClear={() => onPick(null)}
        />
      }
    />
  );
}

/** The list's shape while it is read. */
export function RowsLoading({ rows = 10 }: { rows?: number }) {
  return <WaitingPane height={rows * 46} rows={rows} shape="one" words="Reading the files" />;
}
