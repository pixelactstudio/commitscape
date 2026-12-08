import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { ChevronDown, ChevronRight } from "lucide-react";
import { TOP_MAX, type DepartedFolder, type FolderOwners, type ListPage, type OwnerShare, type Params, type Risk } from "@commitscape/data";
import { Name } from "../components/Name";
import { PresenceBadge } from "../components/Presence";
import { useLazyData } from "../data";
import { RiskExplain } from "../explain";
import { compact, grouped, many, within } from "../format";
import { Meter, Panel } from "../kit/layout";
import { Quiet } from "../kit/primitives";
import { AreaBars, percent, STATE_COLOUR, STATE_WORDS } from "./charts";
import { folderLabel } from "./lookup";
import { CELL, FIRST, Folder, Head, LAST, Owner, Table, type Open } from "./table";

const MORE = 50;

type Listed = "departed" | "quiet" | "islands";

/** One list of the Risk answer, with a way to ask for 50 more rows while the source holds them. */
function usePaged<K extends Listed>(risk: Risk, name: K, asked: Params) {
  const [top, setTop] = useState<number | null>(null);
  const bigger = useLazyData<Risk>(top !== null ? "/api/risk" : null, { ...asked, list: name, top: top ?? undefined });
  const from = top !== null && bigger.data ? bigger.data : risk;
  const rows = from[name] ?? [];
  const page: ListPage | undefined = from.lists?.[name];
  const can = page !== undefined && page.complete && rows.length < page.total && rows.length < TOP_MAX;
  return { rows, page, more: can ? () => setTop(Math.min(TOP_MAX, rows.length + MORE)) : null, loading: top !== null && (bigger.data === null || bigger.stale) };
}

function Shown({ rows, page, more, loading, what }: { rows: number; page: ListPage | undefined; more: (() => void) | null; loading: boolean; what: [string, string] }) {
  const total = page?.total ?? rows;
  if (total === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-5 py-3">
      <p className="m-0 type-caption">
        {rows < total ? `${grouped(rows)} of ${many(total, ...what)}` : `All ${many(total, ...what)}`}
        {page?.complete === false && rows < total ? "; this Shared Report holds only these" : ""}
      </p>
      {more && <Button label={`Show ${Math.min(MORE, total - rows)} more`} variant="secondary" size="sm" isLoading={loading} onClick={more} />}
    </div>
  );
}

function Shares({ owners, opens }: { owners: OwnerShare[]; opens: Open }) {
  if (owners.length === 0) return <span className="type-caption">—</span>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {owners.map((o) => (
        <li key={o.person.id} className="flex min-w-0 items-center justify-between gap-2">
          <Name p={o.person} onOpen={opens.person} size={16} className="type-caption" />
          <span className="flex flex-none items-center gap-2">
            <span className="type-caption tnum" title={many(o.commits, "commit", "commits")}>
              {percent(o.share)}
            </span>
            <PresenceBadge state={o.state} last={o.last_commit} />
          </span>
        </li>
      ))}
    </ul>
  );
}

const AWAY = {
  departed: {
    title: "Code whose owners left",
    description: "Areas mostly written by people with no commit on the default branch in the last year, by lines, over all time",
    empty: "No folder is mostly owned by people who left.",
    column: "Left",
  },
  quiet: {
    title: "Code whose owners went quiet",
    description: "Areas mostly written by people with no commit in the last 180 days (some gone a year), by lines, over all time",
    empty: "No other folder is mostly owned by people who went quiet.",
    column: "Quiet or left",
  },
} as const;

const partsOf = (d: DepartedFolder) => [
  { key: "gone", label: "Gone", value: d.departed_share, colour: STATE_COLOUR.gone },
  { key: "quiet", label: "Quiet", value: d.quiet_share, colour: STATE_COLOUR.quiet },
  { key: "active", label: "Active", value: Math.max(0, 1 - d.departed_share - d.quiet_share), colour: STATE_COLOUR.active },
];

/** Areas whose owners left or went quiet: bars as long as their lines, split by whose commits they hold, then the rows with their owners. */
export function Away({ risk, asked, opens, name }: { risk: Risk; asked: Params; opens: Open; name: "departed" | "quiet" }) {
  const paged = usePaged(risk, name, asked);
  const rows = paged.rows;
  const words = AWAY[name];
  const away = (d: DepartedFolder) => (name === "departed" ? d.departed_share : d.departed_share + d.quiet_share);
  return (
    <Panel title={words.title} description={words.description} padding={0}>
      {rows.length === 0 ? (
        <Quiet>{words.empty}</Quiet>
      ) : (
        <>
          <div className="px-3 pb-2">
            <AreaBars
              label={`${words.title}, by lines`}
              bars={rows.slice(0, 12).map((d) => ({
                key: d.folder,
                label: folderLabel(d.folder),
                title: folderLabel(d.folder),
                lines: d.lines,
                parts: partsOf(d),
                rows: [
                  { label: "Commits", value: grouped(d.commits) },
                  { label: "By people Gone", value: percent(d.departed_share), swatch: STATE_COLOUR.gone },
                  { label: "By people Quiet", value: percent(d.quiet_share), swatch: STATE_COLOUR.quiet },
                  ...d.owners.map((o) => ({ label: o.person.name, value: `${percent(o.share)}, ${STATE_WORDS[o.state]}` })),
                ],
                onClick: () => opens.folder(d.folder),
              }))}
            />
            <p className="m-0 px-2 type-caption">Each bar is split by the share of the area's commits made by people Gone, Quiet and Active.</p>
          </div>
          <Table
            caption={words.title}
            head={
              <>
                <Head className="ps-5">Area</Head>
                <Head align="end" className="w-24">{words.column}</Head>
                <Head align="end" className="w-20">Lines</Head>
                <Head className="pe-5">Owners</Head>
              </>
            }
          >
            {rows.map((d) => (
              <tr key={d.folder} className="row-hover">
                <th scope="row" className={FIRST}>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="break-all">
                      <Folder folder={d.folder} opens={opens} />
                    </span>
                    <span className="type-caption">{many(d.commits, "commit", "commits")}</span>
                  </span>
                </th>
                <td className={`${CELL} text-end`}>
                  <span className="inline-flex w-16 flex-col items-end gap-1">
                    {percent(away(d))}
                    <Meter value={away(d)} label={`${folderLabel(d.folder)}, share of commits by people away`} tone="neutral" />
                  </span>
                </td>
                <td className={`${CELL} text-end`}>{grouped(d.lines)}</td>
                <td className={`${CELL} ${LAST} min-w-52`}>
                  <Shares owners={d.owners} opens={opens} />
                </td>
              </tr>
            ))}
          </Table>
        </>
      )}
      <Shown rows={rows.length} page={paged.page} more={paged.more} loading={paged.loading} what={["area", "areas"]} />
      <div className="px-5 pb-5 empty:hidden">{name === "departed" ? <RiskExplain parts={["departed"]} /> : <RiskExplain parts={["quiet"]} />}</div>
    </Panel>
  );
}

/** Folders one Active person holds: bars by lines, then who holds each. */
export function Islands({ risk, asked, span, opens }: { risk: Risk; asked: Params; span: string; opens: Open }) {
  const paged = usePaged(risk, "islands", asked);
  const islands = paged.rows;
  const most = Math.max(1, ...islands.map((i) => i.lines));
  return (
    <Panel title="Knowledge islands" description={`Folders one Active person holds, by lines, ${span}`} padding={0}>
      {islands.length === 0 ? (
        <Quiet>{risk.basis?.owners.islands_wider ? `No folder is held by one Active person in this window; there are some ${within(risk.basis.owners.islands_wider)}.` : "No folder is held by one Active person in this window."}</Quiet>
      ) : (
        <Table
          caption="Knowledge islands"
          head={
            <>
              <Head className="ps-5">Folder</Head>
              <Head className="w-48">Lines</Head>
              <Head align="end" className="w-24">Commits</Head>
              <Head className="pe-5">Held by</Head>
            </>
          }
        >
          {islands.map((i) => (
            <tr key={i.folder} className="row-hover">
              <th scope="row" className={`${FIRST} break-all`}>
                <Folder folder={i.folder} opens={opens} />
              </th>
              <td className={CELL}>
                <span className="flex flex-col gap-1">
                  <span className="tnum">{grouped(i.lines)}</span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-track" aria-hidden>
                    <span className="block h-full rounded-full" style={{ width: `${Math.max(2, (i.lines * 100) / most)}%`, background: STATE_COLOUR[i.owner.state] }} />
                  </span>
                </span>
              </td>
              <td className={`${CELL} text-end`}>{grouped(i.commits)}</td>
              <td className={`${CELL} ${LAST}`}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <Owner owner={i.owner} opens={opens} share={false} />
                  <span className="type-caption">{percent(i.owner.share)} of its commits</span>
                </span>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Shown rows={islands.length} page={paged.page} more={paged.more} loading={paged.loading} what={["folder", "folders"]} />
      <div className="px-5 pb-5 empty:hidden">
        <RiskExplain parts={["islands"]} />
      </div>
    </Panel>
  );
}

/** Every folder with enough commits as a tree: lines, commits, Bus Factor and its top owner, opened a level at a time. */
export function FolderTree({ risk, span, opens }: { risk: Risk; span: string; opens: Open }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set([""]));
  const rows = risk.folders;
  const kids = new Map<string | null, FolderOwners[]>();
  for (const f of rows) {
    const k = f.parent;
    kids.set(k, [...(kids.get(k) ?? []), f]);
  }
  for (const list of kids.values()) list.sort((a, b) => b.lines - a.lines);
  const known = new Set(rows.map((f) => f.folder));
  const roots = rows.filter((f) => f.parent === null || !known.has(f.parent));
  const most = Math.max(1, ...rows.filter((f) => f.depth > 0).map((f) => f.lines));
  const shown: FolderOwners[] = [];
  const walk = (f: FolderOwners) => {
    shown.push(f);
    if (open.has(f.folder)) for (const c of kids.get(f.folder) ?? []) walk(c);
  };
  for (const r of roots.sort((a, b) => a.depth - b.depth || b.lines - a.lines)) walk(r);
  const toggle = (folder: string) => {
    const next = new Set(open);
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    setOpen(next);
  };
  const list = risk.lists?.folders;
  const min = risk.basis?.owners.min_commits ?? 10;
  return (
    <Panel title="Folders" description={`Every folder with at least ${min} commits ${span}: lines at HEAD, Bus Factor and its top owners`} padding={0}>
      {rows.length === 0 ? (
        <Quiet>No folder has {min} commits {span}.</Quiet>
      ) : (
        <Table
          caption="Folders as a tree"
          head={
            <>
              <Head className="ps-5">Folder</Head>
              <Head className="w-44">Lines</Head>
              <Head align="end" className="w-20">Commits</Head>
              <Head align="end" className="w-24">Bus Factor</Head>
              <Head className="pe-5">Top owner</Head>
            </>
          }
        >
          {shown.map((f) => {
            const children = kids.get(f.folder) ?? [];
            const top = f.owners[0] ?? null;
            return (
              <tr key={f.folder} className="row-hover">
                <th scope="row" className={FIRST}>
                  <span className="flex min-w-0 items-center gap-1" style={{ paddingInlineStart: `${f.depth * 14}px` }}>
                    {children.length > 0 ? (
                      <button type="button" onClick={() => toggle(f.folder)} aria-expanded={open.has(f.folder)} aria-label={`${open.has(f.folder) ? "Close" : "Open"} ${folderLabel(f.folder)}`} className="plain-button grid size-5 flex-none place-items-center rounded hover:bg-hover">
                        {open.has(f.folder) ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                      </button>
                    ) : (
                      <span className="size-5 flex-none" />
                    )}
                    <span className="min-w-0 break-all">
                      <Folder folder={f.folder} opens={opens} />
                    </span>
                  </span>
                </th>
                <td className={CELL}>
                  <span className="flex flex-col gap-1">
                    <span className="tnum">{compact(f.lines)}</span>
                    {f.depth > 0 && <Meter value={f.lines / most} label={`${folderLabel(f.folder)}, lines`} tone="neutral" />}
                  </span>
                </td>
                <td className={`${CELL} text-end`}>{grouped(f.commits)}</td>
                <td className={`${CELL} text-end`}>{f.bus_factor <= 1 ? <span className="font-semibold text-removed">{f.bus_factor}</span> : grouped(f.bus_factor)}</td>
                <td className={`${CELL} ${LAST}`}>
                  <Owner owner={top} opens={opens} />
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      {list && (
        <p className="m-0 border-t border-separator px-5 py-3 type-caption">
          {many(list.total, "folder", "folders")}
          {list.complete ? "" : `, ${grouped(rows.length)} held here`}; lines count the Source files (code, tests and others that are not prose or generated) at HEAD.
        </p>
      )}
    </Panel>
  );
}
