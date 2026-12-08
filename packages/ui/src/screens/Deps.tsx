import { useContext, useMemo, type ReactNode } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { totalOf, type Dependencies, type Dependency } from "@commitscape/data";
import { useSection } from "../data";
import { countsOf, ecosystemsOf, groupDeps, isFlagged, registriesRead, STATUS_WORDS, type DepGroup } from "../deps/model";
import { ReportHrefContext, useNoReportHref, type ReportHref } from "../deps/links";
import { Explain } from "../explain";
import { date, grouped, many } from "../format";
import { Panel } from "../kit/layout";
import { InlineLink, Pill, type PillTone } from "../kit/primitives";
import { Nothing } from "../motion/Nothing";
import { Failed, NoMatch, NumberCell, NumberStrip, ScreenFrame } from "./kit";
import { useReload } from "./reload";
import type { ScreenProps } from "./props";

const DAY = 86_400;

const SAMPLED = "of its newest 100 commits";

const TONES: Record<Dependency["status"], PillTone> = {
  retired: "warning",
  abandoned: "warning",
  one_person: "warning",
  quiet: "quiet",
  healthy: "brand",
  unknown: "neutral",
};

const SHOWS = [
  ["all", "All"],
  ["flagged", "Flagged"],
] as const;

/** Every direct dependency in the manifests at HEAD, grouped by status: its versions, its latest release, and who keeps its repository going. */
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
  return <DepsView deps={data} anchor={meta.anchor} status={route.status} ecosystem={route.eco} go={go} stale={stale} />;
}

function DepsView({ deps, anchor, status, ecosystem, go, stale }: { deps: Dependencies; anchor: number; status: string | undefined; ecosystem: string | undefined; go: ScreenProps["go"]; stale: boolean }) {
  const useHref = useContext(ReportHrefContext) ?? useNoReportHref;
  const repos = useMemo(() => [...new Set(deps.packages.flatMap((d) => (d.repo ? [d.repo] : [])))], [deps]);
  const href = useHref(repos);
  const show = status === "flagged" ? "flagged" : "all";
  const groups = groupDeps(deps.packages, { status: show, ecosystem });
  const counts = countsOf(deps.packages);
  const flagged = deps.packages.filter(isFlagged).length;
  const ecosystems = ecosystemsOf(deps.packages);
  const registries = registriesRead(deps.packages);
  if (deps.packages.length === 0) {
    return (
      <ScreenFrame stale={stale}>
        <div className="surface">
          <Nothing compact title="No direct dependencies" words="No package.json, Cargo.toml, go.mod, pyproject.toml or requirements file at HEAD declares any." />
        </div>
      </ScreenFrame>
    );
  }
  return (
    <ScreenFrame stale={stale}>
      <section aria-label="Dependencies in numbers">
        <NumberStrip>
          <NumberCell id="direct" value={grouped(totalOf(deps, "packages", deps.packages))} label="direct dependencies" note={`in ${many(deps.manifests.length, "manifest", "manifests")}`} />
          <NumberCell id="flagged" value={grouped(flagged)} label="flagged" note={flagged > 0 ? `${counts.retired} retired, ${counts.abandoned} abandoned, ${counts.one_person} one person` : "none retired, abandoned or one person"} />
          <NumberCell id="healthy" value={grouped(counts.healthy)} label="healthy" note={counts.quiet > 0 ? `and ${grouped(counts.quiet)} quiet` : undefined} />
          <NumberCell id="read" value={date(deps.read_at)} label="read" note={registries ? githubNote(deps.github) : "from the manifests only"} />
        </NumberStrip>
      </section>
      {deps.github !== "read" && (
        <p role="note" className="m-0 surface px-5 py-3 type-caption text-pretty">
          {registries
            ? `${deps.github === "failed" ? "GitHub did not answer" : "GitHub was not asked"}, so no dependency’s commits were read: its status rests on its registry alone, and is unknown when the registry shows a release in the last year.`
            : "Neither the package registries nor GitHub were asked, so each dependency is listed from its manifests alone and its status is unknown."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl label="Show" size="md" value={show} onChange={(v) => go({ status: v === "flagged" ? "flagged" : undefined }, true)}>
          {SHOWS.map(([value, words]) => (
            <SegmentedControlItem key={value} value={value} label={value === "flagged" ? `${words} (${grouped(flagged)})` : words} />
          ))}
        </SegmentedControl>
        {ecosystems.length > 1 && (
          <Selector
            label="Ecosystem"
            isLabelHidden
            hasClear
            placeholder="Every ecosystem"
            size="sm"
            width={200}
            value={ecosystem ?? null}
            onChange={(v: string | null) => go({ eco: v ?? undefined }, true)}
            options={ecosystems.map((e) => ({ value: e.ecosystem, label: e.ecosystem, description: many(e.count, "dependency", "dependencies") }))}
          />
        )}
      </div>
      {groups.length === 0 ? (
        <div className="surface">
          <NoMatch what="dependencies" words={show === "flagged" ? "None of these is retired, abandoned or kept by one person." : undefined} onClear={() => go({ status: undefined, eco: undefined }, true)} />
        </div>
      ) : (
        groups.map((g) => <Group key={g.status} group={g} anchor={anchor} href={href} />)
      )}
      <Explain>
        A direct dependency is declared in a manifest at HEAD; each counts once per ecosystem and name. Maintainers made at least 3 commits on its default branch in the last 90 days. Bus Factor is the fewest people who made more than 80% of
        its commits in the last 365 days; bots are left out. A busy repository is read from its newest 100 commits. Retired: deprecated on its registry or archived on GitHub. Abandoned: no commit and no release in 365 days. Flagged means
        retired, abandoned or one person.
      </Explain>
    </ScreenFrame>
  );
}

function githubNote(github: Dependencies["github"]): string {
  if (github === "read") return "from the registries and GitHub";
  if (github === "failed") return "GitHub did not answer";
  return "from the registries only";
}

const CELL = "px-3 py-2.5 align-top";

function Head({ children, align = "start", className = "" }: { children: ReactNode; align?: "start" | "end"; className?: string }) {
  return (
    <th scope="col" className={`h-10 border-b border-separator px-3 py-0 type-caption font-medium whitespace-nowrap ${align === "end" ? "text-end" : "text-start"} ${className}`}>
      {children}
    </th>
  );
}

function Group({ group, anchor, href }: { group: DepGroup; anchor: number; href: ReportHref }) {
  const words = STATUS_WORDS[group.status];
  return (
    <Panel
      id={`deps-${group.status}`}
      title={words.title}
      description={words.words}
      actions={<Pill tone={TONES[group.status]}>{many(group.packages.length, "dependency", "dependencies")}</Pill>}
      padding={0}
    >
      <div className="@container min-w-0 overflow-x-auto pb-2">
        <table className="w-full border-collapse text-start type-ui tnum">
          <caption className="sr-only">{`${words.title} dependencies`}</caption>
          <thead>
            <tr>
              <Head className="ps-5">Dependency</Head>
              <Head className="hidden @min-[36rem]:table-cell">Version</Head>
              <Head className="hidden @min-[48rem]:table-cell">Latest</Head>
              <Head className="hidden @min-[42rem]:table-cell">Last commit</Head>
              <Head align="end" className="hidden @min-[30rem]:table-cell">
                Maintainers
              </Head>
              <Head align="end" className="pe-5">
                Bus Factor
              </Head>
            </tr>
          </thead>
          <tbody className="[&>tr]:border-t [&>tr]:border-separator [&>tr:first-child]:border-t-0">
            {group.packages.map((d) => (
              <Row key={`${d.ecosystem}:${d.name}`} dep={d} anchor={anchor} href={href} />
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function ago(anchor: number, at: number): string {
  const days = Math.floor((anchor - at) / DAY);
  if (days <= 0) return "today";
  if (days < 60) return `${days} ${days === 1 ? "day" : "days"} ago`;
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

function Row({ dep, anchor, href }: { dep: Dependency; anchor: number; href: ReportHref }) {
  const report = dep.repo ? href(dep.repo) : undefined;
  const version = dep.resolved ?? (dep.wanted || "any");
  return (
    <tr className="row-hover" data-dep={`${dep.ecosystem}:${dep.name}`}>
      <th scope="row" className="py-2.5 ps-5 pe-3 text-start align-top font-normal">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="mono break-all text-primary">{dep.name}</span>
          <Pill tone="quiet">{dep.ecosystem}</Pill>
          {dep.dev && <Pill tone="quiet">dev</Pill>}
          {dep.deprecated && <Pill tone="warning">deprecated</Pill>}
          {dep.archived && <Pill tone="warning">archived</Pill>}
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
        </span>
      </th>
      <td className={`${CELL} hidden @min-[36rem]:table-cell`}>
        <span className="mono">{version}</span>
        {dep.resolved && dep.wanted && dep.wanted !== dep.resolved && <span className="block type-caption">wants {dep.wanted}</span>}
      </td>
      <td className={`${CELL} hidden @min-[48rem]:table-cell`}>
        {dep.latest ? <span className="mono">{dep.latest}</span> : <span className="type-caption">—</span>}
        {dep.latest_at !== null && <span className="block type-caption">{date(dep.latest_at)}</span>}
      </td>
      <td className={`${CELL} hidden whitespace-nowrap @min-[42rem]:table-cell`}>{lastCommit(dep, anchor)}</td>
      <td className={`${CELL} hidden text-end @min-[30rem]:table-cell`}>{dep.maintainers === null ? "—" : grouped(dep.maintainers)}</td>
      <td className={`${CELL} pe-5 text-end`}>
        {dep.bus_factor === null ? "—" : grouped(dep.bus_factor)}
        {dep.sampled && <span className="ms-auto block max-w-28 type-caption text-pretty">{SAMPLED}</span>}
      </td>
    </tr>
  );
}

function lastCommit(dep: Dependency, anchor: number): ReactNode {
  if (dep.last_commit !== null) return ago(anchor, dep.last_commit);
  if (dep.maintainers !== null) return <span className="type-caption">over a year ago</span>;
  return <span className="type-caption">—</span>;
}

function DepsGathering() {
  return (
    <ScreenFrame label="Gathering">
      <div role="status" className="flex flex-col gap-1 surface px-5 py-4">
        <p className="m-0 type-ui text-primary">Asking the package registries and GitHub about its dependencies…</p>
        <p className="m-0 type-caption">This takes a minute the first time. The screen fills in by itself.</p>
      </div>
      <DepsSkeletonBody />
    </ScreenFrame>
  );
}

function DepsSkeletonBody() {
  return (
    <div className="flex flex-col gap-gutter" aria-hidden>
      <div className="grid grid-cols-2 overflow-hidden surface @min-[40rem]:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 px-5 py-4">
            <Skeleton height={28} width={56} radius={1} index={i} />
            <Skeleton height={13} width={120} radius={1} index={i} />
          </div>
        ))}
      </div>
      <Skeleton height={36} width={240} radius={2} index={4} />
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
