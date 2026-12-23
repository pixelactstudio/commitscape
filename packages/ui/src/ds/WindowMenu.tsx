import { useId, useState } from "react";
import { day, month, short } from "../format";
import { cx, ringInside } from "./cx";
import { areaPath } from "./monotone";

export type WindowSpan = { value: string; label: string; commits: number | null };

export type WindowHistory = { firstDay: number; days: readonly number[] };

export type WindowMenuProps = {
  spans: readonly WindowSpan[];
  value: string | null;
  onSpan: (value: string) => void;
  history?: WindowHistory | null;
  range: { from: number; to: number } | null;
  onRange?: (from: number, to: number) => void;
  className?: string;
};

/** Chooses the Window: one of the spans, or any dates by dragging the ends over the whole history. */
export function WindowMenu({
  spans,
  value,
  onSpan,
  history,
  range,
  onRange,
  className,
}: WindowMenuProps) {
  return (
    <div
      className={cx(
        "flex w-90 max-w-full flex-col gap-3 rounded-xl border border-line-strong bg-surface-raised px-2 pt-2 pb-3 shadow-pop",
        className,
      )}
    >
      <ul className="flex flex-col">
        {spans.map((span) => (
          <li key={span.value}>
            <button
              type="button"
              aria-pressed={span.value === value}
              onClick={() => onSpan(span.value)}
              className={cx(
                "flex h-8.5 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5",
                span.value === value ? "bg-surface-selected" : "hov:bg-surface-hover",
                ringInside,
              )}
            >
              <span
                className={cx(
                  span.value === value ? "type-body-14-medium" : "type-body-14",
                  "text-primary",
                )}
              >
                {span.label}
              </span>
              {span.commits !== null && (
                <span className="type-small-13 text-tertiary">{short(span.commits)} commits</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {history && history.days.length > 1 && range && onRange && (
        <Horizon
          history={history}
          range={range}
          onRange={onRange}
        />
      )}
    </div>
  );
}

/** One end of the Window moved to a day, never past the other end. */
export function endMoved(
  ends: readonly [number, number],
  which: 0 | 1,
  to: number,
): [number, number] {
  return which === 0 ? [Math.min(to, ends[1]), ends[1]] : [ends[0], Math.max(to, ends[0])];
}

const WIDE = 336;
const TALL = 48;

function weeksOf(days: readonly number[]): number[] {
  const weeks: number[] = [];
  for (let i = 0; i < days.length; i += 7)
    weeks.push(days.slice(i, i + 7).reduce((sum, n) => sum + n, 0));
  return weeks;
}

function Horizon({
  history,
  range,
  onRange,
}: {
  history: WindowHistory;
  range: { from: number; to: number };
  onRange: (from: number, to: number) => void;
}) {
  const first = history.firstDay;
  const last = first + history.days.length - 1;
  const clamp = (n: number) => Math.min(last, Math.max(first, n));
  const asked: [number, number] = [clamp(range.from), clamp(range.to)];
  const [ends, setEnds] = useState(asked);
  const [seen, setSeen] = useState(asked);
  if (seen[0] !== asked[0] || seen[1] !== asked[1]) {
    setSeen(asked);
    setEnds(asked);
  }
  const [start, end] = ends;
  const id = useId();
  const weeks = weeksOf(history.days);
  const x = (at: number) => ((at - first) / Math.max(1, last - first)) * WIDE;
  const area = areaPath(weeks, 0, WIDE, TALL - 0.5, (TALL - 6) / Math.max(1, ...weeks));
  const commit = () => {
    if (start !== asked[0] || end !== asked[1]) onRange(start, end);
  };
  const handle =
    "pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent outline-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-12 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:cursor-ew-resize [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-12 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:cursor-ew-resize [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent focus-visible:[&::-webkit-slider-thumb]:rounded-sm focus-visible:[&::-webkit-slider-thumb]:outline-2 focus-visible:[&::-webkit-slider-thumb]:outline-primary focus-visible:[&::-webkit-slider-thumb]:outline-solid focus-visible:[&::-moz-range-thumb]:rounded-sm focus-visible:[&::-moz-range-thumb]:outline-2 focus-visible:[&::-moz-range-thumb]:outline-primary focus-visible:[&::-moz-range-thumb]:outline-solid";
  return (
    <div className="flex flex-col gap-2 border-t border-line-default px-1 pt-3">
      <span className="type-small-13 text-secondary">Or drag the ends</span>
      <div className="relative h-12">
        <svg
          viewBox={`0 0 ${WIDE} ${TALL}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
          aria-hidden
        >
          <defs>
            {[
              { name: "rest", stops: ["rest", "rest-soft"] },
              {
                name: "hill",
                stops: ["hill-crest", "hill-high", "hill-mid", "hill-low", "hill-foot"],
              },
            ].map((shade) => (
              <linearGradient
                key={shade.name}
                id={`${id}${shade.name}`}
                x1="0"
                x2="0"
                y1="0"
                y2="1"
              >
                {shade.stops.map((stop, i) => (
                  <stop
                    key={stop}
                    offset={i / (shade.stops.length - 1)}
                    style={{ stopColor: `var(--data-${stop})` }}
                  />
                ))}
              </linearGradient>
            ))}
            <clipPath id={id}>
              <rect x={x(start)} y="0" width={Math.max(1, x(end) - x(start))} height={TALL} />
            </clipPath>
          </defs>
          <path
            d={area}
            fill={`url(#${id}rest)`}
            className="stroke-data-rest"
            vectorEffect="non-scaling-stroke"
          />
          <g clipPath={`url(#${id})`}>
            <rect width={WIDE} height={TALL} className="fill-surface-selected" />
            <path
              d={area}
              fill={`url(#${id}hill)`}
              className="stroke-data-amount-6"
              vectorEffect="non-scaling-stroke"
            />
          </g>
          {[start, end].map((at, i) => (
            <g key={i}>
              <rect x={x(at) - 1} y="0" width="2" height={TALL} className="fill-primary" />
              <rect
                x={x(at) - 4}
                y={TALL / 2 - 8}
                width="8"
                height="16"
                rx="3"
                className="fill-primary"
              />
            </g>
          ))}
        </svg>
        {(["Window starts", "Window ends"] as const).map((label, i) => (
          <input
            key={label}
            type="range"
            min={first}
            max={last}
            value={ends[i]}
            aria-label={label}
            aria-valuetext={day(ends[i]!)}
            onChange={(event) =>
              setEnds(endMoved(ends, i === 0 ? 0 : 1, Number(event.target.value)))
            }
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
            className={handle}
          />
        ))}
      </div>
      <div className="flex justify-between gap-2 type-label-12">
        <span className="text-tertiary">{month(first)}</span>
        <span className="type-label-12-medium text-primary">
          {day(start)} to {day(end)}
        </span>
      </div>
    </div>
  );
}
