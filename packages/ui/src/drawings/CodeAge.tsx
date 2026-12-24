import { useMemo } from "react";
import type { AgeStep } from "@commitscape/data";
import { num, short } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, sum } from "./math";
import {
  BAR,
  layoutAge,
  periodAt,
  periodTones,
  ROW,
  rowAt,
  WHOLE,
  type AgePlace,
  type AgeTarget,
} from "./codeAgeLayout";
import { DataTable, Label, Surface, Words, type TipSpec } from "./surface";

export type { AgePlace, AgeTarget } from "./codeAgeLayout";

export type CodeAgeProps = {
  /** The names of the periods in words, the oldest first: `2019`, `March 2026`. */
  labels: string[];
  /** The same where room is short: `2019`, `Mar`. */
  axis: string[];
  /** Lines still in the code by period, the oldest period first. */
  whole: number[];
  places: AgePlace[];
  step: AgeStep;
  label: string;
  active?: AgeTarget | null;
  onHover?: (target: AgeTarget | null) => void;
  onSelect?: (target: AgeTarget) => void;
  still?: boolean;
  width?: number;
};

const percent = (part: number, whole: number) =>
  `${Math.round((part / Math.max(1, whole)) * 100)}%`;

/** How old the code is that still runs: a bar for each year (or month, for a young repository) with the lines left from it, and a row of equal length for each folder, from its oldest lines to its newest, in the same colours. */
export function CodeAge({
  labels,
  axis,
  whole,
  places,
  step,
  label,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 1150,
}: CodeAgeProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const n = labels.length;
  const layout = useMemo(
    () => layoutAge({ width, labels: axis, whole, places }),
    [width, axis, whole, places],
  );
  const tones = useMemo(() => periodTones(n), [n]);
  const total = sum(whole);
  const ids = [WHOLE, ...places.map((p) => p.id)];

  const pointer = usePointer<AgeTarget>({
    active,
    onHover,
    onSelect,
    hit: (x, y) => {
      const { chart } = layout;
      if (y >= chart.top - 4 && y <= chart.top + chart.height && x <= chart.width) {
        const band = periodAt(layout, x, n);
        return band === null ? null : { row: WHOLE, band };
      }
      return rowAt(layout, x, y);
    },
    step: (current, key) => {
      if (!n) return null;
      if (!current) return { row: WHOLE, band: n - 1 };
      let i = Math.max(0, ids.indexOf(current.row));
      let band = current.band ?? n - 1;
      if (key === "ArrowUp") i--;
      if (key === "ArrowDown") i++;
      if (key === "ArrowLeft") band--;
      if (key === "ArrowRight") band++;
      if (key === "Home") band = 0;
      if (key === "End") band = n - 1;
      return { row: ids[clamp(i, 0, ids.length - 1)]!, band: clamp(band, 0, n - 1) };
    },
  });

  if (!n || total <= 0) return <Words title="No code is left to date" height={160} />;

  const current = pointer.current;
  const band = current?.band ?? null;
  const row = current && current.row !== WHOLE ? places.find((p) => p.id === current.row) : null;
  const geometry = row ? layout.rows.find((r) => r.id === row.id) : null;

  let tip: TipSpec | null = null;
  if (current && band !== null && current.row === WHOLE) {
    const bar = layout.chart.bars[band];
    const v = whole[band] ?? 0;
    if (bar)
      tip = {
        x: layout.chart.x + bar.x + bar.width / 2,
        y: bar.y,
        title: labels[band] ?? "",
        rows: [
          { swatch: tones[band]!, name: "Lines still there", value: num(v) },
          { swatch: tones[band]!, name: "Of all the code", value: percent(v, total) },
        ],
      };
  } else if (row && geometry && band !== null) {
    const seg = geometry.segments.find((s) => s.band === band);
    const v = row.lines[band] ?? 0;
    tip = {
      x: seg ? seg.x + seg.width / 2 : layout.block.barX,
      y: geometry.y + ROW / 2,
      title: `${row.name}, ${labels[band] ?? ""}`,
      rows: [
        { swatch: tones[band]!, name: "Lines still there", value: num(v) },
        { swatch: tones[band]!, name: "Of this folder", value: percent(v, geometry.total) },
      ],
    };
  } else if (row && geometry) {
    tip = {
      x: layout.block.barX + layout.block.barW / 2,
      y: geometry.y + ROW / 2,
      title: row.name,
      rows: [
        { name: "Lines", value: num(geometry.total) },
        ...(layout.hasOlder
          ? [{ name: "Over a year old", value: percent(row.before, geometry.total) }]
          : []),
        ...(geometry.middle ? [{ name: "Middle line", value: geometry.middle }] : []),
      ],
    };
  }

  const { chart, block } = layout;
  const headTop = layout.stacked ? block.top - 24 : 4;
  const dim = (b: number) => (band !== null && band !== b ? 0.35 : 1);
  const unit = step;

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={layout.height}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Folder", ...labels]}
          rows={[["All of the code", ...whole], ...places.map((p) => [p.name, ...p.lines])]}
        />
      }
    >
      <g data-rise={chart.top + chart.height}>
        {chart.bars.map((b, i) =>
          b.height > 0 ? (
            <rect
              key={i}
              x={f1(b.x)}
              y={f1(b.y)}
              width={f1(b.width)}
              height={f1(b.height)}
              fill={paint(b.tone)}
              style={{
                opacity: dim(i),
                transition: "opacity var(--move-quick)",
              }}
            />
          ) : null,
        )}
      </g>
      <path
        d={`M0 ${f1(chart.top + chart.height + 0.5)}H${f1(chart.width)}`}
        stroke={paint("line-default")}
      />
      <Label x={0} y={layout.stacked ? 4 : headTop} tone="text-tertiary">
        {`Lines still there, by the ${unit} they were written`}
      </Label>
      {chart.marks.map((m) => (
        <Label
          key={m.x}
          x={f1(m.x)}
          y={chart.top + chart.height + 7}
          anchor="middle"
          tone="text-tertiary"
        >
          {m.text}
        </Label>
      ))}
      {(() => {
        const at = whole.indexOf(chart.most);
        const bar = chart.bars[at];
        return bar ? (
          <Label
            x={f1(Math.min(bar.x + bar.width / 2, chart.width - 18))}
            y={bar.y - 17}
            anchor="middle"
            kind="label-medium"
            tone="text-primary"
          >
            {short(chart.most)}
          </Label>
        ) : null;
      })()}
      <Label x={block.barX} y={headTop} tone="text-tertiary">
        Oldest lines
      </Label>
      <Label x={block.barX + block.barW} y={headTop} anchor="end" tone="text-tertiary">
        Newest
      </Label>
      <Label x={block.linesX} y={headTop} anchor="end" tone="text-tertiary">
        Lines
      </Label>
      {layout.hasOlder && (
        <Label x={block.olderX} y={headTop} anchor="end" tone="text-tertiary">
          Over a year
        </Label>
      )}
      {layout.hasMiddle && (
        <Label x={block.middleX} y={headTop} anchor="end" tone="text-tertiary">
          Middle line
        </Label>
      )}
      {layout.rows.map((r) => {
        const on = !current || current.row === r.id || current.row === WHOLE;
        const mid = r.y + (ROW - BAR) / 2;
        return (
          <g key={r.id} data-rise={r.y + ROW}>
            <path
              d={`M${f1(block.x)} ${f1(r.y)}H${f1(block.x + block.width)}`}
              stroke={paint("line-subtle")}
            />
            <Label
              x={block.x}
              y={r.y + (ROW - 14) / 2}
              kind="label-medium"
              tone={
                current?.row === r.id ? "text-primary" : on ? "text-secondary" : "text-tertiary"
              }
            >
              {r.shown}
            </Label>
            {r.segments.map((s) => (
              <rect
                key={s.band}
                x={f1(s.x)}
                y={f1(mid)}
                width={f1(s.width)}
                height={BAR}
                fill={paint(s.tone)}
                style={{
                  opacity: dim(s.band),
                  transition: "opacity var(--move-quick)",
                }}
              />
            ))}
            <Label
              x={block.linesX}
              y={r.y + (ROW - 14) / 2}
              anchor="end"
              kind="label-medium"
              tone="text-primary"
            >
              {short(r.total)}
            </Label>
            {layout.hasOlder && (
              <Label
                x={block.olderX}
                y={r.y + (ROW - 14) / 2}
                anchor="end"
                kind="label-medium"
                tone="text-primary"
              >
                {`${Math.round(r.older * 100)}%`}
              </Label>
            )}
            {layout.hasMiddle && (
              <Label
                x={block.middleX}
                y={r.y + (ROW - 14) / 2}
                anchor="end"
                kind="label"
                tone="text-secondary"
              >
                {r.middle ?? ""}
              </Label>
            )}
          </g>
        );
      })}
    </Surface>
  );
}
