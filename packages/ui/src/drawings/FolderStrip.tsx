import { useMemo } from "react";
import {
  STRIP_BODY,
  STRIP_HEAD,
  STRIP_HEIGHT,
  layoutFolderStrip,
  type StripFolder,
} from "./folderStripLayout";
import { fit, num, short } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Surface, Words, type TipSpec } from "./surface";

export type FolderStripProps = {
  folders: StripFolder[];
  label: string;
  /** The folder that stands open. */
  selected?: string | null;
  onSelect?: (id: string) => void;
  still?: boolean;
  width?: number;
};

const toneOf = (step: number | null) => (step === null ? "data-ground" : `data-amount-${step}`);

const inkOn = (step: number | null) =>
  step === null
    ? "text-primary"
    : step >= 5
      ? "text-inverse"
      : step === 4
        ? "text-on-mid"
        : "text-primary";

const labelOf = (name: string, width: number) => {
  const label = fit(name, width - 12);
  return label === name || label.length >= 5 ? label : null;
};

/** A whole repository in one line: a folder is as wide as its lines, its folders coloured by commits a file. Pressing one opens it. */
export function FolderStrip({
  folders,
  label,
  selected,
  onSelect,
  still,
  width: fallback = 1150,
}: FolderStripProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const { blocks, segments } = useMemo(() => layoutFolderStrip(folders, width), [folders, width]);
  const blockAt = (x: number) => blocks.find((b) => x >= b.x && x < b.x + b.width);
  const pointer = usePointer<string>({
    onSelect: (id) => id && onSelect?.(id),
    hit: (x, y) => {
      if (y < STRIP_HEAD + 2) return blockAt(x)?.id || null;
      return segments.find((s) => x >= s.x && x < s.x + s.width)?.id ?? blockAt(x)?.id ?? null;
    },
    step: (current, key) => {
      const block = current === null ? undefined : blocks.find((b) => b.id === current);
      const segment = block ? undefined : segments.find((s) => s.id === current);
      const list = segment
        ? segments.filter((s) => s.folder === segment.folder).map((s) => s.id)
        : blocks.filter((b) => b.id !== "").map((b) => b.id);
      if (!list.length) return null;
      if (key === "ArrowDown") {
        const inside = segments.find((s) => s.folder === (current ?? list[0]));
        return segment ? current : (inside?.id ?? current);
      }
      if (key === "ArrowUp") return segment ? segment.folder : current;
      if (key === "Home") return list[0]!;
      if (key === "End") return list.at(-1)!;
      const at = current === null ? -1 : list.indexOf(current);
      if (at < 0) return list[0]!;
      return list[clamp(at + (key === "ArrowLeft" ? -1 : 1), 0, list.length - 1)]!;
    },
  });
  if (!blocks.length) return <Words title="No folders yet" height={STRIP_HEIGHT} />;
  const lit =
    blocks.find((b) => b.id === pointer.current) ?? segments.find((s) => s.id === pointer.current);
  const tip: TipSpec | null = lit
    ? {
        x: lit.x + lit.width / 2,
        y: STRIP_HEAD + 8,
        title: lit.name,
        rows: [{ name: `${num(lit.lines)} lines` }],
      }
    : null;
  const top = STRIP_HEAD + 3;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={STRIP_HEIGHT}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Folder", "Lines"]}
          rows={blocks.map((b) => [b.name, num(b.lines)])}
        />
      }
    >
      {blocks.map((b) => {
        const on = !!b.id && b.id === selected;
        return (
          <g key={b.id || "more"} className={b.id ? "cursor-pointer" : undefined}>
            <rect
              x={f1(b.x)}
              y={0}
              width={f1(b.width)}
              height={STRIP_HEAD}
              rx={2}
              fill={paint(on ? "text-primary" : "data-track")}
              stroke={pointer.current === b.id && b.id ? paint("text-primary") : "none"}
              strokeWidth={2}
            />
            {labelOf(b.name, b.width) && (
              <Label
                x={b.x + 8}
                y={7}
                kind="label-medium"
                tone={on ? "text-inverse" : "text-primary"}
              >
                {labelOf(b.name, b.width)}
              </Label>
            )}
          </g>
        );
      })}
      {segments.map((s) => (
        <g key={s.id} className="cursor-pointer">
          <rect
            x={f1(s.x)}
            y={top}
            width={f1(s.width)}
            height={STRIP_BODY}
            fill={paint(toneOf(s.step))}
          />
          {pointer.current === s.id && (
            <rect
              x={f1(s.x + 1)}
              y={top + 1}
              width={f1(Math.max(0, s.width - 2))}
              height={STRIP_BODY - 2}
              fill="none"
              stroke={paint("text-primary")}
              strokeWidth={2}
            />
          )}
          {s.name && s.name.length * 6.3 + 14 <= s.width && (
            <Label x={s.x + 8} y={STRIP_HEAD + 12} kind="label-medium" tone={inkOn(s.step)}>
              {s.name}
            </Label>
          )}
          {s.name && s.width > 74 && s.name.length * 6.3 + 14 <= s.width && (
            <Label x={s.x + 8} y={STRIP_HEAD + 28} tone={inkOn(s.step)}>
              {short(s.lines)}
            </Label>
          )}
        </g>
      ))}
    </Surface>
  );
}
