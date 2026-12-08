import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { ROLE_WORDS, type ListPage, type OwnerShare, type Params } from "@commitscape/data";
import { Name, Path } from "../components/Name";
import { PresenceBadge } from "../components/Presence";
import { useLazyData } from "../data";
import { grouped, many } from "../format";
import { folderLabel } from "./lookup";

export type Open = { person: (id: number) => void; path?: (path: string) => void; folder: (path: string) => void };

export const CELL = "px-3 py-2.5 align-middle";
export const FIRST = "py-2.5 ps-5 pe-3 align-middle text-start font-normal";
export const LAST = "pe-5";

/** A table in a Panel that scrolls sideways on a narrow screen rather than squeezing its columns. */
export function Table({ caption, head, children }: { caption: string; head: ReactNode; children: ReactNode }) {
  return (
    <div className="@container min-w-0 overflow-x-auto">
      <table className="w-full border-collapse text-start type-ui tnum">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{head}</tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-separator [&>tr:first-child]:border-t-0">{children}</tbody>
      </table>
    </div>
  );
}

export function Head({ children, align = "start", className = "" }: { children: ReactNode; align?: "start" | "end"; className?: string }) {
  return (
    <th scope="col" className={`h-10 border-b border-separator px-3 py-0 type-caption font-medium whitespace-nowrap ${align === "end" ? "text-end" : "text-start"} ${className}`}>
      {children}
    </th>
  );
}

/** A column head that sorts the table by its field: once for largest first, again for smallest first. */
export function SortHead({ field, sort, onSort, children, align = "end", className = "" }: { field: string; sort: string; onSort: (sort: string) => void; children: ReactNode; align?: "start" | "end"; className?: string }) {
  const down = sort === `-${field}`;
  const up = sort === field;
  return (
    <th scope="col" aria-sort={down ? "descending" : up ? "ascending" : "none"} className={`h-10 border-b border-separator px-3 py-0 type-caption font-medium whitespace-nowrap ${align === "end" ? "text-end" : "text-start"} ${className}`}>
      <button type="button" onClick={() => onSort(down ? field : `-${field}`)} className={`plain-button inline-flex items-center gap-1 hover:text-primary ${down || up ? "text-primary" : ""}`}>
        {children}
        {down ? <ArrowDown size={12} aria-hidden /> : up ? <ArrowUp size={12} aria-hidden /> : null}
      </button>
    </th>
  );
}

export function Folder({ folder, opens }: { folder: string; opens: Open }) {
  if (folder === "") return <code className="mono type-caption">{folderLabel(folder)}</code>;
  return <Path path={folder} onOpen={opens.path ?? opens.folder} />;
}

/** A person who owns something, with whether they are Active, Quiet or Gone. */
export function Owner({ owner, opens, share = true }: { owner: OwnerShare | null; opens: Open; share?: boolean }) {
  if (!owner) return <span className="type-caption">—</span>;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <Name p={owner.person} onOpen={opens.person} size={16} className="type-caption" />
      {share && <span className="type-caption tnum">{Math.round(owner.share * 100)}%</span>}
      <PresenceBadge state={owner.state} last={owner.last_commit} />
    </span>
  );
}

export const ROLE_OPTIONS = [...ROLE_WORDS.map((r) => ({ value: r, label: r === "ci" ? "CI" : r[0]?.toUpperCase() + r.slice(1) })), { value: "all", label: "Every Role" }];

/** A choice of which Roles of files a list holds. */
export function RolePicker({ value, onChange, placeholder }: { value: string | undefined; onChange: (v: string | undefined) => void; placeholder: string }) {
  return <Selector label="Role" isLabelHidden hasClear placeholder={placeholder} size="sm" width={150} value={value ?? null} onChange={(v: string | null) => onChange(v ?? undefined)} options={ROLE_OPTIONS} />;
}

export const PAGE = 25;

/** One page of a list in an answer: the answer's own first page when it is the one asked, else that page asked of the Data Source. */
export function usePage<A extends { lists?: Record<string, ListPage> }>(path: string, base: A | null, asked: Params, name: string, page: number, extra: Params, size = PAGE): { data: A | null; loading: boolean } {
  const plain = page === 0 && Object.values(extra).every((v) => v === undefined);
  const lazy = useLazyData<A>(plain ? null : path, { ...asked, ...extra, list: name, top: size, offset: page * size });
  if (plain) return { data: base, loading: false };
  return { data: lazy.data ?? base, loading: lazy.data === null || lazy.stale };
}

/** Which rows of how many a page shows, what the Roles filter left out, and buttons to the pages before and after. */
export function Pager({ page, size, shown, list, what, onPage, loading }: { page: number; size: number; shown: number; list: ListPage | undefined; what: [string, string]; onPage: (page: number) => void; loading?: boolean }) {
  const total = list?.total ?? shown;
  const from = list?.offset ?? page * size;
  const others = list?.by_role && list.roles ? Object.entries(list.by_role).filter(([r, n]) => n > 0 && !list.roles?.includes(r)) : [];
  const held = list?.complete === false;
  const last = from + shown >= total || (held && shown < size);
  if (total === 0 && others.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-5 py-3">
      <p className="m-0 type-caption" aria-live="polite">
        {shown === 0 ? `None of ${many(total, ...what)}` : `${grouped(from + 1)}–${grouped(from + shown)} of ${many(total, ...what)}`}
        {held ? "; this Shared Report holds only the first rows" : ""}
        {others.length > 0 ? `. Left out by Role: ${others.map(([r, n]) => `${grouped(n)} ${r}`).join(", ")}` : ""}
      </p>
      {(page > 0 || !last) && (
        <span className="flex items-center gap-2">
          <Button label="Previous" variant="secondary" size="sm" icon={<Icon icon={ChevronLeft} size="sm" />} isDisabled={page === 0} onClick={() => onPage(page - 1)} />
          <Button label="Next" variant="secondary" size="sm" icon={<Icon icon={ChevronRight} size="sm" />} isDisabled={last} isLoading={loading} onClick={() => onPage(page + 1)} />
        </span>
      )}
    </div>
  );
}

/** A value that follows another after it has stopped changing for a moment, for text typed into a filter. */
export function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
