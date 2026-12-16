import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownWideNarrow,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  MessageSquare,
  Ruler,
  Tag as TagIcon,
  Users,
  X,
} from "lucide-react";
import {
  PULL_SIZES,
  pullSizeOf,
  type PullRow,
  type PullState,
  type PullStats,
} from "@commitscape/data";
import { pullAskOf, pullFilterOf, pullSortOf, pullStatsAskOf } from "../git/ask";
import { gitKey, useGit } from "../git/source";
import { grouped, many, WINDOW_WORDS } from "../format";
import { Avatar, Badge, Count, Delta, Legend, cx } from "../sheet/atoms";
import { Button, MoreLink, Segmented } from "../sheet/controls";
import { FilterField, FilterSelect } from "../sheet/filters";
import { Col, Columns, Hero, Ledger, RuleH, Rows, SecHead, Section } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { fill } from "../sheet/tones";
import {
  agoOf,
  percent,
  QUEUES,
  queueOf,
  periodsOf,
  periodTick,
  periodWords,
  sortsOf,
  TAB_WORDS,
} from "../pulls/model";
import { Columns as StoryColumns, type Column } from "../story/Columns";
import { useZoom } from "../charts/zoom";
import { BrushNote } from "../charts/Brush";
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
  return (
    <div className="flex w-full flex-col">
      {none ? <EmptyHero s={s} span={span} go={go} /> : <WeekHero s={s} span={span} />}
      {(!none || s.open > 0) && (
        <Section label="Pull requests" last={none}>
          <Col>
            <PullTable meta={meta} route={route} go={go} span={span} s={s} />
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
          <StoryColumns
            cols={cols}
            height={240}
            windowBand={false}
            label={`Pull requests merged, closed and opened each ${unit}`}
            onBrush={zoom.zoom}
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
            onReset={zoom.reset}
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

function PullTable({
  meta,
  route,
  go,
  span,
  s,
}: Pick<ScreenProps, "meta" | "route" | "go"> & { span: string; s: PullStats }) {
  const git = useGit();
  const ask = pullAskOf(route, meta.window);
  const list = useQuery(listQuery(git, ask));
  const labels = useQuery(labelsQuery(git));
  const tab = pullFilterOf(route.state);
  const data = list.data;
  const anchor = Math.max(git.status.builtAt, data?.span?.until ?? 0);
  const authors = data?.authors ?? [];
  const sorts = sortsOf(tab);
  const sort = pullSortOf(route.by) ?? "default";
  const filtered = !!(
    route.author ||
    route.reviewer ||
    route.label ||
    route.q ||
    route.size ||
    route.review ||
    route.stale ||
    route.draft
  );
  const total = data?.total ?? 0;
  const viewer = useRepo()?.viewer ?? null;
  const grouped_ = tab === "open" && !filtered && sort === "default" && !route.page;
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const flip = (k: string) =>
    setOpened((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  return (
    <>
      <SecHead
        title={tab === "open" ? "Open pull requests" : `${TAB_WORDS[tab]} pull requests`}
        sub={
          grouped_
            ? `By what each one waits for${viewer ? "; what waits on you first" : ""}. ${grouped(s.open)} open, ${grouped(s.opened)} opened in ${span}.`
            : s.opened > 0
              ? `${grouped(s.opened)} opened in ${span}, newest first.`
              : `None opened in ${span}.`
        }
      />
      <div
        role="toolbar"
        aria-label="Find pull requests"
        className={cx("flex flex-wrap items-center gap-2", s.total === 0 && "hidden")}
      >
        <Segmented
          label="State"
          value={tab}
          options={(["open", "merged", "closed"] as PullState[]).map((t) => ({
            value: t,
            label: TAB_WORDS[t],
            count: data ? grouped(data.counts[t]) : undefined,
          }))}
          onChange={(t) =>
            go({ state: t === "open" ? undefined : t, by: undefined, page: undefined }, true)
          }
        />
        <span className="hidden flex-1 lg:block" />
        <FilterField
          name="pulls"
          label="Find pull requests by title or number"
          placeholder="Title or #number"
          width={200}
          value={route.q ?? ""}
          onChange={(q) => go({ q: q.trim() ? q : undefined, page: undefined }, true)}
        />
        {authors.length > 0 && (
          <FilterSelect
            label="Author"
            icon={Users}
            all="Anyone"
            value={route.author ?? null}
            search="Find a person"
            options={authors.map((a) => ({
              value: a.login,
              label: a.login,
              hint: grouped(a.pulls),
              lead: <Avatar login={a.login} name={a.login} size={16} />,
            }))}
            onChange={(v) => go({ author: v ?? undefined, page: undefined }, true)}
          />
        )}
        {route.reviewer && (
          <Button
            size="sm"
            trailing={X}
            onClick={() => go({ reviewer: undefined, page: undefined }, true)}
          >
            Reviewed by {route.reviewer}
          </Button>
        )}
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
            onChange={(v) => go({ label: v ?? undefined, page: undefined }, true)}
          />
        )}
        <FilterSelect
          label="Sort"
          icon={ArrowDownWideNarrow}
          all={sorts[0]?.label ?? "Newest"}
          value={sort === "default" ? null : sort}
          options={sorts.slice(1).map((o) => ({ value: o.value, label: o.label }))}
          onChange={(v) => go({ by: v ?? undefined, page: undefined }, true)}
        />
      </div>
      {list.isError && !data ? (
        <SectionState
          kind="error"
          title="The list could not be read"
          action={{ label: "Try again", onClick: () => void list.refetch() }}
        />
      ) : !data ? (
        <SkelRows n={6} />
      ) : data.rows.length === 0 ? (
        filtered ? (
          <SectionState
            title="No pull requests match"
            text="Try fewer words or another author or label."
            action={{
              label: "Clear the filters",
              onClick: () =>
                go(
                  {
                    author: undefined,
                    reviewer: undefined,
                    label: undefined,
                    q: undefined,
                    size: undefined,
                    review: undefined,
                    stale: undefined,
                    draft: undefined,
                    page: undefined,
                  },
                  true,
                ),
            }}
            minHeight={220}
          />
        ) : s.total === 0 ? (
          <SectionState
            icon={GitPullRequest}
            title={`No ${TAB_WORDS[tab].toLowerCase()} pull requests`}
            text="None has been read for this repository. New ones show here with their reviews."
            action={{ label: "Open on GitHub", href: `${git.github}/pulls` }}
            minHeight={220}
          />
        ) : (
          <SectionState
            kind={tab === "open" ? "clear" : "empty"}
            icon={tab === "open" ? undefined : GitCommitHorizontal}
            title={`No ${TAB_WORDS[tab].toLowerCase()} pull requests`}
            text={
              tab === "open"
                ? `Nothing waits. ${many(s.total, "pull request was", "pull requests were")} read, all of them settled.`
                : `None ${tab === "merged" ? "merged" : "closed"} in ${span}.`
            }
            minHeight={220}
          />
        )
      ) : (
        <div
          className={cx(
            "flex w-full flex-col overflow-x-auto transition-opacity",
            list.isPlaceholderData && "opacity-60",
          )}
        >
          <div className="flex min-w-[840px] flex-col gap-1">
            {grouped_ ? (
              QUEUES.map((q) => {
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
              })
            ) : (
              <Rows className="border-t border-rule">
                {data.rows.map((r) => (
                  <PullLine key={r.number} r={r} anchor={anchor} route={route} />
                ))}
              </Rows>
            )}
            {total > data.rows.length && (
              <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 border-t border-rule px-2">
                <span className="t-small text-ink-3 tabular-nums">
                  {grouped(total - data.rows.length)} more {TAB_WORDS[tab].toLowerCase()}
                  {tab === "open" && s.idle > 0
                    ? `, ${grouped(s.idle)} of them idle for 90 days or more`
                    : ""}
                </span>
                <MoreLink
                  href={`${git.github}/pulls?q=${encodeURIComponent(`is:pr is:${tab === "open" ? "open" : tab === "merged" ? "merged" : "closed is:unmerged"}`)}`}
                >
                  All {grouped(total)} {TAB_WORDS[tab].toLowerCase()}
                </MoreLink>
              </div>
            )}
          </div>
        </div>
      )}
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
