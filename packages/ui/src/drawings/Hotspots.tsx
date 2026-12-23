import { memo, useMemo } from "react";
import { count, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { layoutHotspots, type HotFile } from "./hotspotsLayout";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Surface, type TipSpec, Words } from "./surface";

export type HotspotsProps = {
  files: HotFile[];
  label: string;
  height?: number;
  active?: string | null;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  still?: boolean;
  width?: number;
};

const Dots = memo(function Dots({
  dots,
  radius,
  dense,
}: {
  dots: ReturnType<typeof layoutHotspots>["dots"];
  radius: number;
  dense: boolean;
}) {
  return (
    <g>
      {[...dots]
        .reverse()
        .map(({ file, x, y }) =>
          file.state === "Active" ? (
            <circle
              key={file.id}
              cx={f1(x)}
              cy={f1(y)}
              r={file.big ? radius + 1.6 : radius}
              fill={paint(file.you ? "data-you" : "data-amount-5")}
              {...(dense ? { fillOpacity: 0.55 } : { stroke: paint("surface-sheet") })}
            />
          ) : file.state === "Quiet" ? (
            <circle
              key={file.id}
              cx={f1(x)}
              cy={f1(y)}
              r={radius + 0.2}
              fill={paint("status-watch")}
              stroke={paint("surface-sheet")}
            />
          ) : (
            <circle
              key={file.id}
              cx={f1(x)}
              cy={f1(y)}
              r={radius + 0.2}
              fill={paint("surface-sheet")}
              stroke={paint("status-act")}
              strokeWidth={dense ? 1.1 : 1.75}
            />
          ),
        )}
    </g>
  );
});

/** Files that are long and keep changing, on contour lines of commits times lines. */
export function Hotspots({
  files,
  label,
  height = 260,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 400,
}: HotspotsProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(() => layoutHotspots(files, { width, height }), [files, width, height]);
  const pointer = usePointer<string>({
    active,
    onHover,
    onSelect,
    hit: (x, y) => layout.nearest(x, y)?.id ?? null,
    step: (current, key) => {
      const ids = layout.ordered.map((f) => f.id);
      if (!ids.length) return null;
      const i = current === null ? -1 : ids.indexOf(current);
      if (key === "Home" || i < 0) return ids[0]!;
      if (key === "End") return ids.at(-1)!;
      const by = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
      return ids[clamp(i + by, 0, ids.length - 1)]!;
    },
  });
  const dot = layout.dots.find((d) => d.file.id === pointer.current);
  const tip: TipSpec | null = dot
    ? {
        x: dot.x,
        y: dot.y,
        title: dot.file.name,
        rows: [
          { name: count(dot.file.commits, "commit") },
          { name: count(dot.file.lines, "line") },
          ...(dot.file.state === "Active" ? [] : [{ name: `Main owner ${dot.file.state}` }]),
        ],
      }
    : null;
  const { plot } = layout;

  if (!files.length) return <Words title="No Hotspots" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["File", "Commits", "Lines", "Main owner"]}
          rows={layout.ordered.slice(0, 50).map((f) => [f.name, f.commits, f.lines, f.state])}
        />
      }
    >
      <rect
        x={plot.x}
        y={plot.y}
        width={plot.width}
        height={plot.height}
        fill={paint("surface-sunken")}
      />
      {layout.bands.map((d, i) => (
        <path key={i} d={d} fill={paint(`data-amount-${i + 1}`)} />
      ))}
      {layout.contours.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke={paint(`data-amount-${i + 3}`)}
          strokeOpacity={0.7}
        />
      ))}
      <Dots dots={layout.dots} radius={layout.radius} dense={layout.dense} />
      {layout.ticksX.map((t) => (
        <Label key={t.v} x={t.x} y={height - 18} anchor="middle" tone="text-tertiary">
          {num(t.v)}
        </Label>
      ))}
      {layout.ticksY.map((t) => (
        <Label key={t.v} x={38} y={Math.round(t.y) - 8} anchor="end" tone="text-tertiary">
          {num(t.v)}
        </Label>
      ))}
      <Label x={0} y={height - 18} tone="text-tertiary">
        Commits
      </Label>
      <Label x={38} y={0} anchor="end" tone="text-tertiary">
        Lines
      </Label>
      {layout.labels.map((l) =>
        l.lead ? (
          <path
            key={`${l.x} ${l.y}`}
            d={`M${f1(l.lead[0])} ${f1(l.lead[1])}L${f1(l.lead[2])} ${f1(l.lead[3])}`}
            stroke={paint("line-strong")}
            pointerEvents="none"
          />
        ) : null,
      )}
      {layout.labels.map((l) => (
        <g key={`${l.x} ${l.y}`}>
          <rect
            x={Math.round(l.x)}
            y={Math.round(l.y)}
            width={l.width}
            height={18}
            rx={3}
            fill={paint("surface-raised")}
            stroke={paint("line-default")}
          />
          <Label
            x={Math.round(l.x) + 6}
            y={Math.round(l.y) + 1}
            kind="label-medium"
            tone="text-primary"
          >
            {l.name}
          </Label>
        </g>
      ))}
      {dot ? (
        <circle
          cx={dot.x}
          cy={dot.y}
          r={layout.radius + 3}
          fill="none"
          stroke={paint("text-primary")}
          strokeWidth={1.5}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}
