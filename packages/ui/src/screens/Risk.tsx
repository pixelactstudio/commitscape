import { NOT_IN_REPORT, TOP_MAX, type Falls, type Land, type Risk } from "@commitscape/data";
import { useContext } from "react";
import { useData, useLazyData, useSection } from "../data";
import { Notice, NotReadYet, SkeletonRow } from "../ds";
import { useGitOptional } from "../git/source";
import { LoginsContext } from "../help";
import { useTo } from "../kit/link";
import { focusOf, GIT_SCREENS, riskAsked, type Route } from "../route";
import type { ScreenProps } from "./props";
import { useReload } from "./reload";
import { RiskView, type PairTab } from "./risk/RiskView";

const TABS: readonly PairTab[] = ["pairs", "same", "groups", "files"];

/** Where the code would hurt: what falls if somebody is taken away, the Hotspots and what changes together. */
export function RiskScreen({ route, params, go, viewer }: ScreenProps) {
  const base = riskAsked({}, params);
  const { data: risk, error } = useData<Risk>("/api/risk", base);
  const falls = useSection<Falls>("/api/falls", {});
  const land = useSection<Land>("/api/land", params);
  const { folder, person } = focusOf(route);
  const narrowed = folder ? { prefix: folder } : {};
  const all = useLazyData<Risk>("/api/risk", {
    ...riskAsked(route, params),
    ...narrowed,
    list: "hotspots",
    top: TOP_MAX,
  });
  const coupled = useLazyData<Risk>(folder ? "/api/risk" : null, {
    ...base,
    ...narrowed,
    list: "coupling",
  });
  const near = useLazyData<Risk>(folder ? "/api/risk" : null, {
    ...base,
    ...narrowed,
    list: "coupling_same_folder",
  });
  const wanted =
    route.held === "nobody"
      ? null
      : (route.id ?? person ?? falls.data?.people[0]?.person.id ?? null);
  const listed = falls.data?.people.find((p) => p.person.id === wanted) ?? null;
  const other = useLazyData<Falls>(
    wanted !== null && falls.data && !listed ? "/api/falls" : null,
    { id: wanted ?? undefined },
  );
  const chosen = listed ?? other.data?.people.find((p) => p.person.id === wanted) ?? null;
  const logins = useContext(LoginsContext);
  const git = useGitOptional();
  const links = useTo();
  const reload = useReload();
  const reachable = (target: Partial<Route>) =>
    git !== null || target.screen === undefined || !GIT_SCREENS.includes(target.screen);
  if (!risk) {
    const missing = error === NOT_IN_REPORT;
    return (
      <Notice
        kind={missing ? "partial" : "failed"}
        action={missing ? undefined : { label: "Try again", onClick: reload }}
      >
        {missing
          ? "This Report was written before commitscape drew Risk. Share it again with a newer commitscape."
          : `Risk could not be read. ${error ?? ""}`}
      </Notice>
    );
  }
  const shown = all.data ?? (folder ? null : risk);
  const hotspots = (shown?.hotspots ?? []).filter(
    (h) => person === undefined || h.owners.some((o) => o.person.id === person),
  );
  const coupling = coupled.data ?? (folder ? null : risk);
  const nearby = near.data ?? (folder ? null : risk);
  return (
    <RiskView
      falls={falls}
      land={land}
      chosen={chosen}
      choosing={wanted !== null && chosen === null}
      hotspots={hotspots}
      hotspotCount={
        person !== undefined
          ? hotspots.length
          : folder
            ? (shown?.lists.hotspots?.total ?? hotspots.length)
            : risk.summary.hotspots
      }
      pairs={coupling?.coupling ?? []}
      pairCount={
        folder
          ? (coupled.data?.lists.coupling?.total ?? 0)
          : risk.summary.cross_folder_pairs
      }
      same={nearby?.coupling_same_folder ?? []}
      sameCount={
        folder
          ? (near.data?.lists.coupling_same_folder?.total ?? 0)
          : risk.summary.same_folder_pairs
      }
      groups={risk.groups}
      files={risk.coupled_files}
      rank={route.rank === "complexity" ? "complexity" : "lines"}
      tab={TABS.find((t) => t === route.tab) ?? null}
      file={route.file ?? null}
      all={route.view === "hotspots"}
      viewer={viewer ?? null}
      logins={logins}
      href={(target) => (reachable(target) ? links.href(target) : undefined)}
      onOpen={(target) => reachable(target) && links.go(target)}
      onChoose={(id) =>
        go({ id: id ?? undefined, held: id === null ? "nobody" : undefined }, true)
      }
      onTab={(tab) => go({ tab }, true)}
      onRetry={reload}
    />
  );
}

/** The Risk page while its answers are fetched, in its final shape. */
export function RiskSkeleton() {
  return (
    <div aria-busy className="flex flex-col">
      <div className="flex flex-col gap-5.5 border-b border-line-default px-6 pt-7 pb-6 max-sm:px-4">
        <div aria-hidden className="flex flex-col gap-3">
          <span className="h-7 w-140 max-w-full rounded-sm bg-data-track" />
          <span className="h-3.5 w-200 max-w-full rounded-sm bg-data-track" />
          <span className="mt-2 h-7.5 w-110 max-w-full rounded-full bg-data-track" />
          <span className="mt-3 h-13 rounded-sm bg-data-track" />
        </div>
        <NotReadYet shape="land" className="h-125" />
      </div>
      <div className="grid border-b border-line-default lg:grid-cols-[748fr_450fr]">
        <div className="p-6">
          <SkeletonRow shape="chart" className="h-105" />
        </div>
        <div className="max-lg:hidden">
          {Array.from({ length: 8 }, (_, i) => (
            <SkeletonRow key={i} />
          ))}
        </div>
      </div>
      {Array.from({ length: 6 }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}
