import { NOT_IN_REPORT, type Risk } from "@commitscape/data";
import { useData } from "../data";
import { useGitOptional } from "../git/source";
import { riskAsked } from "../route";
import { Coupling } from "../risk/Coupling";
import { RiskHero } from "../risk/Hero";
import { Holders, IfLeftColumn } from "../risk/Holders";
import { Hotspots } from "../risk/Hotspots";
import { Islands } from "../risk/Islands";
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

/** Where this codebase is fragile and who can deal with it: the Hotspots among every changed file, who holds the code and what one person's leaving would leave, what changes together, the Knowledge Islands and how risk moved a quarter at a time. */
export function RiskScreen({ meta, route, params, go }: ScreenProps) {
  const asked = riskAsked(route, params);
  const { data, error, stale } = useData<Risk>("/api/risk", asked);
  const reload = useReload();
  const git = useGitOptional();
  const open = openers(go, route);
  const solo = useSolo(asked);
  const opens: Open = {
    person: open.person,
    path: git ? (p) => open.code(p) : undefined,
    folder: open.folder,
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
  const name = meta.name.split("/").at(-1) ?? meta.name;
  return (
    <div
      aria-busy={stale || undefined}
      className={cx(
        "flex flex-col transition-opacity duration-(--duration-instant)",
        stale && "opacity-60",
      )}
    >
      <RiskHero risk={data} asked={asked} opens={opens} busFactor={busFactor} solo={solo} />
      <Hotspots
        risk={data}
        asked={asked}
        opens={opens}
        rank={rank}
        onRank={(r) => set({ rank: r === "complexity" ? r : undefined })}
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
      <Coupling risk={data} opens={opens} file={route.file} onFile={(file) => set({ file })} />
      {!solo && (
        <Section label="Knowledge Islands and who could leave" last>
          <Islands risk={data} asked={asked} opens={opens} solo={solo} />
          <RuleV />
          <IfLeftColumn asked={asked} risk={data} open={route.id} onOpen={(id) => set({ id })} />
        </Section>
      )}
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
