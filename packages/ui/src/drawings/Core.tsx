import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { layoutCore, type Part, type Run } from "./coreLayout";
import { fit, num } from "./format";
import { useArrival, useWidth } from "./hooks";
import { clamp, paint } from "./math";
import { Label } from "./surface";

export type CoreProps = {
  runs: Run[];
  parts: Part[];
  /** The year this is, so the newest lines are strongest. */
  now: number;
  /** The lines on screen, from the first to one past the last. */
  view: [number, number];
  /** The frame was moved: show these lines. */
  onView: (from: number) => void;
  label: string;
  height?: number;
  still?: boolean;
  width?: number;
};

const LEFT = 8;
const BAR = 30;

/** A core drilled through one file, coloured by the year each line was written. Its frame is what you are reading. */
export function Core({
  runs,
  parts,
  now,
  view,
  onView,
  label,
  height = 260,
  still,
  width: fallback = 164,
}: CoreProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutCore(runs, parts, { height, left: LEFT, bar: BAR, now }),
    [runs, parts, height, now],
  );
  const surface = useRef<HTMLDivElement>(null);
  const size = view[1] - view[0];
  const last = Math.max(0, layout.lines - size);
  const frame = layout.frame(view[0], view[1]);
  const current = layout.part(view[0]);

  const at = (e: PointerEvent) => {
    const y = e.clientY - surface.current!.getBoundingClientRect().top;
    onView(clamp(layout.line(y) - Math.floor(size / 2), 0, last));
  };
  const key = (e: KeyboardEvent) => {
    const step = Math.max(1, Math.round(size / 2));
    const next =
      e.key === "ArrowUp" || e.key === "ArrowLeft"
        ? view[0] - step
        : e.key === "ArrowDown" || e.key === "ArrowRight"
          ? view[0] + step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    onView(clamp(next, 0, last));
  };

  return (
    <div ref={box} className="relative w-full min-w-0">
      <div
        ref={surface}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={1}
        aria-valuemax={layout.lines}
        aria-valuenow={view[0] + 1}
        aria-valuetext={`Lines ${num(view[0] + 1)} to ${num(view[1])} of ${num(layout.lines)}${parts[current] ? `, ${parts[current].name}` : ""}`}
        onKeyDown={key}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          at(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) at(e);
        }}
        className="relative w-full cursor-pointer touch-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--text-primary)"
        style={{ height }}
      >
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          overflow="visible"
          aria-hidden="true"
          className="block"
        >
          <g data-rise={height - 16}>
            {layout.paths.map(([token, d]) => (
              <path key={token} d={d} fill={paint(token)} />
            ))}
          </g>
          <path
            d={layout.breaks}
            stroke={paint("surface-sheet")}
            strokeWidth={1.5}
          />
          <rect
            x={LEFT - 5}
            y={frame.y}
            width={BAR + 10}
            height={frame.height}
            rx={3}
            fill="none"
            stroke={paint("text-primary")}
            strokeWidth={2}
          />
          {layout.names.map((n) => (
            <Label
              key={n.name}
              x={LEFT + BAR + 14}
              y={n.y}
              kind={n.index === current ? "label-medium" : "label"}
              tone={n.index === current ? "text-primary" : "text-secondary"}
            >
              {fit(n.name, width - LEFT - BAR - 16)}
            </Label>
          ))}
        </svg>
      </div>
    </div>
  );
}
