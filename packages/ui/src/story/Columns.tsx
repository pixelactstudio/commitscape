import type { ReactNode } from "react";
import { niceMax, useChartWidth } from "../sheet/chart";
import { compact } from "../format";
import { MONTH_NAMES } from "./time";

export type Column = {
  start: number;
  value: number;
  inWindow: boolean;
  compare?: number;
  title?: string;
  parts?: readonly { value: number; colour: string }[];
  colour?: string;
};

export type Lane = {
  label: string;
  dots: readonly (readonly { colour: string; hollow?: boolean }[])[];
};

const LANE = 26;

export type Diamond = { at: number; label?: string; hollow?: boolean; colour: string };

export type ColumnPin = { at: number; label: ReactNode };

const GUTTER = 34;

function spaced(
  labels: { i: number; text: string }[],
  step: number,
): { i: number; text: string }[] {
  const out: { i: number; text: string }[] = [];
  for (const l of labels) {
    const last = out.at(-1);
    if (last && (l.i - last.i) * step < last.text.length * 6 + 10) continue;
    out.push(l);
  }
  return out;
}

function labelsOf(cols: readonly Column[], plotW: number): { i: number; text: string }[] {
  const years = new Set(cols.map((c) => new Date(c.start * 1000).getUTCFullYear()));
  if (cols.length > 30 && years.size > 1) {
    const every = Math.max(1, Math.ceil((years.size * 40) / plotW));
    let k = 0;
    return cols.flatMap((c, i) => {
      const d = new Date(c.start * 1000);
      if (d.getUTCMonth() !== 0) return [];
      return k++ % every === 0 ? [{ i, text: String(d.getUTCFullYear()) }] : [];
    });
  }
  const every = Math.max(1, Math.ceil((cols.length * 48) / plotW));
  return cols.flatMap((c, i) => {
    if (i % every !== 0) return [];
    const d = new Date(c.start * 1000);
    const m = d.getUTCMonth();
    return [
      {
        i,
        text:
          m === 0 || i === 0 ? `${MONTH_NAMES[m]} ${d.getUTCFullYear()}` : (MONTH_NAMES[m] ?? ""),
      },
    ];
  });
}

/** Columns a period each on the sheet's grid: the Window's in purple on a tinted band, those before it in grey, an optional wider bar behind each for comparison, and numbered pins above for Moments. */
export function Columns({
  cols,
  height = 200,
  pins = [],
  label,
  windowBand = true,
  unit = "",
  fallback = 807,
  tick,
  marker,
  lanes = [],
  marks = [],
}: {
  cols: readonly Column[];
  height?: number;
  pins?: readonly ColumnPin[];
  label: string;
  windowBand?: boolean;
  unit?: string;
  fallback?: number;
  tick?: (col: Column, i: number) => string | null;
  marker?: { index: number; label: string; note: string };
  lanes?: readonly Lane[];
  marks?: readonly Diamond[];
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(fallback);
  const top = pins.length > 0 || marks.length > 0 ? 34 : marker ? 22 : 12;
  const bottom = height - 22 - lanes.length * LANE;
  const plotW = Math.max(40, width - GUTTER);
  const step = cols.length > 0 ? plotW / cols.length : plotW;
  const gap = step > 6 ? Math.min(3, step * 0.28) : step * 0.15;
  const bw = Math.max(1, step - gap);
  const { top: max, ticks } = niceMax(
    Math.max(1, ...cols.map((c) => Math.max(c.value, c.compare ?? 0))),
    cols.length > 0 && Math.max(...cols.map((c) => c.value)) < 4 ? 2 : 3,
  );
  const y = (v: number) => bottom - (v / max) * (bottom - top);
  const first = cols.findIndex((c) => c.inWindow);
  const band = windowBand && first > 0;
  const bandX = GUTTER + first * step - gap / 2;
  const labels = tick
    ? spaced(
        cols.flatMap((c, i) => {
          const text = tick(c, i);
          return text === null ? [] : [{ i, text }];
        }),
        step,
      )
    : labelsOf(cols, plotW);
  const at = (t: number) => {
    let i = cols.findIndex(
      (c, k) => t >= c.start && (k === cols.length - 1 || t < (cols[k + 1]?.start ?? Infinity)),
    );
    if (i === -1) i = t < (cols[0]?.start ?? 0) ? 0 : cols.length - 1;
    return i;
  };
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={label}
        className="block overflow-visible"
      >
        {band && (
          <g>
            <rect
              x={bandX}
              y={top - 8}
              width={width - bandX}
              height={bottom - top + 8}
              rx={4}
              fill="var(--brand-50)"
            />
            <text
              x={width - 8}
              y={top + 4}
              textAnchor="end"
              className="t-tick"
              fontWeight={500}
              fill="var(--brand-600)"
            >
              The Window
            </text>
          </g>
        )}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={GUTTER}
              x2={width}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"}
            />
            <text
              x={GUTTER - 8}
              y={y(t) + 3.5}
              textAnchor="end"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {t === 0 ? "0" : `${compact(t)}${unit}`}
            </text>
          </g>
        ))}
        {cols.map((c, i) => {
          const x = GUTTER + i * step + gap / 2;
          return (
            <g key={c.start}>
              {c.title && <title>{c.title}</title>}
              {c.compare !== undefined && c.compare > 0 && (
                <rect
                  x={x - 1}
                  width={bw + 2}
                  y={y(c.compare)}
                  height={bottom - y(c.compare)}
                  rx={1.5}
                  fill="var(--data-past-soft)"
                />
              )}
              {c.parts
                ? c.parts.reduce<{ base: number; nodes: ReactNode[] }>(
                    (acc, part, k) => {
                      if (part.value <= 0) return acc;
                      const y1 = y(acc.base + part.value);
                      const y0 = y(acc.base);
                      acc.nodes.push(
                        <rect
                          key={k}
                          x={x}
                          width={bw}
                          y={y1}
                          height={Math.max(0.5, y0 - y1 - (acc.base > 0 ? 1.5 : 0))}
                          rx={1.5}
                          fill={part.colour}
                        />,
                      );
                      acc.base += part.value;
                      return acc;
                    },
                    { base: 0, nodes: [] },
                  ).nodes
                : c.value > 0 && (
                    <rect
                      x={x}
                      width={bw}
                      y={y(c.value)}
                      height={Math.max(1, bottom - y(c.value))}
                      rx={Math.min(1.5, bw / 3)}
                      fill={c.colour ?? (c.inWindow ? "var(--data)" : "var(--data-past)")}
                    />
                  )}
            </g>
          );
        })}
        {labels.map(({ i, text }) => {
          const x = GUTTER + i * step;
          return (
            <g key={i}>
              <line x1={x} x2={x} y1={bottom} y2={bottom + 4} stroke="var(--chart-axis)" />
              <text x={x + 3} y={bottom + 15} className="t-tick" fill="var(--chart-tick)">
                {text}
              </text>
            </g>
          );
        })}
        {lanes.map((lane, l) => {
          const ly = bottom + 30 + l * LANE;
          return (
            <g key={lane.label}>
              <text x={0} y={ly + 3.5} className="t-tick" fill="var(--chart-tick)">
                {lane.label}
              </text>
              <line
                x1={GUTTER}
                x2={width}
                y1={ly + LANE / 2 - 1}
                y2={ly + LANE / 2 - 1}
                stroke="var(--chart-grid)"
              />
              {lane.dots.map((dots, i) =>
                dots
                  .slice(0, 3)
                  .map((d, k) => (
                    <circle
                      key={`${i}-${k}`}
                      cx={GUTTER + i * step + step / 2}
                      cy={ly - 4 + k * 6}
                      r={2.4}
                      fill={d.hollow ? "var(--color-bg-page)" : d.colour}
                      stroke={d.colour}
                      strokeWidth={d.hollow ? 1.2 : 0}
                    />
                  )),
              )}
            </g>
          );
        })}
        {marker && (
          <g>
            <line
              x1={GUTTER + marker.index * step}
              x2={GUTTER + marker.index * step}
              y1={4}
              y2={bottom}
              stroke="var(--color-text-primary)"
              strokeDasharray="2 3"
            />
            <text
              x={GUTTER + marker.index * step - 6}
              y={11}
              textAnchor="end"
              fontSize={11}
              fontWeight={500}
              fill="var(--color-text-primary)"
            >
              {marker.label}
            </text>
            <text
              x={GUTTER + marker.index * step + 6}
              y={11}
              className="t-tick"
              fill="var(--color-text-secondary)"
            >
              {marker.note}
            </text>
          </g>
        )}
        {marks.map((m, n) => {
          const i = at(m.at);
          const cx = GUTTER + i * step + step / 2;
          const prev = marks
            .slice(0, n)
            .filter((q) => q.label)
            .at(-1);
          const crowded =
            !!prev &&
            cx - (GUTTER + at(prev.at) * step + step / 2) < (prev.label?.length ?? 0) * 6.5 + 16;
          m = crowded ? { ...m, label: undefined } : m;
          const v = cols[i]?.value ?? 0;
          return (
            <g key={`m${n}`}>
              {m.label && (
                <line
                  x1={cx}
                  x2={cx}
                  y1={24}
                  y2={Math.max(25, y(v) - 3)}
                  stroke="var(--color-text-tertiary)"
                  strokeDasharray="2 3"
                />
              )}
              <rect
                x={cx - 3.5}
                y={13.5}
                width={7}
                height={7}
                rx={1.2}
                transform={`rotate(45 ${cx} 17)`}
                fill={m.hollow ? "var(--color-bg-page)" : m.colour}
                stroke={m.colour}
                strokeWidth={m.hollow ? 1.4 : 0}
              />
              {m.label && (
                <text
                  x={cx + 8}
                  y={20.5}
                  fontSize={11}
                  fontWeight={500}
                  fill="var(--color-text-primary)"
                >
                  {m.label}
                </text>
              )}
            </g>
          );
        })}
        {placePins(
          pins.map((p) => GUTTER + at(p.at) * step + step / 2),
          GUTTER + 9,
          width - 9,
        ).map((cx, n) => {
          const p = pins[n] as ColumnPin;
          const i = at(p.at);
          const col = GUTTER + i * step + step / 2;
          const v = cols[i]?.value ?? 0;
          return (
            <g key={n}>
              <line
                x1={cx}
                x2={col}
                y1={26}
                y2={Math.max(27, y(v) - 3)}
                stroke="var(--color-text-tertiary)"
                strokeDasharray="2 3"
              />
              <circle
                cx={cx}
                cy={17}
                r={8.5}
                fill="var(--color-bg-page)"
                stroke="var(--color-text-primary)"
                strokeWidth={1.25}
              />
              <text
                x={cx}
                y={20.6}
                textAnchor="middle"
                fontSize={10}
                fontWeight={600}
                fill="var(--color-text-primary)"
              >
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const PIN_GAP = 20;

/** Where each pin sits: as near its column as it can, crowded pins spread evenly around their columns, never closer than one pin's width to the next, inside the plot. */
export function placePins(wanted: readonly number[], left: number, right: number): number[] {
  const order = wanted.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x || a.i - b.i);
  const blocks: { from: number; n: number; adj: number }[] = [];
  const start = (b: { n: number; adj: number }) => b.adj / b.n;
  order.forEach((o, k) => {
    blocks.push({ from: k, n: 1, adj: o.x });
    for (;;) {
      const b = blocks[blocks.length - 1]!;
      const a = blocks[blocks.length - 2];
      if (!a || start(a) + a.n * PIN_GAP <= start(b)) break;
      blocks.splice(blocks.length - 2, 2, {
        from: a.from,
        n: a.n + b.n,
        adj: a.adj + b.adj - a.n * b.n * PIN_GAP,
      });
    }
  });
  const xs = new Array<number>(order.length);
  for (const b of blocks) for (let j = 0; j < b.n; j++) xs[b.from + j] = start(b) + j * PIN_GAP;
  for (let k = xs.length - 1; k >= 0; k--)
    xs[k] = Math.min(
      xs[k] as number,
      k === xs.length - 1 ? right : (xs[k + 1] as number) - PIN_GAP,
    );
  for (let k = 0; k < xs.length; k++)
    xs[k] = Math.max(xs[k] as number, k === 0 ? left : (xs[k - 1] as number) + PIN_GAP);
  const out = new Array<number>(wanted.length);
  order.forEach((o, k) => (out[o.i] = xs[k] as number));
  return out;
}
