import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { ArrowDown, ArrowUp, Lock } from "lucide-react";
import type { Org, OrgRow } from "@commitscape/data";
import { Face } from "../components/Face";
import { heat, ICON } from "../design/tokens";
import { date, grouped, many } from "../format";
import { Panel, PanelSkeleton } from "../kit/layout";
import { InlineLink, Pill, type PillTone } from "../kit/primitives";
import { ScrollRow } from "../kit/scroll";
import { Nothing } from "../motion/Nothing";
import { NumberCell, NumberStrip } from "../screens/kit";
import { whoWorksWhere, type Matrix } from "./matrix";
import { commitsOf, concentrationOf, DEFAULT_ORDER, goneOf, ORG_SHOWS, ORG_STATUS_WORDS, orgCounts, orgRows, orgStatusOf, type OrgOrder, type OrgShow, type OrgSort, type OrgStatus } from "./model";

const DAY = 86_400;

const TONES: Record<OrgStatus, PillTone> = { active: "brand", quiet: "neutral", abandoned: "neutral", archived: "quiet", unread: "quiet" };

const SHOW_WORDS: Record<OrgShow, string> = { all: "All", ...ORG_STATUS_WORDS };

function ago(at: number, now: number): string {
  const days = Math.floor((now - at) / DAY);
  if (days <= 0) return "today";
  if (days < 60) return `${days} ${days === 1 ? "day" : "days"} ago`;
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/** An organisation's or a person's repositories: one row each with its Status, Maintainers, Bus Factor, the share of last year's changes its busiest 20% of code files took, the share of its code whose owner is gone, commits in 90 days and last commit, filtered by Status and sorted by any of those, then who works where. The order is the caller's to keep (in the address) when it passes `onOrder`, else the view keeps it. `href` names a read repository's Report. */
export function OrgView({ org, order, onOrder, href }: { org: Org; order?: OrgOrder; onOrder?: (next: OrgOrder) => void; href?: (row: OrgRow) => string | null }) {
  const [own, setOwn] = useState(DEFAULT_ORDER);
  const current = order ?? own;
  const set = onOrder ?? setOwn;
  const counts = orgCounts(org);
  const rows = orgRows(org, current);
  const matrix = useMemo(() => whoWorksWhere(org.rows), [org.rows]);
  const read = org.rows.filter((r) => r.vitals).length;
  const hidden = org.rows.filter((r) => r.private).length;
  const sortBy = (sort: OrgSort) => set({ ...current, sort, down: current.sort === sort ? !current.down : sort !== "name" });
  if (org.rows.length === 0) {
    return (
      <div className="surface">
        <Nothing compact title="No repositories" words={`GitHub lists no repositories for ${org.owner} that you may see.`} />
      </div>
    );
  }
  return (
    <div className="@container flex min-w-0 flex-col gap-gutter">
      <section aria-label="The repositories in numbers">
        <NumberStrip>
          <NumberCell id="repositories" value={grouped(org.rows.length)} label={org.rows.length === 1 ? "repository" : "repositories"} note={[hidden > 0 ? `${grouped(hidden)} private` : null, counts.archived > 0 ? `${grouped(counts.archived)} archived` : null].filter(Boolean).join(", ") || "none private or archived"} />
          <NumberCell id="active" value={grouped(counts.active)} label="Active" note="with a Maintainer in 90 days" tone="brand" />
          <NumberCell id="read" value={grouped(read)} label="read" note={read === org.rows.length ? "every one has a Report" : `${grouped(org.rows.length - read)} not read yet`} />
          <NumberCell id="people" value={grouped(matrix.people.length + matrix.morePeople)} label="people" note="with commits in 90 days" />
        </NumberStrip>
      </section>
      <ScrollRow>
        <div className="w-max">
          <SegmentedControl label="Show" size="md" value={current.show} onChange={(v) => set({ ...current, show: v as OrgShow })}>
            {ORG_SHOWS.map((s) => (
              <SegmentedControlItem key={s} value={s} label={`${SHOW_WORDS[s]} ${grouped(counts[s])}`} />
            ))}
          </SegmentedControl>
        </div>
      </ScrollRow>
      <Panel padding={0} title="Repositories" description={`Read ${date(org.read_at)}. The numbers come from each repository’s Report.`}>
        {rows.length === 0 ? (
          <Nothing compact title={`No ${SHOW_WORDS[current.show].toLowerCase()} repositories`} action={<Button label="Show all" variant="secondary" size="sm" onClick={() => set({ ...current, show: "all" })} />} />
        ) : (
          <div className="@container min-w-0 overflow-x-auto pb-2" role="region" aria-label="Repositories" tabIndex={0}>
            <table className="w-full border-collapse text-start type-ui tnum">
              <caption className="sr-only">{`${org.owner}'s repositories`}</caption>
              <thead>
                <tr>
                  <SortHead label="Repository" sort="name" order={current} onSort={sortBy} align="start" className="ps-5" />
                  <SortHead label="Status" sort="status" order={current} onSort={sortBy} align="start" className="hidden @min-[34rem]:table-cell" />
                  <SortHead label="Maintainers" sort="maintainers" order={current} onSort={sortBy} className="hidden @min-[44rem]:table-cell" />
                  <SortHead label="Bus Factor" sort="bus" order={current} onSort={sortBy} className="hidden @min-[52rem]:table-cell" />
                  <SortHead label="Busiest 20% of files" sort="concentration" order={current} onSort={sortBy} className="hidden @min-[60rem]:table-cell" />
                  <SortHead label="Code, owner gone" sort="gone" order={current} onSort={sortBy} className="hidden @min-[60rem]:table-cell" />
                  <SortHead label="Commits, 90 days" sort="commits" order={current} onSort={sortBy} />
                  <SortHead label="Last commit" sort="last" order={current} onSort={sortBy} className="hidden pe-5 @min-[40rem]:table-cell" />
                </tr>
              </thead>
              <tbody className="[&>tr]:border-t [&>tr]:border-separator [&>tr:first-child]:border-t-0">
                {rows.map((r) => (
                  <Row key={r.remote ?? r.name} row={r} now={org.read_at} href={href?.(r) ?? null} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <WhoWorksWhere matrix={matrix} />
    </div>
  );
}

function SortHead({ label, sort, order, onSort, align = "end", className = "" }: { label: string; sort: OrgSort; order: OrgOrder; onSort: (sort: OrgSort) => void; align?: "start" | "end"; className?: string }) {
  const active = order.sort === sort;
  return (
    <th scope="col" aria-sort={active ? (order.down ? "descending" : "ascending") : undefined} className={`border-b border-separator px-3 py-0 font-medium whitespace-nowrap ${align === "end" ? "text-end" : "text-start"} ${className}`}>
      <button type="button" onClick={() => onSort(sort)} className={`plain-button inline-flex h-10 items-center gap-1 rounded-md px-1.5 type-caption font-medium hover:text-primary ${align === "end" ? "-me-1.5 flex-row-reverse" : "-ms-1.5"} ${active ? "text-primary" : ""}`}>
        {label}
        {active ? order.down ? <ArrowDown size={ICON.xs} aria-hidden /> : <ArrowUp size={ICON.xs} aria-hidden /> : <span aria-hidden className="w-3" />}
      </button>
    </th>
  );
}

const CELL = "px-3 py-2.5 align-top";

function Row({ row, now, href }: { row: OrgRow; now: number; href: string | null }) {
  const status = orgStatusOf(row);
  const v = row.vitals;
  const commits = commitsOf(row);
  const concentration = concentrationOf(row);
  const gone = goneOf(row);
  const last: ReactNode = v ? (v.last_commit === null ? "no commits" : ago(v.last_commit, now)) : row.pushed_at !== null ? <span className="type-caption">pushed {ago(row.pushed_at, now)}</span> : <span className="type-caption">—</span>;
  return (
    <tr className="row-hover" data-repo={row.remote ?? row.name}>
      <th scope="row" className="py-2.5 ps-5 pe-3 text-start align-top font-normal">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {href ? (
            <InlineLink href={href} className="font-medium break-all">
              {row.name}
            </InlineLink>
          ) : (
            <span className="font-medium break-all text-primary">{row.name}</span>
          )}
          {row.private && (
            <Pill tone="quiet" icon={<Lock size={ICON.xs} aria-hidden />}>
              Private
            </Pill>
          )}
          {row.archived && <Pill tone="quiet">Archived</Pill>}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 type-caption @min-[44rem]:hidden">
          <span className="@min-[34rem]:hidden">{ORG_STATUS_WORDS[status]}</span>
          {v && <span>{many(v.maintainers.length, "Maintainer", "Maintainers")}</span>}
          <span className="@min-[40rem]:hidden">{v ? (v.last_commit === null ? "no commits" : `last commit ${ago(v.last_commit, now)}`) : row.pushed_at !== null ? `pushed ${ago(row.pushed_at, now)}` : null}</span>
        </span>
      </th>
      <td className={`${CELL} hidden @min-[34rem]:table-cell`}>
        <Pill tone={TONES[status]}>{ORG_STATUS_WORDS[status]}</Pill>
        {!v && row.built && <span className="mt-1 block type-caption">its Report is not yours to read</span>}
      </td>
      <td className={`${CELL} hidden text-end @min-[44rem]:table-cell`}>{v ? grouped(v.maintainers.length) : "—"}</td>
      <td className={`${CELL} hidden text-end @min-[52rem]:table-cell`}>{!v || v.bus_factor === null ? "—" : grouped(v.bus_factor)}</td>
      <td className={`${CELL} hidden text-end @min-[60rem]:table-cell`} title="The share of the last year's changes to code files that the busiest 20% of them took">
        {concentration === null ? "—" : `${Math.round(concentration * 100)}%`}
      </td>
      <td className={`${CELL} hidden text-end @min-[60rem]:table-cell`} title="The share of code lines whose main owner has had no commit in a year">
        {gone === null ? "—" : `${Math.round(gone * 100)}%`}
      </td>
      <td className={`${CELL} text-end`}>{commits === null ? "—" : grouped(commits)}</td>
      <td className={`${CELL} hidden pe-5 text-end whitespace-nowrap @min-[40rem]:table-cell`}>{last}</td>
    </tr>
  );
}

function Who({ login, name }: { login: string | null; name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {login ? (
        <Face login={login} name={name} size={24} />
      ) : (
        <span aria-hidden className="grid size-6 flex-none place-items-center rounded-full bg-sunken type-micro font-semibold text-secondary">
          {name.trim().charAt(0).toUpperCase() || "?"}
        </span>
      )}
      <span className="flex min-w-0 flex-col">
        <span className="max-w-40 truncate type-ui text-primary">
          <bdi>{login ?? name}</bdi>
        </span>
      </span>
    </span>
  );
}

function level(n: number, most: number): number {
  if (n <= 0 || most <= 0) return 0;
  return Math.max(1, Math.ceil((Math.log1p(n) / Math.log1p(most)) * 4));
}

function WhoWorksWhere({ matrix }: { matrix: Matrix }) {
  const most = Math.max(0, ...matrix.counts.flat());
  const left = [matrix.morePeople > 0 ? many(matrix.morePeople, "more person", "more people") : null, matrix.moreRepos > 0 ? many(matrix.moreRepos, "more repository", "more repositories") : null].filter(Boolean);
  return (
    <Panel
      padding={0}
      title="Who works where"
      description={`Commits in the last 90 days, by person and repository: the busiest people by login, else by name${left.length > 0 ? `; ${left.join(" and ")} with commits are left out` : ""}.`}
    >
      {matrix.people.length === 0 ? (
        <p className="m-0 px-5 pb-5 type-description text-secondary">Nobody made a commit in the last 90 days to a repository here that has a Report.</p>
      ) : (
        <div className="max-h-[36rem] min-w-0 overflow-auto border-t border-line" role="region" aria-label="Who works where" tabIndex={0}>
          <table className="border-separate border-spacing-0 type-ui tnum">
            <caption className="sr-only">Commits in the last 90 days by person and repository</caption>
            <thead>
              <tr>
                <th scope="col" className="sticky start-0 top-0 z-2 border-b border-separator bg-surface px-4 py-2 text-start align-bottom type-caption font-medium">
                  Person
                </th>
                {matrix.repos.map((r) => (
                  <th key={r.key} scope="col" className="sticky top-0 z-1 border-b border-separator bg-surface px-1 pb-2 align-bottom font-normal">
                    <span className="mx-auto block max-h-28 truncate type-caption text-primary [writing-mode:vertical-rl] rotate-180" title={r.name}>
                      {r.name}
                    </span>
                  </th>
                ))}
                <th scope="col" className="sticky top-0 z-1 border-b border-separator bg-surface px-4 py-2 text-end align-bottom type-caption font-medium">
                  All
                </th>
              </tr>
            </thead>
            <tbody>
              {matrix.people.map((p, i) => (
                <tr key={p.key}>
                  <th scope="row" className="sticky start-0 z-1 border-b border-separator bg-surface px-4 py-1.5 text-start font-normal">
                    <Who login={p.login} name={p.name} />
                  </th>
                  {matrix.repos.map((r, j) => {
                    const n = matrix.counts[i]?.[j] ?? 0;
                    const l = level(n, most);
                    return (
                      <td key={r.key} className="border-b border-separator p-0.5 text-center" title={n > 0 ? `${p.login ?? p.name}: ${many(n, "commit", "commits")} to ${r.name}` : undefined}>
                        <span className={`grid h-8 min-w-9 place-items-center rounded-sm type-caption font-medium ${l >= 3 ? "" : "text-primary"}`} style={{ background: n > 0 ? heat(l) : undefined, color: l >= 3 ? "var(--surface)" : undefined }}>
                          {n > 0 ? grouped(n) : <span className="sr-only">0</span>}
                        </span>
                      </td>
                    );
                  })}
                  <td className="border-b border-separator px-4 text-end font-medium">{grouped(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/** What the Org view shows while its repositories are on their way. */
export function OrgSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-gutter" aria-hidden>
      <div className="grid grid-cols-2 gap-px overflow-hidden surface sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 p-5">
            <Skeleton height={28} width="45%" radius={2} index={i} />
            <Skeleton height={14} width="70%" radius={1} index={i} />
          </div>
        ))}
      </div>
      <Skeleton height={36} width="min(36rem, 100%)" radius={2} />
      <PanelSkeleton title="Repositories" height={420} />
      <PanelSkeleton title="Who works where" height={280} />
    </div>
  );
}
