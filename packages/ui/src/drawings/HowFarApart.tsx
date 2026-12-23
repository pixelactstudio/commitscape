import { useMemo } from "react";
import { layoutApart, markPath, type ApartRow } from "./apartLayout";
import { fit, num } from "./format";
import { usePointer, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Surface, type TipSpec } from "./surface";

export type HowFarApartProps = {
  rows: ApartRow[];
  /** The repositories by name, the one everything is measured from first. Four at most. */
  names: string[];
  label: string;
  labelWidth?: number;
  valueWidth?: number;
  rowHeight?: number;
  pad?: number;
  tickGap?: number;
  active?: string | null;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  width?: number;
};

const TONES = ["", "data-amount-4", "data-amount-6", "data-amount-5"];

/** How far the others are from the first: it is a line down the page, less stands left of it, more right. */
export function HowFarApart({
  rows,
  names,
  label,
  labelWidth = 200,
  valueWidth = 84,
  rowHeight = 42,
  pad = 42,
  tickGap = 58,
  active,
  onHover,
  onSelect,
  width: fallback = 840,
}: HowFarApartProps) {
  const [box, width] = useWidth(fallback);
  const narrow = width < 520;
  const layout = useMemo(
    () =>
      layoutApart(rows, {
        width,
        labelWidth: narrow ? Math.min(labelWidth, 120) : labelWidth,
        valueWidth: narrow ? Math.min(valueWidth, 54) : valueWidth,
        rowHeight,
        pad,
        tickGap,
      }),
    [rows, width, narrow, labelWidth, valueWidth, rowHeight, pad, tickGap],
  );
  const lw = narrow ? Math.min(labelWidth, 120) : labelWidth;
  const vw = narrow ? Math.min(valueWidth, 54) : valueWidth;
  const ids = layout.rows.map((r) => r.row.id);
  const pointer = usePointer<string>({
    active,
    onHover,
    onSelect,
    hit: (_, y) =>
      layout.rows.find((r) => Math.abs(r.y - y) <= rowHeight / 2)?.row.id ??
      null,
    step: (current, key) => {
      if (!ids.length) return null;
      const i = current === null ? -1 : ids.indexOf(current);
      if (key === "Home" || i < 0) return ids[0]!;
      if (key === "End") return ids.at(-1)!;
      const by = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
      return ids[clamp(i + by, 0, ids.length - 1)]!;
    },
  });
  const hot = layout.rows.find((r) => r.row.id === pointer.current);
  const word = (r: ApartRow, i: number) => r.words?.[i] ?? num(r.values[i]!);
  const tip: TipSpec | null = hot
    ? {
        x: layout.zero,
        y: hot.y,
        title: `${hot.row.name} ${hot.row.what}`,
        rows: names.map((name, i) => ({ name, value: word(hot.row, i) })),
        above: true,
      }
    : null;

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
          columns={["Measure", ...names]}
          rows={rows.map((r) => [
            `${r.name} ${r.what}`,
            ...names.map((_, i) => word(r, i)),
          ])}
        />
      }
    >
      {layout.ticks.map((t) => (
        <path
          key={t.text}
          d={`M${f1(t.x)} ${layout.top - 6}V${layout.height}`}
          stroke={paint("line-subtle")}
        />
      ))}
      {layout.rows.map(({ row, quiet, y, lo, hi, points, labels }) => {
        const dim = hot && hot.row.id !== row.id;
        return (
          <g
            key={row.id}
            style={{
              opacity: dim ? 0.35 : 1,
              transition: "opacity var(--move-quick)",
            }}
          >
            <path
              d={`M${f1(lo)} ${y}H${f1(hi)}`}
              stroke={paint(quiet ? "line-strong" : "data-amount-3")}
              strokeWidth={quiet ? 1.25 : 2}
            />
            {points.map((p) => (
              <path
                key={p.mark}
                d={markPath(p.mark, p.x, y)}
                fill={paint(
                  p.mark === 3
                    ? "surface-sheet"
                    : quiet
                      ? "data-rest"
                      : TONES[p.mark]!,
                )}
                stroke={paint(
                  p.mark === 3
                    ? quiet
                      ? "data-rest"
                      : TONES[3]!
                    : "surface-sheet",
                )}
                strokeWidth={p.mark === 3 ? 2.25 : 2}
              />
            ))}
            <Label
              x={0}
              y={y - 19}
              kind={quiet ? "body" : "body-medium"}
              tone={quiet ? "text-secondary" : "text-primary"}
            >
              {fit(row.name, lw, 7)}
            </Label>
            <Label x={0} y={y} kind="small" tone="text-tertiary">
              {fit(row.what, lw, 6.6)}
            </Label>
            <Label
              x={lw + vw}
              y={y - 10}
              anchor="end"
              kind={quiet ? "body" : "body-medium"}
              tone={quiet ? "text-secondary" : "text-primary"}
            >
              {word(row, 0)}
            </Label>
            {labels.map((l) => (
              <Label
                key={l.mark}
                x={l.x}
                y={l.y}
                kind="label-medium"
                tone={quiet ? "text-secondary" : "text-primary"}
              >
                {l.text}
              </Label>
            ))}
          </g>
        );
      })}
      <path
        d={`M${f1(layout.zero)} ${layout.top - 6}V${layout.height}`}
        stroke={paint("text-primary")}
        strokeWidth={2}
      />
      {layout.ticks.map((t) => (
        <Label
          key={t.text}
          x={Math.min(width - t.text.length * 3, t.x)}
          y={2}
          anchor="middle"
          tone="text-tertiary"
        >
          {t.text}
        </Label>
      ))}
      <Label
        x={layout.zero}
        y={2}
        anchor="middle"
        kind="label-medium"
        tone="text-primary"
      >
        {names[0]}
      </Label>
      {layout.note !== null ? (
        <Label x={0} y={layout.note} kind="small" tone="text-tertiary">
          Much the same: less than twice apart
        </Label>
      ) : null}
    </Surface>
  );
}
