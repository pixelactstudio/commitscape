import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  CYCLE_STAGES,
  type CycleStage,
  type PullCycle,
  type PullStatsAsk,
} from "@commitscape/data";
import { grouped } from "../format";
import { gitKey, useGit } from "../git/source";
import { Legend } from "../sheet/atoms";
import { TimeColumns } from "../sheet/chart";
import { Col, SecHead } from "../sheet/layout";
import { SectionState, Skel } from "../sheet/states";
import type { Tone } from "../sheet/tones";
import { short } from "./words";

const HOUR = 3600;

const TONES: Record<CycleStage, Tone> = {
  coding: "sky",
  pickup: "orange",
  review: "violet",
  merge: "teal",
};

/** A month's stacked bar: each stage's median in hours, the stages it has no data for left out. */
export function cycleBars(c: NonNullable<PullCycle["months"]>) {
  return c.merged.map((_, i) => {
    const d = new Date(c.from * 1000);
    const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1) / 1000;
    const parts = CYCLE_STAGES.map((s) => ({
      value: (c.medians[s.id][i] ?? 0) / HOUR,
      tone: TONES[s.id],
    }));
    return { at, value: parts.reduce((a, p) => a + p.value, 0), parts };
  });
}

/** How long merged pull requests spend in each stage, first commit to merge: the median of each over the Window, then per month merged, stacked. A stage the stored data cannot tell says so. */
export function CycleTime({ ask, span }: { ask: PullStatsAsk; span: string }) {
  const git = useGit();
  const cycle = useQuery({
    queryKey: gitKey(git, "pull-cycle", JSON.stringify(ask)),
    queryFn: () => (git.pullCycle ? git.pullCycle(ask) : Promise.reject(new Error("Not kept."))),
    enabled: !!git.pullCycle,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });
  if (!git.pullCycle) return null;
  const c = cycle.data;
  const head = (
    <SecHead
      title="Cycle time by stage"
      sub={
        c
          ? `The median of each stage for the ${grouped(c.merged)} pull requests merged in ${span}.`
          : undefined
      }
    />
  );
  if (!c)
    return (
      <Col>
        {head}
        <Skel w="100%" h={198} />
      </Col>
    );
  const bars = c.months ? cycleBars(c.months) : [];
  const last = bars.at(-1)?.at;
  return (
    <Col>
      {head}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {CYCLE_STAGES.map((s) => {
          const m = c.stages.find((x) => x.stage === s.id);
          return (
            <div key={s.id} className="flex flex-col gap-0.5" title={s.about}>
              <span className="t-small text-ink-3">{s.label}</span>
              <span className="t-h2 text-ink">
                {m && m.n > 0 && m.median !== null ? short(m.median) : "Unknown"}
              </span>
              <span className="t-small text-ink-3">
                {m && m.n > 0
                  ? `from ${grouped(m.n)} of ${grouped(c.merged)}`
                  : s.id === "coding"
                    ? "first commits not read yet"
                    : "no review data"}
              </span>
            </div>
          );
        })}
      </div>
      {bars.length === 0 || last === undefined ? (
        <SectionState title="No pull request merged in this Window" minHeight={160} />
      ) : (
        <>
          <TimeColumns
            bars={bars}
            from={bars[0]?.at ?? last}
            to={last + 31 * 86_400}
            unit="h"
            label={`Median hours in each stage of the pull requests merged each month in ${span}`}
          />
          <Legend items={CYCLE_STAGES.map((s) => ({ label: s.label, tone: TONES[s.id] }))} />
        </>
      )}
    </Col>
  );
}
