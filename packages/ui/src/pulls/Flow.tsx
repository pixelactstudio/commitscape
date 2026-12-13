import { PULL_WAIT_BUCKETS } from "@commitscape/data";
import { niceMax, useChartWidth } from "../sheet/chart";
import { compact, grouped } from "../format";
import { short } from "./words";

export type Lane = {
  name: string;
  note: string;
  buckets: readonly number[];
  median: number | null;
  p90: number | null;
  colour: string;
};

/** Where a length of time falls on the bucket axis: its bucket, and how far into it, so a median sits where it is. */
function placeOf(seconds: number): number {
  let lo = 0;
  for (let i = 0; i < PULL_WAIT_BUCKETS.length; i++) {
    const hi = PULL_WAIT_BUCKETS[i]?.under ?? null;
    if (hi === null) return i + 0.3;
    if (seconds < hi) return i + (seconds - lo) / (hi - lo);
    lo = hi;
  }
  return PULL_WAIT_BUCKETS.length - 0.5;
}

/** How review flows: one lane for the time to a first review and one for the time to merge, each a column per wait bucket, with the median and the 90th percentile marked. */
export function Flow({ lanes, height = 276 }: { lanes: readonly Lane[]; height?: number }) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const gutter = 34;
  const n = PULL_WAIT_BUCKETS.length;
  const axis = 24;
  const laneH = (height - axis) / Math.max(1, lanes.length);
  const step = (width - gutter) / n;
  const bw = Math.max(4, step - 14);
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="How long pull requests waited for a first review and to merge"
        className="block overflow-visible"
      >
        {lanes.map((L, k) => {
          const y0 = k * laneH + 34;
          const y1 = (k + 1) * laneH - 10;
          const nice = niceMax(Math.max(1, ...L.buckets), 2);
          const top = nice.top;
          const ticks = Number.isInteger(top / 2) ? nice.ticks : [0, top];
          const y = (v: number) => y1 - (v / top) * (y1 - y0);
          const xAt = (place: number) => gutter + place * step;
          const together =
            L.median !== null &&
            L.p90 !== null &&
            Math.abs(xAt(placeOf(L.p90)) - xAt(placeOf(L.median))) < 70;
          const marks = [
            L.median !== null
              ? {
                  at: xAt(placeOf(L.median)),
                  label:
                    together && L.p90 !== null && short(L.p90) === short(L.median)
                      ? `median and p90 ${short(L.median)}`
                      : `median ${short(L.median)}`,
                  strong: true,
                }
              : null,
            L.p90 !== null && !together
              ? { at: xAt(placeOf(L.p90)), label: `p90 ${short(L.p90)}`, strong: false }
              : null,
          ].filter((m) => m !== null);
          return (
            <g key={L.name}>
              <text
                x={0}
                y={y0 - 20}
                fontSize={12}
                fontWeight={600}
                fill="var(--color-text-primary)"
              >
                {L.name}
                <tspan dx={8} fontSize={11} fontWeight={400} fill="var(--color-text-tertiary)">
                  {L.note}
                </tspan>
              </text>
              {ticks.map((t) => (
                <g key={t}>
                  <line
                    x1={gutter}
                    x2={width}
                    y1={y(t)}
                    y2={y(t)}
                    stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"}
                  />
                  <text
                    x={gutter - 8}
                    y={y(t) + 3.5}
                    textAnchor="end"
                    className="t-tick"
                    fill="var(--chart-tick)"
                  >
                    {compact(t)}
                  </text>
                </g>
              ))}
              {L.buckets.map((v, i) =>
                v > 0 ? (
                  <rect
                    key={i}
                    x={gutter + i * step + (step - bw) / 2}
                    y={y(v)}
                    width={bw}
                    height={Math.max(1, y1 - y(v))}
                    rx={2}
                    fill={L.colour}
                  >
                    <title>{`${PULL_WAIT_BUCKETS[i]?.label}: ${grouped(v)}`}</title>
                  </rect>
                ) : null,
              )}
              {marks.map((m, j) => {
                const flip = m.at > width - 90;
                return (
                  <g key={j}>
                    <line
                      x1={m.at}
                      x2={m.at}
                      y1={y0 - 8}
                      y2={y1}
                      stroke={m.strong ? "var(--color-text-primary)" : "var(--color-text-tertiary)"}
                      strokeDasharray="2 3"
                    />
                    <text
                      x={flip ? m.at - 5 : m.at + 5}
                      y={y0 - 2}
                      textAnchor={flip ? "end" : "start"}
                      fontSize={11}
                      fontWeight={m.strong ? 500 : 400}
                      fill={m.strong ? "var(--color-text-primary)" : "var(--color-text-secondary)"}
                    >
                      {m.label}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
        {PULL_WAIT_BUCKETS.map((b, i) => (
          <text
            key={b.label}
            x={gutter + i * step + step / 2}
            y={height - 6}
            textAnchor="middle"
            fontSize={11}
            fill="var(--chart-tick)"
          >
            {b.label}
          </text>
        ))}
      </svg>
    </div>
  );
}
