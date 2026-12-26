import { useMemo } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PullBoard, PullList, PullRow } from "@commitscape/data";
import { PageFailed, useReportClock } from "../../ds";
import { useAwake } from "../../ds/awake";
import { grouped, within } from "../../format";
import { PULLS_A_PAGE, pullSortOf, pullStatsAskOf, pullTableAskOf } from "../../git/ask";
import { useGit } from "../../git/source";
import { isFiltered, matches, groupsOf, type BoardFilter } from "../../pulls/board";
import { BoardView } from "../../pulls/BoardView";
import { boardOf } from "../../pulls/briefs";
import { asksWhole, chosenOpen, filterOf } from "../../pulls/chosen";
import { usualWait } from "../../pulls/cycle";
import { EmptyPulls } from "../../pulls/Empty";
import type { Choice, FilterOptions } from "../../pulls/FilterBar";
import type { PullLinks } from "../../pulls/links";
import { ListView, type ListState } from "../../pulls/ListView";
import { Peek, type PeekPull } from "../../pulls/Peek";
import { ReadingLine } from "../../pulls/ReadingLine";
import { useWhileReading } from "../../pulls/useReading";
import { BoardSkeletonView } from "../../pulls/Skeleton";
import { PullsPhoneTabs } from "../../pulls/PullsBar";
import {
  authorsQuery,
  boardAboutQuery,
  boardQuery,
  firstBoardQuery,
  insightQuery,
  labelsQuery,
  listPagesQuery,
  listQuery,
  statsQuery,
  usualWaitsQuery,
} from "../../pulls/queries";
import { windowOf, type Route } from "../../route";
import type { ScreenProps } from "../props";
import { tabHrefs, useLinks } from "./links";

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

/** The pull requests of the view the address names. */
export function PullLists({ view, ...props }: ScreenProps & { view: ListState }) {
  return view === "open" ? <Open {...props} /> : <Listed {...props} state={view} />;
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
