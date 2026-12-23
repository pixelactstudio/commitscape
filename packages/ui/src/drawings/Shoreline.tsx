import { useId, useMemo } from "react";
import { dateMarks, dayName, dayOf, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, sum } from "./math";
import { layoutShoreline, type YearRepository } from "./shorelineLayout";
import { DataTable, Label, Ramp, Surface, Words, type TipSpec } from "./surface";

export type ShorelineTarget = { repository: string; day?: number };

export type ShorelineProps = {
  repositories: YearRepository[];
  start: string;
  /** Your own pages use your colour; anybody else's year is drawn in the amount colours. */
  ramp?: "you" | "amount";
  label: string;
  /** The height of the highest point. */
  amp?: number;
  /** The most pixels one contribution a week may take, when the year is small. */
  maxScale?: number;
  head?: number;
  /** Whether the busiest week is named above its point. */
  peak?: boolean;
  emptyNote?: string;
  active?: ShorelineTarget | null;
  onHover?: (target: ShorelineTarget | null) => void;
  onSelect?: (target: ShorelineTarget) => void;
  still?: boolean;
  width?: number;
};

/** A person's year: what was made above the line, one layer a repository, reviews under it on the same scale. */
export function Shoreline({
  repositories,
  start,
  ramp = "you",
  label,
  amp = 106,
  maxScale = 6,
  head = 30,
  peak = true,
  emptyNote,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 810,
}: ShorelineProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutShoreline(repositories, { width, amp, maxScale, head }),
    [repositories, width, amp, maxScale, head],
  );
  const ids = layout.layers.map((l) => l.id);
  const pointer = usePointer<ShorelineTarget>({
    active,
    onHover,
    onSelect,
    hit: (x, y) => {
      if (!ids.length) return null;
      const day = layout.day(x);
      return { repository: ids[layout.layer(day, y)]!, day };
    },
    step: (current, key) => {
      if (!ids.length) return null;
      const last = layout.days - 1;
      if (!current) return { repository: ids[0]!, day: last };
      let j = Math.max(0, ids.indexOf(current.repository));
      let day = current.day ?? last;
      if (key === "ArrowUp") j++;
      if (key === "ArrowDown") j--;
      if (key === "ArrowLeft") day -= 7;
      if (key === "ArrowRight") day += 7;
      if (key === "Home") day = 0;
      if (key === "End") day = last;
      return {
        repository: ids[clamp(j, 0, ids.length - 1)]!,
        day: clamp(day, 0, last),
      };
    },
  });

  if (!layout.total && !layout.reviews)
    return (
      <Words title="No contributions in 12 months" {...(emptyNote ? { note: emptyNote } : {})} />
    );

  const current = pointer.current;
  const hot = current ? ids.indexOf(current.repository) : -1;
  const { line, deep, x, height } = layout;
  const you = ramp === "you";
  const edge = paint(you ? "data-you-line" : "data-amount-6");
  const marks = dateMarks(start, 0, layout.days, width, 40);

  let tip: TipSpec | null = null;
  let cross = -1;
  if (hot >= 0 && current?.day !== undefined) {
    const day = current.day;
    const repository = layout.layers[hot]!;
    const source = repositories.find((r) => r.id === repository.id);
    const week = (series?: number[]) => sum(series?.slice(Math.max(0, day - 3), day + 4) ?? []);
    cross = x(day);
    tip = {
      x: cross,
      y: line - 20,
      title: `${repository.name}, week of ${dayName(dayOf(start, day - 3))}`,
      ...(source
        ? {
            rows: [
              {
                swatch: you ? "data-you" : "data-amount-5",
                name: "Made",
                value: num(week(source.made)),
              },
              { name: "Reviews", value: num(week(source.reviewed)) },
            ],
          }
        : {}),
    };
  }

  const pin = layout.pin;
  const wide = width >= 560;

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
          columns={["Repository", "Made", "Reviews"]}
          rows={repositories.map((r) => [r.name, sum(r.made), sum(r.reviewed ?? [])])}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}g`} ramp={ramp} from={line} to={layout.top} />
        <Ramp id={`${uid}u`} ramp={ramp} from={line + 2 + deep * 1.6} to={line + 2 - deep * 0.9} />
      </defs>
      {marks.map((m) => (
        <path key={m.at} d={`M${f1(x(m.at))} ${line + deep + 4}v6`} stroke={paint("line-strong")} />
      ))}
      <g data-rise={line}>
        {layout.layers.map((l, k) => (
          <g
            key={l.id}
            style={{
              opacity: hot >= 0 && hot !== k ? 0.22 : 1,
              transition: "opacity var(--move-quick)",
            }}
          >
            <path d={l.area} fill={`url(#${uid}g)`} />
            {Array.from({ length: k }, (_, i) => (
              <path key={i} d={l.area} fill={paint("data-veil")} />
            ))}
            {k < layout.layers.length - 1 ? (
              <path d={l.edge} fill="none" stroke={paint("surface-sheet")} strokeWidth={1.25} />
            ) : null}
          </g>
        ))}
        <path
          d={layout.skyline}
          fill="none"
          stroke={edge}
          strokeWidth={1.5}
          opacity={hot >= 0 ? 0.35 : 1}
        />
      </g>
      <g data-rise={line + 2}>
        <path d={layout.underArea} fill={`url(#${uid}u)`} opacity={hot >= 0 ? 0.22 : 1} />
        {hot >= 0 ? <path d={layout.layers[hot]!.under} fill={`url(#${uid}u)`} /> : null}
        <path
          d={layout.underLine}
          fill="none"
          stroke={paint(you ? "data-you" : "data-amount-5")}
          strokeOpacity={0.7}
        />
      </g>
      <path d={`M0 ${line + 1}H${width}`} stroke={paint("text-primary")} strokeOpacity={0.6} />
      {peak && pin.total ? (
        <>
          <circle
            cx={pin.x}
            cy={pin.y}
            r={3}
            fill={paint("text-primary")}
            stroke={paint("surface-sheet")}
          />
          <text
            x={wide ? pin.at : clamp(pin.x, 40, Math.max(40, width - 40))}
            y={pin.y - 12}
            textAnchor="middle"
            className="type-label-12"
          >
            <tspan className="type-label-12-medium" fill={paint("text-primary")}>
              {num(pin.total)}
            </tspan>
            <tspan dx={6} fill={paint("text-secondary")}>
              {wide ? `in the week to ${dayName(dayOf(start, pin.day))}` : "in a week"}
            </tspan>
          </text>
        </>
      ) : null}
      {wide && hot < 0
        ? layout.names.map((n) => (
            <g key={n.id} pointerEvents="none">
              <path
                d={`M${f1(n.x)} ${f1(n.y + 5)}V${f1(n.dot)}`}
                stroke={paint("text-primary")}
                strokeOpacity={0.5}
              />
              <circle cx={n.x} cy={n.dot} r={2} fill={paint("text-primary")} />
              <text x={n.x} y={n.y} textAnchor="middle" className="type-label-12">
                <tspan className="type-label-12-medium" fill={paint("text-primary")}>
                  {n.name}
                </tspan>
                <tspan dx={6} fill={paint("text-secondary")}>
                  {num(n.total)}
                </tspan>
              </text>
            </g>
          ))
        : null}
      {marks.map((m) => (
        <Label key={m.at} x={Math.round(x(m.at)) + 4} y={line + deep + 8} tone="text-tertiary">
          {m.text}
        </Label>
      ))}
      {cross >= 0 ? (
        <path
          d={`M${f1(cross)} 0V${line + deep}`}
          stroke={paint("text-primary")}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}
