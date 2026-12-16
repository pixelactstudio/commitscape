import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FileText,
  Flame,
  Folder,
  FolderOpen,
  Search,
  X,
} from "lucide-react";
import type { GitTree } from "@commitscape/data";
import { cx } from "../sheet/atoms";
import { langColour } from "../sheet/tones";
import { find, rowsOf, type Row, type TreeNode } from "../git/tree";

const ROW = 29;

const PROSE = new Set(["markdown", "mdx", "text"]);

const modified = (e: MouseEvent) =>
  e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

const idOf = (base: string, i: number) => `${base}-${i}`;

function Glyph({
  dir,
  open,
  lang,
  name,
}: {
  dir: boolean;
  open: boolean;
  lang: string;
  name: string;
}) {
  const cls = "size-3.5 flex-none text-ink-3";
  if (dir)
    return open ? (
      <FolderOpen className={cls} strokeWidth={1.75} aria-hidden />
    ) : (
      <Folder className={cls} strokeWidth={1.75} aria-hidden />
    );
  if (PROSE.has(lang)) return <FileText className={cls} strokeWidth={1.75} aria-hidden />;
  const style = { color: langColour(lang) };
  if (lang === "json" || name.endsWith(".json"))
    return <FileJson className={cls} style={style} strokeWidth={1.75} aria-hidden />;
  return <FileCode2 className={cls} style={style} strokeWidth={1.75} aria-hidden />;
}

function Hot({ rank }: { rank: number | undefined }) {
  if (rank === undefined) return null;
  return (
    <span title={`Hotspot #${rank}`} className="flex flex-none text-ink-3">
      <Flame size={12} strokeWidth={1.75} aria-hidden />
      <span className="sr-only">, Hotspot #{rank}</span>
    </span>
  );
}

type LineProps = {
  id: string;
  node: TreeNode;
  depth: number;
  open: boolean;
  selected: boolean;
  cursor: boolean;
  lang: string;
  rank: number | undefined;
  href: string;
  onPick: (path: string, node: TreeNode) => void;
  onToggle: (path: string) => void;
};

const Line = memo(function Line({
  id,
  node,
  depth,
  open,
  selected,
  cursor,
  lang,
  rank,
  href,
  onPick,
  onToggle,
}: LineProps) {
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={node.dir ? open : undefined}
      title={node.path}
      className={cx(
        "flex h-7 w-full items-center gap-1.5 rounded-md pe-2",
        selected ? "bg-brand-50 shadow-raise" : "hover:bg-hover",
        cursor &&
          "group-focus-visible/tree:outline-2 group-focus-visible/tree:-outline-offset-2 group-focus-visible/tree:outline-focus",
      )}
      style={{ paddingInlineStart: 8 + depth * 16 }}
    >
      <span
        aria-hidden
        onClick={() => node.dir && onToggle(node.path)}
        className={cx(
          "grid size-3.5 flex-none place-items-center text-ink-3",
          node.dir && "cursor-pointer hover:text-ink",
        )}
      >
        {node.dir &&
          (open ? (
            <ChevronDown size={14} strokeWidth={1.75} />
          ) : (
            <ChevronRight size={14} strokeWidth={1.75} />
          ))}
      </span>
      <a
        href={href}
        tabIndex={-1}
        onClick={(e) => {
          if (modified(e)) return;
          e.preventDefault();
          onPick(node.path, node);
        }}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 no-underline"
      >
        <Glyph dir={node.dir} open={open} lang={lang} name={node.name} />
        <span
          className={cx(
            "min-w-0 flex-1 truncate",
            selected ? "t-body-m text-ink" : "t-body text-ink-2",
          )}
        >
          {node.name}
        </span>
        <Hot rank={rank} />
      </a>
    </div>
  );
});

type FoundProps = {
  id: string;
  path: string;
  cursor: boolean;
  selected: boolean;
  lang: string;
  rank: number | undefined;
  href: string;
  onPick: (path: string) => void;
};

const Found = memo(function Found({
  id,
  path,
  cursor,
  selected,
  lang,
  rank,
  href,
  onPick,
}: FoundProps) {
  const cut = path.lastIndexOf("/");
  const name = path.slice(cut + 1);
  const folder = cut > 0 ? path.slice(0, cut).split("/").at(-1) : null;
  return (
    <div
      id={id}
      role="option"
      aria-selected={cursor}
      title={path}
      className={cx(
        "flex h-7 w-full items-center rounded-md",
        cursor ? "bg-hover" : selected ? "bg-brand-50 shadow-raise" : "hover:bg-hover",
      )}
    >
      <a
        href={href}
        tabIndex={-1}
        onClick={(e) => {
          if (modified(e)) return;
          e.preventDefault();
          onPick(path);
        }}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 no-underline"
      >
        <Glyph dir={false} open={false} lang={lang} name={name} />
        <span className="min-w-0 flex-1 truncate">
          <span className="t-body text-ink">{name}</span>
          {folder && <span className="ms-1.5 t-small text-ink-3">{folder} /</span>}
        </span>
        <Hot rank={rank} />
      </a>
    </div>
  );
});

/** The repository's files as a tree that stays fast however many there are: only the rows on screen exist, a flame marks each Hotspot. Arrow keys move through it, Enter opens, Right and Left open and close folders; typing in "Go to file" finds files by their letters across every folder. */
export function Tree({
  tree,
  root,
  selected,
  open,
  setOpen,
  onPick,
  href,
  hot,
  lead,
  field,
}: {
  tree: GitTree;
  root: TreeNode;
  selected: string;
  open: ReadonlySet<string>;
  setOpen: (next: Set<string>) => void;
  onPick: (path: string) => void;
  href: (path: string) => string;
  hot: ReadonlyMap<string, number>;
  lead?: ReactNode;
  field?: RefObject<HTMLInputElement | null>;
}) {
  const base = useId().replace(/[^a-z0-9-]/gi, "");
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [here, setHere] = useState(selected);
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => rowsOf(root, open), [root, open]);
  const found = useMemo(() => find(tree.paths, query, 300), [tree, query]);
  const searching = query.trim() !== "";
  const count = searching ? found.length : rows.length;
  const virtual = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 14,
  });
  const at = useMemo(() => rows.findIndex((r) => r.node.path === here), [rows, here]);

  useEffect(() => setHere(selected), [selected]);
  useEffect(() => {
    if (!searching && at >= 0) virtual.scrollToIndex(at, { align: "auto" });
  }, [at, searching, virtual]);
  useEffect(() => setCursor(0), [query]);
  useEffect(() => {
    if (searching) virtual.scrollToIndex(cursor, { align: "auto" });
  }, [cursor, searching, virtual]);

  const toggle = (path: string) => {
    const next = new Set(open);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setOpen(next);
  };
  const pick = (path: string, node?: TreeNode) => {
    if (node?.dir) setOpen(new Set(open).add(path));
    setHere(path);
    onPick(path);
  };
  const move = (i: number) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (row) setHere(row.node.path);
  };
  const onTreeKeys = (e: KeyboardEvent) => {
    const row: Row | undefined = rows[at];
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(rows.length - 1);
    else if (e.key === "PageDown") move(at + 15);
    else if (e.key === "PageUp") move(at - 15);
    else if (e.key === "Enter" || e.key === " ") {
      if (row) pick(row.node.path, row.node);
    } else if (e.key === "ArrowRight" && row?.node.dir) {
      if (!row.open) toggle(row.node.path);
      else move(at + 1);
    } else if (e.key === "ArrowLeft" && row) {
      if (row.node.dir && row.open) toggle(row.node.path);
      else
        for (let i = at - 1; i >= 0; i--)
          if ((rows[i] as Row).depth < row.depth) return void (e.preventDefault(), move(i));
    } else return;
    e.preventDefault();
  };
  const onFindKeys = (e: KeyboardEvent) => {
    if (!searching) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        scroller.current?.focus();
      }
      return;
    }
    if (e.key === "ArrowDown") setCursor((c) => Math.min(found.length - 1, c + 1));
    else if (e.key === "ArrowUp") setCursor((c) => Math.max(0, c - 1));
    else if (e.key === "Enter") {
      const i = found[cursor];
      if (i !== undefined) {
        onPick(tree.paths[i] as string);
        setQuery("");
      }
    } else if (e.key === "Escape") setQuery("");
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const langOf = (i: number) => tree.langs[tree.lang[i] ?? 0] ?? "text";
  const active = searching
    ? found.length > 0
      ? idOf(base, cursor)
      : undefined
    : at >= 0
      ? idOf(base, at)
      : undefined;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex items-center gap-1.5">
        {lead}
        <label
          className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-lg border border-rule bg-canvas px-2.5 shadow-xs focus-within:border-rule-strong"
          onKeyDown={onFindKeys}
        >
          <Search size={14} strokeWidth={1.75} aria-hidden className="flex-none text-ink-3" />
          <input
            ref={field}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Go to file"
            aria-label="Go to file"
            aria-keyshortcuts="Control+P Meta+P t"
            className="min-w-0 flex-1 bg-transparent t-small text-ink outline-none placeholder:text-ink-3"
          />
          {query !== "" && (
            <button
              type="button"
              aria-label="Clear"
              onClick={() => setQuery("")}
              className="plain-button grid flex-none place-items-center text-ink-3 hover:text-ink"
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </label>
      </div>
      <div
        ref={scroller}
        role={searching ? "listbox" : "tree"}
        aria-label={searching ? "Files found" : "Files"}
        aria-activedescendant={active}
        tabIndex={0}
        onKeyDown={searching ? undefined : onTreeKeys}
        onFocus={() => !searching && at < 0 && move(0)}
        className="group/tree -mx-0.5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-0.5 pb-2 outline-none"
      >
        <div className="relative w-full" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((v) => (
            <div
              key={v.key}
              className="absolute inset-x-0 top-0"
              style={{ height: v.size, transform: `translateY(${v.start}px)` }}
            >
              {searching
                ? (() => {
                    const i = found[v.index] as number;
                    const path = tree.paths[i] as string;
                    return (
                      <Found
                        id={idOf(base, v.index)}
                        path={path}
                        cursor={v.index === cursor}
                        selected={path === selected}
                        lang={langOf(i)}
                        rank={hot.get(path)}
                        href={href(path)}
                        onPick={(p) => (onPick(p), setQuery(""))}
                      />
                    );
                  })()
                : (() => {
                    const r = rows[v.index] as Row;
                    return (
                      <Line
                        id={idOf(base, v.index)}
                        node={r.node}
                        depth={r.depth}
                        open={r.open}
                        selected={r.node.path === selected}
                        cursor={v.index === at}
                        lang={r.node.dir ? "" : langOf(r.node.lo)}
                        rank={r.node.dir ? undefined : hot.get(r.node.path)}
                        href={href(r.node.path)}
                        onPick={pick}
                        onToggle={toggle}
                      />
                    );
                  })()}
            </div>
          ))}
        </div>
        {searching && found.length === 0 && (
          <p className="m-0 px-3 py-6 text-center t-small text-ink-3">
            No file has those letters in that order.
          </p>
        )}
      </div>
    </div>
  );
}
