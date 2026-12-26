import { useMemo } from "react";
import { useQuery, useSuspenseQueries } from "@tanstack/react-query";
import type { Ages, Days, FileTable, Landscape, Outline, Yours } from "@commitscape/data";
import { depsNeeds, historyDays, WHOLE } from "../briefs";
import { dataQuery, sectionOf, useLazyBrief, useLazySection, useSource } from "../data";
import { Notice, useReportClock } from "../ds";
import { pullStatsAskOf } from "../git/ask";
import { waitsInShort } from "../pulls/briefs";
import { gitKey, useGitOptional } from "../git/source";
import { useReader } from "../reader";
import { datesOf, windowOf } from "../route";
import { useRepo } from "../repo";
import { NOT_COUNTED, type Tab } from "./overview/Drawing";
import { Head, type RepoInfo } from "./overview/Head";
import { OverviewSkeleton as Shape } from "./overview/Skeleton";
import { OverviewView, type Look, type Merged } from "./overview/View";
import { findings, type Span } from "./overview/words";
import { isYoung, YOUNG_COMMITS, YoungView } from "./overview/Young";
import type { ScreenProps } from "./props";
import { useReload } from "./reload";

const TABS: readonly Tab[] = ["commits", "people", "lines", "merged"];

export function OverviewSkeleton() {
  return <Shape name={useRepo()?.name} />;
}

/** What the pull requests add to the Overview; a Report without git data has none of it. */
function usePulls({ route, meta }: Pick<ScreenProps, "route" | "meta">) {
  const git = useGitOptional();
  const ask = pullStatsAskOf(route, meta.window);
  const key = JSON.stringify(ask);
  const source = git ?? { id: "none" };
  const stats = useQuery({
    queryKey: gitKey(source, "pull-stats", key),
    queryFn: () => git!.pullStats(ask),
    enabled: git !== null,
    staleTime: 60_000,
    retry: false,
  });
  const waits = useQuery({
    queryKey: gitKey(source, "pull-waits", key, "short"),
    queryFn: async () => waitsInShort(await git!.pullWaits!(ask)),
    enabled: !!git?.pullWaits,
    staleTime: 60_000,
    retry: false,
  });
  const loading = (git !== null && stats.isPending) || (!!git?.pullWaits && waits.isPending);
  const failed = stats.isError || waits.isError;
  const unread = waits.data?.read === false;
  const waited = waits.data?.read ? waits.data : null;
  const count = unread ? null : (waited?.merged ?? stats.data?.merged ?? null);
  const merged: Merged = {
    stats: unread ? null : (stats.data ?? null),
    merged: count,
    before: unread ? null : (stats.data?.mergedBefore ?? null),
    loading,
    why: failed ? "Could not be read" : "Not read",
  };
  const retry = () => {
    void stats.refetch();
    if (git?.pullWaits) void waits.refetch();
  };
  const at = Math.max(stats.dataUpdatedAt, waits.dataUpdatedAt);
  const lastRead = at > 0 ? new Date(at).toTimeString().slice(0, 5) : undefined;
  return { merged, waits: waited, loading, failed, lastRead, retry };
}

export function Overview({ meta, route, go, params, windowControl }: ScreenProps) {
  const source = useSource();
  const reload = useReload();
  const repo = useRepo();
  const [landscapeAnswer, outlineAnswer] = useSuspenseQueries({
    queries: [
      dataQuery<Landscape>(source, "/api/landscape", params),
      dataQuery<Outline>(source, "/api/outline", {}),
    ],
  });
  const landscape = sectionOf(landscapeAnswer.data);
  const outline = sectionOf(outlineAnswer.data).data;
  const { login: viewer, id: you } = useReader();
  const { now } = useReportClock();
  const ranged = route.from !== undefined || route.to !== undefined;
  const span: Span = ranged ? "range" : (windowOf(route, meta) as Span);
  const tab = TABS.find((t) => t === route.tab) ?? "commits";
  const young = isYoung(outline, meta.anchor);

  const { data: all } = useLazyBrief(historyDays, WHOLE);
  const history = useMemo(
    () => (all?.days.length ? { firstDay: all.first_day, days: all.days } : null),
    [all],
  );
  const yours = useLazySection<Yours>(you === null || young ? null : "/api/yours", {
    ...params,
    id: you,
  });
  const ages = useLazySection<Ages>(young ? null : "/api/ages", {});
  const days = useLazySection<Days>(
    tab === "people" || tab === "lines" ? "/api/days" : null,
    params,
  );
  const deps = useLazyBrief(depsNeeds, {});
  const pulls = usePulls({ route, meta });
  const commits = useQuery({
    queryKey: ["report", source.id, "commits", "young"],
    queryFn: () => source.commits({ mainline: 1, limit: YOUNG_COMMITS }),
    enabled: young,
    staleTime: Infinity,
    retry: false,
  });
  const files = useLazySection<FileTable>(young ? "/api/files" : null, {
    window: "all",
    list: "files",
    sort: "-lines",
    top: 100,
  });

  const info: RepoInfo = {
    owner: repo?.owner ?? "",
    name: repo?.name ?? meta.name,
    about: repo?.about ?? null,
    license: repo?.license ?? null,
    stars: repo?.stars ?? null,
    visibility: repo?.visibility ?? null,
    archived: repo?.archived ?? false,
    yours: viewer !== null && viewer === repo?.owner.toLowerCase(),
  };
  const look: Look = {
    findings: outline
      ? findings({
          outline,
          you,
          now,
          span,
          deps: deps.data,
          stats: pulls.merged.stats,
          waits: pulls.waits,
        })
      : [],
    loading: (deps.loading && !deps.gathering) || pulls.loading,
    failed: pulls.failed,
    lastRead: pulls.lastRead,
    onRetry: pulls.retry,
  };

  if (young && outline)
    return (
      <YoungView
        repo={info}
        anchor={meta.anchor}
        you={you}
        outline={outline}
        commits={{
          data: commits.data ?? null,
          loading: commits.isPending,
          error: commits.error?.message ?? null,
        }}
        files={files}
        merged={pulls.merged}
        look={look}
      />
    );
  if (!landscape.data)
    return (
      <>
        <Head repo={info} outline={outline} anchor={meta.anchor} />
        {landscape.missing ? (
          <p className="p-6 type-body-14 text-secondary">{NOT_COUNTED}</p>
        ) : (
          <Notice kind="failed" action={{ label: "Try again", onClick: reload }}>
            The Overview did not load. {landscape.error}
          </Notice>
        )}
      </>
    );
  return (
    <OverviewView
      repo={info}
      anchor={meta.anchor}
      span={span}
      you={you}
      landscape={landscape.data}
      outline={outline}
      history={history}
      yours={yours.data}
      ages={ages}
      days={days}
      merged={pulls.merged}
      look={look}
      tab={tab}
      onTab={(t) => go({ tab: t === "commits" ? undefined : t }, true)}
      expanded={route.view === "folders"}
      onExpand={(on) => go({ view: on ? "folders" : undefined }, true)}
      onRange={source.ranges ? (from, to) => go(datesOf({ from, to })) : undefined}
      windowControl={windowControl}
    />
  );
}
