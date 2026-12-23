import { useMemo } from "react";
import { num, short, textWidth } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, sum } from "./math";
import {
  bandTone,
  columns,
  mergeYears,
  segments,
  yearLabels,
  type CodeFolder,
} from "./strataLayout";
import { DataTable, Label, Surface, type TipSpec, Words } from "./surface";

export type StrataTarget = { folder: string; band: number };

export type YearsOfCodeProps = {
  folders: CodeFolder[];
  /** The years `lines` stand for, newest first. */
  years: number[];
  /** The oldest year holds everything before it too. */
  andBefore?: boolean;
  /** The year the title talks about: a gap follows it. */
  seam?: number;
  label: string;
  height?: number;
  labelWidth?: number;
  minWidth?: number;
  active?: StrataTarget | null;
  onHover?: (target: StrataTarget | null) => void;
  onSelect?: (target: StrataTarget) => void;
  still?: boolean;
  width?: number;
};

const lines = (n: number) => (n < 1000 ? `${num(n)} lines` : short(n));

/** How old the code is that still runs: a column a folder, a band a year, oldest at the bottom. */
export function YearsOfCode({
  folders,
  years,
  andBefore,
  seam,
  label,
  height = 232,
  labelWidth = 104,
  minWidth = 40,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 1150,
}: YearsOfCodeProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const merged = useMemo(() => mergeYears(years, folders, andBefore), [years, folders, andBefore]);
  const seamBand =
    seam === undefined ? undefined : clamp(years.indexOf(seam), -1, merged.labels.length - 1);
  const at = seamBand === -1 ? undefined : seamBand;
  const plot = Math.max(1, width - labelWidth);
  const layout = useMemo(() => columns(merged.folders, plot, minWidth), [merged, plot, minWidth]);
  const parts = useMemo(() => segments(layout.shown, height, at), [layout, height, at]);
  const bands = merged.labels.length;

  const find = (x: number, y: number): StrataTarget | null => {
    const i = layout.columns.findIndex(
      (c) => x - labelWidth >= c.x && x - labelWidth <= c.x + c.width + 3,
    );
    if (i < 0) return null;
    const part = parts.find((p) => p.column === i && y >= p.y && y <= p.y + p.height + 5);
    return part ? { folder: layout.columns[i]!.id, band: part.band } : null;
  };
  const pointer = usePointer<StrataTarget>({
    active,
    onHover,
    onSelect,
    hit: find,
    step: (current, key) => {
      const ids = layout.columns.map((c) => c.id);
      if (!ids.length) return null;
      if (!current) return { folder: ids[0]!, band: at ?? 0 };
      let i = Math.max(0, ids.indexOf(current.folder));
      let band = current.band;
      if (key === "ArrowLeft") i--;
      if (key === "ArrowRight") i++;
      if (key === "ArrowUp") band--;
      if (key === "ArrowDown") band++;
      if (key === "Home") i = 0;
      if (key === "End") i = ids.length - 1;
      return {
        folder: ids[clamp(i, 0, ids.length - 1)]!,
        band: clamp(band, 0, bands - 1),
      };
    },
  });

  const current = pointer.current;
  const hot = current ? layout.columns.findIndex((c) => c.id === current.folder) : -1;
  let tip: TipSpec | null = null;
  if (current && hot >= 0) {
    const column = layout.columns[hot]!;
    const folder = layout.shown[hot]!;
    const v = folder.lines[current.band] ?? 0;
    const part = parts.find((p) => p.column === hot && p.band === current.band);
    tip = {
      x: labelWidth + column.x + column.width / 2,
      y: (part?.y ?? 0) + (part?.height ?? 0) / 2,
      title: `${folder.name}, ${merged.labels[current.band]}`,
      rows: [
        {
          name: `${Math.round((v / (column.total || 1)) * 100)}% of ${lines(column.total)}`,
        },
      ],
    };
  }

  const labels = layout.shown[0] ? yearLabels(layout.shown[0], merged.labels, height) : [];

  if (!layout.columns.length)
    return <Words title="No folder holds a line to date" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 40}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Folder", ...merged.labels]}
          rows={merged.folders.map((f) => [f.name, ...f.lines])}
        />
      }
    >
      <g transform={`translate(${labelWidth} 0)`} data-rise={height}>
        {parts.map((p) => {
          const column = layout.columns[p.column]!;
          return (
            <rect
              key={`${column.id}-${p.band}`}
              x={f1(column.x)}
              y={f1(p.y)}
              width={f1(column.width)}
              height={f1(p.height)}
              fill={paint(bandTone(p.band, bands, at))}
              style={{
                opacity: current && current.band !== p.band ? 0.35 : 1,
                transition: "opacity var(--move-quick)",
              }}
            />
          );
        })}
      </g>
      {labels.map((y) => {
        const old = at !== undefined && y.band > at;
        return (
          <Label
            key={y.band}
            x={0}
            y={y.y}
            kind={old ? "label-medium" : "label"}
            tone={old ? "text-primary" : "text-tertiary"}
          >
            {y.text}
          </Label>
        );
      })}
      {layout.columns.map((c) => (
        <g key={c.id}>
          <Label
            x={labelWidth + Math.round(c.x)}
            y={height + 6}
            kind="label-medium"
            tone="text-primary"
          >
            {textWidth(c.name) <= Math.max(c.width, 30) + 2 ? c.name : ""}
          </Label>
          <Label x={labelWidth + Math.round(c.x)} y={height + 22} tone="text-tertiary">
            {short(c.total)}
          </Label>
        </g>
      ))}
    </Surface>
  );
}

/** The same on a phone, where two scales do not fit: a row a folder, its older lines first. */
export function AgeRows({
  folders,
  seam,
  years,
  onSelect,
}: {
  folders: CodeFolder[];
  years: number[];
  seam: number;
  onSelect?: (folder: string) => void;
}) {
  const at = years.indexOf(seam);
  const held = folders.filter((f) => sum(f.lines) > 0);
  const most = Math.max(1, ...held.map((f) => sum(f.lines)));
  if (!held.length) return <Words title="No folder holds a line to date" />;
  return (
    <ul className="flex flex-col gap-4">
      {held.map((f) => {
        const total = sum(f.lines);
        const older = sum(f.lines.slice(at + 1));
        const inner = (
          <>
            <span className="flex w-full items-baseline gap-3">
              <span className="min-w-0 flex-1 truncate type-body-16 text-primary">{f.name}</span>
              <span className="type-body-16-medium text-primary">
                {Math.round((older / (total || 1)) * 100)}%
              </span>
              <span className="w-16 text-right type-small-13 whitespace-nowrap text-tertiary">
                of {short(total)}
              </span>
            </span>
            <span
              className="mt-1.5 flex h-3 gap-[3px]"
              style={{ width: `${(total / most) * 100}%` }}
              aria-hidden="true"
            >
              <span className="rounded-[1px] bg-data-amount-6" style={{ flexGrow: older }} />
              <span
                className="rounded-[1px] bg-data-amount-3"
                style={{ flexGrow: total - older }}
              />
            </span>
          </>
        );
        return (
          <li key={f.id}>
            {onSelect ? (
              <button
                type="button"
                className="flex min-h-11 w-full flex-col items-start text-left"
                onClick={() => onSelect(f.id)}
              >
                {inner}
              </button>
            ) : (
              <span className="flex flex-col">{inner}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
