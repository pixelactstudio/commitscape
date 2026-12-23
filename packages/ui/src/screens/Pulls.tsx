import { useContext, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { BoardPull, PullBoard, PullRow } from "@commitscape/data";
import { PageFailed } from "../ds";
import { grouped, within } from "../format";
import {
  PULLS_A_PAGE,
  pullReviewFilterOf,
  pullSizeFilterOf,
  pullSortOf,
  pullStatsAskOf,
  pullTableAskOf,
} from "../git/ask";
import { useGit } from "../git/source";
import { LoginsContext } from "../reader";
import { treeQuery } from "../code/data";
import { isFiltered, matches, groupsOf, type BoardFilter } from "../pulls/board";
import { BoardView, firstShown } from "../pulls/BoardView";
import { CycleSkeletonView, CycleView } from "../pulls/CycleView";
import { EmptyPulls } from "../pulls/Empty";
import type { Choice, FilterOptions } from "../pulls/FilterBar";
import type { PullLinks } from "../pulls/links";
import { ListView, type ListState } from "../pulls/ListView";
import { OneView, PullSkeletonView } from "../pulls/OneView";
import { Peek, type PeekPull } from "../pulls/Peek";
import { BoardSkeletonView } from "../pulls/Skeleton";
import { GitHubAction, PullBar, PullsBar, PullsPhoneTabs, type PullsView } from "../pulls/PullsBar";
import {
  authorsQuery,
  boardQuery,
  headerQuery,
  insightQuery,
  keptQuery,
  labelsQuery,
  listQuery,
  liveQuery,
  pairsQuery,
  statsQuery,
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

export function filterOf(route: Route): BoardFilter {
  return {
    q: route.q,
    author: route.author,
    reviewer: route.reviewer,
    label: route.label,
    size: pullSizeFilterOf(route.size),
    review: pullReviewFilterOf(route.review),
    stale: route.stale === "1" ? true : undefined,
    draft: route.draft === "yes" ? true : route.draft === "no" ? false : undefined,
  };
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
  const board = useQuery(boardQuery(git));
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

function neighbours(board: PullBoard | undefined, number: number) {
  const row = board?.rows.find((r) => r.number === number);
  if (!board || !row) return null;
  const own = board.rows.filter((r) => r.group === row.group);
  const at = own.findIndex((r) => r.number === number);
  return { row, at, own };
}

function OneBar({ route, board }: { route: Route; board: PullBoard | undefined }) {
  const git = useGit();
  const number = route.pr as number;
  const found = neighbours(board, number);
  const to = (r: BoardPull | undefined) => (r ? git.href({ ...route, pr: r.number }) : undefined);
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
      back={git.href({ ...route, pr: undefined })}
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
      pull: (number) => git.href({ ...route, screen: "pulls", pr: number, id: undefined }),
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
  const links = useLinks(route);
  const board = useQuery(boardQuery(git));
  const filter = filterOf(route);
  const sort = pullSortOf(route.by) ?? "acts";
  const data = board.data;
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

  const selected = route.id === 0 ? null : (route.id ?? firstShown(data, filter, sort));
  const rows = data.rows.filter((r) => matches(r, filter, data.at));
  const order = sort === "acts" ? groupsOf(rows).flatMap((g) => g.rows) : rows;
  const chosen = data.rows.find((r) => r.number === selected);
  const onSelect = (id: number) => go({ id }, true);
  return (
    <BoardView
      board={data}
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
            now={data.at}
            links={links}
            order={order.map((r) => r.number)}
            onSelect={onSelect}
          />
        ) : undefined
      }
    />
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
  const waits = useQuery(waitsQuery(git, { window: "1y" }));
  const place = order.indexOf(pull.number);
  const to = (n: number | undefined) => (n === undefined ? undefined : () => onSelect(n));
  return (
    <Peek
      key={pull.number}
      pull={pull}
      insight={insight.data}
      failed={insight.isError}
      usual={waits.data?.steps.find((s) => s.stage === "pickup")?.median}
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
  const links = useLinks(route);
  const ask = pullTableAskOf({ ...route, state, per: route.per ?? PULLS_A_PAGE }, meta.window);
  const list = useQuery(listQuery(git, state === "open" ? { ...ask, state: "open" } : ask));
  const board = useQuery(boardQuery(git));
  const authors = useQuery(authorsQuery(git));
  const labels = useQuery(labelsQuery(git));
  const stats = useQuery(statsQuery(git, pullStatsAskOf(route, meta.window)));
  const data = list.data;
  const filter = filterOf(route);
  const at = board.data?.at ?? git.status.builtAt;
  if (!data)
    return list.isError ? (
      <PageFailed words="The list could not be read." onRetry={() => void list.refetch()} />
    ) : (
      <BoardSkeletonView />
    );
  if (!data.read && board.data && !board.data.read)
    return <EmptyPulls board={board.data} route={route} />;
  const span = within(
    route.from !== undefined || route.to !== undefined ? "range" : windowOf(route, meta),
  );
  const selected = route.id === 0 ? null : (route.id ?? data.rows[0]?.number ?? null);
  const chosen: PullRow | undefined = data.rows.find((r) => r.number === selected);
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
    <ListView
      state={state}
      list={data}
      span={span}
      stale={list.isPlaceholderData}
      now={at}
      filter={filter}
      onFilter={(change) => go({ ...routeOfFilter(change), page: undefined, id: undefined }, true)}
      options={options}
      sort={pullSortOf(route.by) ?? "default"}
      onSort={(by) =>
        go({ by: by === "default" ? undefined : by, page: undefined, id: undefined }, true)
      }
      onPage={(page) => go({ page: page > 1 ? page : undefined, id: undefined }, true)}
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
            now={at}
            links={links}
            order={data.rows.map((r) => r.number)}
            onSelect={onSelect}
          />
        ) : undefined
      }
    />
  );
}

function Time({ meta, route }: ScreenProps) {
  const git = useGit();
  const links = useLinks(route);
  const ask = pullStatsAskOf(route, meta.window);
  const waits = useQuery(waitsQuery(git, ask));
  const board = useQuery(boardQuery(git));
  const data = waits.data;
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
    <CycleView
      waits={data}
      window={ask.window ?? "range"}
      board={board.data}
      links={links}
      now={board.data?.at ?? git.status.builtAt}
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
  );
}

function One({ route, number }: ScreenProps & { number: number }) {
  const git = useGit();
  const links = useLinks(route);
  const header = useQuery(headerQuery(git, number));
  const insight = useQuery(insightQuery(git, number));
  const h = header.data;
  const kept = useQuery(keptQuery(git, number, h?.git === true));
  const waits = useQuery(waitsQuery(git, { window: "1y" }));
  const pairs = useQuery(pairsQuery(git, { window: "1y" }));
  const live = useQuery(liveQuery(git, number));
  const board = useQuery(boardQuery(git));
  const tree = useQuery({ ...treeQuery(git), enabled: (insight.data?.files.length ?? 0) > 0 });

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
      now={Math.max(board.data?.at ?? 0, git.status.builtAt, h.updatedAt)}
      you={board.data?.you ?? null}
      links={links}
      insight={insight.data}
      insightFailed={insight.isError}
      onRetry={() => void insight.refetch()}
      waits={waits.data}
      live={live.data}
      tree={tree.isError ? null : tree.data}
      pairs={pairs.data}
      asked={row?.asked}
      commits={kept.data?.commits}
      description={git.conversation(number, "description")}
      conversation={git.conversation(number, "talk")}
      branch={branch}
    />
  );
}

/** The Pull requests screen while its first answer is read, in the shape of the view the address asks for. */
export function PullsSkeleton() {
  return <BoardSkeletonView />;
}
