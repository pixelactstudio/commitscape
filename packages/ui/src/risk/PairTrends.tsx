import type { PairDirection, PairTrend } from "@commitscape/data";
import { Badge, Cell, Rows, SecHead, Spark, Tr } from "../sheet";
import { pct } from "./model";

const WORDS: Record<PairDirection, string> = {
  growing: "Growing",
  shrinking: "Shrinking",
  steady: "Steady",
  new: "New",
};

const nameOf = (path: string) => path.split("/").at(-1) ?? path;

/** The most coupled pairs of files of the last year, each with its degree a quarter at a time and whether it grew or shrank against the year before. */
export function PairTrends({ pairs, quarters }: { pairs: readonly PairTrend[]; quarters: number }) {
  if (pairs.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 pt-6">
      <SecHead
        title="Coupled pairs over time"
        sub="The most coupled files of the last year: how often they changed together, over the four quarters up to each quarter."
      />
      <Rows label="Coupled pairs over time">
        {pairs.map((p) => (
          <Tr key={`${p.first}\n${p.second}`} small>
            <Cell grow className="flex-col items-start">
              <span className="truncate t-body text-ink" title={`${p.first} and ${p.second}`}>
                {nameOf(p.first)} and {nameOf(p.second)}
              </span>
            </Cell>
            <Cell w={96}>
              <Spark
                values={p.degrees.slice(-quarters).map((d) => d ?? 0)}
                width={88}
                label={`Coupling degree a quarter at a time, ${p.first} and ${p.second}`}
              />
            </Cell>
            <Cell w={96} className="justify-end gap-2">
              <Badge outline>{WORDS[p.direction]}</Badge>
            </Cell>
            <Cell w={48} num className="t-body text-ink-2">
              {p.now === null ? "–" : pct(p.now)}
            </Cell>
          </Tr>
        ))}
      </Rows>
    </div>
  );
}
