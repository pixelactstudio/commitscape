import { ArrowLeftRight, FileCode2 } from "lucide-react";
import type { PairDirection, PairTrend } from "@commitscape/data";
import { SecHead, Spark } from "../sheet";
import { pct } from "./model";

const WORDS: Record<PairDirection, string> = {
  growing: "Growing",
  shrinking: "Shrinking",
  steady: "Steady",
  new: "New",
};

const SHOWN = 7;

const nameOf = (path: string) => path.split("/").at(-1) ?? path;

/** The most coupled pairs of files of the last year, each with its degree a quarter at a time and whether it grew or shrank against the year before. */
export function PairTrends({ pairs, quarters }: { pairs: readonly PairTrend[]; quarters: number }) {
  if (pairs.length === 0) return null;
  return (
    <>
      <SecHead
        title="Coupled pairs over time"
        sub="The most coupled files of the last year: how often they changed together, over the four quarters up to each quarter."
      />
      <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
        {pairs.slice(0, SHOWN).map((p) => (
          <div
            key={`${p.first}\n${p.second}`}
            className="flex items-center justify-between gap-3 py-2.5"
          >
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-1.5">
                <FileCode2 size={14} aria-hidden className="shrink-0 text-ink-3" />
                <span className="truncate t-body-m text-ink" title={p.first}>
                  {nameOf(p.first)}
                </span>
                <ArrowLeftRight size={12} aria-label="and" className="shrink-0 text-ink-3" />
                <span className="truncate t-body-m text-ink" title={p.second}>
                  {nameOf(p.second)}
                </span>
              </span>
              <span className="truncate t-small text-ink-3">
                <span className="text-ink-2">{WORDS[p.direction]}</span>
                {p.year_before === null ? "" : `, ${pct(p.year_before)} the year before`}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-3">
              <Spark
                values={p.degrees.slice(-quarters).map((d) => d ?? 0)}
                width={64}
                height={18}
                tone="violet"
                label={`Coupling degree a quarter at a time, ${p.first} and ${p.second}`}
              />
              <span className="w-9 text-end t-body-m text-ink tabular-nums">
                {p.now === null ? "–" : pct(p.now)}
              </span>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
