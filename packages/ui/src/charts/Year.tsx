import { useEffect, useRef } from "react";
import { day, grouped } from "../format";
import { TableAction, TableView } from "./common";
import { useTip } from "./tip";
import { TipCard } from "./Tip";
import { heat, RADIUS } from "../design/tokens";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Mon", "", "Wed", "", "Fri", "", ""];
const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const CELL = 13;
const GAP = 3;
const LEFT = 28;
const TOP = 18;
const RIGHT = 14;

function bounds(values: number[]): number[] {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [1, 1, 1, 1];
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 1;
  const out = [at(0.25), at(0.5), at(0.75), sorted.at(-1) ?? 1];
  for (let i = 1; i < 4; i++) out[i] = Math.max(out[i] ?? 0, out[i - 1] ?? 0);
  return out;
}

function step(n: number, b: number[]): number {
  if (n <= 0) return 0;
  const i = b.findIndex((x) => n <= x);
  return i === -1 ? 4 : i + 1;
}

const fill = (s: number) => heat(s);

/** A year of days as a grid of squares, a column a week from Monday, shaded by how much happened each day; a click on a day picks it. */
export function YearGrid({
  firstDay,
  days,
  unit = "contributions",
  label,
  table = true,
  onPick,
  hint,
}: {
  firstDay: number;
  days: number[];
  unit?: string;
  label?: string;
  table?: boolean;
  onPick?: (day: number) => void;
  hint?: string;
}) {
  const tip = useTip();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  const b = bounds(days);
  const weekday = (d: number) => (d + 3) % 7;
  const offset = weekday(firstDay);
  const weeks = Math.ceil((days.length + offset) / 7);
  const width = LEFT + weeks * (CELL + GAP) + RIGHT;
  const height = TOP + 7 * (CELL + GAP);
  const months: { x: number; label: string }[] = [];
  days.forEach((_, i) => {
    const date = new Date((firstDay + i) * 86_400_000);
    if (date.getUTCDate() === 1 || i === 0) {
      const col = Math.floor((i + offset) / 7);
      const x = LEFT + col * (CELL + GAP);
      if (months.length === 0 || x - (months.at(-1)?.x ?? 0) > 30)
        months.push({ x, label: MONTHS[date.getUTCMonth()] ?? "" });
    }
  });
  return (
    <div className="flex flex-col gap-3">
      <div
        ref={scroller}
        tabIndex={0}
        role="group"
        aria-label={`${label ?? unit}, scrolls sideways`}
        className="overflow-x-auto pb-1 [scrollbar-width:thin]"
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="block h-auto w-full"
          style={{ minWidth: width }}
          role="img"
          aria-label={label ?? `${unit} a day`}
        >
          {months.map((m) => (
            <text key={`${m.x}${m.label}`} x={m.x} y={10} className="fill-(--ink-2) type-micro">
              {m.label}
            </text>
          ))}
          {DAYS.map((d, i) =>
            d ? (
              <text
                key={d}
                x={0}
                y={TOP + i * (CELL + GAP) + CELL - 3}
                className="fill-(--ink-2) type-micro"
              >
                {d}
              </text>
            ) : null,
          )}
          {days.map((n, i) => {
            const d = firstDay + i;
            const col = Math.floor((i + offset) / 7);
            return (
              <rect
                key={i}
                x={LEFT + col * (CELL + GAP)}
                y={TOP + weekday(d) * (CELL + GAP)}
                width={CELL}
                height={CELL}
                rx={RADIUS.cell}
                fill={fill(step(n, b))}
                className={`transition-opacity hover:opacity-80 ${onPick && n > 0 ? "cursor-pointer" : ""}`}
                onClick={onPick && n > 0 ? () => onPick(d) : undefined}
                {...tip(
                  <TipCard
                    kicker={WEEKDAY_NAMES[weekday(d)]}
                    title={day(d)}
                    value={grouped(n)}
                    unit={unit}
                    hint={onPick && n > 0 ? (hint ?? "Select for that day") : undefined}
                  />,
                )}
              />
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 type-micro">
        {table ? (
          <TableView
            title={label ?? `${unit} a day`}
            head={onPick ? ["Day", unit, "Open"] : ["Day", unit]}
            rows={days.flatMap((n, i) =>
              n > 0
                ? [
                    [
                      day(firstDay + i),
                      n,
                      ...(onPick
                        ? [
                            <TableAction key={i} onClick={() => onPick(firstDay + i)}>
                              Show that day
                            </TableAction>,
                          ]
                        : []),
                    ],
                  ]
                : [],
            )}
          />
        ) : (
          <span />
        )}
        <span className="flex items-center gap-1.5">
          Less
          {[0, 1, 2, 3, 4].map((s) => (
            <span
              key={s}
              className="inline-block size-2.75 rounded-cell"
              style={{ background: fill(s) }}
            />
          ))}
          More
        </span>
      </div>
    </div>
  );
}
