import { useMemo } from "react";
import { layoutErosion, type Written } from "./erosionLayout";
import { count, short } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, paint } from "./math";
import { DataTable, Label, Surface, type TipSpec, Words } from "./surface";

export type WhatStillRunsProps = {
  years: Written[];
  label: string;
  /** Drawn in your colour on your own pages. */
  you?: boolean;
  height?: number;
  gap?: number;
  widest?: number;
  /** Columns spread over the whole width instead of standing together at the left. */
  spread?: boolean;
  active?: number | null;
  onHover?: (year: number | null) => void;
  onSelect?: (year: number) => void;
  still?: boolean;
  width?: number;
};

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** How much of what somebody wrote is still in the code: the outline is what was added, the solid part runs. */
export function WhatStillRuns({
  years,
  label,
  you,
  height = 170,
  gap = 8,
  widest = 90,
  spread,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 400,
}: WhatStillRunsProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutErosion(years, { width, height, gap, widest, ...(spread ? { spread } : {}) }),
    [years, width, height, gap, widest, spread],
  );
  const names = years.map((y) => y.year);
  const pointer = usePointer<number>({
    active,
    onHover,
    onSelect,
    hit: (x) => {
      const reach = ((layout[1]?.x ?? (layout[0]?.width ?? 0) + gap) - (layout[0]?.x ?? 0)) / 2;
      return (
        layout.find((c) => Math.abs(x - (c.x + c.width / 2)) <= Math.max(reach, c.width / 2))
          ?.year ?? null
      );
    },
    step: (current, key) => {
      if (!names.length) return null;
      const i = current === null ? -1 : names.indexOf(current);
      if (key === "Home" || i < 0) return names[0]!;
      if (key === "End") return names.at(-1)!;
      const by = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
      return names[clamp(i + by, 0, names.length - 1)]!;
    },
  });
  const hot = layout.find((c) => c.year === pointer.current);
  const written = years.find((y) => y.year === pointer.current);
  const tip: TipSpec | null = hot
    ? {
        x: hot.x + hot.width / 2,
        y: hot.top,
        title: `Written in ${hot.year}`,
        rows: [
          {
            name:
              written?.added === undefined
                ? `${count(written?.left ?? 0, "line")} still ${written?.left === 1 ? "runs" : "run"}`
                : `${percent(hot.share)} of ${count(written.added, "line")} still run`,
          },
        ],
      }
    : null;
  const roomy = (layout[0]?.width ?? 0) >= 30;

  if (!years.length) return <Words title="No lines added" height={height} />;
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
          columns={["Year", "Added", "Still running"]}
          rows={years.map((y) => [y.year, y.added ?? "not counted", y.left])}
        />
      }
    >
      {layout.map((c) => (
        <g
          key={c.year}
          style={{
            opacity: hot && hot.year !== c.year ? 0.35 : 1,
            transition: "opacity var(--move-quick)",
          }}
        >
          {c.outline ? (
            <path
              d={c.outline}
              fill="none"
              stroke={paint("line-control")}
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />
          ) : null}
          <g data-rise={height}>
            <path d={c.solid} fill={paint(you ? "data-you" : "data-amount-5")} />
          </g>
          {roomy ? (
            <>
              <Label
                x={c.x + c.width / 2}
                y={Math.round(c.top) - 18}
                anchor="middle"
                kind="label-medium"
                tone="text-primary"
              >
                {c.outline
                  ? percent(c.share)
                  : short(years.find((y) => y.year === c.year)?.left ?? 0)}
              </Label>
              <Label x={c.x + c.width / 2} y={height + 6} anchor="middle" tone="text-tertiary">
                {c.year}
              </Label>
            </>
          ) : null}
        </g>
      ))}
      <path d={`M0 ${height + 0.5}H${width}`} stroke={paint("line-strong")} />
    </Surface>
  );
}
