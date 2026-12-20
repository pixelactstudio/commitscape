import type { ComponentType, ReactNode } from "react";
import { CalendarCheck, Flame, Trophy, Zap, type LucideProps } from "lucide-react";
import { grouped } from "@commitscape/ui";
import { busiest, shortDay, streaks, type Days } from "./days";

const days = (n: number) => `${grouped(n)} ${n === 1 ? "day" : "days"}`;

/** The highlights of a span of days: active days, the longest and the current streak and the busiest day, each with where it falls in the span. */
export function Highlights({ span }: { span: Days }) {
  const length = Math.max(1, span.days.length);
  const active = span.days.filter((n) => n > 0).length;
  const runs = streaks(span);
  const peak = busiest(span);
  const at = (day: number) => ((day - span.firstDay) / length) * 100;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Card
        icon={CalendarCheck}
        label="Active days"
        value={grouped(active)}
        aux={`of ${grouped(span.days.length)}, ${Math.round((active * 100) / length)}%`}
        track={<Track from={0} to={(active * 100) / length} />}
      />
      <Card
        icon={Flame}
        label="Longest streak"
        value={runs.longest ? days(runs.longest.length) : "None yet"}
        aux={
          runs.longest
            ? runs.longest.length > 1
              ? `${shortDay(runs.longest.from)} – ${shortDay(runs.longest.to)}`
              : shortDay(runs.longest.from)
            : "No day with work"
        }
        track={runs.longest && <Track from={at(runs.longest.from)} to={at(runs.longest.to + 1)} />}
      />
      <Card
        icon={Zap}
        label="Current streak"
        value={runs.current ? days(runs.current.length) : "0 days"}
        aux={runs.current ? `since ${shortDay(runs.current.from)}` : "No work in the last two days"}
        track={runs.current && <Track from={at(runs.current.from)} to={at(runs.current.to + 1)} />}
        live={!!runs.current}
      />
      <Card
        icon={Trophy}
        label="Busiest day"
        value={peak ? grouped(peak.n) : "None"}
        aux={
          peak ? `${peak.n === 1 ? "contribution" : "contributions"}, ${shortDay(peak.day)}` : ""
        }
        track={peak && <Track from={at(peak.day)} to={at(peak.day + 1)} dot />}
      />
    </div>
  );
}

function Card({
  icon: I,
  label,
  value,
  aux,
  track,
  live = false,
}: {
  icon: ComponentType<LucideProps>;
  label: string;
  value: ReactNode;
  aux: ReactNode;
  track?: ReactNode;
  live?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-rule bg-canvas px-3 pt-2.5 pb-3">
      <span className="flex items-center gap-1.5 t-small text-ink-3">
        <I
          size={14}
          strokeWidth={1.75}
          aria-hidden
          className={live ? "text-brand-600" : "text-ink-3"}
        />
        {label}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="t-figure-m text-ink tabular-nums">{value}</span>
        <span className="truncate t-small text-ink-3 tabular-nums">{aux}</span>
      </span>
      <span aria-hidden className="relative mt-auto h-1 overflow-hidden rounded-full bg-sunken">
        {track}
      </span>
    </div>
  );
}

function Track({ from, to, dot = false }: { from: number; to: number; dot?: boolean }) {
  const left = Math.max(0, Math.min(100, from));
  const width = Math.max(dot ? 0 : 1.5, Math.min(100, to) - left);
  return dot ? (
    <span
      className="absolute top-0 h-1 w-1.5 -translate-x-1/2 rounded-full bg-brand-600"
      style={{ left: `${left + width / 2}%` }}
    />
  ) : (
    <span
      className="absolute inset-y-0 rounded-full bg-brand-500"
      style={{ left: `${left}%`, width: `${width}%` }}
    />
  );
}
