import { useMemo } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PullHeader } from "@commitscape/data";
import { failureOf } from "../../arriving";
import { PageFailed, useReportClock, useSiteParts } from "../../ds";
import { useGit } from "../../git/source";
import { treeQuery } from "../../code/data";
import { ChangesView } from "../../pulls/ChangesView";
import { filesOfPages, filesUnknown } from "../../pulls/changes";
import { EmptyPulls } from "../../pulls/Empty";
import type { PullLinks } from "../../pulls/links";
import { OneView, PullSkeletonView } from "../../pulls/OneView";
import {
  boardAboutQuery,
  changesQuery,
  headerQuery,
  insightQuery,
  keptQuery,
  liveQuery,
  pairsQuery,
  usualWaitsQuery,
} from "../../pulls/queries";
import { screenRoute } from "../../route";
import type { ScreenProps } from "../props";
import { useLinks } from "./links";

/** One pull request: its conversation or its changes. */
export function OnePull({ route, number }: ScreenProps & { number: number }) {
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
