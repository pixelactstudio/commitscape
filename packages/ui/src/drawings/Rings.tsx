import { useMemo } from "react";
import { grouped } from "../format";
import { Drawing, token, useActive } from "./drawing";
import {
  monthAt,
  RING_MONTHS,
  ringAt,
  ringLayout,
  type RingLayout,
  type RingTone,
  type RingYear,
} from "./rings-geometry";

export type RingsProps = {
  years: readonly RingYear[];
  size: number;
  tone?: RingTone;
  months?: boolean;
  label: string;
  active?: number | null;
  onActive?: (year: number | null) => void;
  onSelect?: (year: number) => void;
  still?: boolean;
};

const MARGIN = 22;

function Shapes({ layout, active }: { layout: RingLayout; active: number }) {
  return (
    <>
      {layout.first ? (
        <>
          <circle
            cx={layout.centre[0]}
            cy={layout.centre[1]}
            r={layout.first.radius}
            fill="none"
            stroke={token("line-control")}
            strokeWidth={1.25}
            strokeDasharray="2 4"
          />
          {layout.first.d ? (
            <path
              d={layout.first.d}
              fill={token(layout.first.tone)}
              stroke={token(layout.first.tone)}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          ) : null}
        </>
      ) : null}
      {layout.rings.map((ring) => (
        <g key={ring.index}>
          <path d={ring.d} fill={token("surface-sheet")} />
          <path
            d={ring.d}
            fill={token(ring.tone)}
            fillOpacity={ring.opacity * (active >= 0 && active !== ring.index ? 0.32 : 1)}
            className="transition-[fill-opacity] duration-(--move-quick)"
          />
          {layout.edge ? (
            <path
              d={ring.d}
              fill="none"
              stroke={token("surface-sheet")}
              strokeWidth={layout.edge}
            />
          ) : null}
        </g>
      ))}
    </>
  );
}

/** A person's years as rings. Pointing at one, or moving to it with the arrow keys, keeps it and says its number. */
export function Rings(props: RingsProps) {
  const { years, size, tone = "amount", months, label, onSelect } = props;
  const layout = useMemo(() => ringLayout(years, size, tone), [years, size, tone]);
  const [active, setActive] = useActive(props.active, props.onActive);
  const pad = months ? MARGIN : 0;
  const box = size + pad * 2;
  const here = layout.years.findIndex((y) => y.year === active);
  const year = layout.years[here];

  const picture = (
    <g transform={`translate(${pad} ${pad})`}>
      <Shapes layout={layout} active={here} />
      {months && layout.radii.length
        ? RING_MONTHS.map((m) => {
            const [x, y] = monthAt(layout, m.turn, 13);
            return (
              <text
                key={m.name}
                x={x}
                y={y + 4}
                textAnchor="middle"
                className="type-label-12"
                fill={token("text-tertiary")}
              >
                {m.name}
              </text>
            );
          })
        : null}
    </g>
  );

  if (props.still) {
    return (
      <svg viewBox={`0 0 ${box} ${box}`} width={box} height={box} role="img" aria-label={label}>
        {picture}
      </svg>
    );
  }

  const point = (i: number) => setActive(i < 0 ? null : layout.years[i]!.year);
  return (
    <div style={{ maxWidth: box }} className="w-full">
      <Drawing
        label={label}
        width={box}
        height={box}
        text={
          <table>
            <caption>{label}</caption>
            <tbody>
              {layout.years.map((y) => (
                <tr key={y.year}>
                  <th scope="row">{y.year}</th>
                  <td>{`${grouped(y.total)} contributions`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        }
        tip={
          year
            ? {
                x: pad + layout.centre[0] + layout.radii[here]![45]!,
                y: pad + layout.centre[1],
                title: String(year.year),
                detail: `${grouped(year.total)} contributions`,
              }
            : null
        }
        onPoint={(x, y) => point(ringAt(layout, x - pad, y - pad))}
        onLeave={() => setActive(null)}
        onPick={() => year && onSelect?.(year.year)}
        onKey={(key) => {
          if (!layout.radii.length) return false;
          const last = layout.years.length - 1;
          const step = key === "ArrowUp" || key === "ArrowRight" ? 1 : -1;
          if (key === "Home") point(0);
          else if (key === "End") point(last);
          else point(here < 0 ? last : Math.max(0, Math.min(last, here + step)));
          return true;
        }}
      >
        {picture}
      </Drawing>
    </div>
  );
}
