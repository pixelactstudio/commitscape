import { useMemo } from "react";
import { fit, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { layoutLanguages, type Language } from "./languagesLayout";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Surface, type TipSpec } from "./surface";

export type LanguageTarget = { name: string; year?: number };

export type LanguagesProps = {
  languages: Language[];
  years: number[];
  label: string;
  height?: number;
  /** The room for the names at the right; 0 leaves them out. */
  legend?: number;
  active?: LanguageTarget | null;
  onHover?: (target: LanguageTarget | null) => void;
  onSelect?: (target: LanguageTarget) => void;
  still?: boolean;
  width?: number;
};

/** What somebody writes in and how it changed, year by year, as layers of ground. */
export function Languages({
  languages,
  years,
  label,
  height = 170,
  legend = 104,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 400,
}: LanguagesProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutLanguages(languages, { width, height, legend }),
    [languages, width, height, legend],
  );
  const { plot, x } = layout;
  const names = layout.layers.map((l) => l.name);
  const pointer = usePointer<LanguageTarget>({
    active,
    onHover,
    onSelect,
    hit: (px, y) => {
      if (!names.length) return null;
      const year = layout.year(px);
      return { name: names[layout.layer(year, y)]!, year: years[year]! };
    },
    step: (current, key) => {
      if (!names.length) return null;
      const last = years.length - 1;
      if (!current) return { name: names[0]!, year: years[last]! };
      let j = Math.max(0, names.indexOf(current.name));
      let i = current.year === undefined ? last : years.indexOf(current.year);
      if (key === "ArrowUp") j++;
      if (key === "ArrowDown") j--;
      if (key === "ArrowLeft") i--;
      if (key === "ArrowRight") i++;
      if (key === "Home") i = 0;
      if (key === "End") i = last;
      return {
        name: names[clamp(j, 0, names.length - 1)]!,
        year: years[clamp(i, 0, last)]!,
      };
    },
  });
  const current = pointer.current;
  const hot = current ? names.indexOf(current.name) : -1;
  const at =
    current?.year === undefined ? -1 : years.indexOf(current.year);
  let tip: TipSpec | null = null;
  if (hot >= 0 && at >= 0) {
    const layer = layout.layers[hot]!;
    const value = layer.values[at] ?? 0;
    tip = {
      x: x(at),
      y: height / 2,
      title: `${layer.name}, ${current!.year}`,
      rows: [
        {
          name: `${Math.round((value / (layout.totals[at] || 1)) * 100)}% of ${num(layout.totals[at] ?? 0)} commits`,
        },
      ],
    };
  }

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + (legend ? 24 : 0)}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Language", ...years.map(String)]}
          rows={layout.layers.map((l) => [l.name, ...l.values])}
        />
      }
    >
      <g data-rise={height}>
        {layout.layers.map((l, i) => (
          <g
            key={l.name}
            style={{
              opacity: hot >= 0 && hot !== i ? 0.3 : 1,
              transition: "opacity var(--move-quick)",
            }}
          >
            <path d={l.area} fill={paint(l.tone)} />
            <path
              d={l.edge}
              fill="none"
              stroke={paint("surface-sheet")}
              strokeWidth={1.5}
            />
          </g>
        ))}
      </g>
      {legend ? (
        <>
          <path
            d={`M0 ${height + 0.5}H${plot}`}
            stroke={paint("line-strong")}
          />
          {layout.legend.map((l) => (
            <g key={l.name}>
              <rect
                x={plot + 10}
                y={l.y - 4}
                width={8}
                height={8}
                rx={2}
                fill={paint(l.tone)}
              />
              <Label
                x={plot + 24}
                y={l.y - 8}
                kind="label-medium"
                tone="text-primary"
              >
                {fit(l.name, legend - 24)}
              </Label>
            </g>
          ))}
          {years.map((year, i) =>
            i % layout.every === 0 ? (
              <Label
                key={year}
                x={Math.round(Math.max(0, Math.min(plot - 24, x(i) - 12)))}
                y={height + 7}
                tone="text-tertiary"
              >
                {year}
              </Label>
            ) : null,
          )}
        </>
      ) : null}
      {at >= 0 ? (
        <path
          d={`M${f1(x(at))} 0V${height}`}
          stroke={paint("text-primary")}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}
