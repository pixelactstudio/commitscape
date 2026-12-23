import { useId, useMemo } from "react";
import { layoutAmongAll } from "./amongAllLayout";
import { count, dayName, dayOf, monthShort, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, spot, sum } from "./math";
import { DataTable, Label, Ramp, Surface, Words, type TipSpec } from "./surface";

export type AmongAllProps = {
  name: string;
  /** The person's commits in each period. */
  mine: number[];
  /** Everybody's commits in the same periods, the person's among them. */
  all: number[];
  /** The first day of each period, as ISO dates. */
  starts: string[];
  step: "week" | "month";
  you?: boolean;
  label: string;
  height?: number;
  still?: boolean;
  width?: number;
};

/** The period each month, or past 400 days each year, begins in, written where there is room. */
function periodMarks(starts: readonly string[], width: number) {
  const out: { at: number; text: string }[] = [];
  const long = Date.parse(starts.at(-1) ?? "") - Date.parse(starts[0] ?? "") > 400 * 864e5;
  let was = -1;
  starts.forEach((start, i) => {
    const d = new Date(Date.parse(start) + (starts.length > 1 ? 6 * 864e5 : 0));
    const now = long ? d.getUTCFullYear() : d.getUTCMonth();
    if (now !== was && was !== -1) out.push({ at: i, text: long ? String(now) : monthShort(now) });
    was = now;
  });
  const gap = width / Math.max(1, out.length);
  const every = gap >= 34 ? 1 : gap >= 17 ? 2 : Math.ceil(34 / Math.max(1, gap));
  return out.filter((_, i) => i % every === 0);
}

/** One person's commits inside everybody's, so how much of the whole they were can be seen. */
export function AmongAll({
  name,
  mine,
  all,
  starts,
  step,
  you,
  label,
  height = 228,
  still,
  width: fallback = 834,
}: AmongAllProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutAmongAll(mine, all, { width, height }),
    [mine, all, width, height],
  );
  const marks = useMemo(() => periodMarks(starts, width), [starts, width]);
  const last = all.length - 1;
  const x = (i: number) => spot(i, all.length, 0, width);
  const pointer = usePointer<number>({
    hit: (px) => (all.length ? clamp(Math.round((px / width) * last), 0, last) : null),
    step: (current, key) => {
      if (current === null || key === "End") return last;
      if (key === "Home") return 0;
      const by = key === "ArrowLeft" || key === "ArrowDown" ? -1 : 1;
      return clamp(current + by, 0, last);
    },
  });
  const at = pointer.current;
  const tip: TipSpec | null =
    at === null
      ? null
      : {
          x: x(at),
          y: height / 2,
          title: `${step === "week" ? "Week of " : ""}${dayName(dayOf(starts[at]!, 0), true)}`,
          rows: [
            { swatch: you ? "data-you" : "data-amount-4", name, value: num(mine[at] ?? 0) },
            { swatch: "data-rest", name: "Everybody", value: num(all[at] ?? 0) },
          ],
        };

  if (!sum(all)) return <Words title="No commits in this Window" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 22}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["From", name, "Everybody"]}
          rows={starts.map((s, i) => [
            s,
            count(mine[i] ?? 0, "commit"),
            count(all[i] ?? 0, "commit"),
          ])}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}r`} ramp="rest" from={height} to={0} />
        <Ramp id={`${uid}a`} ramp={you ? "you" : "amount"} from={height} to={layout.top} />
        <Ramp id={`${uid}e`} ramp="crest" from={height} to={layout.top} />
      </defs>
      <path d={layout.ticks(marks, all.length)} stroke={paint("line-strong")} fill="none" />
      <g data-rise={height}>
        <path d={layout.all} fill={`url(#${uid}r)`} fillOpacity={0.45} />
        <path d={layout.allLine} fill="none" stroke={paint("data-rest")} />
        <path d={layout.mine} fill={paint("surface-sheet")} fillOpacity={0.5} />
        <path d={layout.mine} fill={`url(#${uid}a)`} />
        <path
          d={layout.mineLine}
          fill="none"
          stroke={you ? paint("data-you") : `url(#${uid}e)`}
          strokeWidth={1.5}
        />
      </g>
      <path d={`M0 ${f1(height + 0.5)}H${width}`} stroke={paint("line-strong")} />
      {marks.map((m) =>
        x(m.at) < width - 16 ? (
          <Label key={m.at} x={Math.round(x(m.at)) + 4} y={height + 6} tone="text-tertiary">
            {m.text}
          </Label>
        ) : null,
      )}
      {at !== null ? (
        <path d={`M${f1(x(at))} 0V${height}`} stroke={paint("line-strong")} pointerEvents="none" />
      ) : null}
    </Surface>
  );
}
