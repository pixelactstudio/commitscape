import type { ReactNode } from "react";
import type { Presence } from "@commitscape/data";
import { Legend } from "../charts/common";
import { TipCard, type TipRow } from "../charts/Tip";
import { useTip } from "../charts/tip";
import { compact, grouped } from "../format";

export const percent = (n: number) => {
  const p = Math.round(n * 100);
  return p === 0 && n > 0 ? "<1%" : `${p}%`;
};

export const STATE_COLOUR: Record<Presence | "nobody", string> = {
  active: "var(--green-3)",
  quiet: "var(--s4)",
  gone: "var(--removed-solid)",
  nobody: "var(--other)",
};

export const STATE_WORDS: Record<Presence | "nobody", string> = {
  active: "Active",
  quiet: "Quiet",
  gone: "Gone",
  nobody: "Nobody",
};

export type Part = { key: string; label: string; value: number; colour: string; note?: string };

/** Parts of one whole as one bar split by their shares, with each part's name, number and share beneath. */
export function StackBar({ parts, label, unit }: { parts: Part[]; label: string; unit: string }) {
  const tip = useTip();
  const whole = parts.reduce((n, p) => n + p.value, 0);
  return (
    <figure aria-label={label} className="m-0 flex min-w-0 flex-col gap-2">
      <div role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${percent(whole ? p.value / whole : 0)}`).join(", ")}`} className="flex h-3 w-full overflow-hidden rounded-full bg-track">
        {parts.map((p) =>
          p.value > 0 ? <span key={p.key} className="block h-full" style={{ width: `${(p.value * 100) / Math.max(1, whole)}%`, background: p.colour }} {...tip(<TipCard swatch={p.colour} title={p.label} value={grouped(p.value)} unit={unit} note={percent(whole ? p.value / whole : 0)} body={p.note} />)} /> : null,
        )}
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 type-caption">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 flex-none rounded-cell" style={{ background: p.colour }} />
            {p.label} <span className="tnum text-primary">{percent(whole ? p.value / whole : 0)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** A small line of numbers over time, one point per period, with the largest marked; the numbers are in its label. */
export function Sparkline({ values, label, width = 96, height = 24 }: { values: number[]; label: string; width?: number; height?: number }) {
  const most = Math.max(1, ...values);
  const n = values.length;
  if (n === 0) return null;
  const step = n > 1 ? width / (n - 1) : 0;
  const y = (v: number) => height - 2 - (v / most) * (height - 4);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const top = values.indexOf(Math.max(...values));
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="block flex-none overflow-visible">
      <line x1={0} x2={width} y1={height - 2} y2={height - 2} stroke="var(--line)" />
      <polyline points={points} fill="none" stroke="var(--brand)" strokeWidth={1.5} strokeLinejoin="round" />
      {top >= 0 && <circle cx={top * step} cy={y(values[top] ?? 0)} r={2} fill="var(--brand)" />}
    </svg>
  );
}

export type CurvePoint = { busiest: number; files: number; changes: number; share: number };

/** How much of the work the busiest files take: the share of changes against the share of files, with the even line beneath for comparison. */
export function ConcentrationCurve({ points, label }: { points: CurvePoint[]; label: string }) {
  const tip = useTip();
  const W = 330;
  const H = 180;
  const L = 34;
  const B = 22;
  const x = (p: number) => L + (p / 100) * (W - L - 18);
  const y = (s: number) => H - B - s * (H - B - 8);
  const all = [{ busiest: 0, share: 0 }, ...points, { busiest: 100, share: 1 }];
  const d = all.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.busiest).toFixed(1)},${y(p.share).toFixed(1)}`).join("");
  return (
    <figure aria-label={label} className="m-0 flex min-w-0 flex-col gap-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${label}: ${points.map((p) => `the busiest ${p.busiest}% of files take ${percent(p.share)} of changes`).join("; ")}`}>
        {[0, 0.25, 0.5, 0.75, 1].map((s) => (
          <g key={s}>
            <line x1={L} x2={x(100)} y1={y(s)} y2={y(s)} stroke="var(--line)" />
            <text x={L - 4} y={y(s) + 3} textAnchor="end" className="fill-secondary text-[9px] tnum">
              {Math.round(s * 100)}%
            </text>
          </g>
        ))}
        {[0, 25, 50, 75, 100].map((p) => (
          <text key={p} x={x(p)} y={H - 6} textAnchor="middle" className="fill-secondary text-[9px] tnum">
            {p}%
          </text>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(100)} y2={y(1)} stroke="var(--other)" strokeDasharray="3 3" />
        <path d={d} fill="none" stroke="var(--brand)" strokeWidth={2} />
        {points.map((p) => (
          <circle
            key={p.busiest}
            cx={x(p.busiest)}
            cy={y(p.share)}
            r={4}
            fill="var(--brand)"
            stroke="var(--surface)"
            strokeWidth={1.5}
            tabIndex={0}
            {...tip(<TipCard title={`The busiest ${p.busiest}% of files`} value={percent(p.share)} unit="of changes" rows={[{ label: "Files", value: grouped(p.files) }, { label: "Their changes", value: grouped(p.changes) }]} />)}
          />
        ))}
      </svg>
      <Legend
        items={[
          { label: "Share of changes", colour: "var(--brand)", mark: "line" },
          { label: "If every file changed alike", colour: "var(--other)", mark: "dash" },
        ]}
      />
    </figure>
  );
}

export type Dot = { key: string; x: number; y: number; size: number; hot: boolean; tip: ReactNode; onPick?: () => void };

const logTicks = (least: number, most: number) => {
  const out: number[] = [];
  for (let t = least; t <= most * 1.0001; t *= 10) out.push(t);
  return out;
};

const floor10 = (v: number) => (v < 1 ? 1 : 10 ** Math.floor(Math.log10(v)));

/** Files as dots: how often they changed across, how big or complex they are up, dot size by lines; Hotspots stand out. Both axes are logarithmic, so a few huge files do not squash the rest. */
export function Scatter({ dots, xLabel, yLabel, label }: { dots: Dot[]; xLabel: string; yLabel: string; label: string }) {
  const tip = useTip();
  const W = 640;
  const H = 300;
  const L = 44;
  const B = 34;
  const T = 10;
  const R = 12;
  const mx = Math.max(10, ...dots.map((d) => d.x)) * 1.15;
  const my = Math.max(10, ...dots.map((d) => d.y)) * 1.6;
  const nx = floor10(Math.min(...dots.map((d) => Math.max(1, d.x))));
  const ny = floor10(Math.min(...dots.map((d) => Math.max(1, d.y))));
  const at = (v: number, lo: number, hi: number) => (Math.log10(Math.max(lo, v)) - Math.log10(lo)) / Math.max(1e-9, Math.log10(hi) - Math.log10(lo));
  const px = (v: number) => L + 6 + at(v, nx, mx) * (W - L - R - 6);
  const py = (v: number) => H - B - 6 - at(v, ny, my) * (H - B - T - 6);
  const big = Math.max(1, ...dots.map((d) => d.size));
  const r = (s: number) => 2.5 + Math.sqrt(s / big) * 9;
  const ordered = [...dots].sort((a, b) => Number(a.hot) - Number(b.hot) || b.size - a.size);
  return (
    <figure aria-label={label} className="m-0 flex min-w-0 flex-col gap-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${label}: ${dots.length} files, ${dots.filter((d) => d.hot).length} of them Hotspots`}>
        {logTicks(ny, my).map((t) => (
          <g key={`y${t}`}>
            <line x1={L} x2={W - R} y1={py(t)} y2={py(t)} stroke="var(--line)" />
            <text x={L - 5} y={py(t) + 3} textAnchor="end" className="fill-secondary text-[10px] tnum">
              {compact(t)}
            </text>
          </g>
        ))}
        {logTicks(nx, mx).map((t) => (
          <text key={`x${t}`} x={px(t)} y={H - B + 14} textAnchor="middle" className="fill-secondary text-[10px] tnum">
            {compact(t)}
          </text>
        ))}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" className="fill-secondary text-[10px]">
          {xLabel}
        </text>
        <text x={10} y={(H - B) / 2} textAnchor="middle" transform={`rotate(-90 10 ${(H - B) / 2})`} className="fill-secondary text-[10px]">
          {yLabel}
        </text>
        {ordered.map((d) => (
          <circle
            key={d.key}
            cx={px(d.x)}
            cy={py(d.y)}
            r={r(d.size)}
            fill={d.hot ? "var(--orange-3)" : "var(--blue-2)"}
            fillOpacity={d.hot ? 0.85 : 0.45}
            stroke={d.hot ? "var(--orange-4)" : "none"}
            className={d.onPick ? "cursor-pointer" : undefined}
            onClick={d.onPick}
            {...tip(d.tip)}
          />
        ))}
      </svg>
      <Legend
        items={[
          { label: "Hotspot", colour: "var(--orange-3)" },
          { label: "Other file", colour: "var(--blue-2)" },
        ]}
      />
    </figure>
  );
}

export type AreaBar = { key: string; label: ReactNode; lines: number; parts: Part[]; rows: TipRow[]; title: string; onClick?: () => void };

/** Areas as horizontal bars as long as their lines, each split by who wrote it: Gone, Quiet, the rest. */
export function AreaBars({ bars, label }: { bars: AreaBar[]; label: string }) {
  const tip = useTip();
  const most = Math.max(1, ...bars.map((b) => b.lines));
  return (
    <ol className="m-0 flex list-none flex-col gap-0.5 p-0" aria-label={label}>
      {bars.map((b) => {
        const whole = b.parts.reduce((n, p) => n + p.value, 0) || 1;
        const body = (
          <>
            <span className="flex min-w-0 items-center justify-between gap-3">
              <span className="min-w-0 truncate mono type-caption text-primary">{b.label}</span>
              <span className="flex-none type-caption tnum">{compact(b.lines)} lines</span>
            </span>
            <span className="flex h-2 overflow-hidden rounded-full bg-track" style={{ width: `${Math.max(2, (b.lines * 100) / most)}%` }} aria-hidden>
              {b.parts.map((p) => (p.value > 0 ? <span key={p.key} className="block h-full" style={{ width: `${(p.value * 100) / whole}%`, background: p.colour }} /> : null))}
            </span>
          </>
        );
        const cls = "flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-start";
        return (
          <li key={b.key} {...tip(<TipCard title={b.title} mono value={grouped(b.lines)} unit="lines" rows={b.rows} hint={b.onClick ? "Select to open its folder" : undefined} />)}>
            {b.onClick ? (
              <button type="button" onClick={b.onClick} className={`${cls} plain-button row-hover`}>
                {body}
              </button>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
