import { useContext, useMemo } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PullBoard, PullHeader, PullList, PullRow } from "@commitscape/data";
import { failureOf } from "../arriving";
import { PageFailed, useReportClock, useSiteParts } from "../ds";
import { useAwake } from "../ds/awake";
import { grouped, within } from "../format";
import { PULLS_A_PAGE, pullSortOf, pullStatsAskOf, pullTableAskOf } from "../git/ask";
import { useGit } from "../git/source";
import { LoginsContext } from "../reader";
import { treeQuery } from "../code/data";
import { isFiltered, matches, groupsOf, type BoardFilter } from "../pulls/board";
import { BoardView } from "../pulls/BoardView";
import { ChangesView } from "../pulls/ChangesView";
import { filesOfPages, filesUnknown } from "../pulls/changes";
import { boardOf, type BoardAbout } from "../pulls/briefs";
import { asksWhole, chosenOpen, filterOf } from "../pulls/chosen";
import { usualWait } from "../pulls/cycle";
import { CycleSkeletonView, CycleView } from "../pulls/CycleView";
import { EmptyPulls } from "../pulls/Empty";
import type { Choice, FilterOptions } from "../pulls/FilterBar";
import type { PullLinks } from "../pulls/links";
import { ListView, type ListState } from "../pulls/ListView";
import { OneView, PullSkeletonView } from "../pulls/OneView";
import { Peek, type PeekPull } from "../pulls/Peek";
import { ReadingLine } from "../pulls/ReadingLine";
import { useWhileReading } from "../pulls/useReading";
import { BoardSkeletonView } from "../pulls/Skeleton";
import { GitHubAction, PullBar, PullsBar, PullsPhoneTabs, type PullsView } from "../pulls/PullsBar";
import {
  authorsQuery,
  boardAboutQuery,
  boardQuery,
  changesQuery,
  firstBoardQuery,
  headerQuery,
  insightQuery,
  keptQuery,
  labelsQuery,
  listPagesQuery,
  listQuery,
  liveQuery,
  pairsQuery,
  statsQuery,
  usualWaitsQuery,
  waitsQuery,
} from "../pulls/queries";
import { routeTo, commit, file, issue, person } from "../to";
import { screenRoute, windowOf, type Route } from "../route";
import type { BarProps, OwnBar } from "./bar";
import type { ScreenProps } from "./props";

export function viewOf(route: Pick<Route, "tab" | "state">): PullsView {
  if (route.tab === "time") return "time";
  return route.state === "merged" || route.state === "closed" || route.state === "all"
    ? route.state
    : "open";
}

const routeOfFilter = (change: BoardFilter): Partial<Route> => ({
  ...("q" in change ? { q: change.q } : {}),
  ...("author" in change ? { author: change.author } : {}),
  ...("reviewer" in change ? { reviewer: change.reviewer } : {}),
  ...("label" in change ? { label: change.label } : {}),
  ...("size" in change ? { size: change.size } : {}),
  ...("review" in change ? { review: change.review } : {}),
  ...("stale" in change ? { stale: change.stale ? "1" : undefined } : {}),
  ...("draft" in change
    ? { draft: change.draft === undefined ? undefined : change.draft ? "yes" : "no" }
    : {}),
});

function tabHrefs(href: (route: Route) => string, route: Route) {
  const base: Route = {
    ...route,
    screen: "pulls",
    pr: undefined,
    id: undefined,
    page: undefined,
    by: undefined,
    tab: undefined,
    state: undefined,
  };
  return {
    open: href(base),
    merged: href({ ...base, state: "merged" }),
    closed: href({ ...base, state: "closed" }),
    time: href({ ...base, tab: "time" }),
  };
}

/** The Pull requests page's bar, and on one pull request its number for the phone's bar. */
export function pullsBar(props: BarProps): OwnBar {
  const { pr } = props.route;
  return {
    bar: <PullsBarFor {...props} />,
    ...(pr === undefined ? {} : { page: `Pull request ${pr}` }),
  };
}

/** The Pull requests page's head: its views with their counts and the way to GitHub, or on one pull request the way back and to its neighbours. */
function PullsBarFor({ route, window, actions, share }: BarProps) {
  const git = useGit();
  const about = route.pr === undefined ? [] : [route.pr];
  const board = useQuery(boardAboutQuery(git, ...about));
  if (route.pr !== undefined) return <OneBar route={route} board={board.data} />;
  const view = viewOf(route);
  return (
    <PullsBar
      view={view}
      counts={board.data?.counts ?? null}
      hrefs={tabHrefs(git.href.bind(git), route)}
      actions={
        view === "time" ? (
          <>
            {window}
            {share ?? actions}
          </>
        ) : (
          <>
            {view !== "open" && window}
            <GitHubAction href={`${git.github}/pulls`} />
          </>
        )
      }
    />
  );
}

function neighbours(board: BoardAbout | undefined, number: number) {
  const row = board?.order.find((r) => r.number === number);
  if (!board || !row) return null;
  const own = board.order.filter((r) => r.group === row.group);
  const at = own.findIndex((r) => r.number === number);
  return { row, at, own };
}

function OneBar({ route, board }: { route: Route; board: BoardAbout | undefined }) {
  const git = useGit();
  const number = route.pr as number;
  const found = neighbours(board, number);
  const to = (r: { number: number } | undefined) => (r ? git.href({ ...route, pr: r.number }) : undefined);
  const words: Record<string, string> = {
    you: "that wait for you",
    first_review: "that need a first review",
    reviewers: "with reviewers",
    author: "with the author",
    merge: "ready to merge",
    idle: "that are Idle",
  };
  return (
    <PullBar
      number={number}
      back={git.href({ ...route, pr: undefined, tab: undefined })}
      place={
        found
          ? `${grouped(found.at + 1)} of ${grouped(found.own.length)} ${words[found.row.group]}`
          : undefined
      }
      previous={to(found?.own[found.at - 1])}
      next={to(found?.own[found.at + 1])}
    />
  );
}

function useLinks(route: Route): PullLinks {
  const git = useGit();
  const logins = useContext(LoginsContext);
  return useMemo(() => {
    const ids = new Map([...logins].map(([id, login]) => [login.toLowerCase(), id]));
    return {
      pull: (number) =>
        git.href({ ...route, screen: "pulls", pr: number, id: undefined, tab: undefined }),
      pullTab: (number, tab) =>
        git.href({ ...route, screen: "pulls", pr: number, id: undefined, tab }),
      person: (login) => {
        const id = ids.get(login.toLowerCase());
        return id === undefined ? undefined : git.href(routeTo(route, person(id)));
      },
      file: (path) => git.href(routeTo(route, file(path))),
      commit: (sha) => git.href(routeTo(route, commit(sha))),
      issue: (number) => (git.issue ? git.href(routeTo(route, issue(number))) : undefined),
      github: git.github,
    };
  }, [git, route, logins]);
}

/** The repository's pull requests: the open ones by who acts next, the merged and closed ones, how long they take, or the one the address names. */
export function PullsScreen(props: ScreenProps) {
  const { route } = props;
  if (route.pr !== undefined) return <One {...props} number={route.pr} />;
  const view = viewOf(route);
  if (view === "time") return <Time {...props} />;
  if (view === "open") return <Open {...props} />;
  return <Listed {...props} state={view} />;
}

function Open({ meta, route, go }: ScreenProps) {
  const git = useGit();
  const { now } = useReportClock();
  const links = useLinks(route);
  const filter = filterOf(route);
  const sort = pullSortOf(route.by) ?? "acts";
  const first = useQuery({ ...firstBoardQuery(git), enabled: false }).data;
  const whole = asksWhole(route);
  const reached = useAwake() || whole;
  const board = useQuery({ ...boardQuery(git), enabled: reached || !first });
  const drawn = useMemo(() => first && boardOf(first), [first]);
  const data = board.data ?? (whole ? undefined : drawn);
  useWhileReading(git, data?.reading);
  const nothing = !!data && !!filter.q && data.rows.every((r) => !matches(r, filter, data.at));
  const merged = useQuery({
    ...listQuery(git, { state: "merged", q: filter.q ?? "", window: "all", per: 10 }),
    enabled: nothing,
  });

  if (!data)
    return board.isError ? (
      <PageFailed
        words="The pull requests could not be read."
        onRetry={() => void board.refetch()}
      />
    ) : (
      <BoardSkeletonView />
    );
  if (!data.read || (data.counts.open === 0 && !isFiltered(filter)))
    return <EmptyPulls board={data} route={route} />;
  if (data.more > 0 && (isFiltered(filter) || sort !== "acts"))
    return <Listed meta={meta} route={route} go={go} params={{}} state="open" />;

  const selected = chosenOpen(data, route);
  const rows = data.rows.filter((r) => matches(r, filter, data.at));
  const order = sort === "acts" ? groupsOf(rows).flatMap((g) => g.rows) : rows;
  const chosen = (board.data ?? first?.board)?.rows.find((r) => r.number === selected);
  const onSelect = (id: number) => go({ id }, true);
  return (
    <>
      <ReadingLine reading={data.reading} />
      <BoardView
        board={data}
        now={now}
        filter={filter}
        onFilter={(change) => go({ ...routeOfFilter(change), id: undefined }, true)}
        options={optionsOfBoard(data)}
        sort={sort}
        onSort={(by) => go({ by: by === "acts" ? undefined : by, id: undefined }, true)}
        selected={selected}
        onSelect={onSelect}
        onOpen={(pr) => go({ pr, id: undefined })}
        links={links}
        tabs={
          <PullsPhoneTabs
            view="open"
            counts={data.counts}
            hrefs={tabHrefs(git.href.bind(git), route)}
          />
        }
        stale={
          board.isError
            ? {
                since: new Date(board.dataUpdatedAt).toTimeString().slice(0, 5),
                retry: () => void board.refetch(),
              }
            : null
        }
        elsewhere={
          merged.data && merged.data.total > 0
            ? {
                label: `See the ${grouped(merged.data.total)} that were merged`,
                href: git.href({ ...route, state: "merged", window: "all", id: undefined }),
              }
            : undefined
        }
        peek={
          chosen ? (
            <PeekOf
              pull={chosen}
              you={data.you}
              now={now}
              links={links}
              order={order.map((r) => r.number)}
              onSelect={onSelect}
            />
          ) : undefined
        }
      />
    </>
  );
}

const counted = (values: (string | null | undefined)[]): Choice[] => {
  const by = new Map<string, number>();
  for (const v of values) if (v) by.set(v, (by.get(v) ?? 0) + 1);
  return [...by.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([value, n]) => ({ value, label: value, hint: grouped(n) }));
};

const optionsOfBoard = (board: PullBoard): FilterOptions => ({
  authors: counted(board.rows.map((r) => r.author)),
  reviewers: counted(
    board.rows.flatMap((r) => [...new Set([...r.reviewers, ...r.asked.map((a) => a.login)])]),
  ),
  labels: counted(board.rows.flatMap((r) => r.labels.map((l) => l.name))),
});

function PeekOf({
  pull,
  you,
  now: at,
  links,
  order,
  onSelect,
}: {
  pull: PeekPull;
  you: string | null;
  now: number;
  links: PullLinks;
  order: number[];
  onSelect: (number: number) => void;
}) {
  const git = useGit();
  const insight = useQuery(insightQuery(git, pull.number));
  const waits = useQuery(usualWaitsQuery(git, { window: "1y" }));
  const place = order.indexOf(pull.number);
  const to = (n: number | undefined) => (n === undefined ? undefined : () => onSelect(n));
  return (
    <Peek
      key={pull.number}
      pull={pull}
      insight={insight.data}
      failed={insight.isError}
      usual={usualWait(waits.data)}
      you={you}
      now={at}
      links={links}
      onPrevious={to(order[place - 1])}
      onNext={to(order[place + 1])}
      onClose={() => onSelect(0)}
    />
  );
}

function Listed({ meta, route, go, state }: ScreenProps & { state: ListState }) {
  const git = useGit();
  const { now } = useReportClock();
  const client = useQueryClient();
  const links = useLinks(route);
  const ask = pullTableAskOf(
    { ...route, state, page: undefined, per: route.per ?? PULLS_A_PAGE },
    meta.window,
  );
  const asked = state === "open" ? { ...ask, state: "open" as const } : ask;
  const list = useInfiniteQuery(
    listPagesQuery(git, asked, client.getQueryData<PullList>(listQuery(git, asked).queryKey)),
  );
  const board = useQuery(boardAboutQuery(git));
  const authors = useQuery(authorsQuery(git));
  const labels = useQuery(labelsQuery(git));
  const stats = useQuery(statsQuery(git, pullStatsAskOf(route, meta.window)));
  const head = list.data?.pages[0];
  const reading = head?.reading ?? board.data?.reading;
  useWhileReading(git, reading);
  const rows = useMemo(() => {
    const seen = new Map<number, PullRow>();
    for (const page of list.data?.pages ?? []) for (const r of page.rows) seen.set(r.number, r);
    return [...seen.values()];
  }, [list.data]);
  const filter = filterOf(route);
  if (!head)
    return list.isError ? (
      <PageFailed words="The list could not be read." onRetry={() => void list.refetch()} />
    ) : (
      <BoardSkeletonView />
    );
  if (!head.read && board.data && !board.data.read)
    return <EmptyPulls board={board.data} route={route} />;
  const span = within(
    route.from !== undefined || route.to !== undefined ? "range" : windowOf(route, meta),
  );
  const selected = route.id === 0 ? null : (route.id ?? rows[0]?.number ?? null);
  const chosen: PullRow | undefined = rows.find((r) => r.number === selected);
  const onSelect = (id: number) => go({ id }, true);
  const options: FilterOptions = {
    authors: (authors.data ?? []).map((a) => ({
      value: a.login,
      label: a.login,
      hint: grouped(a.pulls),
    })),
    reviewers: (stats.data?.reviewers ?? []).map((r) => ({
      value: r.login,
      label: r.login,
      hint: grouped(r.pulls),
    })),
    labels: (labels.data ?? []).map((l) => ({
      value: l.name,
      label: l.name,
      hint: grouped(l.pulls),
    })),
  };
  return (
    <>
      <ReadingLine reading={reading} />
      <ListView
        state={state}
        list={head}
        rows={rows}
        more={{
          has: !!list.hasNextPage,
          loading: list.isFetchingNextPage,
          load: () => void list.fetchNextPage(),
        }}
        span={span}
        busy={list.isPlaceholderData}
        now={now}
        filter={filter}
        onFilter={(change) =>
          go({ ...routeOfFilter(change), page: undefined, id: undefined }, true)
        }
        options={options}
        sort={pullSortOf(route.by) ?? "default"}
        onSort={(by) =>
          go({ by: by === "default" ? undefined : by, page: undefined, id: undefined }, true)
        }
        selected={selected}
        onSelect={onSelect}
        onOpen={(pr) => go({ pr, id: undefined })}
        links={links}
        tabs={
          <PullsPhoneTabs
            view={state}
            counts={board.data?.counts ?? null}
            hrefs={tabHrefs(git.href.bind(git), route)}
          />
        }
        peek={
          chosen ? (
            <PeekOf
              pull={chosen}
              you={board.data?.you ?? null}
              now={now}
              links={links}
              order={rows.map((r) => r.number)}
              onSelect={onSelect}
            />
          ) : undefined
        }
      />
    </>
  );
}

function Time({ meta, route }: ScreenProps) {
  const git = useGit();
  const { now } = useReportClock();
  const links = useLinks(route);
  const ask = pullStatsAskOf(route, meta.window);
  const waits = useQuery(waitsQuery(git, ask));
  const data = waits.data;
  const late = data?.late.longest.map((p) => p.number) ?? [];
  const board = useQuery({ ...boardAboutQuery(git, ...late), enabled: !!data });
  useWhileReading(git, data?.reading ?? board.data?.reading);
  if (!data)
    return waits.isError ? (
      <PageFailed
        words="How long they take could not be read."
        onRetry={() => void waits.refetch()}
      />
    ) : (
      <CycleSkeletonView />
    );
  if (!data.read && board.data && !board.data.read)
    return <EmptyPulls board={board.data} route={route} />;
  return (
    <>
      <ReadingLine reading={data.reading ?? board.data?.reading} />
      <CycleView
        waits={data}
        window={ask.window ?? "range"}
        board={board.data}
        links={links}
        now={now}
        allUnreviewed={git.href({
          ...route,
          tab: undefined,
          state: undefined,
          review: "none",
          id: undefined,
        })}
        tabs={
          <PullsPhoneTabs
            view="time"
            counts={board.data?.counts ?? null}
            hrefs={tabHrefs(git.href.bind(git), route)}
          />
        }
      />
    </>
  );
}

function One({ route, number }: ScreenProps & { number: number }) {
  const git = useGit();
  const { now } = useReportClock();
  const links = useLinks(route);
  const header = useQuery(headerQuery(git, number));
  const insight = useQuery(insightQuery(git, number));
  const h = header.data;
  const kept = useQuery(keptQuery(git, number, h?.git === true));
  const waits = useQuery(usualWaitsQuery(git, { window: "1y" }));
  const author = h?.author ?? null;
  const pairs = useQuery({
    ...pairsQuery(git, { window: "1y" }, author ?? ""),
    enabled: author !== null,
  });
  const live = useQuery(liveQuery(git, number));
  const board = useQuery(boardAboutQuery(git, number));
  const tree = useQuery({ ...treeQuery(git), enabled: (insight.data?.files.length ?? 0) > 0 });
  const view = route.tab === "changes" ? "changes" : "conversation";
  const unknown = !!h && filesUnknown(h, insight.data);
  const listing = useInfiniteQuery({ ...changesQuery(git, number), enabled: unknown });
  const client = useQueryClient();
  const listed = useMemo(
    () =>
      unknown
        ? {
            files: filesOfPages(listing.data?.pages),
            total: listing.data?.pages[0]?.total ?? null,
            read: listing.data?.pages[0]?.read ?? true,
            loading: listing.isPending,
          }
        : undefined,
    [unknown, listing.data, listing.isPending],
  );

  if (header.isError) {
    const missing =
      header.error instanceof Error && /No such pull request/.test(header.error.message);
    return missing ? (
      <EmptyPulls missing={number} route={route} />
    ) : (
      <PageFailed
        words={`Pull request #${number} could not be read.`}
        onRetry={() => void header.refetch()}
      />
    );
  }
  if (!h) return <PullSkeletonView />;
  const row = board.data?.rows.find((r) => r.number === number);
  const branch =
    h.head && !h.fork ? git.href({ ...screenRoute(route, "branches"), branch: h.head }) : undefined;
  return (
    <OneView
      key={number}
      h={h}
      now={now}
      you={board.data?.you ?? null}
      links={links}
      insight={insight.data}
      insightFailed={insight.isError}
      onRetry={() => void insight.refetch()}
      waits={waits.data}
      live={live.isError ? null : live.data}
      tree={tree.isError ? null : tree.data}
      pairs={pairs.data}
      asked={row?.asked}
      commits={kept.data?.commits}
      description={git.conversation(number, "description")}
      conversation={git.conversation(number, "talk")}
      branch={branch}
      view={view}
      changes={view === "changes" ? <Changes h={h} links={links} /> : undefined}
      listed={listed}
      onWarmChanges={() => void client.prefetchInfiniteQuery(changesQuery(git, number))}
    />
  );
}

function Changes({ h, links }: { h: PullHeader; links: PullLinks }) {
  const git = useGit();
  const site = useSiteParts();
  const read = useInfiniteQuery(changesQuery(git, h.number));
  const files = useMemo(() => filesOfPages(read.data?.pages), [read.data]);
  const notes = useMemo(() => (read.data?.pages ?? []).flatMap((p) => p.notes), [read.data]);
  const first = read.data?.pages[0];
  return (
    <ChangesView
      files={files}
      notes={notes}
      total={first?.total ?? h.changedFiles}
      added={h.additions}
      removed={h.deletions}
      signedIn={first?.read ?? true}
      loading={read.isPending}
      failed={read.isError ? failureOf(read.error).words : null}
      more={{
        has: !!read.hasNextPage,
        loading: read.isFetchingNextPage,
        load: () => void read.fetchNextPage(),
      }}
      github={`${links.github}/pull/${h.number}`}
      fileHref={links.file}
      onRetry={() => void read.refetch()}
      onSignIn={site.visitor?.onSignIn}
    />
  );
}

/** The Pull requests screen while its first answer is read, in the shape of the view the address asks for. */
export function PullsSkeleton() {
  return <BoardSkeletonView />;
}
