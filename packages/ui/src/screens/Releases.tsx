import { Suspense } from "react";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { NOT_IN_REPORT, TOP_MAX, totalOf, type HostedReleases, type Params } from "@commitscape/data";
import { useData, useLazyData, useSource } from "../data";
import { useGitOptional } from "../git/source";
import { Quiet } from "../kit/primitives";
import { Nothing } from "../motion/Nothing";
import { Detail, DetailSkeleton, type Open } from "../releases/Detail";
import { Lookup } from "../releases/Lookup";
import { charted, linesOf, measureOf } from "../releases/model";
import { chosenRow, hasRange, unreleasedRow } from "../releases/picker";
import { Rhythm } from "../releases/Rhythm";
import { KindsPerRelease, SizePerRelease, WaitPerRelease } from "../releases/Size";
import { TagList } from "../releases/TagList";
import { Failed, ScreenFrame } from "./kit";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";

/** The Releases screen: the main family's release rhythm and events per year, each listed release's size, wait and Commit Kinds as charts, then the tags (Unreleased first, filtered by family, channel and line) beside one release against its base, and which release holds a commit or pull request. */
export function ReleasesScreen({ route, go }: ScreenProps) {
  const asked: Params = { top: TOP_MAX, ...(route.family ? { family: route.family } : {}), ...(route.channel ? { channel: route.channel } : {}) };
  const { data, error, stale } = useData<HostedReleases>("/api/releases", route.rline ? { ...asked, line: route.rline } : asked);
  const wide = useLazyData<HostedReleases>(route.rline ? "/api/releases" : null, asked);
  const reload = useReload();
  const anyPair = useSource().ranges === true;
  const git = useGitOptional();
  const open = openers(go, route);
  const opens: Open = { person: open.person, path: git ? (p) => open.code(p) : undefined };
  if (error || !data) {
    const missing = error === NOT_IN_REPORT;
    return <Failed words={missing ? "This Report was written before the Releases screen. Share it again with a newer commitscape to add it." : error} retry={missing ? undefined : reload} />;
  }
  const head = route.rline ? null : unreleasedRow(data, Number.MAX_SAFE_INTEGER);
  const rows = head ? [head, ...data.tags] : data.tags;
  const row = chosenRow(rows, route.tag);
  if (!row && (data.families ?? []).length === 0) {
    return (
      <ScreenFrame stale={stale}>
        <div className="surface">
          <Nothing compact title="No version tags yet" words="Tags named like v1.2.0 show here, each with what it brought since the tag before it." />
        </div>
      </ScreenFrame>
    );
  }
  const drawn = charted(data.tags);
  const listed = data.tags.filter(hasRange).length;
  const pick = (tag: string) => go({ tag, base: undefined });
  return (
    <ScreenFrame stale={stale}>
      {data.summary && <Rhythm summary={data.summary} />}
      <div className="grid items-start gap-gutter @min-[64rem]:grid-cols-2">
        <SizePerRelease rows={drawn} listed={listed} measure={measureOf(route.by)} onMeasure={(m) => go({ by: m === "commits" ? undefined : m }, true)} onPick={pick} />
        <WaitPerRelease rows={drawn} listed={listed} onPick={pick} />
      </div>
      <KindsPerRelease rows={drawn} listed={listed} onPick={pick} />
      <div className="grid items-start gap-gutter @min-[56rem]:grid-cols-[18rem_minmax(0,1fr)]">
        <TagList data={data} rows={rows} lines={linesOf(wide.data?.tags ?? data.tags)} total={totalOf(data, "tags", data.tags)} chosen={row?.name ?? ""} route={route} go={go} />
        <div className="flex min-w-0 flex-col gap-gutter">
          {row ? (
            <Suspense fallback={<DetailSkeleton />}>
              <Detail rows={rows} row={row} base={route.base} anyPair={anyPair} onBase={(base) => go({ base: base ?? undefined }, true)} opens={opens} />
            </Suspense>
          ) : (
            <div className="surface">
              <Quiet>No tag is of this family, channel and line.</Quiet>
            </div>
          )}
        </div>
      </div>
      <Lookup held={route.held} anyPair={anyPair} onHeld={(held) => go({ held }, true)} onTag={pick} />
    </ScreenFrame>
  );
}

/** The Releases screen while its tags are fetched: the rhythm tiles and charts, then the list on the left and a release on the right. */
export function ReleasesSkeleton() {
  return (
    <ScreenFrame label="Loading">
      <div className="grid grid-cols-2 overflow-hidden surface @min-[40rem]:grid-cols-4" aria-hidden>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 px-5 py-4">
            <Skeleton height={28} width={56} radius={1} index={i} />
            <Skeleton height={13} width={120} radius={1} index={i} />
          </div>
        ))}
      </div>
      <Skeleton height={240} radius={2} index={4} />
      <div className="grid items-start gap-gutter @min-[56rem]:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex flex-col surface" aria-hidden>
          <div className="flex flex-col gap-2 px-5 pt-5 pb-3">
            <Skeleton height={18} width={120} radius={1} />
            <Skeleton height={13} width={160} radius={1} />
          </div>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-1.5 border-t border-separator px-5 py-3">
              <Skeleton height={14} width={80} radius={1} index={i} />
              <Skeleton height={12} width={150} radius={1} index={i} />
            </div>
          ))}
        </div>
        <DetailSkeleton />
      </div>
    </ScreenFrame>
  );
}
