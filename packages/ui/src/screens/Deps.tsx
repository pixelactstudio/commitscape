import { useContext, useMemo } from "react";
import { Package, PackageOpen, History as HistoryIcon, Scale, X } from "lucide-react";
import {
  OVERVIEW_TOP,
  type DepCount,
  type DepPriority,
  type DepStatus,
  type Dependencies,
  type Dependency,
  type DepsHistory,
  type Overview,
} from "@commitscape/data";
import { useLazyData, useSection } from "../data";
import { ReportHrefContext, useNoReportHref, type ReportHref } from "../deps/links";
import {
  BEHIND_COLUMNS,
  behindColumn,
  behindWords,
  filterDeps,
  oldestOf,
  PRIORITY_WORDS,
  reasonWords,
  registriesRead,
  SEVERITY_WORDS,
  sortDeps,
  STATUS_ROWS,
  STATUS_WORDS,
  worstOf,
} from "../deps/model";
import { compact, date, grouped, many } from "../format";
import type { Route } from "../route";
import { Avatar, Badge, Fact, Legend, Swatch, cx, type LegendEntry } from "../sheet/atoms";
import { Segmented } from "../sheet/controls";
import { DataTable, type DataColumn } from "../sheet/DataTable";
import { Col, Hero, Ledger, RuleV, Rows, Section, SecHead } from "../sheet/layout";
import { UsedBySection } from "../signals/SignalsSection";
import { niceMax, useChartWidth } from "../sheet/chart";
import { Skel, SkelLedger, SkelRows, SectionState } from "../sheet/states";
import { fill, type Mark, type Tone } from "../sheet/tones";
import { useRepo } from "../story/context";
import { useReload } from "./reload";
import type { ScreenProps } from "./props";
import { TipMark, Tooltip } from "../charts/Tip";
import { Donut } from "../charts/Donut";

const DAY = 86_400;

const SHOWN: readonly DepPriority[] = ["act", "plan", "watch"];

const WINDOW_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

const LICENCE_TONES: Record<string, Tone> = {
  mit: "blue",
  "apache-2.0": "teal",
  isc: "orchid",
  "bsd-3-clause": "slate",
  "bsd-2-clause": "slate",
  "mpl-2.0": "orange",
  "0bsd": "sky",
  unlicense: "pink",
  unknown: "mist",
};

const SPARE: readonly Tone[] = ["pink", "orange", "sky", "violet"];

function licenceTone(key: string): Tone {
  const known = LICENCE_TONES[key.toLowerCase()];
  if (known) return known;
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length] ?? "pink";
}

const count = (list: readonly DepCount[], key: string) =>
  list.find((c) => c.key === key)?.count ?? 0;

function age(days: number): string {
  if (days < 45) return many(Math.max(1, Math.round(days)), "day", "days");
  if (days < 365) return many(Math.round(days / 30.4), "month", "months");
  const years = Math.floor(days / 365.25);
  const months = Math.round((days - years * 365.25) / 30.4);
  return months > 0 && months < 12 ? `${years}y ${months}m` : `${years}y`;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function when(at: number, anchor: number): string {
  const d = new Date(at * 1000);
  const a = new Date(anchor * 1000);
  if (anchor - at < 300 * DAY && d.getUTCFullYear() === a.getUTCFullYear())
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Every direct dependency in the manifests at HEAD: what to act on, how far behind each is against how its upstream is doing, the reason for its priority, the manifests' history and the licences. */
export function DepsScreen({ meta, route, go, params }: ScreenProps) {
  const { data, error, gathering, missing } = useSection<Dependencies>("/api/deps", {});
  const reload = useReload();
  if (gathering)
    return (
      <DepsLoading note="Asking the package registries, OSV and GitHub about its dependencies. The screen fills in by itself." />
    );
  if (error)
    return (
      <Whole
        kind="error"
        title="The dependencies could not be read"
        text={error}
        onRetry={reload}
      />
    );
  if (missing || !data)
    return (
      <Whole
        kind="empty"
        title="This Report was written without them"
        text="Dependencies are read from the package registries and GitHub when a Report is shared. Share it again without --offline to add them."
      />
    );
  if (!("summary" in data) || !("history" in data))
    return (
      <Whole
        kind="empty"
        title="Read by an older commitscape"
        text="These dependencies were read before priorities and the manifests’ history were. A hosted Report reads them again within a day."
      />
    );
  if (data.packages.length === 0) return <NoManifests deps={data} />;
  return (
    <DepsView
      deps={data}
      anchor={meta.anchor}
      route={route}
      go={go}
      span={WINDOW_DAYS[params.window ?? ""] ?? null}
    />
  );
}

function Whole({
  kind,
  title,
  text,
  onRetry,
}: {
  kind: "empty" | "error";
  title: string;
  text: string;
  onRetry?: () => void;
}) {
  return (
    <Section last label="Dependencies">
      <SectionState
        kind={kind}
        icon={kind === "empty" ? PackageOpen : undefined}
        title={title}
        text={text}
        action={onRetry ? { label: "Try again", onClick: onRetry } : undefined}
        minHeight={320}
      />
    </Section>
  );
}

function DepsView({
  deps,
  anchor,
  route,
  go,
  span,
}: {
  deps: Dependencies;
  anchor: number;
  route: Route;
  go: ScreenProps["go"];
  span: number | null;
}) {
  const runtime = route.use === "runtime";
  const used = useMemo(
    () => (runtime ? deps.packages.filter((d) => !d.dev) : deps.packages),
    [deps, runtime],
  );
  return (
    <>
      <DepsHero deps={deps} used={used} runtime={runtime} route={route} go={go} />
      <ByPriority deps={deps} used={used} anchor={anchor} route={route} go={go} />
      <Section label="Manifest history and licences">
        <Col w={600}>
          <ManifestHistory history={deps.history} anchor={anchor} span={span} />
        </Col>
        <RuleV />
        <Col className="gap-8">
          <WhoBumps history={deps.history} />
          <Licences deps={deps} />
        </Col>
      </Section>
      <UsedBySection last />
    </>
  );
}

function DepsHero({
  deps,
  used,
  runtime,
  route,
  go,
}: {
  deps: Dependencies;
  used: readonly Dependency[];
  runtime: boolean;
  route: Route;
  go: ScreenProps["go"];
}) {
  const s = deps.summary;
  const registries = registriesRead(deps.packages);
  const severe = count(s.by_severity, "critical") + count(s.by_severity, "high");
  const licences = s.licences.filter((l) => l.key !== "unknown");
  const unknownLicences = count(s.licences, "unknown");
  const unplaced = used.filter((d) => behindColumn(d) === null).length;
  const oldest = oldestOf(used);
  const legend: LegendEntry[] = [...SHOWN, "fine" as const].map((p) => ({
    label: PRIORITY_WORDS[p].title,
    tone: PRIORITY_WORDS[p].tone,
    shape: "dot" as const,
  }));
  legend.push({ label: "Vulnerable", tone: "gone", shape: "ring" });
  return (
    <Hero
      ledger={
        <Ledger
          label="To act on"
          figure={
            <span className="inline-flex items-baseline gap-2">
              {grouped(count(s.by_priority, "act"))}
              <span className="t-body tracking-normal text-ink-3">{`of ${grouped(s.total)} direct`}</span>
            </span>
          }
          rows={[
            { label: "Plan", value: grouped(count(s.by_priority, "plan")) },
            { label: "Watch", value: grouped(count(s.by_priority, "watch")) },
            { label: "Fine", value: grouped(count(s.by_priority, "fine")) },
            {
              label: "Vulnerable",
              value: deps.osv === "read" ? grouped(s.vulnerable) : "–",
              aux:
                deps.osv !== "read"
                  ? "OSV not read"
                  : severe > 0
                    ? `${grouped(severe)} high`
                    : undefined,
              explain: "Dependencies whose version in use has an OSV advisory",
            },
            { label: "A major behind", value: grouped(count(s.by_behind, "major")) },
            {
              label: "Bumped by bots",
              value: deps.history.read ? grouped(deps.history.bot_bumps_year) : "–",
              aux: deps.history.read
                ? `of ${grouped(deps.history.bumps_year)} in a year`
                : undefined,
            },
            {
              label: "Licences",
              value: registries ? grouped(licences.length) : "–",
              aux:
                registries && unknownLicences > 0
                  ? `${grouped(unknownLicences)} unknown`
                  : undefined,
            },
          ]}
        />
      }
      head={
        <SecHead
          title="How far behind, and who keeps them"
          sub={`Every direct dependency by how far behind upstream it is and how upstream is doing.${unplaced > 0 ? ` ${many(unplaced, "has", "have")} no known versions and ${unplaced === 1 ? "is" : "are"} left out.` : ""}${s.unanswered > 0 ? ` ${many(s.unanswered, "got", "got")} no answer from ${s.unanswered === 1 ? "its" : "their"} registry or GitHub, so more may need action.` : ""}`}
          right={
            <Segmented
              label="Which dependencies"
              value={runtime ? "runtime" : "all"}
              options={[
                { value: "all", label: "Runtime and dev" },
                { value: "runtime", label: "Runtime" },
              ]}
              onChange={(v) => go({ use: v === "all" ? undefined : v, page: undefined }, true)}
            />
          }
        />
      }
      chart={
        registries ? (
          <Matrix
            packages={used}
            status={route.status}
            level={route.level}
            onCell={(status, level) => {
              const same = route.status === status && route.level === level;
              go(
                same
                  ? { status: undefined, level: undefined, page: undefined }
                  : { status, level, prio: undefined, page: undefined },
                true,
              );
              if (!same)
                requestAnimationFrame(() =>
                  document
                    .getElementById("deps-list")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                );
            }}
          />
        ) : (
          <SectionState
            kind="empty"
            icon={Package}
            title="The registries were not asked"
            text="These dependencies were listed from the manifests alone, so how far behind each is and how its upstream is doing are not known."
            minHeight={240}
          />
        )
      }
      foot={<Legend items={legend} />}
      footRight={
        oldest ? (
          <span className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
            <span className="t-small text-ink-3">Oldest</span>
            <span className="min-w-0 truncate t-body font-semibold text-ink tabular-nums">{`${oldest.name} ${oldest.resolved ?? oldest.wanted}`}</span>
            <span className="t-small text-ink-3">{`${behindWords(oldest)} behind`}</span>
          </span>
        ) : null
      }
    />
  );
}

const DOTS = 36;

function Matrix({
  packages,
  status: chosenStatus,
  level: chosenLevel,
  onCell,
}: {
  packages: readonly Dependency[];
  status: string | undefined;
  level: string | undefined;
  onCell: (status: string, level: string) => void;
}) {
  const cells = useMemo(() => {
    const map = new Map<string, Dependency[]>();
    for (const d of packages) {
      const col = behindColumn(d);
      if (col === null) continue;
      const key = `${d.status}:${col}`;
      map.set(key, [...(map.get(key) ?? []), d]);
    }
    for (const list of map.values())
      list.sort(
        (a, b) =>
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          b.vulns.length - a.vulns.length ||
          a.name.localeCompare(b.name),
      );
    return map;
  }, [packages]);
  const rows = STATUS_ROWS.filter((s) => s !== "unknown");
  return (
    <div
      role="table"
      aria-label="Direct dependencies by how far behind and how upstream is doing"
      className="grid w-full grid-cols-[68px_repeat(5,minmax(0,1fr))] gap-1 sm:grid-cols-[92px_repeat(5,minmax(0,1fr))]"
    >
      <div role="row" className="contents">
        <span role="columnheader" />
        {BEHIND_COLUMNS.map((c) => (
          <span
            key={c.key}
            role="columnheader"
            className="px-0.5 pb-1 t-small-m leading-tight text-ink-2 sm:truncate sm:px-2"
          >
            {c.title}
          </span>
        ))}
      </div>
      {rows.map((status, j) => (
        <div key={status} role="row" className="contents">
          <span
            role="rowheader"
            title={STATUS_WORDS[status].words}
            className="flex items-center t-small-m text-ink-2"
          >
            {STATUS_WORDS[status].title}
          </span>
          {BEHIND_COLUMNS.map((c, i) => {
            const list = cells.get(`${status}:${c.key}`) ?? [];
            const acts = list.filter((d) => d.priority === "act");
            const risk = i + j;
            const on = chosenStatus === status && chosenLevel === c.key;
            return (
              <div key={c.key} role="cell" className="flex min-w-0">
                <button
                  type="button"
                  disabled={list.length === 0}
                  aria-pressed={on}
                  aria-label={`${STATUS_WORDS[status].title}, ${c.title}: ${many(list.length, "dependency", "dependencies")}`}
                  title={
                    list.length > 0
                      ? `${many(list.length, "dependency", "dependencies")}: ${list
                          .slice(0, 12)
                          .map((d) => d.name)
                          .join(", ")}${list.length > 12 ? "…" : ""}`
                      : undefined
                  }
                  onClick={() => onCell(status, c.key)}
                  className={cx(
                    "plain-button focus-ring flex min-h-[46px] w-full min-w-0 flex-col justify-between gap-1 rounded-md p-2 text-start transition-shadow duration-(--duration-instant)",
                    risk >= 6 ? "bg-hover" : "bg-sunken",
                    list.length > 0 &&
                      "cursor-pointer hover:shadow-[inset_0_0_0_1px_var(--brand-200)]",
                    on && "shadow-[inset_0_0_0_1.5px_var(--brand-400)]",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-[2.5px]">
                    {list.slice(0, DOTS).map((d) => (
                      <Dot key={`${d.ecosystem}:${d.name}`} dep={d} />
                    ))}
                    {list.length > DOTS && (
                      <span className="ms-0.5 t-tick text-ink-3 tabular-nums">
                        +{grouped(list.length - DOTS)}
                      </span>
                    )}
                  </span>
                  {acts.length > 0 && (
                    <span
                      className={cx(
                        "truncate t-small-m",
                        acts.some((d) => d.vulns.length > 0)
                          ? "text-presence-gone-ink"
                          : "text-ink",
                      )}
                      title={acts.map((d) => d.name).join(", ")}
                    >
                      {acts.map((d) => d.name).join(", ")}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const PRIORITY_RANK: Record<DepPriority, number> = {
  act: 0,
  plan: 1,
  watch: 2,
  fine: 3,
  unknown: 4,
};

function Dot({ dep }: { dep: Dependency }) {
  const tone: Mark = PRIORITY_WORDS[dep.priority].tone;
  const ring =
    dep.vulns.length > 0 ? `0 0 0 1px var(--color-sunken), 0 0 0 2.5px ${fill("gone")}` : undefined;
  const title = `${dep.name}: ${PRIORITY_WORDS[dep.priority].title}${dep.vulns.length > 0 ? ", vulnerable" : ""}`;
  if (dep.priority === "unknown")
    return (
      <span
        title={title}
        className={cx("block size-2 rounded-full", ring && "mx-[2.5px]")}
        style={{ border: `1.5px solid ${fill("past")}`, boxShadow: ring }}
      />
    );
  return (
    <span
      title={title}
      className={cx("block size-2 rounded-full", ring && "mx-[2.5px]")}
      style={{ background: fill(tone), boxShadow: ring }}
    />
  );
}

function ByPriority({
  deps,
  used,
  anchor,
  route,
  go,
}: {
  deps: Dependencies;
  used: readonly Dependency[];
  anchor: number;
  route: Route;
  go: ScreenProps["go"];
}) {
  const useHref = useContext(ReportHrefContext) ?? useNoReportHref;
  const repos = useMemo(
    () => [...new Set(deps.packages.flatMap((d) => (d.repo ? [d.repo] : [])))],
    [deps],
  );
  const href = useHref(repos);
  const rows = useMemo(
    () =>
      sortDeps(
        filterDeps(used, {
          prio: route.prio,
          eco: route.eco,
          status: route.status,
        }).filter((d) => !route.level || cellOf(d) === route.level),
        undefined,
      ),
    [used, route.prio, route.eco, route.status, route.level],
  );
  const tally = (p: DepPriority) => used.filter((d) => d.priority === p).length;
  const chosen =
    route.prio && (SHOWN as readonly string[]).includes(route.prio)
      ? route.prio
      : route.prio
        ? null
        : "all";
  const ecosystems = useMemo(() => [...new Set(used.map((d) => d.ecosystem))].sort(), [used]);
  const cell =
    route.status || route.level
      ? [
          route.status ? STATUS_WORDS[route.status as DepStatus]?.title : null,
          route.level ? BEHIND_COLUMNS.find((c) => c.key === route.level)?.title : null,
        ]
          .filter(Boolean)
          .join(", ")
      : null;
  const columns: DataColumn<Dependency>[] = [
    {
      key: "name",
      header: "Dependency, reason",
      cell: (d) => <DepName dep={d} href={href} />,
      sort: (a, b) => b.name.localeCompare(a.name),
      first: "desc",
    },
    {
      key: "version",
      header: "Used → latest",
      width: 150,
      cell: (d) => <DepVersion dep={d} />,
    },
    {
      key: "behind",
      header: "Behind",
      width: 104,
      cell: (d) => <DepBehind dep={d} />,
      sort: (a, b) => behindRank(a) - behindRank(b),
    },
    {
      key: "status",
      header: "Upstream",
      width: 108,
      className: "hidden lg:table-cell",
      cell: (d) => (
        <span
          className={cx("t-body", d.status === "unknown" ? "text-ink-4" : "text-ink")}
          title={STATUS_WORDS[d.status].words}
        >
          {d.status === "unknown" ? "–" : STATUS_WORDS[d.status].title}
        </span>
      ),
    },
    {
      key: "advisory",
      header: "Advisory",
      width: 96,
      className: "hidden lg:table-cell",
      cell: (d) => {
        const worst = worstOf(d);
        return worst ? (
          <Badge tone="gone" title={many(d.vulns.length, "advisory", "advisories")}>
            {SEVERITY_WORDS[worst]}
          </Badge>
        ) : (
          <span className="t-body text-ink-4">–</span>
        );
      },
      sort: (a, b) => severityRank(a) - severityRank(b),
    },
    {
      key: "licence",
      header: "Licence",
      width: 96,
      className: "hidden xl:table-cell",
      cell: (d) => (
        <span
          className={cx("block truncate t-body", d.licence ? "text-ink-2" : "text-ink-4")}
          title={d.licence ?? undefined}
        >
          {d.licence ?? "–"}
        </span>
      ),
    },
    {
      key: "bumped",
      header: "Last bumped",
      width: 168,
      className: "hidden xl:table-cell",
      cell: (d) => <DepBump dep={d} anchor={anchor} />,
      sort: (a, b) => (a.git?.last_bump_at ?? 0) - (b.git?.last_bump_at ?? 0),
    },
    {
      key: "priority",
      header: "Priority",
      width: 92,
      align: "end",
      cell: (d) => (
        <span
          className="inline-flex items-center gap-1.5 t-body text-ink"
          title={PRIORITY_WORDS[d.priority].words}
        >
          <Swatch tone={PRIORITY_WORDS[d.priority].tone} />
          {PRIORITY_WORDS[d.priority].title}
        </span>
      ),
      sort: (a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority],
    },
  ];
  return (
    <Section label="By priority">
      <div id="deps-list" className="flex w-full min-w-0 scroll-mt-16 flex-col gap-3">
        <SecHead
          title="By priority"
          sub={`Each with the reason it is where it is, from ${many(deps.manifests.length, "manifest", "manifests")}. Pick a cell of the chart above to see its dependencies here.`}
          right={
            <Segmented
              label="Priority"
              value={chosen}
              options={[
                { value: "all", label: "All", count: grouped(used.length) },
                ...SHOWN.map((p) => ({
                  value: p,
                  label: PRIORITY_WORDS[p].title,
                  count: grouped(tally(p)),
                })),
              ]}
              onChange={(v) => go({ prio: v === "all" ? undefined : v, page: undefined }, true)}
            />
          }
        />
        <DataTable
          label="Direct dependencies"
          noun={["dependency", "dependencies"]}
          columns={columns}
          rows={rows}
          rowKey={(d) => `${d.ecosystem}:${d.name}`}
          minWidth={640}
          search={{
            label: "Find a dependency",
            placeholder: "Find a dependency",
            value: route.find ?? "",
            onChange: (q) => go({ find: q || undefined, page: undefined }, true),
            match: (d, words) => d.name.toLowerCase().includes(words),
          }}
          lead={
            <>
              {ecosystems.length > 1 && (
                <Segmented
                  label="Ecosystem"
                  value={route.eco ?? "all"}
                  options={[
                    { value: "all", label: "Every ecosystem" },
                    ...ecosystems.map((e) => ({ value: e, label: e })),
                  ]}
                  onChange={(v) => go({ eco: v === "all" ? undefined : v, page: undefined }, true)}
                />
              )}
              {cell && (
                <button
                  type="button"
                  onClick={() => go({ status: undefined, level: undefined, page: undefined }, true)}
                  className="plain-button focus-ring inline-flex h-7 items-center gap-1.5 rounded-full bg-brand-50 ps-3 pe-2 t-small-m text-brand-600 hover:bg-brand-100"
                >
                  {cell}
                  <X size={13} aria-hidden />
                  <span className="sr-only">Clear the chart's cell</span>
                </button>
              )}
            </>
          }
          page={route.page ?? 1}
          onPage={(n) => go({ page: n > 1 ? n : undefined }, true)}
          empty={
            <SectionState
              kind="clear"
              title="Nothing matches"
              text="No direct dependency is in this group."
              action={{
                label: "Show them all",
                onClick: () =>
                  go(
                    {
                      prio: undefined,
                      eco: undefined,
                      level: undefined,
                      find: undefined,
                      status: undefined,
                      page: undefined,
                    },
                    true,
                  ),
              }}
              minHeight={180}
            />
          }
        />
      </div>
    </Section>
  );
}

const SEVERITY_RANK: Record<string, number> = { critical: 4, high: 3, moderate: 2, low: 1 };

const severityRank = (d: Dependency) => {
  const w = worstOf(d);
  return w ? (SEVERITY_RANK[w] ?? 0) : 0;
};

const behindRank = (d: Dependency) =>
  d.behind.majors * 1_000_000 + d.behind.minors * 1_000 + d.behind.patches;

function cellOf(d: Dependency): string | null {
  return behindColumn(d);
}

function DepName({ dep, href }: { dep: Dependency; href: ReportHref }) {
  const report = dep.repo ? href(dep.repo) : undefined;
  const vuln = dep.vulns[0];
  const reason = vuln
    ? `${vuln.summary ?? vuln.id}${vuln.fixed ? `, fixed in ${vuln.fixed}` : ""}`
    : dep.reasons[0]
      ? reasonWords(dep, dep.reasons[0])
      : null;
  return (
    <span
      className="flex min-w-0 items-start gap-2.5"
      data-dep={`${dep.ecosystem}:${dep.name}`}
      data-priority={dep.priority}
    >
      <Package size={15} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0 text-ink-3" />
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-baseline gap-2">
          {dep.repo ? (
            <a
              href={report ?? `https://github.com/${dep.repo}`}
              {...(report ? {} : { target: "_blank", rel: "noopener noreferrer" })}
              className="truncate t-body-m text-ink no-underline hover:underline"
              title={report ? "Its Report" : dep.repo}
            >
              {dep.name}
            </a>
          ) : (
            <span className="truncate t-body-m text-ink">{dep.name}</span>
          )}
          <span className="shrink-0 t-small text-ink-3">{`${dep.ecosystem}, ${dep.dev ? "dev" : "runtime"}`}</span>
        </span>
        {reason && (
          <span
            className={cx("line-clamp-1 t-small", vuln ? "text-presence-gone-ink" : "text-ink-3")}
            title={reason}
          >
            {reason}
          </span>
        )}
      </span>
    </span>
  );
}

function newerOf(dep: Dependency): string | null {
  const version = dep.resolved ?? (dep.wanted || "any");
  return dep.latest &&
    dep.latest !== version &&
    dep.behind.level !== "current" &&
    dep.behind.level !== "ahead"
    ? dep.latest
    : null;
}

function DepVersion({ dep }: { dep: Dependency }) {
  const version = dep.resolved ?? (dep.wanted || "any");
  const newer = newerOf(dep);
  return (
    <span className="inline-flex max-w-full items-baseline gap-1.5 whitespace-nowrap tabular-nums">
      <span className="truncate t-body text-ink" title={version}>
        {version}
      </span>
      {newer && (
        <>
          <span className="t-small text-ink-4">→</span>
          <span className="truncate t-small text-ink-3" title={newer}>
            {newer}
          </span>
        </>
      )}
    </span>
  );
}

function DepBehind({ dep }: { dep: Dependency }) {
  return (
    <span className="flex flex-col">
      <span
        className="t-body whitespace-nowrap text-ink"
        title={
          dep.behind.level === "current" && !dep.behind.exact
            ? "The manifest's range allows the latest"
            : undefined
        }
      >
        {dep.behind.level === "current" && !dep.behind.exact ? "In range" : behindWords(dep)}
      </span>
      {dep.behind.days !== null && dep.behind.days > 0 && (
        <span className="t-small text-ink-3">{age(dep.behind.days)}</span>
      )}
    </span>
  );
}

function DepBump({ dep, anchor }: { dep: Dependency; anchor: number }) {
  const bump = dep.git;
  if (!bump?.last_bump_by) return <span className="t-body text-ink-4">–</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Avatar name={bump.last_bump_by} size={16} bot={bump.last_bump_bot} />
      <span className="truncate t-body text-ink">
        {bump.last_bump_bot
          ? bump.last_bump_by.replace(/\[bot\]$/, "")
          : bump.last_bump_by.split(" ")[0]}
      </span>
      {bump.last_bump_at !== null && (
        <span className="shrink-0 t-small text-ink-3">{when(bump.last_bump_at, anchor)}</span>
      )}
    </span>
  );
}

function ManifestHistory({
  history,
  anchor,
  span,
}: {
  history: DepsHistory;
  anchor: number;
  span: number | null;
}) {
  const head = (sub: string) => (
    <SecHead
      title="Manifest history"
      sub={sub}
      right={
        history.read && history.bumps > 0 ? (
          <Legend
            items={[
              { label: "People", colour: "var(--data)" },
              { label: "Bots", colour: "var(--brand-200)" },
              ...(span !== null
                ? [{ label: "Before the Window", colour: "var(--data-past)" }]
                : []),
            ]}
          />
        ) : undefined
      }
    />
  );
  if (!history.read)
    return (
      <>
        {head("Bumps a quarter, by people and by bots.")}
        <SectionState
          kind="empty"
          icon={HistoryIcon}
          title="Not read"
          text={
            history.why
              ? `The manifests’ history was not read: ${history.why}.`
              : "The manifests’ history was not read for this Report."
          }
          minHeight={200}
        />
      </>
    );
  const quarters = history.quarters.slice(-12);
  if (quarters.length === 0 || history.commits === 0)
    return (
      <>
        {head("Bumps a quarter, by people and by bots.")}
        <SectionState
          kind="empty"
          icon={HistoryIcon}
          title="No manifest history"
          text="A manifest’s changes show here from the quarter it is added."
          minHeight={200}
        />
      </>
    );
  return (
    <>
      {head(
        `Bumps a quarter, by people and by bots; dependencies added and removed below.${history.quarters.length > 12 ? " The last three years." : ""}`,
      )}
      <QuarterChart quarters={quarters} since={span === null ? null : anchor - span * DAY} />
    </>
  );
}

function QuarterChart({
  quarters,
  since,
}: {
  quarters: DepsHistory["quarters"];
  since: number | null;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(600);
  const gx = 30;
  const top = 8;
  const bottom = 168;
  const H = bottom + 38;
  const { top: max, ticks } = niceMax(Math.max(1, ...quarters.map((q) => q.bumps)), 2);
  const step = (width - gx) / quarters.length;
  const bw = Math.max(4, Math.min(36, step - 12));
  const y = (v: number) => bottom - (v / max) * (bottom - top);
  const every = Math.max(1, Math.ceil(46 / step));
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={H}
        role="img"
        aria-label="Version bumps a quarter, by people and by bots"
        className="block overflow-visible"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={gx}
              x2={width}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"}
            />
            <text
              x={gx - 8}
              y={y(t) + 3.5}
              textAnchor="end"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {compact(t)}
            </text>
          </g>
        ))}
        {quarters.map((q, i) => {
          const x = gx + i * step + (step - bw) / 2;
          const inWindow = since === null || q.start + 91 * DAY > since;
          const people = q.bumps - q.bot_bumps;
          const [year, part] = q.quarter.split(" ");
          const label = i === 0 || part === "Q1" ? `${part} ${year?.slice(2)}` : part;
          return (
            <TipMark
              key={q.quarter}
              label={`${q.quarter}: ${many(people, "bump", "bumps")} by people, ${grouped(q.bot_bumps)} by bots; ${grouped(q.added)} added, ${grouped(q.removed)} removed`}
              tip={
                <Tooltip
                  title={q.quarter}
                  rows={[
                    { label: "Bumps by people", value: grouped(people), tone: "brand" },
                    {
                      label: "Bumps by bots",
                      value: grouped(q.bot_bumps),
                      colour: "var(--data-past)",
                    },
                    { label: "Added", value: grouped(q.added), colour: "var(--added-solid)" },
                    { label: "Removed", value: grouped(q.removed), colour: "var(--removed-solid)" },
                  ]}
                />
              }
            >
              {q.bot_bumps > 0 && (
                <rect
                  x={x}
                  width={bw}
                  y={y(q.bumps)}
                  height={Math.max(1, y(people) - y(q.bumps) - (people > 0 ? 1.5 : 0))}
                  rx={2}
                  fill={inWindow ? "var(--brand-200)" : "var(--data-past-soft)"}
                />
              )}
              {people > 0 && (
                <rect
                  x={x}
                  width={bw}
                  y={y(people)}
                  height={Math.max(1, bottom - y(people))}
                  rx={2}
                  fill={inWindow ? "var(--data)" : "var(--data-past)"}
                />
              )}
              {i % every === 0 && (
                <>
                  <text
                    x={x + bw / 2}
                    y={bottom + 15}
                    textAnchor="middle"
                    className="t-tick"
                    fill="var(--chart-tick)"
                  >
                    {label}
                  </text>
                  <text
                    x={x + bw / 2}
                    y={bottom + 31}
                    textAnchor="middle"
                    className="t-tick"
                    fill="var(--chart-tick)"
                  >
                    {`+${q.added} −${q.removed}`}
                  </text>
                </>
              )}
            </TipMark>
          );
        })}
      </svg>
    </div>
  );
}

function WhoBumps({ history }: { history: DepsHistory }) {
  if (!history.read || history.bumps === 0)
    return (
      <div className="flex flex-col gap-2">
        <SecHead title="Who bumps" sub="Version bumps over the whole history." />
        <p className="m-0 t-body text-ink-3">No version was bumped yet.</p>
      </div>
    );
  const people = history.bumpers.filter((b) => !b.bot);
  const bots = history.bumpers.filter((b) => b.bot);
  if (people.length <= 1) {
    const one = people[0];
    return (
      <div className="flex flex-col gap-2">
        <SecHead
          title="Who bumps"
          sub={`Over the whole history, ${many(history.bumps, "bump", "bumps")}.`}
        />
        {one && (
          <p className="m-0 t-body text-ink-2">{`${one.name} bumps them, ${many(one.bumps, "time", "times")}.`}</p>
        )}
        {bots.length > 0 && (
          <Rows>
            {bots.slice(0, 3).map((b) => (
              <Bumper key={b.name} name={b.name} bumps={b.bumps} bot />
            ))}
          </Rows>
        )}
      </div>
    );
  }
  const top = history.bumpers.slice(0, 4);
  const rest = history.bumpers.slice(4);
  return (
    <div className="flex flex-col gap-2">
      <SecHead
        title="Who bumps"
        sub={`Over the whole history, ${many(history.bumps, "bump", "bumps")}.`}
      />
      <Rows>
        {top.map((b) => (
          <Bumper key={b.name} name={b.name} bumps={b.bumps} bot={b.bot} />
        ))}
        {rest.length > 0 && (
          <div className="flex h-9 items-center justify-between gap-3">
            <span className="t-small text-ink-3">
              {many(rest.length, "more person", "more people")}
            </span>
            <span className="t-body text-ink-2 tabular-nums">
              {grouped(rest.reduce((n, b) => n + b.bumps, 0))}
            </span>
          </div>
        )}
      </Rows>
    </div>
  );
}

function Bumper({ name, bumps, bot }: { name: string; bumps: number; bot: boolean }) {
  return (
    <div className="flex h-[37px] items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-2">
        <Avatar name={name} size={20} bot={bot} />
        <span className="truncate t-body text-ink">
          {bot ? name.replace(/\[bot\]$/, "") : name}
        </span>
      </span>
      <span className="t-body font-medium text-ink tabular-nums">{grouped(bumps)}</span>
    </div>
  );
}

function Licences({ deps }: { deps: Dependencies }) {
  const registries = registriesRead(deps.packages);
  const list = deps.summary.licences;
  const total = list.reduce((n, l) => n + l.count, 0);
  if (!registries || total === 0)
    return (
      <div className="flex flex-col gap-2">
        <SecHead title="Licences" sub="Of the direct dependencies." />
        <SectionState
          kind="empty"
          icon={Scale}
          title="No licences to count"
          text="Licences are read from each dependency’s registry."
          minHeight={140}
        />
      </div>
    );
  const named = list.filter((l) => l.key !== "unknown");
  const unknown = count(list, "unknown");
  const head = named.slice(0, 5);
  const tail = named.slice(5).reduce((n, l) => n + l.count, 0);
  const parts = [
    ...head.map((l) => ({ label: l.key, value: l.count, colour: fill(licenceTone(l.key)) })),
    ...(tail > 0
      ? [{ label: `${named.length - 5} more`, value: tail, colour: fill("slate") }]
      : []),
    ...(unknown > 0 ? [{ label: "Unknown", value: unknown, colour: fill("mist") }] : []),
  ];
  const top = head[0];
  return (
    <div className="flex flex-col gap-3">
      <SecHead
        title="Licences"
        sub={`${many(total, "direct dependency", "direct dependencies")}.`}
      />
      <Donut
        label="Direct dependencies by licence"
        size={112}
        thick={14}
        figure={top ? `${Math.round((top.count * 100) / total)}%` : undefined}
        unit={top?.key}
        parts={parts}
      />
    </div>
  );
}

function NoManifests({ deps }: { deps: Dependencies }) {
  const name = useRepo()?.name ?? "This repository";
  const overview = useLazyData<Overview>("/api/overview", {
    window: "all",
    top: OVERVIEW_TOP,
  }).data;
  const languages = overview?.languages.filter((l) => l.lines > 0) ?? [];
  const first = languages[0];
  return (
    <>
      <Hero
        ledger={
          <Ledger
            label="To act on"
            figure={
              <span className="inline-flex items-baseline gap-2">
                0<span className="t-body tracking-normal text-ink-3">no dependencies</span>
              </span>
            }
            rows={[
              { label: "Manifests", value: "0", aux: "at HEAD" },
              { label: "Direct dependencies", value: "0" },
              { label: "Vulnerable", value: "0" },
              {
                label: "Languages",
                value: first?.name ?? "–",
                aux: languages.length > 1 ? `and ${grouped(languages.length - 1)} more` : undefined,
              },
              { label: "Files", value: overview ? grouped(overview.totals.files) : "–" },
            ]}
          />
        }
        head={
          <SecHead
            title="How far behind, and who keeps them"
            sub="Every direct dependency by how far behind upstream it is and how upstream is doing."
          />
        }
        chart={
          <SectionState
            kind="empty"
            icon={PackageOpen}
            title="No manifests"
            text={`${name} has no package.json, Cargo.toml, go.mod or other manifest at HEAD, so it has no dependencies to read, bump or license.`}
            minHeight={168}
          />
        }
        foot={
          overview ? (
            <Fact
              label="Looked in"
              value={many(overview.totals.files, "file", "files")}
              aux={`at HEAD, ${date(deps.read_at)}`}
            />
          ) : (
            <Fact label="Read" value={date(deps.read_at)} aux="at HEAD" />
          )
        }
      />
    </>
  );
}

function DepsLoading({ note }: { note?: string }) {
  return (
    <div aria-busy className="flex w-full flex-col">
      <Section label="Loading">
        <SkelLedger rows={7} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <Skel w={260} h={16} />
          {note ? <p className="m-0 t-small text-ink-2">{note}</p> : <Skel w={420} h={12} />}
          <div aria-hidden className="grid grid-cols-5 gap-1">
            {Array.from({ length: 25 }, (_, i) => (
              <Skel key={i} h={46} />
            ))}
          </div>
        </div>
      </Section>
      <Section last label="Loading the list">
        <div className="flex w-full flex-col gap-4">
          <Skel w={120} h={16} />
          <SkelRows n={7} avatar={false} />
        </div>
      </Section>
    </div>
  );
}

/** The Dependencies screen while its answer is fetched. */
export function DepsSkeleton() {
  return <DepsLoading />;
}
