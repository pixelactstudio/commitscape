import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import {
  Building2,
  ChevronRight,
  GitPullRequest,
  ListChecks,
  Lock,
  Play,
  ShieldAlert,
  UserX,
  Users,
  type LucideProps,
} from "lucide-react";
import type { Finding, FindingKind, Org, OrgRow } from "@commitscape/data";
import { compact, duration, grouped, many } from "../format";
import { Avatar, Badge, Fact, Legend, PersonCell, Swatch, Language, cx } from "../sheet/atoms";
import { Button, MoreLink, Segmented } from "../sheet/controls";
import { Cell, Columns, Col, Hero, Ledger, Rows, SecHead, Section, Th, Tr } from "../sheet/layout";
import { Meter, Spark } from "../sheet/marks";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { monthLabel, TimeColumns, type Bar } from "../sheet/chart";
import { Tooltip } from "../charts/Tip";
import { repoTone, type Mark } from "../sheet/tones";
import { whoWorksWhere } from "./matrix";
import {
  DEFAULT_ORDER,
  ORG_SHOW_WORDS,
  ORG_SHOWS,
  orgCounts,
  orgRows,
  orgStatusOf,
  statusCounts,
  goneOf,
  type OrgOrder,
  type OrgShow,
  type OrgSort,
  type OrgStatus,
} from "./model";

const DAY = 86_400;
const PAGE = 10;
const PEOPLE_PAGE = 6;
const FINDINGS_PAGE = 6;
const TOP = 3;

export type OrgSpan = "30d" | "90d" | "1y" | "all";

const SPAN_MONTHS: Record<OrgSpan, number> = { "30d": 1, "90d": 3, "1y": 12, all: 24 };

const SPAN_WORDS: Record<OrgSpan, string> = {
  "30d": "this month",
  "90d": "the last 3 months",
  "1y": "the last 12 months",
  all: "the last 24 months",
};

export type OrgExtras = {
  languages?: Record<string, string | null>;
  building?: readonly string[];
  worth?: Finding[] | null;
  viewer?: string | null;
};

type Props = OrgExtras & {
  org: Org;
  span?: OrgSpan;
  order?: OrgOrder;
  onOrder?: (next: OrgOrder) => void;
  href?: (row: OrgRow) => string | null;
  onBuild?: (row: OrgRow) => void;
  onBuildAll?: () => void;
  buildingAll?: boolean;
};

const keyOf = (r: OrgRow) => r.remote ?? r.name;

function ago(at: number, now: number): string {
  const days = Math.floor((now - at) / DAY);
  if (days <= 0) return "today";
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)} mo ago`;
  const d = new Date(at * 1000);
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function windowCommits(row: OrgRow, span: OrgSpan): number | null {
  const months = row.vitals?.months ?? [];
  if (!row.vitals) return null;
  if (span === "90d") return row.vitals.trend.commits;
  return months.slice(-SPAN_MONTHS[span]).reduce((n, m) => n + m.commits, 0);
}

/** An organisation's or a person's repositories: the hero (how many in each Status beside commits a month across them), every repository with its Vitals, who keeps them going, and what is worth a look. */
export function OrgView({
  org,
  span = "1y",
  order,
  onOrder,
  href,
  onBuild,
  onBuildAll,
  buildingAll = false,
  languages = {},
  building = [],
  worth,
  viewer = null,
}: Props) {
  const [own, setOwn] = useState(DEFAULT_ORDER);
  const current = order ?? own;
  const set = onOrder ?? setOwn;
  const read = org.rows.filter((r) => r.vitals);
  const queued = new Set(building.map((b) => b.toLowerCase()));
  if (org.rows.length === 0)
    return (
      <Section last>
        <Col>
          <SecHead title="Repositories" />
          <SectionState
            icon={Building2}
            title="No repositories"
            text={`GitHub lists no repositories for ${org.owner} that you may see.`}
          />
        </Col>
      </Section>
    );
  const sparse = read.length < 2 && read.length < org.rows.length;
  return (
    <>
      {sparse ? (
        <NotBuiltHero org={org} queued={queued} onBuildAll={onBuildAll} buildingAll={buildingAll} />
      ) : (
        <OrgHero org={org} span={span} />
      )}
      <Repositories
        org={org}
        span={span}
        order={current}
        onOrder={set}
        href={href}
        onBuild={onBuild}
        languages={languages}
        queued={queued}
      />
      <Section last>
        <Columns>
          <Col w={560}>
            <Maintainers org={org} viewer={viewer} />
          </Col>
          <Col>
            <WorthALook worth={worth} count={org.rows.length} built={read.length} />
          </Col>
        </Columns>
      </Section>
    </>
  );
}

type Split = { key: string; label: string; tone: Mark; rows: OrgRow[] };

function splitOf(rows: OrgRow[]): Split[] {
  const ranked = rows
    .map((r) => ({ r, n: (r.vitals?.months ?? []).reduce((s, m) => s + m.commits, 0) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.r.name.localeCompare(b.r.name));
  const top = ranked
    .slice(0, TOP)
    .map(({ r }): Split => ({ key: keyOf(r), label: r.name, tone: repoTone(keyOf(r)), rows: [r] }));
  const rest = ranked.slice(TOP).map((x) => x.r);
  if (rest.length > 0)
    top.push({ key: "rest", label: `the other ${grouped(rest.length)}`, tone: "past", rows: rest });
  return top;
}

function monthsOf(rows: OrgRow[]): number[] {
  const starts = new Set<number>();
  for (const r of rows) for (const m of r.vitals?.months ?? []) starts.add(m.start);
  return [...starts].sort((a, b) => a - b).slice(-24);
}

const faded = (tone: Mark) =>
  `color-mix(in srgb, ${tone === "past" ? "var(--data-past)" : `var(--cat-${tone})`} 38%, transparent)`;

function OrgHero({ org, span }: { org: Org; span: OrgSpan }) {
  const [measure, setMeasure] = useState<"commits" | "people">("commits");
  const read = org.rows.filter((r) => r.vitals);
  const counts = statusCounts(org);
  const split = useMemo(() => splitOf(read), [read]);
  const starts = useMemo(() => monthsOf(read), [read]);
  const matrix = useMemo(() => whoWorksWhere(org.rows), [org.rows]);
  const peopleActive = matrix.people.length + matrix.morePeople;
  const inRepos = org.rows.filter((r) => r.people.length > 0).length;
  const solid = SPAN_MONTHS[span];
  const bars: Bar[] = starts.map((start, i) => {
    const inWindow = i >= starts.length - solid;
    return {
      at: start,
      value: 0,
      parts: split.map((s) => {
        const value = s.rows.reduce(
          (n, r) => n + (r.vitals?.months.find((m) => m.start === start)?.[measure] ?? 0),
          0,
        );
        return inWindow ? { value, tone: s.tone } : { value, colour: faded(s.tone) };
      }),
    };
  });
  for (const b of bars) b.value = (b.parts ?? []).reduce((n, p) => n + p.value, 0);
  const unread = counts.unread;
  const last = starts.at(-1);
  const label = org.owner;
  return (
    <Hero
      ledger={
        <Ledger
          label="Repositories"
          figure={
            <span className="inline-flex items-baseline gap-2.5">
              {grouped(org.rows.length)}
              <span className="t-body font-normal tracking-normal text-ink-3">in {label}</span>
            </span>
          }
          rows={[
            { label: "Active", value: grouped(counts.active) },
            { label: "Quiet", value: grouped(counts.quiet), aux: "no Maintainer" },
            { label: "Abandoned", value: grouped(counts.abandoned), aux: "no commit in a year" },
            { label: "Archived", value: grouped(counts.archived) },
            {
              label: "People Active",
              value: grouped(peopleActive),
              aux: `in ${grouped(inRepos)}`,
              explain:
                "People with commits in the last 90 days, each counted once across the repositories.",
            },
          ]}
        />
      }
      head={
        <SecHead
          title={`Commits across ${label}`}
          sub={`A month each${starts.length > 1 ? `, the last ${starts.length} months` : ""}, from ${grouped(read.length)} of ${grouped(org.rows.length)} repositories. ${measure === "people" ? "People are counted in each repository they worked in. " : ""}The Window is solid.`}
          right={
            <Segmented
              label="Measure"
              value={measure}
              onChange={setMeasure}
              options={[
                { value: "commits", label: "Commits" },
                { value: "people", label: "People" },
              ]}
            />
          }
        />
      }
      chart={
        starts.length > 0 && last !== undefined ? (
          <TimeColumns
            bars={bars}
            from={starts[0] ?? last}
            to={last + 31 * DAY}
            height={198}
            label={`${measure === "commits" ? "Commits" : "People"} a month across ${label}`}
            tip={(b) => (
              <Tooltip
                title={monthLabel(b.at, true)}
                rows={split
                  .map((x, i) => ({
                    label: x.label,
                    value: grouped(b.parts?.[i]?.value ?? 0),
                    tone: x.tone,
                  }))
                  .filter((_, i) => (b.parts?.[i]?.value ?? 0) > 0)
                  .slice(0, 5)}
              />
            )}
          />
        ) : (
          <SectionState
            title="No commits in 24 months"
            text="None of the built repositories has a commit in the last two years."
            minHeight={198}
          />
        )
      }
      foot={<Legend items={split.map((s) => ({ label: s.label, tone: s.tone }))} />}
      footRight={
        unread > 0 ? (
          <Fact
            label="Not built yet"
            value={grouped(unread)}
            aux={unread === 1 ? "repository" : "repositories"}
          />
        ) : undefined
      }
    />
  );
}

function NotBuiltHero({
  org,
  queued,
  onBuildAll,
  buildingAll,
}: {
  org: Org;
  queued: Set<string>;
  onBuildAll?: () => void;
  buildingAll: boolean;
}) {
  const read = org.rows.filter((r) => r.vitals);
  const unread = org.rows.filter((r) => !r.built && !r.archived);
  const inQueue = org.rows.filter((r) => queued.has(keyOf(r).toLowerCase()));
  const waiting = unread.filter((r) => !queued.has(keyOf(r).toLowerCase()));
  const people = new Set(read.flatMap((r) => r.people.map((p) => p.person.login ?? p.person.name)))
    .size;
  const privates = org.rows.filter((r) => r.private).length;
  const names = (rows: OrgRow[]) => (rows.length === 1 ? rows[0]?.name : undefined);
  return (
    <Hero
      ledger={
        <Ledger
          label="Repositories"
          figure={
            <span className="inline-flex items-baseline gap-2.5">
              {grouped(org.rows.length)}
              <span className="t-body font-normal tracking-normal text-ink-3">in {org.owner}</span>
            </span>
          }
          rows={[
            { label: "Built", value: grouped(read.length), aux: names(read) },
            { label: "In the queue", value: grouped(inQueue.length), aux: names(inQueue) },
            { label: "Not built", value: grouped(waiting.length) },
            {
              label: "People",
              value: grouped(people),
              aux: read.length === 1 ? `in ${read[0]?.name}` : "in 90 days",
            },
            {
              label: "Private",
              value: grouped(privates),
              aux: privates > 0 ? "through the GitHub App" : undefined,
            },
          ]}
        />
      }
      head={
        <SecHead title={`Commits across ${org.owner}`} sub="A month each, the last 24 months." />
      }
      chart={
        <SectionState
          icon={Building2}
          title="Not built yet"
          text={`${org.owner} fills in as its repositories are built: ${grouped(read.length)} of ${grouped(org.rows.length)} so far. Each takes a few minutes.`}
          action={
            onBuildAll && waiting.length > 0 && !buildingAll
              ? {
                  label:
                    waiting.length === unread.length
                      ? `Build all ${grouped(waiting.length)}`
                      : `Build the other ${grouped(waiting.length)}`,
                  onClick: onBuildAll,
                }
              : undefined
          }
          minHeight={198}
        />
      }
      foot={
        inQueue[0] ? (
          <Fact
            label="Queue"
            value={`${inQueue[0].name} next`}
            aux={inQueue.length > 1 ? `${grouped(inQueue.length - 1)} after it` : undefined}
          />
        ) : (
          <Fact label="Queue" value="empty" />
        )
      }
    />
  );
}

const STATUS_BADGE: Record<OrgStatus, { tone?: Mark; outline?: boolean }> = {
  active: { tone: "active" },
  quiet: { tone: "quiet" },
  abandoned: { outline: true },
  archived: { outline: true },
  unread: { outline: true },
};

const WIDTH = {
  repo: 180,
  status: 120,
  spark: 112,
  commits: 70,
  maint: 112,
  bus: 70,
  elephant: 80,
  gap: 80,
  gone: 96,
  last: 72,
};

function SortHead({
  label,
  sort,
  order,
  onOrder,
  w,
  num = false,
  className,
}: {
  label: string;
  sort: OrgSort;
  order: OrgOrder;
  onOrder: (o: OrgOrder) => void;
  w: number;
  num?: boolean;
  className?: string;
}) {
  const on = order.sort === sort;
  return (
    <Cell w={w} num={num} className={className}>
      <button
        type="button"
        aria-sort={on ? (order.down ? "descending" : "ascending") : undefined}
        onClick={() => onOrder({ ...order, sort, down: on ? !order.down : sort !== "name" })}
        className={cx("plain-button t-th hover:text-ink", on ? "text-ink-2" : "text-ink-3")}
      >
        {label}
        {on && sort !== DEFAULT_ORDER.sort && <span aria-hidden>{order.down ? " ↓" : " ↑"}</span>}
      </button>
    </Cell>
  );
}

function Repositories({
  org,
  span,
  order,
  onOrder,
  href,
  onBuild,
  languages,
  queued,
}: {
  org: Org;
  span: OrgSpan;
  order: OrgOrder;
  onOrder: (o: OrgOrder) => void;
  href?: (row: OrgRow) => string | null;
  onBuild?: (row: OrgRow) => void;
  languages: Record<string, string | null>;
  queued: Set<string>;
}) {
  const [all, setAll] = useState(false);
  const counts = orgCounts(org);
  const rows = orgRows(org, order);
  const shown = all ? rows : rows.slice(0, PAGE);
  const sub = org.rows.some((r) => r.vitals)
    ? `Each with its Vitals. Commits in ${SPAN_WORDS[span]}; Gone: code lines whose main owner made no commit in a year.`
    : "Each with its Vitals once it is built.";
  return (
    <Section className="lg:flex-col! lg:gap-4!" label="Repositories">
      <SecHead
        title="Repositories"
        sub={sub}
        right={
          org.rows.length > 1 ? (
            <Segmented
              label="Show"
              value={order.show}
              onChange={(show: OrgShow) => onOrder({ ...order, show })}
              options={ORG_SHOWS.map((s) => ({
                value: s,
                label: ORG_SHOW_WORDS[s],
                count: grouped(counts[s]),
                disabled: s !== "all" && counts[s] === 0,
              }))}
            />
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <SectionState
          title={`No ${ORG_SHOW_WORDS[order.show].toLowerCase()} repositories`}
          action={{ label: "Show all", onClick: () => onOrder({ ...order, show: "all" }) }}
        />
      ) : (
        <div className="flex w-full flex-col">
          <Th>
            <SortHead
              label="Repository"
              sort="name"
              order={order}
              onOrder={onOrder}
              w={WIDTH.repo}
              className="flex-1 sm:flex-none"
            />
            <Cell w={WIDTH.status} className="hidden sm:flex">
              Status
            </Cell>
            <Cell w={WIDTH.spark} className="hidden lg:flex">
              A month each
            </Cell>
            <SortHead
              label="Commits"
              sort="commits"
              order={order}
              onOrder={onOrder}
              w={WIDTH.commits}
              num
            />
            <SortHead
              label="Maintainers"
              sort="maintainers"
              order={order}
              onOrder={onOrder}
              w={WIDTH.maint}
              className="hidden lg:flex"
            />
            <SortHead
              label="Bus Factor"
              sort="bus"
              order={order}
              onOrder={onOrder}
              w={WIDTH.bus}
              num
              className="hidden md:flex"
            />
            <SortHead
              label="Elephant"
              sort="elephant"
              order={order}
              onOrder={onOrder}
              w={WIDTH.elephant}
              num
              className="hidden xl:flex"
            />
            <Cell w={WIDTH.gap} num className="hidden xl:flex">
              Release gap
            </Cell>
            <SortHead
              label="Gone"
              sort="gone"
              order={order}
              onOrder={onOrder}
              w={WIDTH.gone}
              num
              className="hidden md:flex"
            />
            <span className="hidden flex-1 sm:block" />
            <SortHead
              label="Last commit"
              sort="last"
              order={order}
              onOrder={onOrder}
              w={WIDTH.last}
              num
              className="hidden sm:flex"
            />
          </Th>
          <Rows className="border-t border-rule">
            {shown.map((r) => (
              <RepoRow
                key={keyOf(r)}
                row={r}
                now={org.read_at}
                span={span}
                href={href?.(r) ?? null}
                onBuild={onBuild}
                language={languages[r.remote ?? ""] ?? null}
                queued={queued.has(keyOf(r).toLowerCase())}
              />
            ))}
            {rows.length > PAGE && (
              <Tr small>
                <span className="t-small text-ink-3">
                  {all
                    ? `All ${grouped(rows.length)} shown`
                    : `${many(rows.length - PAGE, "more repository", "more repositories")}`}
                </span>
                <span className="flex-1" />
                <MoreLink onClick={() => setAll((a) => !a)}>
                  {all ? "Fewer" : `All ${grouped(rows.length)}`}
                </MoreLink>
              </Tr>
            )}
          </Rows>
        </div>
      )}
    </Section>
  );
}

function NameCell({ row, language }: { row: OrgRow; language: string | null }) {
  return (
    <span className="flex min-w-0 items-start gap-2.5">
      <span className="flex h-5 items-center">
        <Swatch tone={row.vitals ? repoTone(keyOf(row)) : "mist"} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate t-body-m text-ink">{row.name}</span>
          {row.private && <Lock size={12} aria-label="Private" className="shrink-0 text-ink-3" />}
        </span>
        {language ? (
          <Language name={language} className="t-small text-ink-2" />
        ) : row.vitals ? (
          <span className="t-small text-ink-3">{compact(row.vitals.code_lines)} code lines</span>
        ) : null}
      </span>
    </span>
  );
}

function Faces({ row }: { row: OrgRow }) {
  const m = row.vitals?.maintainers ?? [];
  if (m.length === 0) return <span className="t-small text-ink-3">none</span>;
  return (
    <span
      className="flex items-center gap-2"
      title={m.map((p) => p.person.login ?? p.person.name).join(", ")}
    >
      <span className="flex items-center gap-[3px]">
        {m.slice(0, 3).map((p) => (
          <Avatar key={p.person.id} login={p.person.login} name={p.person.name} size={16} />
        ))}
      </span>
      {m.length > 3 && <span className="t-small text-ink-3">+{grouped(m.length - 3)}</span>}
    </span>
  );
}

function RepoRow({
  row,
  now,
  span,
  href,
  onBuild,
  language,
  queued,
}: {
  row: OrgRow;
  now: number;
  span: OrgSpan;
  href: string | null;
  onBuild?: (row: OrgRow) => void;
  language: string | null;
  queued: boolean;
}) {
  const status = orgStatusOf(row);
  const v = row.vitals;
  const badge = STATUS_BADGE[status];
  const statusWord =
    status === "unread"
      ? queued
        ? "Queued"
        : row.built
          ? "Not yours to read"
          : "Not built"
      : status === "abandoned"
        ? "Abandoned"
        : status === "archived"
          ? "Archived"
          : status === "active"
            ? "Active"
            : "Quiet";
  if (!v)
    return (
      <Tr className="min-h-[52px]">
        <Cell w={WIDTH.repo} className="flex-1 sm:flex-none">
          <NameCell row={row} language={language} />
        </Cell>
        <Cell w={WIDTH.status} className="hidden sm:flex">
          {status === "quiet" || status === "abandoned" ? (
            <Badge {...badge}>{statusWord}</Badge>
          ) : (
            <span className="t-body text-ink-2">{statusWord}</span>
          )}
        </Cell>
        <span className="hidden min-w-0 flex-1 truncate t-small text-ink-3 sm:block">
          {queued
            ? "In the queue: its Vitals show once it is built"
            : row.built
              ? "Its Report is not yours to read"
              : row.archived
                ? "Archived on GitHub"
                : "Not built yet: its Vitals show once it is"}
        </span>
        {!row.built && !row.archived && onBuild && (
          <Button size="sm" icon={Play} onClick={() => onBuild(row)} disabled={queued}>
            {queued ? "Queued" : "Build"}
          </Button>
        )}
      </Tr>
    );
  const commits = windowCommits(row, span);
  const gone = goneOf(row);
  const months = v.months.slice(-13).map((m) => m.commits);
  const gap = v.releases.typical_gap_days;
  const content: ReactNode = (
    <>
      <Cell w={WIDTH.repo} className="flex-1 sm:flex-none">
        <NameCell row={row} language={language} />
      </Cell>
      <Cell w={WIDTH.status} className="hidden sm:flex">
        {status === "quiet" || status === "abandoned" ? (
          <Badge {...badge}>{statusWord}</Badge>
        ) : (
          <span className="t-body text-ink-2">{statusWord}</span>
        )}
      </Cell>
      <Cell w={WIDTH.spark} className="hidden lg:flex">
        {months.length > 0 ? (
          <Spark
            values={months}
            width={104}
            tone={status === "active" ? "brand" : "past"}
            colour={status === "active" ? "var(--data-soft)" : undefined}
            past={Math.max(0, months.length - SPAN_MONTHS[span])}
            label={`Commits a month, ${row.name}`}
          />
        ) : (
          <span className="t-small text-ink-4">–</span>
        )}
      </Cell>
      <Cell w={WIDTH.commits} num className="t-body text-ink">
        {commits === null || commits === 0 ? (
          <span className="text-ink-4">—</span>
        ) : (
          grouped(commits)
        )}
      </Cell>
      <Cell w={WIDTH.maint} className="hidden lg:flex">
        <Faces row={row} />
      </Cell>
      <Cell w={WIDTH.bus} num className="hidden t-body text-ink md:flex">
        {v.bus_factor === null ? <span className="text-ink-4">—</span> : grouped(v.bus_factor)}
      </Cell>
      <Cell w={WIDTH.elephant} num className="hidden t-body text-ink xl:flex">
        {row.elephant === undefined ? <span className="text-ink-4">—</span> : grouped(row.elephant)}
      </Cell>
      <Cell w={WIDTH.gap} num className="hidden t-body text-ink-2 xl:flex">
        {gap === null ? <span className="text-ink-4">—</span> : duration(gap)}
      </Cell>
      <Cell w={WIDTH.gone} num className="hidden gap-2 md:flex">
        {gone === null ? (
          <span className="t-body text-ink-4">—</span>
        ) : (
          <>
            <Meter value={gone} tone="gone" width={40} />
            <span className="w-8 text-end t-body text-ink-2">{Math.round(gone * 100)}%</span>
          </>
        )}
      </Cell>
      <span className="hidden flex-1 sm:block" />
      <Cell w={WIDTH.last} num className="hidden t-small text-ink-3 sm:flex">
        {v.last_commit === null ? "never" : ago(v.last_commit, now)}
      </Cell>
    </>
  );
  return href ? (
    <Tr href={href} className="min-h-[52px]">
      {content}
    </Tr>
  ) : (
    <Tr className="min-h-[52px]">{content}</Tr>
  );
}

type Keeper = { key: string; login: string | null; name: string; repos: string[]; commits: number };

function keepersOf(org: Org): Keeper[] {
  const by = new Map<string, Keeper>();
  for (const r of org.rows)
    for (const m of r.vitals?.maintainers ?? []) {
      const key = m.person.login
        ? `@${m.person.login.toLowerCase()}`
        : `~${m.person.name.toLowerCase()}`;
      const k = by.get(key) ?? {
        key,
        login: m.person.login,
        name: m.person.name,
        repos: [],
        commits: 0,
      };
      k.repos.push(r.name);
      k.commits += m.commits;
      by.set(key, k);
    }
  return [...by.values()].sort(
    (a, b) =>
      b.repos.length - a.repos.length || b.commits - a.commits || a.name.localeCompare(b.name),
  );
}

function Maintainers({ org, viewer }: { org: Org; viewer: string | null }) {
  const [all, setAll] = useState(false);
  const keepers = useMemo(() => keepersOf(org), [org]);
  const built = org.rows.filter((r) => r.vitals).length;
  const shown = all ? keepers : keepers.slice(0, PEOPLE_PAGE);
  return (
    <>
      <SecHead
        title={`Who keeps ${org.owner} going`}
        sub="Maintainers: three or more commits in the last 90 days."
      />
      {built === 0 ? (
        <SectionState
          icon={Users}
          title="Not built yet"
          text={`Maintainers show once ${org.owner}'s repositories are built.`}
          minHeight={180}
        />
      ) : keepers.length === 0 ? (
        <SectionState
          icon={Users}
          title="Nobody keeps it going"
          text="No one made three commits in the last 90 days to a built repository here."
          minHeight={180}
        />
      ) : (
        <div className="flex w-full flex-col">
          <Th>
            <Cell grow>Person</Cell>
            <Cell w={90} num>
              Repositories
            </Cell>
            <Cell w={90} num>
              Commits, 90 days
            </Cell>
          </Th>
          <Rows className="border-t border-rule">
            {shown.map((k) => {
              const you = !!viewer && k.login?.toLowerCase() === viewer.toLowerCase();
              return (
                <Tr key={k.key} you={you} className="min-h-[52px]">
                  <Cell grow>
                    <PersonCell
                      login={k.login}
                      name={k.name}
                      size={24}
                      you={you}
                      href={k.login ? `/u/${encodeURIComponent(k.login)}` : undefined}
                      meta={k.repos.slice(0, 3).join(", ") + (k.repos.length > 3 ? ", …" : "")}
                    />
                  </Cell>
                  <Cell w={90} num className="t-body text-ink">
                    {grouped(k.repos.length)}
                  </Cell>
                  <Cell w={90} num className="t-body text-ink">
                    {grouped(k.commits)}
                  </Cell>
                </Tr>
              );
            })}
            {keepers.length > PEOPLE_PAGE && (
              <Tr small>
                <span className="t-small text-ink-3">
                  {all
                    ? `All ${grouped(keepers.length)} shown`
                    : many(keepers.length - PEOPLE_PAGE, "more Maintainer", "more Maintainers")}
                </span>
                <span className="flex-1" />
                <MoreLink onClick={() => setAll((a) => !a)}>
                  {all ? "Fewer" : `All ${grouped(keepers.length)}`}
                </MoreLink>
              </Tr>
            )}
          </Rows>
        </div>
      )}
    </>
  );
}

const FINDING_ICON: Record<FindingKind, ComponentType<LucideProps>> = {
  holder_gone: UserX,
  holder_quiet: UserX,
  one_person: Users,
  vulnerable: ShieldAlert,
  waiting_pulls: GitPullRequest,
  nobody_active: UserX,
};

const FINDING_TILE: Record<FindingKind, string> = {
  holder_gone: "bg-presence-gone-bg text-presence-gone-ink",
  holder_quiet: "bg-presence-quiet-bg text-presence-quiet-ink",
  one_person: "bg-presence-quiet-bg text-presence-quiet-ink",
  vulnerable: "bg-presence-gone-bg text-presence-gone-ink",
  waiting_pulls: "bg-presence-quiet-bg text-presence-quiet-ink",
  nobody_active: "bg-presence-gone-bg text-presence-gone-ink",
};

function WorthALook({
  worth,
  count,
  built,
}: {
  worth?: Finding[] | null;
  count: number;
  built: number;
}) {
  const [all, setAll] = useState(false);
  const list = worth ?? [];
  const shown = all ? list : list.slice(0, FINDINGS_PAGE);
  return (
    <>
      <SecHead
        title="Worth a look"
        sub={`Across the ${grouped(count)}, most pressing first.`}
        count={list.length > 0 ? list.length : undefined}
      />
      {built === 0 ? (
        <SectionState
          icon={ListChecks}
          title="Nothing to look at yet"
          text="Findings come from each repository's Vitals, People, Dependencies and pull requests once it is built."
          minHeight={180}
        />
      ) : worth === null ? (
        <SectionState
          kind="error"
          title="Could not read the findings"
          text="Each repository's Report was asked; one of them did not answer."
          minHeight={180}
        />
      ) : worth === undefined ? null : list.length === 0 ? (
        <SectionState
          kind="clear"
          title="Nothing needs a look"
          text="No repository rests on someone Gone, waits with no Maintainer, or uses a vulnerable package."
          minHeight={180}
        />
      ) : (
        <Rows label="Worth a look">
          {shown.map((f) => {
            const Icon = FINDING_ICON[f.kind];
            return (
              <a
                key={`${f.kind}:${f.repo}`}
                role="listitem"
                href={`/gh/${f.repo}?screen=${f.screen}`}
                className="group flex w-full items-start gap-3 rounded-md py-3 text-inherit no-underline"
              >
                <span
                  className={cx(
                    "grid size-8 shrink-0 place-items-center rounded-lg",
                    FINDING_TILE[f.kind],
                  )}
                >
                  <Icon size={16} strokeWidth={1.75} aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body-m text-ink group-hover:underline">{f.title}</span>
                  <span className="t-small text-ink-3 text-pretty">{f.why}</span>
                </span>
                <ChevronRight size={14} aria-hidden className="mt-2 shrink-0 text-ink-3" />
              </a>
            );
          })}
          {list.length > FINDINGS_PAGE && (
            <div className="flex h-9 items-center justify-between">
              <span className="t-small text-ink-3">
                {all
                  ? `All ${grouped(list.length)} shown`
                  : many(list.length - FINDINGS_PAGE, "more finding", "more findings")}
              </span>
              <MoreLink onClick={() => setAll((a) => !a)}>
                {all ? "Fewer" : `All ${grouped(list.length)}`}
              </MoreLink>
            </div>
          )}
        </Rows>
      )}
    </>
  );
}

/** What the Organisation screen shows while its repositories are on their way: the hero, rows, and the two lists below. */
export function OrgSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger />
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={220} h={16} />
          <SkelBars h={198} />
        </div>
      </div>
      <div className="h-px bg-rule" />
      <div className="flex flex-col gap-4 px-4 py-8 sm:px-sheet-pad">
        <Skel w={140} h={16} />
        <SkelRows n={8} />
      </div>
      <div className="h-px bg-rule" />
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <div className="flex flex-col gap-4 lg:w-[560px]">
          <Skel w={200} h={16} />
          <SkelRows n={5} />
        </div>
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={120} h={16} />
          <SkelRows n={4} avatar={false} />
        </div>
      </div>
    </div>
  );
}
