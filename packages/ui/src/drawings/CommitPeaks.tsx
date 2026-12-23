import { useId, useMemo } from "react";
import { layoutCommitPeaks, type PeakCommit } from "./commitPeaksLayout";
import { count, dayName, num } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Ramp, Surface, type TipSpec, Words } from "./surface";

export type CommitPeaksProps = {
  /** Oldest first. */
  commits: PeakCommit[];
  /** The ends of the axis and the moment it is, on the same clock as the commits. */
  from: number;
  to: number;
  now: number;
  label: string;
  height?: number;
  onSelect?: (id: string) => void;
  still?: boolean;
  width?: number;
};

const two = (n: number) => String(n).padStart(2, "0");

const clock = (t: number) => {
  const d = new Date(t);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};

const said = (c: PeakCommit, days: boolean) =>
  [
    days ? dayName(new Date(c.at)) : null,
    clock(c.at),
    c.lines === null ? null : count(c.lines, "line"),
  ]
    .filter(Boolean)
    .join(", ");

/** Every commit of a young repository at the moment it was made, the higher the more lines it added. */
export function CommitPeaks({
  commits,
  from,
  to,
  now,
  label,
  height = 170,
  onSelect,
  still,
  width: fallback = 810,
}: CommitPeaksProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const layout = useMemo(
    () => layoutCommitPeaks(commits, { width, height, from, to }),
    [commits, width, height, from, to],
  );
  const pointer = usePointer<number>({
    onSelect: onSelect && ((i) => onSelect(commits[i]!.id)),
    hit: (x) => (commits.length ? layout.nearest(x) : null),
    step: (current, key) => {
      if (!commits.length) return null;
      if (current === null) return commits.length - 1;
      if (key === "Home") return 0;
      if (key === "End") return commits.length - 1;
      return clamp(
        current + (key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1),
        0,
        commits.length - 1,
      );
    },
  });
  if (!commits.length) return <Words title="No commits yet" height={height} />;
  const days = to - from > 36 * 36e5;
  const current = pointer.current;
  const hot = current === null ? null : commits[current];
  const tip: TipSpec | null = hot
    ? {
        x: layout.peaks[current!]!.x,
        y: layout.peaks[current!]!.top,
        title: said(hot, days),
        rows: [{ name: hot.title }],
      }
    : null;
  const nowX = layout.x(now);
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 26}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Commit", "When", "Lines added"]}
          rows={commits.map((c) => [c.title, said(c, days), c.lines === null ? "" : num(c.lines)])}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}y`} ramp="you" from={height} to={0} />
        <Ramp id={`${uid}a`} ramp="amount" from={height} to={0} />
      </defs>
      {layout.marks.map((m) => (
        <path key={m} d={`M${f1(layout.x(m))} 0V${height}`} stroke={paint("line-subtle")} />
      ))}
      <path d={`M${f1(nowX)} 0V${height}`} stroke={paint("line-strong")} strokeDasharray="2 3" />
      <g data-rise={height}>
        {layout.peaks.map((p, i) => (
          <g key={p.id} opacity={current !== null && current !== i ? 0.35 : 1}>
            <path d={p.area} fill={`url(#${uid}${commits[i]!.you ? "y" : "a"})`} />
            <path
              d={p.line}
              fill="none"
              stroke={paint(commits[i]!.you ? "data-you" : "data-amount-5")}
              strokeWidth={1.5}
            />
          </g>
        ))}
      </g>
      <path d={layout.ticks} stroke={paint("data-you")} />
      <path d={`M0 ${height - 0.5}H${width}`} stroke={paint("line-strong")} />
      {layout.names.map((n) => {
        const c = commits.find((q) => q.id === n.id)!;
        return (
          <g key={n.id}>
            <Label
              x={n.x}
              y={n.y}
              kind="body-medium"
              tone="text-primary"
              anchor={n.end ? "end" : "start"}
            >
              {n.title}
            </Label>
            <Label x={n.x} y={n.y + 20} anchor={n.end ? "end" : "start"}>
              {said(c, days)}
            </Label>
          </g>
        );
      })}
      {layout.marks.map((m) => (
        <Label
          key={m}
          x={Math.max(0, Math.round(layout.x(m)) - 13)}
          y={height + 10}
          tone="text-tertiary"
        >
          {layout.step < 864e5 ? clock(m) : dayName(new Date(m))}
        </Label>
      ))}
      <Label x={Math.round(nowX) + 6} y={0}>
        now
      </Label>
    </Surface>
  );
}
