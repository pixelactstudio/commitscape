import type { Responses, Signals, Signs, Vitals } from "@commitscape/data";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { useSection } from "../data";
import { Notice, SkeletonRow, WaitingPane } from "../ds";
import { gitKeyOf, useGitOptional } from "../git/source";
import { LoginsContext } from "../reader";
import { useTo } from "../entityLink";
import { GIT_SCREENS, type Route } from "../route";
import type { ScreenProps } from "./props";
import { useReload } from "./reload";
import { VitalsView } from "./vitals/VitalsView";

/** A repository's Vitals at the last Build: whether it is kept, how that moved over four years, and what others say of it. */
export function VitalsScreen({ meta, route, licence, about }: ScreenProps) {
  const vitals = useSection<Vitals>("/api/vitals", {});
  const signs = useSection<Signs>("/api/signs", {});
  const signals = useSection<Signals>("/api/signals", {});
  const responses = useSection<Responses>("/api/responses", {});
  const git = useGitOptional();
  const trend = useSuspenseQuery({
    queryKey: gitKeyOf(git?.id ?? "none", "review-trend"),
    queryFn: () => git?.reviewTrend?.().catch(() => null) ?? Promise.resolve(null),
    staleTime: 30 * 60_000,
  }).data;
  const logins = useContext(LoginsContext);
  const links = useTo();
  const reload = useReload();
  if (vitals.gathering) return <VitalsSkeleton />;
  if (!vitals.data)
    return (
      <Notice
        kind={vitals.missing ? "partial" : "failed"}
        action={vitals.missing ? undefined : { label: "Try again", onClick: reload }}
      >
        {vitals.missing
          ? "This Report was written before commitscape drew Vitals. Share it again with a newer commitscape."
          : `The Vitals could not be read. ${vitals.error ?? ""}`}
      </Notice>
    );
  return (
    <VitalsView
      name={meta.name.split("/").at(-1) ?? meta.name}
      vitals={responses.data?.archived ? { ...vitals.data, status: "archived" } : vitals.data}
      signs={signs}
      signals={signals}
      responses={responses}
      {...(git?.reviewTrend ? { trend } : {})}
      licence={licence ?? null}
      {...(about === undefined ? {} : { about })}
      allChecks={route.view === "scorecard"}
      logins={logins}
      href={(target: Partial<Route>) =>
        git === null && target.screen !== undefined && GIT_SCREENS.includes(target.screen)
          ? undefined
          : links.href(target)
      }
    />
  );
}

/** The Vitals page while its answers are fetched, in its final shape. */
export function VitalsSkeleton() {
  return (
    <div aria-busy className="flex flex-col">
      <div aria-hidden className="flex border-b border-line-default max-lg:flex-col">
        <div className="flex flex-1 flex-col gap-6 px-8 pt-9 pb-6 max-sm:px-4">
          <span className="h-9 w-70 max-w-full rounded-sm bg-data-track" />
          <span className="h-10 w-140 max-w-full rounded-sm bg-data-track" />
          <span className="h-9 w-60 rounded-full bg-data-track" />
          <span className="h-10 w-full rounded-sm bg-data-track" />
        </div>
        <div className="border-line-default px-6 py-7 max-sm:hidden lg:w-125 lg:border-l">
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonRow key={i} />
          ))}
        </div>
      </div>
      <WaitingPane
        height={600}
        chart
        rows={10}
        words="Reading the vitals"
        className="border-b border-line-default"
      />
      <div aria-hidden className="grid lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="p-6">
            {Array.from({ length: 6 }, (_, j) => (
              <SkeletonRow key={j} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
