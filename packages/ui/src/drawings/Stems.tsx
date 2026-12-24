import { spaced, textWidth } from "./format";
import { usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, peak } from "./math";
import { DataTable, Label, Surface, type TipSpec, Words } from "./surface";

export type StemMark = { label: string; name: string; value: number; words: string };

export type StemsProps = {
  marks: readonly StemMark[];
  label: string;
  /** A level to hold them against, on the same scale. */
  line?: number | null;
  lineWords?: string;
  width?: number;
  still?: boolean;
};

const HEIGHT = 112;
const FOOT = 26;

/** One number a month, each a stem with its value beside it. */
export function Stems({ marks, label, line, lineWords, width: fallback = 1150 }: StemsProps) {
  const [box, width] = useWidth(fallback);
  const top = peak(
    marks.map((m) => m.value),
    line ?? 0,
  );
  const scale = (HEIGHT - 14) / (top || 1);
  const step = marks.length > 1 ? (width - 88) / (marks.length - 1) : 0;
  const x = (i: number) => 24 + i * step;
  const y = (v: number) => HEIGHT - v * scale;
  const pointer = usePointer<number>({
    hit: (px) =>
      marks.length === 0 ? null : clamp(Math.round((px - 24) / (step || 1)), 0, marks.length - 1),
    step: (current, key) => {
      if (marks.length === 0) return null;
      if (key === "Home" || current === null) return 0;
      if (key === "End") return marks.length - 1;
      const by = key === "ArrowLeft" || key === "ArrowDown" ? -1 : 1;
      return clamp(current + by, 0, marks.length - 1);
    },
  });
  if (marks.length === 0) return <Words title="Nothing to set side by side yet" />;
  const hot = pointer.current;
  const mark = hot === null ? undefined : marks[hot];
  const tip: TipSpec | null = mark
    ? { x: x(hot as number), y: y(mark.value), title: mark.name, rows: [{ name: mark.words }] }
    : null;
  const names = spaced(
    marks.map((m, i) => [x(i) - textWidth(m.label, 3.4), x(i) + textWidth(m.label, 3.4)] as const),
  );
  const right = marks.map((m, i) => x(i) + 9 + textWidth(m.words, 6.4));
  const values = spaced(marks.map((_, i) => [x(i) + 9, right[i]!] as const)).map(
    (kept, i) =>
      kept &&
      marks.every((m, j) => j <= i || x(j) - 5 > right[i]! || y(m.value) > y(marks[i]!.value) + 16),
  );
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={HEIGHT + FOOT}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Month", "Value"]}
          rows={marks.map((m) => [m.name, m.words])}
        />
      }
    >
      {line !== null && line !== undefined ? (
        <path d={`M0 ${f1(y(line))}H${width}`} stroke={paint("data-rest")} strokeDasharray="3 3">
          {lineWords ? <title>{lineWords}</title> : null}
        </path>
      ) : null}
      <path d={`M0 ${HEIGHT + 0.5}H${width}`} stroke={paint("line-strong")} />
      {marks.map((m, i) => (
        <g
          key={`${m.name}-${i}`}
          style={{
            opacity: hot !== null && hot !== i ? 0.35 : 1,
            transition: "opacity var(--move-quick)",
          }}
        >
          <path
            d={`M${f1(x(i))} ${HEIGHT}V${f1(y(m.value))}`}
            stroke={paint("data-amount-4")}
            strokeWidth={2}
          />
          <circle
            cx={f1(x(i))}
            cy={f1(y(m.value))}
            r={4.5}
            fill={paint("data-amount-4")}
            stroke={paint("surface-sheet")}
            strokeWidth={2}
          />
          {values[i] ? (
            <Label x={x(i) + 9} y={y(m.value) - 4} tone="text-primary">
              {m.words}
            </Label>
          ) : null}
          {names[i] ? (
            <Label x={x(i)} y={HEIGHT + 7} anchor="middle" tone="text-tertiary">
              {m.label}
            </Label>
          ) : null}
        </g>
      ))}
    </Surface>
  );
}
