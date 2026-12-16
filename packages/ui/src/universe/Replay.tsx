import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import {
  Eraser,
  GitCommitHorizontal,
  Languages,
  Moon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Tag,
  UserRoundMinus,
  UserRoundPlus,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Tooltip } from "../charts/Tip";
import { grouped } from "../format";
import { Button, Segmented, Skel, niceMax, useChartWidth } from "../sheet";
import { monthWords } from "../story/time";
import { SPEEDS, type Speed } from "./clock";
import { momentKind, type MomentKind, type MonthLife } from "./model";

const ICONS: Record<MomentKind, LucideIcon> = {
  first: GitCommitHorizontal,
  release: Tag,
  language: Languages,
  busiest: Zap,
  cleanup: Eraser,
  left: UserRoundMinus,
  joined: UserRoundPlus,
  quiet: Moon,
};

export type ReplayMoment = { time: number; title: string };

const H = 180;
const TOP = 72;
const BOTTOM = 156;
const LEFT = 30;

/** The replay under the map: Play, the month it stands on, the Moments to jump between and the speed, and the files on the default branch over the whole history with the Moments on a lane above. */
export function Replay({
  starts,
  life,
  at,
  newest,
  playing,
  speed,
  moments,
  drop,
  sub,
  onPlay,
  onSpeed,
  onScrub,
}: {
  starts: readonly number[];
  life: MonthLife;
  at: number;
  newest: number;
  playing: boolean;
  speed: Speed;
  moments: readonly ReplayMoment[];
  drop: { month: number; files: number } | null;
  sub: string;
  onPlay: () => void;
  onSpeed: (s: Speed) => void;
  onScrub: (t: number) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(900);
  const n = starts.length;
  const end = (k: number) => (k + 1 < n ? (starts[k + 1] as number) : newest + 1);
  const month = Math.max(
    0,
    starts.findLastIndex((s) => s <= at),
  );
  const frac = Math.min(
    1,
    (at - (starts[month] as number)) / (end(month) - (starts[month] as number)),
  );
  const step = (width - LEFT - 6) / Math.max(1, n);
  const X = (k: number) => LEFT + (k + 0.5) * step;
  const { top: max, ticks } = niceMax(Math.max(1, ...life.alive), 2);
  const Y = (v: number) => BOTTOM - (v / max) * (BOTTOM - TOP);
  const head = LEFT + (month + frac) * step;
  const timeAt = (x: number) => {
    const k = Math.max(0, Math.min(n - 1e-6, (x - LEFT) / step));
    const i = Math.floor(k);
    return Math.min(newest, (starts[i] as number) + (k - i) * (end(i) - (starts[i] as number)));
  };
  const area = (from: number, to: number) => {
    if (to < from) return "";
    const pts = [];
    for (let k = from; k <= to; k++)
      pts.push(`${X(k).toFixed(1)} ${Y(life.alive[k] ?? 0).toFixed(1)}`);
    return `M${X(from).toFixed(1)} ${BOTTOM} L${pts.join(" L")} L${X(to).toFixed(1)} ${BOTTOM}Z`;
  };
  const line = (from: number, to: number) => {
    const pts = [];
    for (let k = from; k <= to; k++)
      pts.push(`${X(k).toFixed(1)} ${Y(life.alive[k] ?? 0).toFixed(1)}`);
    return pts.length > 1 ? `M${pts.join(" L")}` : "";
  };
  const years = starts.flatMap((s, k) => {
    const d = new Date(s * 1000);
    return k > 0 && d.getUTCMonth() === 0 ? [{ k, label: String(d.getUTCFullYear()) }] : [];
  });
  const everyYear = Math.max(1, Math.ceil(years.length / Math.max(1, (width - 90) / 56)));
  const ends = [-99, -99];
  const pins = moments
    .map((m) => {
      const k = Math.max(
        0,
        starts.findLastIndex((s) => s <= m.time),
      );
      const x = X(k);
      const w = 28 + m.title.length * 5.9;
      const free = ends.findIndex((e) => x - 11 > e + 8);
      const row = free >= 0 ? free : (ends[0] as number) <= (ends[1] as number) ? 0 : 1;
      ends[row] = x - 11 + (free >= 0 ? w : 22);
      return { ...m, k, x, row, named: free >= 0, kind: momentKind(m.title) };
    })
    .filter((p) => p.x - 11 + 28 + p.title.length * 5.9 <= width + 40);
  const current = pins.find((p) => p.k === month);
  const scrub = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onScrub(timeAt(e.clientX - r.left));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const by: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, PageDown: -12, PageUp: 12 };
    if (e.key === "Home") onScrub(starts[0] as number);
    else if (e.key === "End") onScrub(newest);
    else if (by[e.key] !== undefined) {
      const k = Math.max(0, Math.min(n - 1, month + (by[e.key] as number)));
      onScrub(k === n - 1 && (by[e.key] as number) > 0 ? newest : (starts[k] as number));
    } else return;
    e.preventDefault();
  };
  const SpeedLabel = SPEEDS.find((s) => s.value === speed) ?? SPEEDS[0];

  return (
    <div className="relative flex min-h-[200px] items-start gap-6 px-4 sm:px-sheet-pad">
      <div className="flex w-49 shrink-0 flex-col gap-3 pt-[74px] max-sm:pt-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onPlay}
            aria-label={playing ? "Pause the replay" : "Play the history"}
            className="plain-button focus-ring grid size-10 shrink-0 place-items-center rounded-full bg-inverse text-(--color-text-inverse) hover:opacity-90"
          >
            {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
          </button>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="t-figure-m text-ink tabular-nums" aria-live="polite">
              {monthWords(at)}
            </span>
            <span className="truncate t-small text-ink-3">
              {playing ? `${SpeedLabel.label}, ${SpeedLabel.words}` : sub}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            icon={SkipBack}
            label="Previous Moment"
            onClick={() => {
              const t = [...moments].reverse().find((m) => m.time < at - 86_400);
              onScrub(t ? t.time : (starts[0] as number));
            }}
          />
          <Segmented
            label="Replay speed"
            value={speed}
            onChange={onSpeed}
            options={SPEEDS.map((s) => ({ value: s.value, label: s.label, title: s.words }))}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={SkipForward}
            label="Next Moment"
            onClick={() => onScrub(moments.find((m) => m.time > at + 86_400)?.time ?? newest)}
          />
        </div>
      </div>
      <div ref={ref} className="relative min-w-0 flex-1" style={{ height: H }}>
        <svg
          width={width}
          height={H}
          role="slider"
          tabIndex={0}
          aria-label="Files on the default branch over time; drag or use the arrow keys to move the replay"
          aria-valuemin={starts[0]}
          aria-valuemax={newest}
          aria-valuenow={Math.round(at)}
          aria-valuetext={`${monthWords(at)}, ${grouped(life.alive[month] ?? 0)} files`}
          className="block cursor-ew-resize touch-none outline-none focus-visible:outline-2 focus-visible:outline-(--color-border-focus) focus-visible:outline-solid"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons) scrub(e);
          }}
          onKeyDown={onKey}
        >
          {ticks.slice(1).map((v) => (
            <g key={v}>
              <line x1={LEFT} x2={width} y1={Y(v)} y2={Y(v)} stroke="var(--chart-grid)" />
              <text
                x={LEFT - 6}
                y={Y(v) + 3.5}
                textAnchor="end"
                className="fill-(--chart-tick) text-[10.5px]"
              >
                {v >= 1000 ? `${v / 1000}k` : v}
              </text>
            </g>
          ))}
          <line x1={LEFT} x2={width} y1={BOTTOM} y2={BOTTOM} stroke="var(--chart-axis)" />
          <path d={area(0, month)} fill="var(--brand-100)" />
          <path d={area(month, n - 1)} fill="var(--data-past-soft)" />
          <path d={line(month, n - 1)} stroke="var(--data-past)" strokeWidth={1.5} fill="none" />
          <path d={line(0, month)} stroke="var(--data)" strokeWidth={1.5} fill="none" />
          <text
            x={LEFT - step / 2 + 3}
            y={BOTTOM + 15}
            className="fill-(--chart-tick) text-[10.5px]"
          >
            {monthWords(starts[0] as number)}
          </text>
          {years
            .filter((_, i) => i % everyYear === 0)
            .filter((y) => X(y.k) - step / 2 > LEFT + 60)
            .map((y) => (
              <g key={y.k}>
                <line
                  x1={X(y.k) - step / 2}
                  x2={X(y.k) - step / 2}
                  y1={BOTTOM}
                  y2={BOTTOM + 4}
                  stroke="var(--chart-axis)"
                />
                <text
                  x={X(y.k) - step / 2 + 3}
                  y={BOTTOM + 15}
                  className="fill-(--chart-tick) text-[10.5px]"
                >
                  {y.label}
                </text>
              </g>
            ))}
          {pins.map((p) => (
            <line
              key={`l${p.time}${p.title}`}
              x1={p.x}
              x2={p.x}
              y1={12 + p.row * 24 + 22}
              y2={Y(life.alive[p.k] ?? 0) - 2}
              stroke="var(--color-text-disabled)"
              strokeDasharray="2 2.5"
            />
          ))}
          {drop && (
            <text
              x={X(drop.month) + 6}
              y={Y(life.alive[drop.month] ?? 0) + 15}
              className="fill-(--color-text-secondary) text-[11px] font-medium"
            >
              −{grouped(drop.files)} files
            </text>
          )}
          <line x1={head} x2={head} y1={0} y2={BOTTOM + 2} stroke="var(--data)" strokeWidth={2} />
          <circle
            cx={head}
            cy={BOTTOM + 2}
            r={5.5}
            fill="var(--data)"
            stroke="var(--surface)"
            strokeWidth={2}
          />
        </svg>
        {pins.map((p) => {
          const Icon = ICONS[p.kind];
          const on = p === current;
          return (
            <button
              key={`${p.time}${p.title}`}
              type="button"
              onClick={() => onScrub(p.time)}
              className="group plain-button focus-ring absolute flex items-center gap-1.5 rounded-full"
              style={{ left: p.x - 11, top: 12 + p.row * 24 }}
              aria-label={`${p.title}, ${monthWords(p.time)}: move the replay there`}
              title={p.named ? undefined : p.title}
            >
              <span
                className={`grid size-[22px] place-items-center rounded-full border-[1.25px] ${on ? "border-ink bg-inverse text-(--color-text-inverse)" : "border-ink bg-canvas text-ink group-hover:border-brand group-hover:bg-brand-50 group-hover:text-brand"}`}
              >
                <Icon size={12} aria-hidden />
              </span>
              {(p.named || on) && (
                <span
                  className={`t-micro whitespace-nowrap ${on ? "rounded-sm bg-canvas font-semibold text-ink" : "text-ink-2 group-hover:text-ink"}`}
                >
                  {p.title}
                </span>
              )}
            </button>
          );
        })}
        {playing && (
          <div className="pointer-events-none absolute z-30" style={{ left: head, bottom: "100%" }}>
            <span aria-hidden className="absolute bottom-0 -left-px h-3 w-0.5 bg-data" />
            <div
              className={`absolute bottom-3 w-max rounded-[10px] border border-rule-strong bg-raised shadow-lg ${head > width - 240 ? "-right-3.5" : "-left-3.5"}`}
            >
              <Tooltip
                title={current ? `${monthWords(at)} · ${current.title}` : monthWords(at)}
                rows={[
                  {
                    label: "Files deleted",
                    value: grouped(life.deleted[month] ?? 0),
                    colour: "var(--color-text-primary)",
                    shape: "dashed",
                  },
                  {
                    label: "Files that arrived",
                    value: grouped(life.arrived[month] ?? 0),
                    colour: "var(--color-text-primary)",
                    shape: "ring",
                  },
                ]}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The replay's place while the Atlas loads. */
export function ReplaySkeleton() {
  return (
    <div className="flex min-h-[200px] items-start gap-6 px-4 sm:px-sheet-pad">
      <div className="flex w-49 shrink-0 flex-col gap-3 pt-[74px]">
        <div className="flex items-center gap-3">
          <Skel w={40} h={40} className="rounded-full" />
          <span className="flex flex-col gap-1">
            <Skel w={72} h={14} />
            <Skel w={96} h={10} />
          </span>
        </div>
        <Skel w={150} h={26} />
      </div>
      <svg
        viewBox="0 0 900 180"
        preserveAspectRatio="none"
        className="h-[180px] min-w-0 flex-1"
        aria-hidden
      >
        <path d="M0 156 C 300 150, 600 98, 900 78 L 900 156 Z" fill="var(--color-bg-hover)" />
        <line x1={0} x2={900} y1={156} y2={156} stroke="var(--chart-axis)" />
      </svg>
    </div>
  );
}
