import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Download, Search } from "lucide-react";
import type { FileRow, FileTable, Params } from "@commitscape/data";
import { Path } from "../components/Name";
import { useLazyData } from "../data";
import { ICON } from "../design/tokens";
import { compact, date, grouped } from "../format";
import { Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { CELL, FIRST, LAST, Owner, Pager, PAGE, RolePicker, SortHead, Table, useSettled, type Open } from "./table";

const SORTS = ["churn", "lines", "complexity", "complexity_mean", "fixes", "authors", "first_seen", "last_touched", "path", "role"];

export function sortOf(text: string | undefined): string {
  const field = text?.replace(/^-/, "");
  return field && SORTS.includes(field) ? (text as string) : "-churn";
}

const cell = (v: string | number | null) => {
  if (v === null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The rows of the file table as CSV text. */
export function csvOf(rows: FileRow[]): string {
  const head = ["path", "role", "class", "lines", "complexity", "complexity_mean", "churn", "fixes", "authors", "first_seen", "last_touched", "hotspot", "owner", "owner_login", "owner_share", "owner_state"];
  const lines = rows.map((r) =>
    [r.path, r.role, r.class, r.lines, r.complexity, r.complexity_mean, r.churn, r.fixes, r.authors, r.first_seen === null ? null : new Date(r.first_seen * 1000).toISOString(), r.last_touched === null ? null : new Date(r.last_touched * 1000).toISOString(), r.hot ? "yes" : "no", r.owner?.person.name ?? null, r.owner?.person.login ?? null, r.owner?.share ?? null, r.owner?.state ?? null].map(cell).join(","),
  );
  return [head.join(","), ...lines].join("\n") + "\n";
}

function save(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Every file at HEAD in one table: sorted by any column, filtered by a path prefix and Roles, paged, and the rows on view saved as CSV. */
export function FilesTable({ asked, span, opens, sort, onSort, prefix, onPrefix, roles, onRoles, page, onPage }: { asked: Params; span: string; opens: Open; sort: string; onSort: (s: string) => void; prefix: string | undefined; onPrefix: (p: string | undefined) => void; roles: string | undefined; onRoles: (r: string | undefined) => void; page: number; onPage: (p: number) => void }) {
  const [text, setText] = useState(prefix ?? "");
  const settled = useSettled(text);
  useEffect(() => {
    const want = settled.trim() || undefined;
    if (want !== prefix) onPrefix(want);
  }, [settled, prefix, onPrefix]);
  const got = useLazyData<FileTable>("/api/files", { window: asked.window, from: asked.from, to: asked.to, list: "files", sort, prefix, roles, top: PAGE, offset: page * PAGE });
  const t = got.data;
  const rows = t?.files ?? [];
  const list = t?.lists?.files;
  return (
    <Panel
      title="Every file"
      description={t ? `${grouped(t.basis.files)} files at HEAD, ${compact(t.basis.lines)} lines; ${grouped(t.basis.changed)} changed and ${grouped(t.basis.hotspots)} Hotspots of any Role ${span}. Changes, fixes and authors ${span}; owner over the whole history` : `Every file at HEAD, changes ${span}`}
      padding={0}
      actions={<Button label="Download CSV" variant="secondary" size="sm" icon={<Icon icon={Download} size="sm" />} isDisabled={rows.length === 0} onClick={() => save(csvOf(rows), `files-${asked.window ?? "range"}${prefix ? `-${prefix.replace(/[^a-z0-9]+/gi, "-")}` : ""}-${page + 1}.csv`)} />}
    >
      <div className="flex flex-wrap items-center gap-2 px-5">
        <span className="min-w-56 flex-1">
          <TextInput label="Path starts with" isLabelHidden placeholder="Path starts with, e.g. src/" value={text} onChange={setText} hasClear width="100%" autoComplete="off" startIcon={<Search size={ICON.sm} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />} />
        </span>
        <RolePicker value={roles} onChange={onRoles} placeholder="Every Role" />
      </div>
      {got.error ? (
        <Quiet>{got.error}</Quiet>
      ) : !t ? (
        <div className="px-5 py-3">
          <Skeleton height={240} />
        </div>
      ) : rows.length === 0 ? (
        <Quiet>No file matches.</Quiet>
      ) : (
        <div className={got.stale ? "opacity-60" : ""}>
          <Table
            caption="Every file at HEAD"
            head={
              <>
                <SortHead field="path" sort={sort} onSort={onSort} align="start" className="ps-5">
                  File
                </SortHead>
                <SortHead field="role" sort={sort} onSort={onSort} align="start">
                  Role
                </SortHead>
                <SortHead field="lines" sort={sort} onSort={onSort}>
                  Lines
                </SortHead>
                <SortHead field="complexity" sort={sort} onSort={onSort}>
                  Complexity
                </SortHead>
                <SortHead field="churn" sort={sort} onSort={onSort}>
                  Changes
                </SortHead>
                <SortHead field="fixes" sort={sort} onSort={onSort}>
                  Fixes
                </SortHead>
                <SortHead field="authors" sort={sort} onSort={onSort}>
                  Authors
                </SortHead>
                <SortHead field="first_seen" sort={sort} onSort={onSort} className="hidden @min-[80rem]:table-cell">
                  First seen
                </SortHead>
                <SortHead field="last_touched" sort={sort} onSort={onSort}>
                  Last changed
                </SortHead>
                <th scope="col" className="h-10 border-b border-separator px-3 pe-5 text-start type-caption font-medium">
                  Main owner
                </th>
              </>
            }
          >
            {rows.map((f) => (
              <tr key={f.path} className="row-hover">
                <th scope="row" className={FIRST}>
                  <span className="flex min-w-48 flex-wrap items-center gap-2">
                    <span className="flex max-w-[20rem] min-w-0 @min-[80rem]:max-w-[28rem]" title={f.path}>
                      <Path path={f.path} onOpen={opens.path} />
                    </span>
                    {f.hot && <Pill tone="warning">hotspot</Pill>}
                  </span>
                </th>
                <td className={`${CELL} type-caption`}>{f.role}</td>
                <td className={`${CELL} text-end`}>{grouped(f.lines)}</td>
                <td className={`${CELL} text-end`} title={f.complexity_mean === null ? undefined : `${f.complexity_mean} indent levels a line`}>
                  {f.complexity === null ? "—" : compact(f.complexity)}
                </td>
                <td className={`${CELL} text-end`}>{grouped(f.churn)}</td>
                <td className={`${CELL} text-end`}>{grouped(f.fixes)}</td>
                <td className={`${CELL} text-end`}>{grouped(f.authors)}</td>
                <td className={`${CELL} hidden text-end type-caption whitespace-nowrap @min-[80rem]:table-cell`}>{f.first_seen ? date(f.first_seen) : "—"}</td>
                <td className={`${CELL} text-end type-caption whitespace-nowrap`}>{f.last_touched ? date(f.last_touched) : "—"}</td>
                <td className={`${CELL} ${LAST} min-w-48`}>
                  <Owner owner={f.owner} opens={opens} />
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      <Pager page={page} size={PAGE} shown={rows.length} list={list} what={["file", "files"]} onPage={onPage} loading={got.stale} />
    </Panel>
  );
}
