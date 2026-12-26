import { mono, type Point } from "../drawings/math";
import { useReportClock } from "../ds/now";
import { date } from "../format";
import { BUILD_KINDS } from "./model";

const WIDTH = 268;

const smooth = (values: readonly number[], reach: number) =>
  values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1);
    return near.reduce((a, b) => a + b, 0) / near.length;
  });

/** A release's commits a day, stacked by kind, from its base to its tag. */
export function BuildUp({
  rows,
  from,
  to,
  height = 84,
}: {
  rows: readonly (readonly number[])[];
  from: number | null;
  to: number;
  height?: number;
}) {
  const { offset } = useReportClock();
  const soft = rows.map((r) => smooth(smooth(r, 2), 1));
  const days = soft[0]?.length ?? 0;
  if (days === 0) return null;
  const totals = Array.from({ length: days }, (_, i) =>
    soft.reduce((sum, r) => sum + (r[i] ?? 0), 0),
  );
  const scale = (height - 4) / Math.max(1e-9, ...totals);
  const x = (i: number) => (days === 1 ? (WIDTH * i) / 1 : (WIDTH * i) / (days - 1));
  let base = new Array<number>(days).fill(0);
  const bands: { kind: number; area: string; upper: string }[] = [];
  for (const k of [...soft.keys()].reverse()) {
    const top = base.map((v, i) => v + (soft[k]![i] ?? 0));
    const upper = mono(top.map((v, i): Point => [x(i), height - v * scale]));
    const lower = mono(base.map((v, i): Point => [x(i), height - v * scale]).reverse());
    base = top;
    bands.push({ kind: k, area: `${upper}L${lower.slice(1)}Z`, upper });
  }
  return (
    <figure className="m-0 flex flex-col gap-1">
      <svg
        viewBox={`0 0 ${WIDTH} ${height + 1}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Commits a day by kind, ${BUILD_KINDS.join(", ")}.`}
        className="block w-full"
        style={{ height: height + 1 }}
      >
        {bands.map((b) => (
          <g key={b.kind}>
            <path d={b.area} fill={`var(--data-amount-${6 - b.kind})`} />
            <path
              d={b.upper}
              fill="none"
              stroke="var(--surface-sheet)"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}
        <path
          d={`M0 ${height + 0.5}H${WIDTH}`}
          stroke="var(--line-strong)"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <figcaption className="flex justify-between type-label-12 text-tertiary">
        <span>{from === null ? "" : date(from, offset).replace(/ \d{4}$/, "")}</span>
        <span>{date(to, offset).replace(/ \d{4}$/, "")}</span>
      </figcaption>
    </figure>
  );
}
