import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { MoveHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "../sheet/controls";
import { useChartWidth } from "../sheet/chart";

/** The Brush in a chart's footer: a hint while idle; once zoomed, the range with Reset zoom, or with no `onReset`, as under a range slider, how to zoom back out. */
export function BrushNote({
  zoomed,
  range,
  detail,
  onReset,
}: {
  zoomed: boolean;
  range?: string;
  detail?: string;
  onReset?: () => void;
}) {
  if (zoomed && !onReset)
    return (
      <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
        <ZoomOut size={14} aria-hidden />
        Double-click to see it all
      </span>
    );
  if (!zoomed)
    return (
      <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
        <MoveHorizontal size={14} aria-hidden />
        Drag across the chart to zoom
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="inline-flex items-center gap-1.5">
        <ZoomIn size={14} aria-hidden className="text-ink-2" />
        <span className="t-small-m text-ink">{range}</span>
        {detail && <span className="t-small text-ink-3">{detail}</span>}
      </span>
      <Button size="sm" icon={ZoomOut} onClick={onReset}>
        Reset zoom
      </Button>
    </span>
  );
}

type Grab = { mode: "from" | "to" | "pan" | "new"; at: number; range: [number, number] };

const HANDLE = 8;
const HEIGHT = 32;

/** A range slider under a time chart, like a market chart's navigator: the whole series in small bars, the zoomed window over it. Drag a handle to resize, drag the window to move it, drag elsewhere to pick a new one; double-click or Escape shows it all. */
export function Brush({
  values,
  range,
  onChange,
  onReset,
  label,
  inset = 34,
  words,
}: {
  values: readonly number[];
  range: readonly [number, number] | null;
  onChange: (from: number, to: number) => void;
  onReset: () => void;
  label: string;
  inset?: number;
  words?: (i: number) => string;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(600);
  const grab = useRef<Grab | null>(null);
  const n = values.length;
  const last = Math.max(0, n - 1);
  const [from, to] = range ?? [0, last];
  const plotW = Math.max(40, width - inset);
  const step = n > 0 ? plotW / n : plotW;
  const max = Math.max(1, ...values);
  const x0 = inset + from * step;
  const x1 = inset + (to + 1) * step;
  const indexAt = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    const x = clientX - (box?.left ?? 0);
    return Math.max(0, Math.min(last, Math.floor((x - inset) / step)));
  };
  const move = (a: number, b: number) => {
    const lo = Math.max(0, Math.min(a, b));
    const hi = Math.min(last, Math.max(a, b));
    if (lo !== from || hi !== to) onChange(lo, hi);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || n < 2) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const at = indexAt(e.clientX);
    const zoomed = range !== null;
    const mode =
      zoomed && Math.abs(x - x0) <= HANDLE
        ? "from"
        : zoomed && Math.abs(x - x1) <= HANDLE
          ? "to"
          : zoomed && x > x0 && x < x1
            ? "pan"
            : "new";
    grab.current = { mode, at, range: [from, to] };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g) return;
    const at = indexAt(e.clientX);
    const [a, b] = g.range;
    if (g.mode === "from") move(Math.min(at, b), b);
    else if (g.mode === "to") move(a, Math.max(at, a));
    else if (g.mode === "pan") {
      const shift = Math.max(-a, Math.min(last - b, at - g.at));
      move(a + shift, b + shift);
    } else if (at !== g.at) move(g.at, at);
  };
  const key = (side: "from" | "to") => (e: KeyboardEvent) => {
    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (e.key === "Escape") {
      e.preventDefault();
      onReset();
      return;
    }
    if (d === 0) return;
    e.preventDefault();
    if (side === "from") move(Math.max(0, Math.min(to, from + d)), to);
    else move(from, Math.min(last, Math.max(from, to + d)));
  };
  const handle = (side: "from" | "to") => {
    const i = side === "from" ? from : to;
    return (
      <span
        role="slider"
        tabIndex={0}
        aria-label={side === "from" ? `${label}: start` : `${label}: end`}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={i}
        aria-valuetext={words?.(i)}
        onKeyDown={key(side)}
        className="focus-ring absolute top-1/2 flex h-5 w-2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-[3px] border border-brand-400 bg-(--color-bg-page)"
        style={{ left: side === "from" ? x0 : x1 }}
      >
        <span aria-hidden className="h-2 w-px bg-brand-400" />
      </span>
    );
  };
  const label0 = words?.(from);
  const label1 = words?.(to);
  return (
    <div className="flex w-full flex-col gap-1">
      <div
        ref={ref}
        role="group"
        aria-label={`${label}. Drag to zoom, double-click to see it all.`}
        className="relative w-full cursor-crosshair touch-none select-none"
        style={{ height: HEIGHT }}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={() => (grab.current = null)}
        onPointerCancel={() => (grab.current = null)}
        onDoubleClick={onReset}
      >
        <svg width={width} height={HEIGHT} aria-hidden className="block">
          <rect
            x={inset}
            y={0.5}
            width={plotW}
            height={HEIGHT - 1}
            rx={4}
            fill="var(--color-bg-sunken)"
            stroke="var(--chart-grid)"
          />
          <rect
            x={x0}
            y={0.5}
            width={Math.max(2, x1 - x0)}
            height={HEIGHT - 1}
            rx={4}
            fill="var(--brand-50)"
            stroke={range ? "var(--brand-300)" : "none"}
            className={range ? "cursor-grab" : undefined}
          />
          {values.map((v, i) => {
            if (v <= 0) return null;
            const h = Math.max(1, (v / max) * (HEIGHT - 8));
            const inside = i >= from && i <= to;
            return (
              <rect
                key={i}
                x={inset + i * step + (step > 3 ? 0.5 : 0)}
                width={Math.max(0.6, step - (step > 3 ? 1 : 0))}
                y={HEIGHT - 4 - h}
                height={h}
                fill={inside ? "var(--brand-300)" : "var(--data-past-soft)"}
              />
            );
          })}
        </svg>
        {range && handle("from")}
        {range && handle("to")}
      </div>
      {range && label0 && label1 && (
        <div className="relative h-4 w-full" aria-hidden>
          <span
            className="absolute whitespace-nowrap t-tick text-(--chart-tick)"
            style={{
              left: Math.min(Math.max((x0 + x1) / 2, inset + 60), width - 60),
              transform: "translateX(-50%)",
            }}
          >
            {label0 === label1 ? label0 : `${label0} – ${label1}`}
          </span>
        </div>
      )}
    </div>
  );
}
