import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from "lucide-react";
import { grouped } from "../format";
import { cx } from "./atoms";
import { Button, Segmented } from "./controls";
import { FilterField } from "./filters";
import { SkelRows } from "./states";

export type SortDir = "asc" | "desc";

export type DataSort = { key: string; dir: SortDir };

export type DataColumn<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  width?: number;
  align?: "start" | "end";
  sort?: ((a: T, b: T) => number) | true;
  first?: SortDir;
  className?: string;
};

const PAGE_SIZES = [10, 25, 50, 100] as const;

type Props<T> = {
  label: string;
  columns: readonly DataColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string | number;
  rowClass?: (row: T) => string | false | undefined;
  search?: {
    label: string;
    placeholder?: string;
    value?: string;
    onChange?: (q: string) => void;
    match?: (row: T, words: string) => boolean;
    width?: number;
  };
  filters?: ReactNode;
  lead?: ReactNode;
  sort?: DataSort | null;
  onSort?: (sort: DataSort | null) => void;
  page?: number;
  onPage?: (page: number) => void;
  pageSize?: number;
  onPageSize?: (size: number) => void;
  sizes?: readonly number[];
  total?: number;
  loading?: boolean;
  stale?: boolean;
  empty?: ReactNode;
  foot?: ReactNode;
  minWidth?: number;
  noun?: [string, string];
};

const nextSort = (col: DataColumn<unknown>, now: DataSort | null | undefined): DataSort | null => {
  const first = col.first ?? "desc";
  if (now?.key !== col.key) return { key: col.key, dir: first };
  if (now.dir === first) return { key: col.key, dir: first === "desc" ? "asc" : "desc" };
  return null;
};

/** A table with a toolbar (search and filters), sortable column heads and pages with a size, previous and next; it pages, sorts and searches the rows itself, or shows the page the caller read when `total` is given. */
export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  rowClass,
  search,
  filters,
  lead,
  sort: sortGiven,
  onSort,
  page: pageGiven,
  onPage,
  pageSize: sizeGiven,
  onPageSize,
  sizes = PAGE_SIZES,
  total,
  loading = false,
  stale = false,
  empty,
  foot,
  minWidth = 720,
  noun = ["row", "rows"],
}: Props<T>) {
  const server = total !== undefined;
  const [sortOwn, setSortOwn] = useState<DataSort | null>(null);
  const [pageOwn, setPageOwn] = useState(1);
  const [sizeOwn, setSizeOwn] = useState<number>(sizes[1] ?? sizes[0] ?? 25);
  const [qOwn, setQOwn] = useState("");
  const sort = sortGiven !== undefined ? sortGiven : sortOwn;
  const size = sizeGiven ?? sizeOwn;
  const q = search?.value ?? qOwn;
  const setPage = (n: number) => (onPage ? onPage(n) : setPageOwn(n));
  const setSort = (s: DataSort | null) => {
    if (onSort) onSort(s);
    else setSortOwn(s);
    setPage(1);
  };
  const setSize = (n: number) => {
    if (onPageSize) onPageSize(n);
    else setSizeOwn(n);
    setPage(1);
  };
  const setQ = (text: string) => {
    if (search?.onChange) search.onChange(text);
    else setQOwn(text);
    setPage(1);
  };

  const ordered = useMemo(() => {
    if (server) return rows;
    const words = q.trim().toLowerCase();
    const found = words && search?.match ? rows.filter((r) => search.match?.(r, words)) : rows;
    const col = sort ? columns.find((c) => c.key === sort.key) : undefined;
    if (!col || typeof col.sort !== "function") return found;
    const by = col.sort;
    const sign = sort?.dir === "asc" ? 1 : -1;
    return [...found].sort((a, b) => sign * by(a, b));
  }, [server, rows, q, search, sort, columns]);

  const count = server ? total : ordered.length;
  const pages = Math.max(1, Math.ceil(count / size));
  const page = Math.min(Math.max(1, pageGiven ?? pageOwn), pages);
  const shown = server ? ordered : ordered.slice((page - 1) * size, page * size);
  const from = count === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(count, from + shown.length - 1);

  return (
    <div className="flex w-full flex-col gap-3">
      {(search || filters || lead) && (
        <div
          role="toolbar"
          aria-label={`Find ${label}`}
          className="flex flex-wrap items-center gap-2"
        >
          {lead}
          <span className="hidden flex-1 lg:block" />
          {search && (
            <FilterField
              label={search.label}
              placeholder={search.placeholder}
              width={search.width ?? 220}
              value={q}
              onChange={setQ}
            />
          )}
          {filters}
        </div>
      )}
      <div
        className={cx(
          "w-full overflow-x-auto transition-opacity",
          stale && "pointer-events-none opacity-60",
        )}
      >
        <table
          aria-label={label}
          aria-busy={loading || undefined}
          className="w-full table-fixed border-collapse"
          style={{ minWidth }}
        >
          <thead>
            <tr className="border-b border-rule">
              {columns.map((c) => {
                const on = sort?.key === c.key ? sort.dir : null;
                const Icon = on === "asc" ? ArrowUp : on === "desc" ? ArrowDown : ChevronsUpDown;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={
                      on === "asc" ? "ascending" : on === "desc" ? "descending" : undefined
                    }
                    style={c.width ? { width: c.width } : undefined}
                    className={cx(
                      "h-8 px-2 t-th font-normal whitespace-nowrap text-ink-3",
                      c.align === "end" ? "text-end" : "text-start",
                    )}
                  >
                    {c.sort ? (
                      <button
                        type="button"
                        onClick={() => setSort(nextSort(c as DataColumn<unknown>, sort))}
                        className={cx(
                          "plain-button focus-ring -mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-ink",
                          on && "text-ink",
                          c.align === "end" && "flex-row-reverse",
                        )}
                      >
                        {c.header}
                        <Icon
                          size={12}
                          strokeWidth={2}
                          aria-hidden
                          className={on ? "text-ink-2" : "text-ink-4"}
                        />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading && shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-2">
                  <SkelRows n={Math.min(size, 8)} />
                </td>
              </tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-2">
                  {empty ?? (
                    <p className="m-0 py-10 text-center t-body text-ink-3">Nothing matches.</p>
                  )}
                </td>
              </tr>
            ) : (
              shown.map((r) => (
                <tr
                  key={rowKey(r)}
                  className={cx("row-hover border-b border-rule last:border-b-0", rowClass?.(r))}
                >
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={cx(
                        "h-[52px] px-2 py-1.5 align-middle",
                        c.align === "end" && "text-end",
                        c.className,
                      )}
                    >
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <nav
        aria-label={`Pages of ${label}`}
        className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-2 pt-3"
      >
        <span className="t-small text-ink-3 tabular-nums" aria-live="polite">
          {count === 0
            ? `No ${noun[1]}`
            : `${grouped(from)}–${grouped(to)} of ${grouped(count)} ${count === 1 ? noun[0] : noun[1]}`}
        </span>
        {foot}
        <span className="flex-1" />
        {count > (sizes[0] ?? 10) && (
          <span className="flex items-center gap-2">
            <span className="t-small text-ink-3">Rows</span>
            <Segmented
              label="Rows per page"
              value={String(size)}
              options={sizes.map((n) => ({ value: String(n), label: String(n) }))}
              onChange={(v) => setSize(Number(v))}
            />
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="me-1 t-small text-ink-3 tabular-nums">
            Page {grouped(page)} of {grouped(pages)}
          </span>
          <Button
            size="sm"
            icon={ChevronLeft}
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <Button
            size="sm"
            trailing={ChevronRight}
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </span>
      </nav>
    </div>
  );
}
