import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  MessageSquare,
  Ruler,
  Tag as TagIcon,
  Users,
} from "lucide-react";
import {
  PULL_SIZES,
  pullSizeOf,
  type PullReviewFilter,
  type PullRow,
  type PullSort,
  type PullState,
  type PullStats,
} from "@commitscape/data";
import { pullOpenAskOf, pullSortOf, pullStatsAskOf, pullTableAskOf } from "../git/ask";
import { gitKey, useGit } from "../git/source";
import { grouped, many, WINDOW_WORDS } from "../format";
import { Avatar, Badge, Count, Delta, Legend, cx } from "../sheet/atoms";
import { MoreLink, Segmented } from "../sheet/controls";
import { FilterChip, FilterSelect } from "../sheet/filters";
import { DataTable, type DataColumn, type DataSort } from "../sheet/DataTable";
import type { Mark } from "../sheet/tones";
import { Col, Columns, Hero, Ledger, RuleH, Rows, SecHead, Section } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { fill } from "../sheet/tones";
import {
  agoOf,
  lookOf,
  percent,
  QUEUES,
  queueOf,
  periodsOf,
  periodTick,
  periodWords,
  TAB_WORDS,
} from "../pulls/model";
import { Columns as StoryColumns, type Column } from "../story/Columns";
import { useZoom } from "../charts/zoom";
import { Brush, BrushNote } from "../charts/Brush";
import { Donut } from "../charts/Donut";
import { Tooltip } from "../charts/Tip";
import { compact } from "../format";
import { useRepo } from "../story/context";
import { CycleTime } from "../pulls/Cycle";
import { labelsQuery, listQuery, statsQuery } from "../pulls/queries";
import { PullPage } from "../pulls/Pull";
import { short } from "../pulls/words";
import type { ScreenProps } from "./props";

const REVIEWERS_SHOWN = 6;
const PULL_PAGE = 30;

/** The repository's pull requests: how review flows over the Window, who reviews and how size slows a merge, then the list; or one pull request, when the address names it. */
export function PullsScreen({ meta, route, go }: ScreenProps) {
  return route.pr !== undefined ? (
    <PullPage number={route.pr} route={route} go={go} />
  ) : (
    <PullList meta={meta} route={route} go={go} />
  );
}

function PullList({ meta, route, go }: Pick<ScreenProps, "meta" | "route" | "go">) {
  const git = useGit();
  const window = route.window ?? meta.window;
  const span =
    route.from !== undefined || route.to !== undefined
      ? "the dates chosen"
      : (WINDOW_WORDS[window] ?? window);
  const stats = useQuery(statsQuery(git, pullStatsAskOf(route, meta.window)));
  const s = stats.data;
  if (stats.isError && !s) {
    return (
      <Section last>
        <SectionState
          kind="error"
          title="The pull requests could not be read"
          text={stats.error instanceof Error ? stats.error.message : undefined}
          action={{ label: "Try again", onClick: () => void stats.refetch() }}
          minHeight={320}
        />
      </Section>
    );
  }
  if (!s) return <PullsSkeleton />;
  const none = s.opened === 0 && s.merged === 0 && s.open === 0;
  const every = (state?: PullState) => {
    go({ state, page: undefined, by: undefined }, true);
    document.getElementById("every-pull")?.scrollIntoView({ behavior: "smooth" });
  };
  return (
    <div className="flex w-full flex-col">
      {none ? <EmptyHero s={s} span={span} go={go} /> : <WeekHero s={s} span={span} />}
      {s.open > 0 && (
        <Section label="Open pull requests">
          <Col>
            <OpenQueues meta={meta} route={route} s={s} onAll={() => every("open")} />
          </Col>
        </Section>
      )}
      {(!none || s.total > 0) && (
        <Section label="Every pull request" id="every-pull" last={none}>
          <Col>
            <PullBrowser meta={meta} route={route} go={go} span={span} />
          </Col>
        </Section>
      )}
      {!none && (
        <Section label="Cycle time">
          <CycleTime ask={pullStatsAskOf(route, meta.window)} span={span} />
        </Section>
      )}
      {!none && (
        <Section label="Load and size" last>
          <Columns>
            <Col w={600}>
              <Reviewers s={s} none={none} />
            </Col>
            <Col>
              <Sizes s={s} none={none} />
            </Col>
          </Columns>
        </Section>
      )}
    </div>
  );
}

function WeekHero({ s, span }: { s: PullStats; span: string }) {
  const merge = s.mergeTime.median;
  const first = s.firstReview.median;
  const unreviewed =
    s.unreviewed.of > 0 ? Math.round((s.unreviewed.n * 100) / s.unreviewed.of) : null;
  const series = s.months ? periodsOf(s.months).periods : [];
  const unit = s.months ? periodsOf(s.months).unit : "week";
  const zoom = useZoom(series);
  const before = s.mergeTime.before ?? null;
  const cols: Column[] = zoom.shown.map((p) => ({
    start: p.from,
    value: p.merged + p.closed,
    compare: p.opened,
    inWindow: true,
    parts: [
      { value: p.merged, colour: "var(--data)" },
      { value: p.closed, colour: fill("gone") },
    ],
  }));
  return (
    <Hero
      ledger={
        <Ledger
          label={`Opened in ${span}`}
          figure={grouped(s.opened)}
          below={
            before !== null && merge !== null ? (
              <Delta
                value={Math.round((merge - before) / 3600)}
                unit="h"
                against="to merge, on the span before"
              />
            ) : undefined
          }
          rows={[
            {
              label: "Merged",
              value: grouped(s.merged),
              aux: s.opened > 0 ? percent(s.merged, s.opened) : undefined,
            },
            { label: "Closed unmerged", value: grouped(s.closed) },
            {
              label: "Open now",
              value: grouped(s.open),
              aux: s.idle > 0 ? `${grouped(s.idle)} idle` : undefined,
              explain:
                "Open now, however long ago they were opened; idle when nothing happened on GitHub for 90 days.",
            },
            { label: "First review", value: first === null ? "–" : short(first), aux: "median" },
            {
              label: "Time to merge",
              value: merge === null ? "–" : short(merge),
              aux: s.mergeTime.p90 !== null ? `median, ${short(s.mergeTime.p90)} at p90` : "median",
            },
            {
              label: "Merged unreviewed",
              value: unreviewed === null ? "–" : grouped(s.unreviewed.n),
              aux: unreviewed === null ? undefined : `${unreviewed}%`,
            },
            {
              label: "Reviewers",
              value: grouped(s.reviewersTotal?.people ?? s.reviewers.length),
              aux: "people",
            },
          ]}
        />
      }
      head={
        <SecHead
          title={`Pull requests by ${unit}`}
          sub={`Merged and closed each ${unit}, in front of the ones opened that ${unit} in grey.`}
        />
      }
      chart={
        cols.length === 0 ? (
          <SectionState
            title="No weekly numbers"
            text="This Build read no pull request dates to count by week."
            minHeight={220}
          />
        ) : (
          <>
            <StoryColumns
              cols={cols}
              height={240}
              windowBand={false}
              label={`Pull requests merged, closed and opened each ${unit}`}
              onBrush={zoom.zoom}
              onReset={zoom.reset}
              tick={(_, i) => {
                const p = zoom.shown[i];
                return p ? periodTick(p, unit, i, zoom.shown.length) || null : null;
              }}
              tip={(_, i) => {
                const p = zoom.shown[i];
                if (!p) return null;
                return (
                  <Tooltip
                    title={periodWords(p, unit)}
                    rows={[
                      { label: "Merged", value: grouped(p.merged), tone: "brand" },
                      { label: "Closed", value: grouped(p.closed), tone: "gone" },
                      { label: "Opened", value: grouped(p.opened), tone: "past" },
                    ]}
                  />
                );
              }}
            />
            {series.length > 8 && (
              <Brush
                values={series.map((p) => p.opened)}
                range={zoom.range}
                onChange={zoom.set}
                onReset={zoom.reset}
                label={`${unit[0]?.toUpperCase()}${unit.slice(1)}s shown`}
                words={(i) => (series[i] ? periodWords(series[i], unit) : "")}
              />
            )}
          </>
        )
      }
      foot={
        <Legend
          items={[
            { label: "Merged", tone: "brand" },
            { label: "Closed", tone: "gone" },
            { label: "Opened", tone: "past" },
          ]}
        />
      }
      footRight={
        cols.length > 0 ? (
          <BrushNote
            zoomed={zoom.range !== null}
            range={
              zoom.range && zoom.shown[0]
                ? `${periodWords(zoom.shown[0], unit)} – ${periodWords(zoom.shown.at(-1) ?? zoom.shown[0], unit)}`
                : undefined
            }
            detail={
              zoom.range
                ? `${grouped(zoom.shown.reduce((n, p) => n + p.opened, 0))} opened`
                : undefined
            }
          />
        ) : undefined
      }
    />
  );
}

function EmptyHero({ s, span, go }: { s: PullStats; span: string; go: ScreenProps["go"] }) {
  return (
    <Hero
      ledger={
        <Ledger
          label="Pull requests"
          figure={
            <>
              0<span className="ms-2 t-body tracking-normal text-ink-3">in {span}</span>
            </>
          }
          rows={[
            { label: "Open now", value: grouped(s.open) },
            { label: "All time", value: grouped(s.total) },
            { label: "Reviewers", value: grouped(s.reviewersTotal?.people ?? 0), aux: "people" },
          ]}
        />
      }
      head={
        <SecHead
          title="Pull requests by week"
          sub={`Opened, merged and closed each week of ${span}.`}
        />
      }
      chart={
        <SectionState
          icon={GitPullRequest}
          title={`No pull requests in ${span}`}
          text={
            s.total === 0
              ? "None has been read for this repository: commits go straight to main here."
              : `Commits went straight to main in ${span}. ${many(s.total, "pull request was", "pull requests were")} read from earlier.`
          }
          action={{
            label: "Open the Commit List",
            onClick: () => go({ screen: "commits", pr: undefined }),
          }}
          minHeight={198}
        />
      }
    />
  );
}

function Reviewers({ s, none }: { s: PullStats; none: boolean }) {
  const git = useGit();
  const waiting = useQuery({
    queryKey: gitKey(git, "pull-waiting"),
    queryFn: () => git.pullWaiting?.() ?? Promise.resolve(null),
    staleTime: 5 * 60_000,
    retry: false,
    enabled: !!git.pullWaiting && !none,
  });
  const asked = new Map((waiting.data?.reviewers ?? []).map((r) => [r.login, r.pulls]));
  const list = s.reviewers.slice(0, REVIEWERS_SHOWN);
  const max = Math.max(1, ...list.map((r) => r.pulls));
  const total = s.reviewersTotal;
  const rest = total
    ? {
        people: total.people - list.length,
        reviews: total.reviews - list.reduce((a, r) => a + r.reviews, 0),
      }
    : null;
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Who reviews"
        sub="Reviews given in the Window, and how quickly each person answers."
      />
      {none || list.length === 0 ? (
        <SectionState
          icon={Users}
          title="Nobody reviews here yet"
          text="Reviews show here once pull requests are reviewed in the Window."
          minHeight={200}
        />
      ) : (
        <div className="flex flex-col">
          <div className="flex h-7 items-center gap-4 px-2 t-th text-ink-3">
            <span className="flex-1">Reviewer</span>
            <span className="w-[170px] text-end">Pull requests</span>
            <span className="w-14 text-end">Reviews</span>
            <span className="w-[76px] text-end">Typical</span>
            <span
              className="w-16 text-end"
              title={
                waiting.data?.read
                  ? "Open pull requests that ask them for a review now, from GitHub"
                  : "Sign in to read who is asked to review now"
              }
            >
              Waiting
            </span>
          </div>
          <Rows className="border-t border-rule">
            {list.map((r) => {
              const w = asked.get(r.login.toLowerCase());
              return (
                <div key={r.login} className="flex min-h-11 items-center gap-4 px-2">
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <Avatar login={r.login} name={r.login} size={20} />
                    <span className="truncate t-body text-ink">{r.login}</span>
                  </span>
                  <span className="flex w-[170px] items-center justify-end gap-2.5">
                    <Meter value={r.pulls} max={max} width={110} />
                    <span className="w-[30px] text-end t-body-m text-ink tabular-nums">
                      {grouped(r.pulls)}
                    </span>
                  </span>
                  <span className="w-14 text-end t-body text-ink tabular-nums">
                    {grouped(r.reviews)}
                  </span>
                  <span className="w-[76px] text-end t-body text-ink tabular-nums">
                    {r.median === null ? "–" : short(r.median)}
                  </span>
                  <span className="flex w-16 justify-end">
                    {w ? <Count n={w} /> : <span className="t-body text-ink-4">–</span>}
                  </span>
                </div>
              );
            })}
          </Rows>
          {rest && rest.people > 0 && (
            <p className="m-0 flex h-9 items-center border-t border-rule px-2 t-small text-ink-3">{`${many(rest.people, "more person", "more people")} gave ${many(rest.reviews, "review", "reviews")}`}</p>
          )}
        </div>
      )}
    </div>
  );
}

function Sizes({ s, none }: { s: PullStats; none: boolean }) {
  const bounds = (i: number) => {
    const hi = PULL_SIZES[i]?.under ?? null;
    const lo = i > 0 ? (PULL_SIZES[i - 1]?.under ?? 0) : 0;
    return hi === null
      ? `> ${compact(lo)}`
      : i === 0
        ? `≤ ${hi}`
        : `${grouped(lo + 1)}–${compact(hi)}`;
  };
  const shades = [
    "var(--brand-200)",
    "var(--brand-300)",
    "var(--brand-400)",
    "var(--data)",
    "var(--brand-700)",
  ];
  const opened = s.sizes.reduce((n, x) => n + x.opened, 0);
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="Size" sub="Lines changed in a pull request. Bigger ones wait longer." />
      {none || s.sizes.every((x) => x.opened + x.merged === 0) ? (
        <SectionState
          icon={Ruler}
          title="No sizes to compare"
          text="Sizes and how long each waits show once pull requests are opened."
          minHeight={200}
        />
      ) : (
        <>
          <Donut
            label="Pull requests opened by size"
            size={128}
            thick={18}
            figure={grouped(opened)}
            unit="opened"
            parts={s.sizes.map((x, i) => ({
              label: `${PULL_SIZES[i]?.label ?? x.size}, ${bounds(i)}`,
              value: x.opened,
              colour: shades[i] ?? "var(--data)",
              note:
                x.mergeMedian === null || x.mergeMedian === undefined
                  ? undefined
                  : `${short(x.mergeMedian)} to merge, typically`,
            }))}
          />
        </>
      )}
    </div>
  );
}

const STATE_ICON = {
  open: GitPullRequest,
  merged: GitMerge,
  closed: GitPullRequestClosed,
  draft: GitPullRequestDraft,
} as const;
const QUEUE_SHOWN = 5;

function PullLine({
  r,
  anchor,
  route,
}: {
  r: PullRow;
  anchor: number;
  route: ScreenProps["route"];
}) {
  const git = useGit();
  const state = r.state === "open" && r.draft ? "draft" : r.state;
  const Icon = STATE_ICON[state];
  const idle =
    r.state === "open" && anchor - r.updatedAt > 30 * 86_400
      ? Math.floor((anchor - r.updatedAt) / 86_400)
      : null;
  const size = PULL_SIZES.find((p) => p.id === pullSizeOf(r.additions + r.deletions))?.label;
  return (
    <a
      href={git.href({ ...route, pr: r.number, tab: undefined })}
      className="row-hover flex min-h-[58px] items-center gap-4 rounded-md px-2 text-inherit no-underline"
    >
      <Icon size={16} className="shrink-0 text-ink-3" aria-label={state} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate t-body-m text-ink">{r.title}</span>
          <span className="shrink-0 t-body text-ink-3 tabular-nums">#{r.number}</span>
          {r.labels.slice(0, 2).map((l) => (
            <Badge key={l.name} outline className="max-w-[96px] shrink-0 truncate">
              {l.name}
            </Badge>
          ))}
          {idle !== null && <Badge tone="quiet">Idle {idle} days</Badge>}
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          {r.author && <Avatar login={r.author} name={r.author} size={16} />}
          <span className="truncate t-small text-ink-2">{r.author ?? "someone"}</span>
          <span className="shrink-0 t-small text-ink-3">
            {r.state === "merged" && r.mergedAt
              ? `merged ${agoOf(anchor, r.mergedAt)}`
              : r.state === "closed" && r.closedAt
                ? `closed ${agoOf(anchor, r.closedAt)}`
                : `opened ${agoOf(anchor, r.createdAt)}`}
            {r.changedFiles !== null ? ` · ${many(r.changedFiles, "file", "files")}` : ""}
          </span>
        </span>
      </span>
      <span className="flex w-40 items-center justify-end gap-2">
        {size && (
          <span className="inline-flex h-5 min-w-6 items-center justify-center rounded-[5px] border border-rule-strong px-1 text-[11px] font-medium text-ink-2">
            {size}
          </span>
        )}
        <span className="t-body text-add tabular-nums">+{compact(r.additions)}</span>
        <span className="t-body text-remove tabular-nums">−{compact(r.deletions)}</span>
      </span>
      <span className="flex w-16 -space-x-1">
        {r.reviewers.slice(0, 3).map((login) => (
          <span key={login} title={login} className="rounded-full ring-2 ring-(--color-bg-page)">
            <Avatar login={login} name={login} size={20} />
          </span>
        ))}
      </span>
      <span className="flex w-11 items-center justify-end gap-1 t-body text-ink-2 tabular-nums">
        {r.comments !== null && (
          <>
            <MessageSquare size={14} className="text-ink-3" aria-hidden />
            {grouped(r.comments)}
          </>
        )}
      </span>
      <span className="w-16 text-end t-small text-ink-3">
        {agoOf(anchor, r.updatedAt).replace(" ago", "")}
      </span>
    </a>
  );
}

function OpenQueues({
  meta,
  route,
  s,
  onAll,
}: Pick<ScreenProps, "meta" | "route"> & { s: PullStats; onAll: () => void }) {
  const git = useGit();
  const list = useQuery(listQuery(git, pullOpenAskOf(route, meta.window)));
  const data = list.data;
  const anchor = Math.max(git.status.builtAt, data?.span?.until ?? 0);
  const viewer = useRepo()?.viewer ?? null;
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const flip = (k: string) =>
    setOpened((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const rest = data ? data.total - data.rows.length : 0;
  return (
    <>
      <SecHead
        title="Open pull requests"
        sub={`By what each one waits for${viewer ? "; what waits on you first" : ""}. ${grouped(s.open)} open now.`}
        right={<MoreLink onClick={onAll}>Every pull request</MoreLink>}
      />
      {list.isError && !data ? (
        <SectionState
          kind="error"
          title="The open pull requests could not be read"
          action={{ label: "Try again", onClick: () => void list.refetch() }}
        />
      ) : !data ? (
        <SkelRows n={6} />
      ) : data.rows.length === 0 ? (
        <SectionState
          kind="clear"
          title="No open pull requests"
          text={`Nothing waits. ${many(s.total, "pull request was", "pull requests were")} read, all of them settled.`}
          minHeight={200}
        />
      ) : (
        <div className="flex w-full flex-col overflow-x-auto">
          <div className="flex min-w-[840px] flex-col gap-3">
            {QUEUES.map((q) => {
              const mine = data.rows.filter((r) => queueOf(r, viewer, anchor) === q.key);
              if (mine.length === 0) return null;
              const all = opened.has(q.key);
              return (
                <div key={q.key} className="flex flex-col">
                  <div className="flex h-9 items-center justify-between gap-2 rounded-md bg-sunken px-2">
                    <span className="flex items-center gap-2 t-small-m text-ink">
                      {q.word}
                      <Count n={mine.length} />
                    </span>
                    {mine.length > QUEUE_SHOWN && (
                      <MoreLink onClick={() => flip(q.key)}>
                        {all ? "Fewer" : `${grouped(mine.length - QUEUE_SHOWN)} more`}
                      </MoreLink>
                    )}
                  </div>
                  <Rows>
                    {(all ? mine : mine.slice(0, QUEUE_SHOWN)).map((r) => (
                      <PullLine key={r.number} r={r} anchor={anchor} route={route} />
                    ))}
                  </Rows>
                </div>
              );
            })}
            {rest > 0 && (
              <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 border-t border-rule px-2">
                <span className="t-small text-ink-3 tabular-nums">
                  {`${grouped(rest)} older open ${rest === 1 ? "one" : "ones"}`}
                  {s.idle > 0 ? `, ${grouped(s.idle)} idle for 90 days or more` : ""}
                </span>
                <MoreLink onClick={onAll}>All {grouped(data.total)} open</MoreLink>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

const TABLE_STATES = ["all", "open", "merged", "closed"] as const;
type TableState = (typeof TABLE_STATES)[number];

const SORT_OF: Partial<Record<PullSort, DataSort>> = {
  created: { key: "opened", dir: "desc" },
  oldest: { key: "opened", dir: "asc" },
  updated: { key: "updated", dir: "desc" },
  size: { key: "size", dir: "desc" },
  comments: { key: "comments", dir: "desc" },
};

const byOf = (s: DataSort | null): PullSort | undefined =>
  !s
    ? undefined
    : s.key === "opened"
      ? s.dir === "desc"
        ? "created"
        : "oldest"
      : s.dir === "desc" && (s.key === "updated" || s.key === "size" || s.key === "comments")
        ? s.key
        : undefined;

const REVIEW_WORDS: Record<PullReviewFilter, string> = {
  none: "Not reviewed",
  reviewed: "Reviewed",
  approved: "Approved",
  changes: "Changes requested",
};

const STATE_BADGE: Record<PullState | "draft", Mark | undefined> = {
  open: "active",
  draft: undefined,
  merged: "violet",
  closed: "gone",
};

function PullBrowser({
  meta,
  route,
  go,
  span,
}: Pick<ScreenProps, "meta" | "route" | "go"> & { span: string }) {
  const git = useGit();
  const state: TableState = (TABLE_STATES as readonly string[]).includes(route.state ?? "")
    ? (route.state as TableState)
    : "all";
  const list = useQuery(listQuery(git, pullTableAskOf(route, meta.window)));
  const labels = useQuery(labelsQuery(git));
  const authors = useQuery({
    queryKey: gitKey(git, "pull-authors", ""),
    queryFn: () => git.pullAuthors(""),
    staleTime: 10 * 60_000,
    retry: 1,
  });
  const data = list.data;
  const anchor = Math.max(git.status.builtAt, data?.span?.until ?? 0);
  const sort = pullSortOf(route.by);
  const filtered = !!(
    route.author ||
    route.reviewer ||
    route.label ||
    route.q ||
    route.size ||
    route.review
  );
  const set = (change: Partial<ScreenProps["route"]>) => go({ ...change, page: undefined }, true);
  const authorOptions = [
    ...(route.author && !(authors.data ?? []).some((a) => a.login === route.author)
      ? [{ login: route.author, pulls: 0 }]
      : []),
    ...(authors.data ?? []),
  ];
  const columns: DataColumn<PullRow>[] = [
    {
      key: "title",
      header: "Pull request",
      cell: (r) => {
        const look = lookOf(r);
        return (
          <a
            href={git.href({ ...route, pr: r.number, tab: undefined })}
            className="flex min-w-0 items-center gap-3 text-inherit no-underline [&:hover_.title]:underline"
          >
            <look.Icon size={16} className={cx("shrink-0", look.tone)} aria-label={look.word} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-2">
                <span className="title truncate t-body-m text-ink">{r.title}</span>
                <span className="shrink-0 t-body text-ink-3 tabular-nums">#{r.number}</span>
                {r.labels.slice(0, 2).map((l) => (
                  <Badge key={l.name} outline className="max-w-[96px] shrink-0 truncate">
                    {l.name}
                  </Badge>
                ))}
              </span>
              <span className="flex min-w-0 items-center gap-1.5">
                {r.author && <Avatar login={r.author} name={r.author} size={16} />}
                <span className="shrink-0 t-small text-ink-2">{r.author ?? "someone"}</span>
                <span className="truncate t-small text-ink-3">
                  {r.base ? `into ${r.base}` : ""}
                  {r.changedFiles !== null
                    ? `${r.base ? " · " : ""}${many(r.changedFiles, "file", "files")}`
                    : ""}
                </span>
              </span>
            </span>
          </a>
        );
      },
    },
    {
      key: "state",
      header: "State",
      width: 104,
      cell: (r) => {
        const look = lookOf(r);
        const k = r.state === "open" && r.draft ? "draft" : r.state;
        return (
          <Badge tone={STATE_BADGE[k]} outline={k === "draft"}>
            {look.word}
          </Badge>
        );
      },
    },
    {
      key: "size",
      header: "Size",
      width: 148,
      align: "end",
      sort: true,
      cell: (r) => {
        const size = PULL_SIZES.find((p) => p.id === pullSizeOf(r.additions + r.deletions))?.label;
        return (
          <span className="inline-flex items-center justify-end gap-2 whitespace-nowrap">
            {size && (
              <span className="inline-flex h-5 min-w-6 items-center justify-center rounded-[5px] border border-rule-strong px-1 text-[11px] font-medium text-ink-2">
                {size}
              </span>
            )}
            <span className="t-small text-add tabular-nums">+{compact(r.additions)}</span>
            <span className="t-small text-remove tabular-nums">−{compact(r.deletions)}</span>
          </span>
        );
      },
    },
    {
      key: "reviewers",
      header: "Reviewers",
      width: 96,
      cell: (r) =>
        r.reviewers.length === 0 ? (
          <span className="t-small text-ink-4">–</span>
        ) : (
          <span className="flex -space-x-1">
            {r.reviewers.slice(0, 3).map((login) => (
              <span
                key={login}
                title={login}
                className="rounded-full ring-2 ring-(--color-bg-page)"
              >
                <Avatar login={login} name={login} size={20} />
              </span>
            ))}
            {r.reviewers.length > 3 && (
              <span className="ps-2 t-small text-ink-3">+{r.reviewers.length - 3}</span>
            )}
          </span>
        ),
    },
    {
      key: "comments",
      header: "Comments",
      width: 96,
      align: "end",
      sort: true,
      cell: (r) =>
        r.comments === null ? null : (
          <span className="inline-flex items-center gap-1 t-body text-ink-2 tabular-nums">
            <MessageSquare size={14} className="text-ink-3" aria-hidden />
            {grouped(r.comments)}
          </span>
        ),
    },
    {
      key: "opened",
      header: "Opened",
      width: 104,
      align: "end",
      sort: true,
      cell: (r) => (
        <span
          className="t-small whitespace-nowrap text-ink-3"
          title={new Date(r.createdAt * 1000).toUTCString()}
        >
          {agoOf(anchor, r.createdAt)}
        </span>
      ),
    },
    {
      key: "updated",
      header: "Updated",
      width: 128,
      align: "end",
      sort: true,
      cell: (r) => (
        <span className="t-small whitespace-nowrap text-ink-3">
          {r.state === "merged" && r.mergedAt
            ? `merged ${agoOf(anchor, r.mergedAt).replace(" ago", "")}`
            : r.state === "closed" && r.closedAt
              ? `closed ${agoOf(anchor, r.closedAt).replace(" ago", "")}`
              : agoOf(anchor, r.updatedAt)}
        </span>
      ),
    },
  ];
  const counts = data?.counts;
  return (
    <>
      <SecHead
        title="Every pull request"
        sub={
          state === "open"
            ? "Open now, however long ago they were opened."
            : state === "merged"
              ? `Merged in ${span}.`
              : state === "closed"
                ? `Closed without a merge in ${span}.`
                : `Opened in ${span}, by whatever became of them.`
        }
      />
      <DataTable
        label="Pull requests"
        noun={["pull request", "pull requests"]}
        columns={columns}
        rows={data?.rows ?? []}
        rowKey={(r) => r.number}
        total={data?.total ?? 0}
        loading={!data && !list.isError}
        stale={list.isPlaceholderData}
        minWidth={960}
        page={data?.page ?? route.page ?? 1}
        onPage={(p) => go({ page: p > 1 ? p : undefined }, true)}
        pageSize={route.per ?? PULL_PAGE}
        sizes={[10, 30, 50, 100]}
        onPageSize={(n) => go({ per: n === PULL_PAGE ? undefined : n, page: undefined }, true)}
        sort={(sort && SORT_OF[sort]) ?? null}
        onSort={(s) => set({ by: byOf(s) })}
        search={{
          label: "Find pull requests by title or number",
          placeholder: "Title or #number",
          value: route.q ?? "",
          onChange: (q) => set({ q: q.trim() ? q : undefined }),
        }}
        lead={
          <Segmented
            label="State"
            value={state}
            options={TABLE_STATES.map((t) => ({
              value: t,
              label: t === "all" ? "All" : TAB_WORDS[t],
              count: t !== "all" && counts ? grouped(counts[t]) : undefined,
            }))}
            onChange={(t) => set({ state: t === "all" ? undefined : t, by: undefined })}
          />
        }
        filters={
          <>
            {route.reviewer && (
              <FilterChip label="Any reviewer" onClear={() => set({ reviewer: undefined })}>
                Reviewed by {route.reviewer}
              </FilterChip>
            )}
            <FilterSelect
              label="Author"
              icon={Users}
              all="Anyone"
              value={route.author ?? null}
              search="Find a person"
              options={authorOptions.map((a) => ({
                value: a.login,
                label: a.login,
                hint: a.pulls > 0 ? grouped(a.pulls) : undefined,
                lead: <Avatar login={a.login} name={a.login} size={16} />,
              }))}
              onChange={(v) => set({ author: v ?? undefined })}
            />
            {(labels.data?.length ?? 0) > 0 && (
              <FilterSelect
                label="Label"
                icon={TagIcon}
                all="Any"
                value={route.label ?? null}
                search="Find a label"
                options={(labels.data ?? []).map((l) => ({
                  value: l.name,
                  label: l.name,
                  hint: grouped(l.pulls),
                }))}
                onChange={(v) => set({ label: v ?? undefined })}
              />
            )}
            <FilterSelect
              label="Size"
              icon={Ruler}
              all="Any"
              value={route.size ?? null}
              options={PULL_SIZES.map((p) => ({ value: p.id, label: p.label }))}
              onChange={(v) => set({ size: v ?? undefined })}
            />
            <FilterSelect
              label="Review"
              icon={MessageSquare}
              all="Any"
              value={route.review ?? null}
              options={(Object.keys(REVIEW_WORDS) as PullReviewFilter[]).map((k) => ({
                value: k,
                label: REVIEW_WORDS[k],
              }))}
              onChange={(v) => set({ review: v ?? undefined })}
            />
          </>
        }
        empty={
          list.isError ? (
            <SectionState
              kind="error"
              title="The list could not be read"
              action={{ label: "Try again", onClick: () => void list.refetch() }}
            />
          ) : filtered ? (
            <SectionState
              title="No pull requests match"
              text="Try fewer words, or another author, label, size or review."
              action={{
                label: "Clear the filters",
                onClick: () =>
                  set({
                    author: undefined,
                    reviewer: undefined,
                    label: undefined,
                    q: undefined,
                    size: undefined,
                    review: undefined,
                  }),
              }}
              minHeight={220}
            />
          ) : (
            <SectionState
              icon={GitPullRequest}
              title={
                state === "all"
                  ? `No pull requests in ${span}`
                  : `No ${TAB_WORDS[state].toLowerCase()} pull requests`
              }
              text={state === "open" ? "Nothing waits." : "Try a longer Window."}
              minHeight={220}
            />
          )
        }
      />
    </>
  );
}

/** The Pull requests screen while its numbers are read: the hero, the two tables and the list in their shape. */
export function PullsSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger rows={7} />
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={160} h={16} />
          <SkelBars n={10} h={260} />
        </div>
      </div>
      <RuleH />
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <div className="flex-1">
          <SkelRows n={6} />
        </div>
        <div className="flex-1">
          <SkelRows n={5} avatar={false} />
        </div>
      </div>
    </div>
  );
}
