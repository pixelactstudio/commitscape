import { NOT_IN_REPORT, TOP_MAX, type Risk, type RiskPerson } from "@commitscape/data";
import { theirHotspots, theirIslands } from "../risk/focus";
import { useData, useLazyData } from "../data";
import { useGitOptional } from "../git/source";
import { focusOf, riskAsked } from "../route";
import { Coupling } from "../risk/Coupling";
import { RiskHero } from "../risk/Hero";
import { Holders } from "../risk/Holders";
import { Hotspots } from "../risk/Hotspots";
import { Islands } from "../risk/Islands";
import { OwnersFile } from "../risk/OwnersFile";
import { useSolo } from "../risk/solo";
import type { Open } from "../risk/parts";
import { Trend } from "../risk/Trend";
import { cx, RuleV, Section, SectionState, SkelBars, SkelLedger, SkelRows, RuleH } from "../sheet";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";

/** Where this codebase is fragile and who can deal with it: the Hotspots among every changed file, who holds the code and what one person's leaving would leave, what changes together, the Knowledge Islands and how risk moved a quarter at a time. */
export function RiskScreen({ route, params, go }: ScreenProps) {
  const asked = riskAsked(route, params);
  const { data, error, stale } = useData<Risk>("/api/risk", asked);
  const reload = useReload();
  const git = useGitOptional();
  const open = openers(go, route);
  const solo = useSolo(asked);
  const { folder: focus, person } = focusOf(route);
  const hotAsked = {
    ...asked,
    ...(focus ? { list: "hotspots", prefix: focus } : {}),
    ...(person === undefined ? {} : { list: "hotspots", top: TOP_MAX }),
  };
  const focused = useLazyData<Risk>(
    focus || person !== undefined ? "/api/risk" : null,
    hotAsked,
  );
  const theirs = useLazyData<RiskPerson>(person === undefined ? null : "/api/risk/person", {
    ...asked,
    id: person,
    list: "hotspots",
    top: TOP_MAX,
  });
  const islandsAsked =
    focus || person !== undefined
      ? {
          ...asked,
          list: "islands",
          ...(focus ? { prefix: focus } : {}),
          ...(person === undefined ? {} : { top: TOP_MAX }),
        }
      : asked;
  const coupledAsked = focus ? { ...asked, list: "coupling", prefix: focus } : asked;
  const islands = useLazyData<Risk>(
    focus || person !== undefined ? "/api/risk" : null,
    islandsAsked,
  );
  const coupled = useLazyData<Risk>(focus ? "/api/risk" : null, coupledAsked);
  const coupledNear = useLazyData<Risk>(focus ? "/api/risk" : null, {
    ...coupledAsked,
    list: "coupling_same_folder",
  });
  const opens: Open = {
    person: open.person,
    path: git ? (p) => open.code(p) : undefined,
    folder: open.folder,
    focus: (f) => go({ folder: f.replace(/\/$/, "") }, true),
  };
  if (error || !data) {
    const missing = error === NOT_IN_REPORT;
    return (
      <Section last>
        <SectionState
          kind={missing ? "empty" : "error"}
          title={missing ? "This Report has no Risk" : "Risk could not be read"}
          text={
            missing
              ? "It was written before the Risk screen. Share it again with a newer commitscape to add it."
              : (error ?? undefined)
          }
          action={missing ? undefined : { label: "Try again", onClick: reload }}
          minHeight={320}
        />
      </Section>
    );
  }
  const rank = data.rank === "complexity" ? "complexity" : "lines";
  const set = (change: Parameters<typeof go>[0]) => go(change, true);
  const busFactor = data.folders.find((f) => f.folder === "")?.bus_factor ?? null;
  const holders = (
    <Holders
      key="holders"
      asked={asked}
      risk={data}
      opens={opens}
      open={route.id}
      onOpen={(id) => set({ id })}
    />
  );
  const coupling = (
    <Coupling
      key="coupling"
      risk={
        focus && coupled.data && coupledNear.data
          ? {
              ...data,
              coupling: coupled.data.coupling,
              coupling_same_folder: coupledNear.data.coupling_same_folder,
              lists: {
                ...data.lists,
                coupling: coupled.data.lists.coupling,
                coupling_same_folder: coupledNear.data.lists.coupling_same_folder,
              },
            }
          : data
      }
      opens={opens}
    />
  );
  return (
    <div
      aria-busy={stale || undefined}
      className={cx(
        "flex flex-col transition-opacity duration-(--duration-instant)",
        stale && "opacity-60",
      )}
    >
      <RiskHero risk={data} asked={asked} opens={opens} busFactor={busFactor} />
      <Hotspots
        risk={theirHotspots(
          (focus || person !== undefined) && focused.data ? focused.data : data,
          person === undefined ? null : theirs.data,
        )}
        asked={hotAsked}
        opens={opens}
        rank={rank}
        onRank={(r) => set({ rank: r === "complexity" ? r : undefined })}
      />
      {solo ? [coupling, holders] : [holders, coupling]}
      <Section label="Knowledge Islands and the trend">
        <Islands
          risk={theirIslands(
            (focus || person !== undefined) && islands.data ? islands.data : data,
            person,
          )}
          asked={islandsAsked}
          opens={opens}
          solo={solo}
        />
        <RuleV />
        <Trend asked={asked} />
      </Section>
      <Section label="CODEOWNERS" last>
        <OwnersFile asked={asked} opens={opens} />
      </Section>
    </div>
  );
}

/** The Risk screen while its answer is fetched: the hero, then rows of Hotspots. */
export function RiskSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger rows={7} />
        <div className="flex-1">
          <SkelBars h={340} n={40} />
        </div>
      </div>
      <RuleH />
      <div className="px-4 py-8 sm:px-sheet-pad">
        <SkelRows n={8} avatar={false} />
      </div>
    </div>
  );
}
