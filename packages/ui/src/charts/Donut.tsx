import type { ReactNode } from "react";
import { grouped } from "../format";
import { Swatch, cx } from "../sheet/atoms";
import { useChartTip } from "./tip";
import { Tooltip } from "./Tip";

export type DonutPart = { label: ReactNode; value: number; colour: string; note?: ReactNode };

function arc(cx: number, cy: number, r: number, a: number) {
  return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
}

/** A ring of parts with 2 px between them and a figure in the centre, beside its legend: hovering a part or its row raises it and shows its Tooltip; the arrow keys move between parts. */
export function Donut({
  parts,
  figure,
  unit,
  label,
  size = 168,
  thick = 22,
  title,
  legend = true,
  format = grouped,
  figureSize = 22,
}: {
  parts: readonly DonutPart[];
  figure?: ReactNode;
  unit?: ReactNode;
  label: string;
  size?: number;
  thick?: number;
  title?: (part: DonutPart) => ReactNode;
  legend?: boolean;
  format?: (value: number) => string;
  figureSize?: number;
}) {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((s, p) => s + p.value, 0) || 1;
  const share = (v: number) => `${Math.round((v * 100) / total)}%`;
  const tip = useChartTip<HTMLDivElement>(shown.length, (i) => {
    const p = shown[i] as DonutPart;
    return (
      <Tooltip
        title={title ? title(p) : p.label}
        rows={[
          { label: p.label, value: format(p.value), colour: p.colour, context: share(p.value) },
        ]}
      />
    );
  });
  const c = size / 2;
  const R = c - 4;
  const r0 = R - thick;
  const gap = shown.length > 1 ? 2 / R : 0;
  const paths = shown.map((p, i) => {
    const start =
      -Math.PI / 2 + (shown.slice(0, i).reduce((t, q) => t + q.value, 0) / total) * Math.PI * 2;
    const sweep = (p.value / total) * Math.PI * 2;
    const grow = tip.at === i ? 4 : 0;
    const a0 = start + gap / 2;
    const a1 = start + sweep - gap / 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const Ro = R + grow;
    return shown.length === 1 ? (
      <circle
        key={i}
        cx={c}
        cy={c}
        r={R - thick / 2}
        fill="none"
        stroke={p.colour}
        strokeWidth={thick}
        {...tip.mark(i)}
      />
    ) : (
      <path
        key={i}
        d={`M${arc(c, c, Ro, a0)} A${Ro} ${Ro} 0 ${large} 1 ${arc(c, c, Ro, a1)} L${arc(c, c, r0, a1)} A${r0} ${r0} 0 ${large} 0 ${arc(c, c, r0, a0)} Z`}
        fill={p.colour}
        fillOpacity={tip.at !== null && tip.at !== i ? 0.35 : 1}
        className="transition-[fill-opacity] duration-(--duration-instant)"
        {...tip.mark(i)}
      />
    );
  });
  return (
    <div
      ref={tip.chart.ref}
      tabIndex={tip.chart.tabIndex}
      onFocus={tip.chart.onFocus}
      onBlur={tip.chart.onBlur}
      onMouseLeave={tip.chart.onMouseLeave}
      onKeyDown={tip.chart.onKeyDown}
      role="group"
      aria-label={label}
      className="focus-ring flex flex-wrap items-center gap-x-8 gap-y-4 rounded-lg"
    >
      <svg width={size + 8} height={size + 8} viewBox={`-4 -4 ${size + 8} ${size + 8}`} aria-hidden>
        {paths}
        {figure !== undefined && (
          <>
            <text
              x={c}
              y={c + 3}
              textAnchor="middle"
              fontSize={figureSize}
              fontWeight={500}
              letterSpacing={-0.4}
              fill="var(--color-text-primary)"
            >
              {figure}
            </text>
            {unit && (
              <text
                x={c}
                y={c + figureSize - 1}
                textAnchor="middle"
                className="t-tick"
                fill="var(--chart-tick)"
              >
                {unit}
              </text>
            )}
          </>
        )}
      </svg>
      {legend && (
        <ul className="m-0 flex min-w-[180px] flex-1 list-none flex-col gap-1.5 p-0">
          {shown.map((p, i) => {
            return (
              <li
                key={i}
                onMouseMove={tip.mark(i).onMouseMove}
                className={cx(
                  "flex rounded-md px-1 transition-opacity",
                  p.note ? "flex-col gap-0.5 py-0.5" : "h-6 items-center gap-2",
                  tip.at !== null && tip.at !== i && "opacity-50",
                )}
              >
                <span className={cx("flex w-full min-w-0 items-center gap-2", !!p.note && "h-6")}>
                  <Swatch colour={p.colour} />
                  <span className="min-w-0 flex-1 truncate t-body text-ink">{p.label}</span>
                  <span className="w-12 text-end t-body-m text-ink tabular-nums">
                    {format(p.value)}
                  </span>
                  <span className="w-10 text-end t-body text-ink-3 tabular-nums">
                    {share(p.value)}
                  </span>
                </span>
                {p.note && <span className="ps-4 t-small text-ink-3 text-pretty">{p.note}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
