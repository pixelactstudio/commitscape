import { NOT_IN_REPORT, TOP_MAX, type Risk, type RiskPerson } from "@commitscape/data";
import { theirHotspots, theirIslands } from "../risk/focus";
import { useData, useLazyData } from "../data";
import { useGitOptional } from "../git/source";
import { focusOf, riskAsked } from "../route";
import { Coupling } from "../risk/Coupling";
import { RiskHero } from "../risk/Hero";
import { Holders, IfLeftColumn } from "../risk/Holders";
import { Hotspots } from "../risk/Hotspots";
import { Islands } from "../risk/Islands";
import { OwnersFile } from "../risk/OwnersFile";
import { useSolo } from "../risk/solo";
import type { Open } from "../risk/parts";
import {
  cx,
  RuleV,
  Section,
  SectionState,
  Skel,
  SkelBars,
  SkelLedger,
  SkelRows,
  RuleH,
} from "../sheet";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";

/** Where this codebase is fragile and who can deal with it: the Hotspots among every changed file, who holds the code and what one person's leaving would leave, what changes together, the Knowledge Islands and how the CODEOWNERS file matches who holds the code. */
export function RiskScreen({ meta, route, params, go }: ScreenProps) {
  const asked = riskAsked(route, params);
  const { data, error, stale } = useData<Risk>("/api/risk", riskAsked({}, params));
  const ranked = useLazyData<Risk>(asked.rank ? "/api/risk" : null, {
    ...asked,
    list: "hotspots",
  });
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
  const focused = useLazyData<Risk>(focus || person !== undefined ? "/api/risk" : null, hotAsked);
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
  const set = (change: Parameters<typeof go>[0]) => go(change, true);
  const rank = asked.rank === "complexity" ? "complexity" : "lines";
  const onRank = (r: "lines" | "complexity") => set({ rank: r === "complexity" ? r : undefined });
  const hot =
    (focus || person !== undefined) && focused.data
      ? focused.data
      : rank === "complexity"
        ? (ranked.data ?? {
            ...data,
            hotspots: [...data.hotspots].sort((a, b) => b.complexity_score - a.complexity_score),
          })
        : data;
  const busFactor = data.folders.find((f) => f.folder === "")?.bus_factor ?? null;
  const name = meta.name.split("/").at(-1) ?? meta.name;
  const coupledRisk =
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
      : data;
  return (
    <div
      aria-busy={stale || undefined}
      className={cx(
        "flex flex-col transition-opacity duration-(--duration-instant)",
        stale && "opacity-60",
      )}
    >
      <RiskHero
        risk={data}
        asked={asked}
        opens={opens}
        busFactor={busFactor}
        solo={solo}
        rank={rank}
        onRank={onRank}
      />
      <Hotspots
        risk={theirHotspots(hot, person === undefined ? null : theirs.data)}
        asked={hotAsked}
        opens={opens}
        rank={rank}
      />
      <Holders
        name={name}
        asked={asked}
        risk={data}
        opens={opens}
        solo={solo}
        held={route.held}
        onHeld={(held) => set({ held })}
      />
      <Coupling
        risk={coupledRisk}
        opens={opens}
        file={route.file}
        onFile={(file) => set({ file })}
      />
      {!solo && (
        <Section label="Knowledge Islands and who could leave">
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
          <IfLeftColumn
            asked={asked}
            risk={data}
            opens={opens}
            open={route.id}
            onOpen={(id) => set({ id })}
          />
        </Section>
      )}
      <Section label="CODEOWNERS" last>
        <OwnersFile asked={asked} opens={opens} />
      </Section>
    </div>
  );
}

/** The Risk screen while its answer is fetched: the hero, the Hotspots, the map beside its panel and the network. */
export function RiskSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger rows={7} />
        <div className="flex-1">
          <SkelBars h={292} n={40} />
        </div>
      </div>
      <RuleH />
      <div className="px-4 py-8 sm:px-sheet-pad">
        <SkelRows n={8} avatar={false} />
      </div>
      <RuleH />
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <Skel h={460} className="flex-[640_1_0%] rounded-lg" />
        <div className="flex-[399_1_0%]">
          <SkelRows n={7} avatar={false} />
        </div>
      </div>
    </div>
  );
}
