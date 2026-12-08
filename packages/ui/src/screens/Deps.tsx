import { useContext, useMemo } from "react";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Search } from "lucide-react";
import { totalOf, type DepPriority, type Dependencies, type Dependency, type DepTally, type DepsHistory } from "@commitscape/data";
import { SeriesLegend, StackedColumns, type Point } from "../charts/Trend";
import { TipCard } from "../charts/Tip";
import { useTip } from "../charts/tip";
import { useSection } from "../data";
import { ReportHrefContext, useNoReportHref, type ReportHref } from "../deps/links";
import { AGE_WORDS, behindWords, ecosystemsOf, filterDeps, LEVEL_WORDS, LEVELS, PRIORITIES, PRIORITY_WORDS, reasonWords, registriesRead, SEVERITIES, SEVERITY_WORDS, sortDeps, STATUS_WORDS, type DepFilter } from "../deps/model";
import { ICON } from "../design/tokens";
import { Explain } from "../explain";
import { compact, date, duration, grouped, many } from "../format";
import { Panel } from "../kit/layout";
import { InlineLink, Pill, Quiet, type PillTone } from "../kit/primitives";
import { Nothing } from "../motion/Nothing";
import { StackBar } from "../risk/charts";
import { CELL, FIRST, Head, LAST, SortHead, Table } from "../risk/table";
import type { Route } from "../route";
import { BarList, Failed, NoMatch, NumberCell, NumberStrip, ScreenFrame } from "./kit";
import { useReload } from "./reload";
import type { ScreenProps } from "./props";

const DAY = 86_400;

const ROWS = 50;

const TONES: Record<DepPriority, PillTone> = {
  act: "warning",
  plan: "warning",
  watch: "quiet",
  fine: "brand",
  unknown: "neutral",
};

const USES = [
  ["all", "All"],
  ["runtime", "Run time"],
  ["dev", "Dev"],
] as const;

/** Every direct dependency in the manifests at HEAD: how far behind it is, its known vulnerabilities, who keeps it going, what to do about it, and the manifests' history. */
export function DepsScreen({ meta, route, go }: ScreenProps) {
  const { data, error, gathering, missing, stale } = useSection<Dependencies>("/api/deps", {});
  const reload = useReload();
  if (gathering) return <DepsGathering />;
  if (error) return <Failed words={error} retry={reload} />;
  if (missing || !data) {
    return (
      <ScreenFrame>
        <div className="surface">
          <Nothing compact title="This Report was written without it" words="Dependencies are read from the package registries and GitHub when a Report is shared. Share it again with a newer commitscape, without --offline, to add them." />
        </div>
      </ScreenFrame>
    );
  }
  if (!("summary" in data) || !("history" in data)) {
    return (
      <ScreenFrame stale={stale}>
        <div className="surface">
          <Nothing compact title="Read by an older commitscape" words="These dependencies were read before priorities, vulnerabilities and the manifests’ history were. A hosted Report reads them again within a day; share a Shared Report again with a newer commitscape." />
        </div>
      </ScreenFrame>
    );
  }
  return <DepsView deps={data} anchor={meta.anchor} route={route} go={go} stale={stale} />;
}

function DepsView({ deps, anchor, route, go, stale }: { deps: Dependencies; anchor: number; route: Route; go: ScreenProps["go"]; stale: boolean }) {
  const s = deps.summary;
  const registries = registriesRead(deps.packages);
  const read = `at HEAD, read ${date(deps.read_at)}`;
  if (deps.packages.length === 0) {
    return (
      <ScreenFrame stale={stale}>
        <div className="surface">
          <Nothing compact title="No direct dependencies" words="No manifest at HEAD declares any: package.json, Cargo.toml, go.mod, pyproject.toml, requirements files, Gemfile, composer.json, .NET projects, pom.xml or GitHub Actions workflows." />
        </div>
      </ScreenFrame>
    );
  }
  const count = (list: { key: string; count: number }[], key: string) => list.find((c) => c.key === key)?.count ?? 0;
  const act = count(s.by_priority, "act");
  const plan = count(s.by_priority, "plan");
  const majors = count(s.by_behind, "major");
  return (
    <ScreenFrame stale={stale}>
      <section aria-label="Dependencies in numbers">
        <NumberStrip>
          <NumberCell id="direct" value={grouped(totalOf(deps, "packages", deps.packages))} label="direct dependencies" note={`${grouped(s.runtime)} at run time, ${grouped(s.dev)} dev, in ${many(deps.manifests.length, "manifest", "manifests")}`} />
          <NumberCell id="act" value={grouped(act)} label="to act on" note={`and ${grouped(plan)} to plan for`} />
          <NumberCell id="vulnerable" value={deps.osv === "read" ? grouped(s.vulnerable) : "—"} label="with known vulnerabilities" note={deps.osv === "read" ? `${many(s.advisories, "advisory", "advisories")}, ${grouped(s.fixable)} with a fix` : "OSV was not asked"} />
          <NumberCell id="major" value={grouped(majors)} label="behind a major" note={s.days_behind > 0 ? `${duration(s.days_behind)} behind in all` : undefined} />
          <NumberCell id="read" value={date(deps.read_at)} label="read" note={registries ? githubNote(deps.github) : "from the manifests only"} />
        </NumberStrip>
      </section>
      <Notes deps={deps} registries={registries} />
      <div className="grid gap-gutter @min-[56rem]:grid-cols-2">
        <Panel title="By priority" description={`Every direct dependency, ${read}`}>
          <StackBar label="Dependencies by priority" unit="dependencies" parts={PRIORITIES.map((p) => ({ key: p, label: PRIORITY_WORDS[p].title, value: count(s.by_priority, p), colour: PRIORITY_WORDS[p].colour, note: PRIORITY_WORDS[p].words }))} />
          <BarList
            label="Dependencies by priority"
            items={PRIORITIES.map((p) => ({ key: p, label: PRIORITY_WORDS[p].title, value: count(s.by_priority, p), shown: grouped(count(s.by_priority, p)), colour: PRIORITY_WORDS[p].colour, title: PRIORITY_WORDS[p].words, onClick: () => go({ prio: p, page: undefined }, true) }))}
          />
        </Panel>
        <Panel title="By ecosystem" description={`Each ecosystem's dependencies by priority, ${read}`}>
          <EcosystemBars tallies={s.by_ecosystem} onPick={(eco) => go({ eco, page: undefined }, true)} />
        </Panel>
        <Panel title="How far behind" description={`The version in use against the latest stable release, ${read}`}>
          <BarList label="Dependencies by how far behind" items={LEVELS.map((l) => ({ key: l, label: LEVEL_WORDS[l].title, value: count(s.by_behind, l), shown: grouped(count(s.by_behind, l)), colour: LEVEL_WORDS[l].colour, onClick: () => go({ level: l, page: undefined }, true) }))} />
        </Panel>
        <Panel title="How long behind" description="Days between the release in use and the latest one, for each dependency behind">
          {s.ages.some((a) => a.count > 0) ? (
            <BarList label="Dependencies by how long behind" items={s.ages.map((a) => ({ key: a.key, label: AGE_WORDS[a.key] ?? a.key, value: a.count, shown: grouped(a.count), colour: "var(--s4)" }))} />
          ) : (
            <Quiet>{registries ? "None is behind, or no release dates were found." : "The registries were not asked, so no release dates are known."}</Quiet>
          )}
        </Panel>
        <Panel title="Known vulnerabilities" description={`Advisories from OSV for the versions in use, by severity, ${read}`}>
          {deps.osv !== "read" ? (
            <Quiet>{deps.osv === "failed" ? "OSV did not answer, so no vulnerability is known." : "OSV was not asked, so no vulnerability is known."}</Quiet>
          ) : s.advisories === 0 ? (
            <Quiet>No known vulnerability in the versions in use.</Quiet>
          ) : (
            <>
              <BarList label="Advisories by severity" items={SEVERITIES.map((v) => ({ key: v, label: SEVERITY_WORDS[v].title, value: count(s.by_severity, v), shown: grouped(count(s.by_severity, v)), colour: SEVERITY_WORDS[v].colour }))} />
              <p className="m-0 type-caption">{`${many(s.vulnerable, "dependency has", "dependencies have")} ${many(s.advisories, "advisory", "advisories")}; ${grouped(s.fixable)} can move to a fixed version.`}</p>
            </>
          )}
        </Panel>
        <Panel title="Licences" description={`As each registry names them, ${read}`}>
          {registries ? (
            <BarList label="Dependencies by licence" items={s.licences.slice(0, 8).map((c) => ({ key: c.key, label: c.key === "unknown" ? "Not named" : c.key, value: c.count, shown: grouped(c.count), colour: c.key === "unknown" ? "var(--other)" : "var(--s1)" }))} />
          ) : (
            <Quiet>The registries were not asked, so no licence is known.</Quiet>
          )}
        </Panel>
      </div>
      <History history={deps.history} />
      <Manifests tallies={s.by_manifest} read={read} />
      <DepsTable deps={deps} anchor={anchor} route={route} go={go} />
      <Explain>
        A direct dependency is declared in a manifest at HEAD; each counts once per ecosystem and name. Behind compares the version in use (the lockfile&apos;s, else an exact one in the manifest) with the latest stable release on its registry; a leading 0 counts the next
        number as the major. Days behind is how long after the release in use the latest came out. Vulnerabilities are OSV advisories that name the version in use. Act: a known vulnerability, or deprecated or archived at run time. Plan: deprecated or
        archived in development, abandoned at run time, or two or more majors behind at run time. Watch: one person, quiet, abandoned in development, or a major behind. Maintainers made at least 3 commits on its default branch in the last 90 days; Bus
        Factor is the fewest people who made more than 80% of its commits in the last 365 days. The manifests&apos; history reads every commit that changed one, over the whole history: a dependency is added when no manifest held it before, and a bump
        changes its version. Bot bumps are made by Dependabot, Renovate and other bots.
      </Explain>
    </ScreenFrame>
  );
}

function Notes({ deps, registries }: { deps: Dependencies; registries: boolean }) {
  const notes: string[] = [];
  if (!registries) notes.push("Neither the package registries nor GitHub were asked, so each dependency is listed from its manifests alone and its priority is unknown.");
  else if (deps.github !== "read") notes.push(`${deps.github === "failed" ? "GitHub did not answer" : "GitHub was not asked"}, so no dependency’s commits were read: its status rests on its registry alone.`);
  if (registries && deps.osv === "failed") notes.push("OSV did not answer, so no known vulnerability is shown.");
  if (!deps.history.read) notes.push(`The manifests’ history was not read${deps.history.why ? `: ${deps.history.why}` : ""}.`);
  if (notes.length === 0) return null;
  return (
    <div role="note" className="flex flex-col gap-1 surface px-5 py-3 type-caption text-pretty">
      {notes.map((n) => (
        <p key={n} className="m-0">
          {n}
        </p>
      ))}
    </div>
  );
}

function githubNote(github: Dependencies["github"]): string {
  if (github === "read") return "from the registries, OSV and GitHub";
  if (github === "failed") return "GitHub did not answer";
  return "from the registries only";
}

function EcosystemBars({ tallies, onPick }: { tallies: DepTally[]; onPick: (eco: string) => void }) {
  const tip = useTip();
  const most = Math.max(1, ...tallies.map((t) => t.total));
  return (
    <ol className="m-0 flex list-none flex-col p-0" aria-label="Dependencies by ecosystem and priority">
      {tallies.map((t) => (
        <li key={t.key}>
          <button type="button" onClick={() => onPick(t.key)} className="plain-button row-hover grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-md px-2 py-2 text-start">
            <span className="min-w-0 truncate type-ui text-primary">{t.key}</span>
            <span className="type-caption whitespace-nowrap tnum">{`${grouped(t.total)} · ${grouped(t.runtime)} run time`}</span>
            <span className="col-span-2 flex h-1.5 overflow-hidden rounded-full bg-track" style={{ width: `${Math.max(1.5, (t.total * 100) / most)}%` }}>
              {PRIORITIES.map((p) =>
                t[p] > 0 ? <span key={p} className="block h-full" style={{ width: `${(t[p] * 100) / Math.max(1, t.total)}%`, background: PRIORITY_WORDS[p].colour }} {...tip(<TipCard swatch={PRIORITY_WORDS[p].colour} title={`${t.key}: ${PRIORITY_WORDS[p].title}`} value={grouped(t[p])} unit="dependencies" />)} /> : null,
              )}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

const ADDED = [
  { key: "added", label: "Added", colour: "var(--green-3)" },
  { key: "removed", label: "Removed", colour: "var(--removed-solid)" },
];

const BUMPS = [
  { key: "people", label: "Bumped by people", colour: "var(--s1)" },
  { key: "bots", label: "Bumped by a Bot", colour: "var(--s4)" },
];

function History({ history }: { history: DepsHistory }) {
  if (!history.read) return null;
  const added: Point[] = history.quarters.map((q) => ({ key: q.quarter, label: q.quarter, added: q.added, removed: q.removed }));
  const bumps: Point[] = history.quarters.map((q) => ({ key: q.quarter, label: q.quarter, people: q.bumps - q.bot_bumps, bots: q.bot_bumps }));
  const since = history.first_at === null ? "" : ` since ${date(history.first_at)}`;
  return (
    <div className="grid gap-gutter @min-[56rem]:grid-cols-2">
      <Panel id="deps-history" title="Dependencies added and removed" description={`Per quarter, over the whole history${since}, from ${many(history.commits, "commit", "commits")} that changed a manifest`}>
        <StackedColumns plain points={added} series={ADDED} unit="dependencies" />
        <SeriesLegend series={ADDED} />
        <p className="m-0 type-caption" data-history="added">{`${grouped(history.added)} added, ${grouped(history.removed)} removed`}</p>
      </Panel>
      <Panel title="Version bumps" description={`Per quarter, over the whole history${since}`}>
        <StackedColumns plain points={bumps} series={BUMPS} unit="bumps" />
        <SeriesLegend series={BUMPS} />
        <p className="m-0 type-caption">
          {`${many(history.bumps, "bump", "bumps")}${history.bot_share === null ? "" : `, ${Math.round(history.bot_share * 100)}% by a Bot`}; in the last year ${grouped(history.bumps_year)}, ${grouped(history.bot_bumps_year)} by a Bot.`}
          {history.bumpers.length > 0 && ` Most bumps: ${history.bumpers.slice(0, 5).map((b) => `${b.name}${b.bot ? " (Bot)" : ""} ${grouped(b.bumps)}`).join(", ")}.`}
        </p>
      </Panel>
    </div>
  );
}

function Manifests({ tallies, read }: { tallies: DepTally[]; read: string }) {
  if (tallies.length < 2) return null;
  return (
    <Panel title="Manifests" description={`Each manifest's direct dependencies, ${read}`} padding={0}>
      <Table
        caption="Manifests"
        head={
          <>
            <Head className="ps-5">Manifest</Head>
            <Head align="end">Dependencies</Head>
            <Head align="end">Act</Head>
            <Head align="end">Plan</Head>
            <Head align="end">Vulnerable</Head>
            <Head align="end" className="pe-5">
              Behind a major
            </Head>
          </>
        }
      >
        {tallies.map((t) => (
          <tr key={t.key} className="row-hover">
            <th scope="row" className={FIRST}>
              <span className="mono break-all text-primary">{t.key}</span>
              {t.ecosystem && <span className="ms-2 type-caption">{t.ecosystem}</span>}
            </th>
            <td className={`${CELL} text-end`}>{grouped(t.total)}</td>
            <td className={`${CELL} text-end`}>{grouped(t.act)}</td>
            <td className={`${CELL} text-end`}>{grouped(t.plan)}</td>
            <td className={`${CELL} text-end`}>{grouped(t.vulnerable)}</td>
            <td className={`${CELL} ${LAST} text-end`}>{grouped(t.major_behind)}</td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

function DepsTable({ deps, anchor, route, go }: { deps: Dependencies; anchor: number; route: Route; go: ScreenProps["go"] }) {
  const useHref = useContext(ReportHrefContext) ?? useNoReportHref;
  const repos = useMemo(() => [...new Set(deps.packages.flatMap((d) => (d.repo ? [d.repo] : [])))], [deps]);
  const href = useHref(repos);
  const filter: DepFilter = { prio: route.prio, eco: route.eco, level: route.level, use: route.use, find: route.find, status: route.status };
  const rows = sortDeps(filterDeps(deps.packages, filter), route.by);
  const shown = ROWS * Math.max(1, (route.page ?? 0) + 1);
  const ecosystems = ecosystemsOf(deps.packages);
  const flagged = deps.packages.filter((d) => d.priority === "act" || d.priority === "plan").length;
  const sort = route.by ?? "priority";
  const onSort = (by: string) => go({ by, page: undefined }, true);
  const clear = () => go({ prio: undefined, eco: undefined, level: undefined, use: undefined, find: undefined, status: undefined, page: undefined }, true);
  return (
    <Panel id="deps-table" title="Every dependency" description={`${many(rows.length, "dependency", "dependencies")} of ${grouped(deps.packages.length)}, at HEAD`} padding={0}>
      <div className="flex flex-wrap items-center gap-3 px-5">
        <Selector
          label="Priority"
          isLabelHidden
          hasClear
          placeholder="Every priority"
          size="sm"
          width={190}
          value={route.prio ?? null}
          onChange={(v: string | null) => go({ prio: v ?? undefined, page: undefined }, true)}
          options={[{ value: "flagged", label: "Act or plan", description: many(flagged, "dependency", "dependencies") }, ...PRIORITIES.map((p) => ({ value: p, label: PRIORITY_WORDS[p].title, description: PRIORITY_WORDS[p].words }))]}
        />
        {ecosystems.length > 1 && (
          <Selector
            label="Ecosystem"
            isLabelHidden
            hasClear
            placeholder="Every ecosystem"
            size="sm"
            width={180}
            value={route.eco ?? null}
            onChange={(v: string | null) => go({ eco: v ?? undefined, page: undefined }, true)}
            options={ecosystems.map((e) => ({ value: e.ecosystem, label: e.ecosystem, description: many(e.count, "dependency", "dependencies") }))}
          />
        )}
        <Selector label="Behind" isLabelHidden hasClear placeholder="However far behind" size="sm" width={190} value={route.level ?? null} onChange={(v: string | null) => go({ level: v ?? undefined, page: undefined }, true)} options={LEVELS.map((l) => ({ value: l, label: LEVEL_WORDS[l].title }))} />
        <SegmentedControl label="Used" size="sm" value={route.use ?? "all"} onChange={(v) => go({ use: v === "all" ? undefined : v, page: undefined }, true)}>
          {USES.map(([value, words]) => (
            <SegmentedControlItem key={value} value={value} label={words} />
          ))}
        </SegmentedControl>
        <span className="min-w-48 flex-1">
          <TextInput label="Find a dependency" isLabelHidden placeholder="Find a dependency" value={route.find ?? ""} onChange={(v: string) => go({ find: v || undefined, page: undefined }, true)} hasClear width="100%" autoComplete="off" startIcon={<Search size={ICON.sm} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />} />
        </span>
      </div>
      {rows.length === 0 ? (
        <NoMatch what="dependencies" words={route.prio === "flagged" ? "None of these is to act on or to plan for." : undefined} onClear={clear} />
      ) : (
        <>
          <Table
            caption="Every direct dependency"
            head={
              <>
                <SortHead field="name" sort={sort} onSort={onSort} align="start" className="ps-5">
                  Dependency
                </SortHead>
                <Head className="hidden @min-[36rem]:table-cell">Version</Head>
                <SortHead field="latest_at" sort={sort} onSort={onSort} align="start" className="hidden @min-[48rem]:table-cell">
                  Latest
                </SortHead>
                <SortHead field="behind" sort={sort} onSort={onSort} align="start" className="hidden @min-[30rem]:table-cell">
                  Behind
                </SortHead>
                <SortHead field="days" sort={sort} onSort={onSort} className="hidden @min-[52rem]:table-cell">
                  Days behind
                </SortHead>
                <SortHead field="vulns" sort={sort} onSort={onSort} className="hidden @min-[42rem]:table-cell">
                  Vulnerabilities
                </SortHead>
                <SortHead field="bumps" sort={sort} onSort={onSort} className="hidden @min-[60rem]:table-cell">
                  Bumps
                </SortHead>
                <SortHead field="priority" sort={sort} onSort={onSort} align="start" className="pe-5">
                  Priority
                </SortHead>
              </>
            }
          >
            {rows.slice(0, shown).map((d) => (
              <Row key={`${d.ecosystem}:${d.name}`} dep={d} anchor={anchor} href={href} />
            ))}
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-5 py-3">
            <p className="m-0 type-caption" aria-live="polite">{`${grouped(Math.min(shown, rows.length))} of ${many(rows.length, "dependency", "dependencies")}`}</p>
            {shown < rows.length && <Button label="Show more" variant="secondary" size="sm" onClick={() => go({ page: (route.page ?? 0) + 1 }, true)} />}
          </div>
        </>
      )}
    </Panel>
  );
}

function ago(anchor: number, at: number): string {
  const days = Math.floor((anchor - at) / DAY);
  if (days <= 0) return "today";
  return `${duration(days)} ago`;
}

function Row({ dep, anchor, href }: { dep: Dependency; anchor: number; href: ReportHref }) {
  const report = dep.repo ? href(dep.repo) : undefined;
  const version = dep.resolved ?? (dep.wanted || "any");
  const worst = SEVERITIES.find((v) => dep.vulns.some((x) => x.severity === v));
  return (
    <tr className="row-hover" data-dep={`${dep.ecosystem}:${dep.name}`} data-priority={dep.priority}>
      <th scope="row" className={`${FIRST} align-top`}>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="mono break-all text-primary">{dep.name}</span>
          <Pill tone="quiet">{dep.ecosystem}</Pill>
          {dep.dev && <Pill tone="quiet">dev</Pill>}
          {dep.deprecated && <Pill tone="warning">deprecated</Pill>}
          {dep.archived && <Pill tone="warning">archived</Pill>}
          {dep.pinned === true && <Pill tone="quiet">pinned</Pill>}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 type-caption">
          {dep.repo ? (
            <InlineLink href={`https://github.com/${dep.repo}`} external>
              {dep.repo}
            </InlineLink>
          ) : (
            <span>{dep.latest === null && dep.latest_at === null ? "Its registry was not read" : "No GitHub repository found"}</span>
          )}
          {report && <InlineLink href={report}>Its Report</InlineLink>}
          <span className="@min-[36rem]:hidden">{version}</span>
          {dep.licence && <span>{dep.licence}</span>}
          {dep.status !== "unknown" && <span title={STATUS_WORDS[dep.status].words}>{STATUS_WORDS[dep.status].title}</span>}
          {dep.last_commit !== null && <span>{`last commit ${ago(anchor, dep.last_commit)}`}</span>}
          {dep.git && dep.git.added_at !== null && <span>{`added ${date(dep.git.added_at)}${dep.git.added_by ? ` by ${dep.git.added_by}` : ""}`}</span>}
          {dep.downloads !== null && dep.downloads_days !== null && <span>{`${compact(dep.downloads)} downloads in ${dep.downloads_days} days`}</span>}
        </span>
      </th>
      <td className={`${CELL} hidden align-top @min-[36rem]:table-cell`}>
        <span className="mono">{version}</span>
        {dep.resolved && dep.wanted && dep.wanted !== dep.resolved && <span className="block type-caption">wants {dep.wanted}</span>}
        {dep.used_at !== null && <span className="block type-caption">{date(dep.used_at)}</span>}
      </td>
      <td className={`${CELL} hidden align-top @min-[48rem]:table-cell`}>
        {dep.latest ? <span className="mono">{dep.latest}</span> : <span className="type-caption">—</span>}
        {dep.latest_at !== null && <span className="block type-caption">{date(dep.latest_at)}</span>}
      </td>
      <td className={`${CELL} hidden align-top whitespace-nowrap @min-[30rem]:table-cell`}>
        <span style={{ color: dep.behind.level === "major" ? LEVEL_WORDS.major.colour : undefined }}>{behindWords(dep)}</span>
        {dep.behind.releases !== null && dep.behind.releases > 0 && <span className="block type-caption">{many(dep.behind.releases, "release", "releases")}</span>}
      </td>
      <td className={`${CELL} hidden text-end align-top @min-[52rem]:table-cell`}>{dep.behind.days === null || dep.behind.days === 0 ? "—" : grouped(dep.behind.days)}</td>
      <td className={`${CELL} hidden text-end align-top @min-[42rem]:table-cell`}>
        {dep.vulns.length === 0 ? "—" : grouped(dep.vulns.length)}
        {worst && <span className="block type-caption">{SEVERITY_WORDS[worst].title}</span>}
      </td>
      <td className={`${CELL} hidden text-end align-top @min-[60rem]:table-cell`}>
        {dep.git ? grouped(dep.git.bumps) : "—"}
        {dep.git && dep.git.bot_bumps > 0 && <span className="block type-caption">{`${grouped(dep.git.bot_bumps)} by a Bot`}</span>}
      </td>
      <td className={`${CELL} ${LAST} align-top`}>
        <Pill tone={TONES[dep.priority]}>{PRIORITY_WORDS[dep.priority].title}</Pill>
        {dep.reasons.length > 0 && (
          <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 type-caption">
            {dep.reasons.map((r) => (
              <li key={r} className="max-w-64 text-pretty">
                {reasonWords(dep, r)}
              </li>
            ))}
          </ul>
        )}
      </td>
    </tr>
  );
}

function DepsGathering() {
  return (
    <ScreenFrame label="Gathering">
      <div role="status" className="flex flex-col gap-1 surface px-5 py-4">
        <p className="m-0 type-ui text-primary">Asking the package registries, OSV and GitHub about its dependencies…</p>
        <p className="m-0 type-caption">This takes a minute the first time. The screen fills in by itself.</p>
      </div>
      <DepsSkeletonBody />
    </ScreenFrame>
  );
}

function DepsSkeletonBody() {
  return (
    <div className="flex flex-col gap-gutter" aria-hidden>
      <div className="grid grid-cols-2 overflow-hidden surface @min-[40rem]:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 px-5 py-4">
            <Skeleton height={28} width={56} radius={1} index={i} />
            <Skeleton height={13} width={120} radius={1} index={i} />
          </div>
        ))}
      </div>
      <div className="grid gap-gutter @min-[56rem]:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="flex flex-col gap-3 surface px-5 py-5">
            <Skeleton height={18} width={120} radius={1} index={i} />
            <Skeleton height={160} radius={2} index={i} />
          </div>
        ))}
      </div>
      <div className="flex flex-col surface">
        <div className="flex flex-col gap-2 px-5 pt-5 pb-3">
          <Skeleton height={18} width={120} radius={1} index={5} />
          <Skeleton height={13} width={280} radius={1} index={5} />
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 border-t border-separator px-5 py-3">
            <Skeleton height={14} width={160} radius={1} index={i} />
            <Skeleton height={14} width={48} radius={1} index={i} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The Dependencies screen while its answer is fetched. */
export function DepsSkeleton() {
  return (
    <ScreenFrame label="Loading">
      <DepsSkeletonBody />
    </ScreenFrame>
  );
}
