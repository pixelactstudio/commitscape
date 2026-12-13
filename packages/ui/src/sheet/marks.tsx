import { fill, type Mark } from "./tones";
import { cx } from "./atoms";

/** The one progress and share pattern: a 6 px track, filled in the measured thing's colour. */
export function Meter({
  value,
  max = 1,
  tone = "brand",
  width,
  label,
  className,
}: {
  value: number;
  max?: number;
  tone?: Mark;
  width?: number;
  label?: string;
  className?: string;
}) {
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <span
      role={label ? "meter" : undefined}
      aria-label={label}
      aria-valuenow={label ? Math.round(share * 100) : undefined}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
      className={cx(
        "block h-1.5 shrink-0 overflow-hidden rounded-full bg-track",
        !width && "w-full",
        className,
      )}
      style={width ? { width } : undefined}
    >
      <span
        className="block h-full rounded-full"
        style={{ width: `${share * 100}%`, minWidth: share > 0 ? 3 : 0, background: fill(tone) }}
      />
    </span>
  );
}

/** A small trend: one bar a period (a month each), the bars in the Window in the series' colour. */
export function Spark({
  values,
  tone = "brand",
  colour,
  width = 92,
  height = 20,
  past = 0,
  label,
}: {
  values: readonly number[];
  tone?: Mark;
  colour?: string;
  width?: number;
  height?: number;
  past?: number;
  label?: string;
}) {
  const max = Math.max(1, ...values);
  const n = values.length || 1;
  const gap = 1.5;
  const w = (width - gap * (n - 1)) / n;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="block shrink-0"
    >
      {values.map((v, i) => {
        const x = i * (w + gap);
        if (v <= 0)
          return (
            <rect key={i} x={x} y={height - 1} width={w} height={1} fill="var(--data-past-soft)" />
          );
        const h = Math.max(2, (v / max) * height);
        return (
          <rect
            key={i}
            x={x}
            y={height - h}
            width={w}
            height={h}
            rx={1}
            fill={i < past ? "var(--data-past)" : (colour ?? fill(tone))}
          />
        );
      })}
    </svg>
  );
}

export type Part = { value: number; tone?: Mark; colour?: string; label?: string };

/** Composition in one bar: each part in its category's colour, 1.5 px between parts. */
export function ShareBar({
  parts,
  height = 8,
  className,
}: {
  parts: readonly Part[];
  height?: number;
  className?: string;
}) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
  return (
    <span
      className={cx("flex w-full gap-[1.5px] overflow-hidden rounded-[3px]", className)}
      style={{ height }}
    >
      {parts
        .filter((p) => p.value > 0)
        .map((p, i) => (
          <span
            key={i}
            title={p.label}
            className="block h-full first:rounded-s-[3px] last:rounded-e-[3px]"
            style={{
              flexGrow: p.value / total,
              flexBasis: 0,
              minWidth: 2,
              background: p.colour ?? fill(p.tone ?? "mist"),
            }}
          />
        ))}
    </span>
  );
}

/** Two bars that diverge from a centre line: behind to the left, ahead to the right. */
export function Diverging({
  left,
  right,
  max,
  width = 120,
  leftTone = "slate",
  rightTone = "brand",
}: {
  left: number;
  right: number;
  max: number;
  width?: number;
  leftTone?: Mark;
  rightTone?: Mark;
}) {
  const half = width / 2;
  const l = max > 0 ? (Math.min(left, max) / max) * (half - 2) : 0;
  const r = max > 0 ? (Math.min(right, max) / max) * (half - 2) : 0;
  return (
    <svg width={width} height={10} aria-hidden className="block shrink-0">
      <rect x={half - l - 1} y={2} width={l} height={6} rx={2} fill={fill(leftTone)} />
      <rect x={half + 1} y={2} width={r} height={6} rx={2} fill={fill(rightTone)} />
      <line x1={half} x2={half} y1={0} y2={10} stroke="var(--chart-axis)" />
    </svg>
  );
}
