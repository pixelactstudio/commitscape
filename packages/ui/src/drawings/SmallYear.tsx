import { useMemo } from "react";
import { count, dateMarks, dayName, dayOf } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { layoutPosts, type Post } from "./postsLayout";
import { DataTable, Label, Surface, type TipSpec, Words } from "./surface";

export type SmallYearProps = {
  posts: Post[];
  /** The date of day 0. */
  start: string;
  /** How many days there are. */
  days: number;
  /** The first day drawn: the month somebody joined. */
  from?: number;
  label: string;
  height?: number;
  names?: boolean;
  active?: string | null;
  onHover?: (id: string | null) => void;
  onSelect?: (id: string) => void;
  still?: boolean;
  width?: number;
  /** Days something went out, each a dotted line with its name. */
  releases?: readonly { day: number; label: string }[];
};

/** A year with little in it: every commit is a post on its day, taller with more lines. */
export function SmallYear({
  posts,
  start,
  days,
  from = 0,
  label,
  height = 140,
  names = true,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 400,
  releases = [],
}: SmallYearProps) {
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutPosts(posts, { width, height, from, days }),
    [posts, width, height, from, days],
  );
  const pointer = usePointer<string>({
    active,
    onHover,
    onSelect,
    hit: (x) => layout.nearest(x),
    step: (current, key) => {
      const ids = layout.posts.map((p) => p.id);
      if (!ids.length) return null;
      const i = current === null ? -1 : ids.indexOf(current);
      if (key === "End" || i < 0) return ids.at(-1)!;
      if (key === "Home") return ids[0]!;
      const by = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
      return ids[clamp(i + by, 0, ids.length - 1)]!;
    },
  });
  const head = releases.length > 0 ? 22 : 0;
  const hot = layout.posts.find((p) => p.id === pointer.current);
  const out = [...releases]
    .sort((a, b) => b.day - a.day)
    .reduce<{ x: number; label: string }[]>((kept, r) => {
      const x = layout.x(r.day);
      const last = kept.at(-1);
      return last && last.x - x < 84 ? kept : [...kept, { x, label: r.label }];
    }, []);
  const tip: TipSpec | null = hot
    ? {
        x: hot.x,
        y: height + head - hot.height,
        title: dayName(dayOf(start, hot.day), true),
        rows: [{ name: hot.repository, value: count(hot.lines, "line") }],
      }
    : null;
  const marks = dateMarks(start, from, days, width, 30);

  if (!posts.length) return <Words title="Nothing in 12 months" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + head + 26}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Day", "Repository", "Lines"]}
          rows={layout.posts.map((p) => [
            dayName(dayOf(start, p.day), true),
            p.repository,
            p.lines,
          ])}
        />
      }
    >
      {out.map((r) => (
        <g key={`${r.label}:${r.x}`}>
          <path
            d={`M${f1(r.x)} ${head}V${height + head}`}
            stroke={paint("line-strong")}
            strokeDasharray="1.5 3"
          />
          <Label x={clamp(r.x, 28, width - 28)} y={2} anchor="middle">
            {r.label}
          </Label>
        </g>
      ))}
      <g transform={`translate(0 ${head})`}>
        {marks.map((m) => (
          <path key={m.at} d={`M${f1(layout.x(m.at))} ${height}v5`} stroke={paint("line-strong")} />
        ))}
        <g data-rise={height}>
          {layout.posts.map((p) => (
            <path
              key={p.id}
              d={`M${f1(p.x)} ${height}V${f1(height - p.height)}`}
              stroke={paint(hot?.id === p.id ? "text-primary" : "data-amount-5")}
              strokeWidth={3}
              strokeLinecap="round"
            />
          ))}
        </g>
        <path
          d={`M0 ${height + 0.5}H${width}`}
          stroke={paint("text-primary")}
          strokeOpacity={0.6}
        />
        {names
          ? layout.names.map((n) => (
              <text key={n.repository} x={n.x} y={n.y + 12} className="type-label-12">
                <tspan className="type-label-12-medium" fill={paint("text-primary")}>
                  {n.name}
                </tspan>
                <tspan dx={6} fill={paint("text-secondary")}>
                  {n.tail}
                </tspan>
              </text>
            ))
          : null}
        {marks
          .filter((m) => layout.x(m.at) < width - 20)
          .map((m) => (
            <Label
              key={m.at}
              x={Math.round(layout.x(m.at)) + 4}
              y={height + 8}
              tone="text-tertiary"
            >
              {m.text}
            </Label>
          ))}
      </g>
    </Surface>
  );
}
