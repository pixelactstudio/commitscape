import { useMemo } from "react";
import { count, hours, spaced, textWidth } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, paint, uprights } from "./math";
import { DataTable, Label, Surface, Words, type TipSpec } from "./surface";
import { layoutWaits, TICKS, type Waiting } from "./waitsLayout";

export type WaitsProps = {
  items: Waiting[];
  label: string;
  height?: number;
  /** The longest wait on the axis, in hours. */
  max?: number;
  /** The room each dot has, in pixels. */
  dot?: number;
  /** Words for when nothing waits. */
  empty?: string;
  emptyNote?: string;
  /** What one of them is, for the words beside the pointer. */
  noun?: string;
  active?: string | null;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  still?: boolean;
  width?: number;
};

/** Everything that is open, by how long it has waited, from an hour to a year. A dot is one; past 220, columns. */
export function Waits({
  items,
  label,
  height = 48,
  max,
  dot,
  empty = "No pull request is open",
  emptyNote,
  noun = "pull request",
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 810,
}: WaitsProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutWaits(items, { width, height, max, dot }),
    [items, width, height, max, dot],
  );
  const pointer = usePointer<string>({
    active,
    onHover,
    onSelect,
    hit: (x, y) => layout.hit(x, y)[0]?.id ?? null,
    step: (current, key) => {
      const ids = layout.ordered.map((w) => w.id);
      if (!ids.length) return null;
      const i = current === null ? -1 : ids.indexOf(current);
      if (key === "Home" || i < 0) return ids[0]!;
      if (key === "End") return ids.at(-1)!;
      const by = key === "ArrowLeft" || key === "ArrowDown" ? -1 : 1;
      return ids[clamp(i + by, 0, ids.length - 1)]!;
    },
  });

  if (!items.length)
    return <Words title={empty} {...(emptyNote ? { note: emptyNote } : {})} height={70} />;

  const spot = pointer.current === null ? undefined : layout.spot.get(pointer.current);
  const item = items.find((w) => w.id === pointer.current);
  let tip: TipSpec | null = null;
  if (spot && item && pointer.current !== active) {
    const together = layout.many ? layout.hit(spot.x, spot.y).length : 1;
    tip = {
      x: spot.x,
      y: spot.y,
      title: item.name ?? `Waits ${item.words ?? hours(item.hours)}`,
      rows: [
        ...(item.who ? [{ name: item.who }] : []),
        { name: `Waits ${item.words ?? hours(item.hours)}` },
        ...(together > 1 ? [{ name: `${count(together, noun)} here` }] : []),
      ],
      above: true,
    };
  }

  const ticks = TICKS.filter(([, h]) => h <= layout.max);
  const names = ticks.map(([text, h]) => {
    const at = layout.x(h) + 4;
    const room = textWidth(text, 6.8);
    const end = at + room > width;
    const x = end ? at - 8 : at;
    return { text, x, end, box: [end ? x - room : x, end ? x : x + room] as const };
  });
  const shown = spaced(names.map((n) => n.box));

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
          columns={["What", "Waits"]}
          rows={layout.ordered.map((w) => [w.name ?? w.id, w.words ?? hours(w.hours)])}
        />
      }
    >
      <path
        d={uprights(
          ticks.map(([, h]) => layout.x(h)),
          0,
          height + 4,
        )}
        stroke={paint("line-subtle")}
      />
      <path d={`M0 ${height + 0.5}H${width}`} stroke={paint("line-strong")} />
      <g data-rise={height}>
        <path d={layout.others} fill={paint("data-amount-4")} />
        <path d={layout.mine} fill={paint("data-you")} />
      </g>
      {spot && !layout.many ? (
        <circle
          cx={spot.x}
          cy={spot.y}
          r={5}
          fill="none"
          stroke={paint("text-primary")}
          strokeWidth={1.5}
        />
      ) : null}
      {names.map((n, i) =>
        shown[i] ? (
          <Label
            key={n.text}
            x={n.x}
            y={height + 6}
            anchor={n.end ? "end" : "start"}
            tone="text-tertiary"
          >
            {n.text}
          </Label>
        ) : null,
      )}
    </Surface>
  );
}
