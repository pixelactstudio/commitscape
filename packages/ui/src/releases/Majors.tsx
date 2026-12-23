import { cx, ringInside } from "../ds/cx";
import type { Major } from "./model";

const YEAR = 365.25 * 86_400;
const ROWS = 8;

/** Every stable release as a dot on the line of its major version; a row picks that version. */
export function Majors({
  majors,
  anchor,
  picked,
  onPick,
}: {
  majors: readonly Major[];
  anchor: number;
  picked: number | null;
  onPick?: (major: number | null) => void;
}) {
  const shown = majors.slice(0, ROWS);
  const first = Math.min(...shown.map((m) => m.releases[0]?.time ?? anchor));
  const from = first - (anchor - first) * 0.03;
  const at = (time: number) => `${(((time - from) / Math.max(1, anchor - from)) * 98).toFixed(2)}%`;
  const start = new Date(from * 1000).getUTCFullYear() + 1;
  const end = new Date(anchor * 1000).getUTCFullYear();
  const step = Math.max(1, Math.ceil((end - start + 1) / 4));
  const years = Array.from(
    { length: Math.floor((end - start) / step) + 1 },
    (_, i) => start + i * step,
  ).filter((y) => Date.UTC(y, 0, 1) / 1000 <= anchor);
  return (
    <div className="flex flex-col">
      {shown.map((m) => (
        <button
          key={m.major}
          type="button"
          aria-pressed={picked === m.major}
          onClick={() => onPick?.(picked === m.major ? null : m.major)}
          className={cx(
            "flex h-6.5 cursor-pointer items-center gap-4 rounded-sm",
            picked === m.major ? "bg-surface-selected" : "hov:bg-surface-hover",
            ringInside,
          )}
        >
          <span className="w-4 shrink-0 text-left type-label-12-medium text-primary">
            v{m.major}
          </span>
          <span className="sr-only">
            {m.releases.length} {m.releases.length === 1 ? "release" : "releases"}
          </span>
          <svg aria-hidden className="h-full min-w-0 flex-1 overflow-visible">
            {years.map((y) => (
              <line
                key={y}
                x1={at(Date.UTC(y, 0, 1) / 1000)}
                x2={at(Date.UTC(y, 0, 1) / 1000)}
                y1="0"
                y2="100%"
                stroke="var(--line-subtle)"
              />
            ))}
            <line
              x1={at(m.releases[0]?.time ?? anchor)}
              x2={at(m.releases.at(-1)?.time ?? anchor)}
              y1="50%"
              y2="50%"
              stroke="var(--data-amount-3)"
              strokeWidth={1.5}
            />
            {m.releases.map((r) => (
              <circle
                key={r.time}
                cx={at(r.time)}
                cy="50%"
                r={r.first ? 4 : 2.75}
                fill={r.first ? "var(--data-amount-6)" : "var(--data-amount-4)"}
                stroke="var(--surface-sheet)"
              />
            ))}
          </svg>
        </button>
      ))}
      <div aria-hidden className="relative mt-0.5 ml-8 h-4 type-label-12 text-tertiary">
        {years.map((y) => (
          <span
            key={y}
            className="absolute -translate-x-1/2"
            style={{ left: at(Date.UTC(y, 0, 1) / 1000) }}
          >
            {y}
          </span>
        ))}
      </div>
    </div>
  );
}
