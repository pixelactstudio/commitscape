import { useMemo } from "react";
import { arrivalTone, layoutArrivals, tableRows, type ArrivalYear } from "./arrivalsLayout";
import { count, MONTHS, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, uprights } from "./math";
import { DataTable, Label, Surface, type TipSpec, Words } from "./surface";

export type ArrivalTarget = { year: number; month?: number };

export type ArrivalsProps = {
  years: ArrivalYear[];
  /** The first month of `months`, as an ISO date. */
  start: string;
  label: string;
  height?: number;
  /** The table at the edge: who is still here and how many came. Left out on a narrow page. */
  table?: boolean;
  active?: ArrivalTarget | null;
  onHover?: (target: ArrivalTarget | null) => void;
  onSelect?: (target: ArrivalTarget) => void;
  still?: boolean;
  width?: number;
};

const TABLE = 264;
const MONTH_ROOM = 64;

const textOn = (tone: number): string =>
  tone > 4 ? "surface-sheet" : tone === 4 ? "text-on-mid" : "text-primary";

/** Who arrived, who fades and who stays, when people are too many for a line each: a layer a year. When all of them came in one year it is one shape, by month. */
export function Arrivals({
  years,
  start,
  label,
  height = 260,
  table = true,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 1102,
}: ArrivalsProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const one = years.length < 2;
  const tableWidth = table && !one && width >= 600 ? TABLE : 0;
  const layout = useMemo(
    () => layoutArrivals(years, start, { width, height, tableWidth }),
    [years, start, width, height, tableWidth],
  );
  const { plot, x } = layout;
  const names = years.map((y) => y.year);
  const pointer = usePointer<ArrivalTarget>({
    active,
    onHover,
    onSelect,
    hit: (px, y) => {
      if (!names.length) return null;
      const month = layout.month(px);
      return { year: names[layout.layer(month, y)]!, month };
    },
    step: (current, key) => {
      if (!names.length) return null;
      const end = layout.n - 1;
      if (!current) return { year: names.at(-1)!, month: end };
      let j = Math.max(0, names.indexOf(current.year));
      let month = current.month ?? end;
      if (key === "ArrowUp") j++;
      if (key === "ArrowDown") j--;
      if (key === "ArrowLeft") month--;
      if (key === "ArrowRight") month++;
      if (key === "Home") month = 0;
      if (key === "End") month = end;
      return {
        year: names[clamp(j, 0, names.length - 1)]!,
        month: clamp(month, 0, end),
      };
    },
  });
  const current = pointer.current;
  const hot = current ? names.indexOf(current.year) : -1;
  const origin = new Date(Date.parse(start));
  const every = Math.max(1, Math.ceil(layout.n / Math.max(1, Math.floor(plot / MONTH_ROOM))));
  const months = layout.januaries.length
    ? []
    : Array.from({ length: layout.n }, (_, i) => i).filter(
        (i) => i % every === 0 && x(i) <= plot - MONTH_ROOM,
      );
  let tip: TipSpec | null = null;
  if (hot >= 0 && current?.month !== undefined) {
    const at = origin.getUTCMonth() + current.month;
    const layer = layout.layers[hot]!;
    tip = {
      x: x(current.month),
      y: height / 2,
      title: `${MONTHS[at % 12]} ${origin.getUTCFullYear() + Math.floor(at / 12)}`,
      rows: [
        {
          name: `Came in ${layer.year}`,
          value: count(years[hot]!.months[current.month] ?? 0, "person", "people"),
        },
      ],
    };
  }
  const rows = tableRows(
    layout.table.map((r) => r.from),
    height,
  );
  const head = Math.min(...rows, height) - 26;
  const column = width - tableWidth + 22;

  if (!years.length) return <Words title="No commits" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 24}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["First commit in", "Still here", "Came"]}
          rows={years.map((y) => [y.year, y.here, y.came])}
        />
      }
    >
      <path
        d={uprights(
          layout.januaries.map((j) => x(j.at)),
          0,
          height + 4,
        )}
        stroke={paint("line-subtle")}
      />
      <g data-rise={height}>
        {layout.layers.map((l, i) => (
          <g
            key={l.year}
            style={{
              opacity: hot >= 0 && hot !== i ? 0.3 : 1,
              transition: "opacity var(--move-quick)",
            }}
          >
            <path d={l.area} fill={paint(`data-amount-${l.tone}`)} />
            <path d={l.edge} fill="none" stroke={paint("surface-sheet")} />
          </g>
        ))}
        <path d={layout.outline} fill="none" stroke={paint("data-amount-5")} strokeWidth={1.5} />
      </g>
      <path d={`M0 ${height + 0.5}H${plot}`} stroke={paint("line-strong")} />
      {layout.januaries.map((j) => (
        <Label key={j.year} x={Math.round(x(j.at)) + 4} y={height + 7} tone="text-tertiary">
          {j.year}
        </Label>
      ))}
      {months.map((i) => (
        <Label key={i} x={Math.round(x(i))} y={height + 7} tone="text-tertiary">
          {MONTHS[(origin.getUTCMonth() + i) % 12]}
        </Label>
      ))}
      {(one ? [] : layout.labels).map((l) => (
        <Label
          key={l.year}
          x={Math.round(l.x - 13)}
          y={Math.round(l.y - 8)}
          kind="label-medium"
          tone={textOn(arrivalTone(l.year, names.at(-1)!))}
        >
          {l.year}
        </Label>
      ))}
      {layout.n > 1 && layout.most ? (
        <Label
          x={Math.round(clamp(layout.mostAt - 46, 0, plot - 110))}
          y={0}
          kind="label-medium"
          tone="text-primary"
        >
          {num(layout.most)} in one month
        </Label>
      ) : null}
      {tableWidth ? (
        <g>
          <Label x={column} y={head - 9} kind="small" tone="text-tertiary">
            First commit in
          </Label>
          <Label x={width - 56} y={head - 9} kind="small" tone="text-tertiary" anchor="end">
            Still here
          </Label>
          <Label x={width} y={head - 9} kind="small" tone="text-tertiary" anchor="end">
            Came
          </Label>
          {layout.table.map((r, i) => (
            <g key={r.name}>
              <path
                d={`M${plot + 2} ${f1(r.from)}L${plot + 18} ${f1(rows[i]!)}`}
                stroke={paint("line-strong")}
              />
              <Label x={column} y={rows[i]! - 9} kind="small">
                {r.name}
              </Label>
              <Label
                x={width - 56}
                y={rows[i]! - 10}
                kind="body-medium"
                tone="text-primary"
                anchor="end"
              >
                {num(r.here)}
              </Label>
              <Label x={width} y={rows[i]! - 9} kind="small" anchor="end">
                {num(r.came)}
              </Label>
            </g>
          ))}
        </g>
      ) : null}
    </Surface>
  );
}
