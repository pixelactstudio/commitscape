import { useQuery } from "@tanstack/react-query";
import { PageFailed, useReportClock } from "../../ds";
import { pullStatsAskOf } from "../../git/ask";
import { useGit } from "../../git/source";
import { CycleSkeletonView, CycleView } from "../../pulls/CycleView";
import { EmptyPulls } from "../../pulls/Empty";
import { ReadingLine } from "../../pulls/ReadingLine";
import { useWhileReading } from "../../pulls/useReading";
import { PullsPhoneTabs } from "../../pulls/PullsBar";
import { boardAboutQuery, waitsQuery } from "../../pulls/queries";
import type { ScreenProps } from "../props";
import { tabHrefs, useLinks } from "./links";

/** How long pull requests take here, step by step. */
export function PullsTime({ meta, route }: ScreenProps) {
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
