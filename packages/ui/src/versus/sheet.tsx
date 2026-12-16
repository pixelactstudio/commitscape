import { useState, type ReactNode } from "react";
import { ArrowLeftRight, Users } from "lucide-react";
import { windowRows, type SharedRepo, type VersusFull, type VersusPerson } from "@commitscape/data";
import { Face } from "../components/Face";
import { compact, grouped } from "../format";
import { Avatar, Badge, Legend, RepoCell, Swatch, cx } from "../sheet/atoms";
import { MoreLink, Segmented } from "../sheet/controls";
import { niceMax, useChartWidth } from "../sheet/chart";
import { RuleH, Rows, SecHead, Section, Th, Tr, Cell } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { Skel, SkelRows, SectionState } from "../sheet/states";
import { SIDE, winnerOf, type Side } from "./tone";

export type VersusSpan = "30d" | "90d" | "1y" | "all";

const DAY = 86_400;
const SPAN_DAYS: Record<Exclude<VersusSpan, "all">, number> = { "30d": 30, "90d": 90, "1y": 365 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function Block({
  label,
  last = false,
  gap,
  children,
}: {
  label?: string;
  last?: boolean;
  gap: 4 | 5;
  children: ReactNode;
}) {
  return (
    <Section label={label} last={last}>
      <div className={cx("flex w-full min-w-0 flex-col", gap === 4 ? "gap-4" : "gap-5")}>
        {children}
      </div>
    </Section>
  );
}

const first = (p: VersusPerson) =>
  (p.identity.name ?? p.identity.login).split(/\s+/)[0] ?? p.identity.login;
const nameOf = (p: VersusPerson) => p.identity.name ?? p.identity.login;
const hours = (h: number) =>
  h < 1
    ? `${Math.max(1, Math.round(h * 60))}m`
    : h < 48
      ? `${Math.round(h)}h`
      : `${Math.round(h / 24)}d`;
const daysWord = (n: number) => `${grouped(n)} ${n === 1 ? "day" : "days"}`;

function shownDays(p: VersusPerson, span: VersusSpan): { firstDay: number; days: number[] } {
  const { firstDay, days } = p.lastYear;
  const keep = span === "all" ? days.length : Math.min(days.length, SPAN_DAYS[span]);
  return { firstDay: firstDay + days.length - keep, days: days.slice(days.length - keep) };
}

function streakOf(days: readonly number[]): number {
  let best = 0;
  let run = 0;
  for (const n of days) {
    run = n > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

function Ring({ p, side }: { p: VersusPerson; side: Side }) {
  return (
    <a
      href={`/u/${p.identity.login}`}
      aria-label={`${nameOf(p)}’s Profile`}
      className="grid size-[68px] shrink-0 place-items-center rounded-full border-[2.5px] no-underline"
      style={{ borderColor: SIDE[side].fill }}
    >
      <Face login={p.identity.login} name={nameOf(p)} size={56} decorative />
    </a>
  );
}

function Corner({ p, side, you }: { p: VersusPerson; side: Side; you: boolean }) {
  const end = side === "b";
  const archetype = p.archetypes[0];
  return (
    <div
      className={cx("flex min-w-0 items-center gap-4", end && "md:flex-row-reverse md:text-end")}
    >
      <Ring p={p} side={side} />
      <div className={cx("flex min-w-0 flex-col gap-1", end && "md:items-end")}>
        <a
          href={`/u/${p.identity.login}`}
          className="truncate t-display text-ink no-underline hover:underline"
        >
          {nameOf(p)}
        </a>
        <span className={cx("flex flex-wrap items-center gap-2", end && "md:flex-row-reverse")}>
          <span className="t-body text-ink-2">@{p.identity.login}</span>
          {you && <Badge tone="brand">You</Badge>}
          {archetype && (
            <Badge tone={SIDE[side].badge} title={archetype.rule}>
              {archetype.title}
            </Badge>
          )}
        </span>
      </div>
    </div>
  );
}

/** The two people facing each other, purple against teal, with how often each reviewed the other between them. */
export function VersusPeople({ v, you }: { v: VersusFull; you: string | null }) {
  const { a, b } = v.people;
  const me = (p: VersusPerson) => !!you && p.identity.login.toLowerCase() === you.toLowerCase();
  return (
    <Section
      label="The two"
      className="items-stretch md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center"
    >
      <Corner p={a} side="a" you={me(a)} />
      <div className="flex flex-col items-center gap-1 text-center">
        {v.between ? (
          <>
            <span className="t-small-m text-ink-3">reviewed each other</span>
            <span className="flex items-center gap-2.5">
              <span
                className="t-figure-l tabular-nums"
                style={{ color: SIDE.a.ink }}
                title={`${first(a)} reviewed ${first(b)} ${grouped(v.between.aReviewedB)} times`}
              >
                {grouped(v.between.aReviewedB)}
              </span>
              <ArrowLeftRight size={16} aria-hidden className="text-ink-3" />
              <span
                className="t-figure-l tabular-nums"
                style={{ color: SIDE.b.ink }}
                title={`${first(b)} reviewed ${first(a)} ${grouped(v.between.bReviewedA)} times`}
              >
                {grouped(v.between.bReviewedA)}
              </span>
            </span>
            <span className="t-small text-ink-3">times, as far as GitHub shows</span>
          </>
        ) : (
          <span className="flex max-w-[180px] flex-col items-center gap-1 t-small text-ink-3">
            <ArrowLeftRight size={16} aria-hidden />
            Neither has reviewed the other’s pull requests
          </span>
        )}
      </div>
      <Corner p={b} side="b" you={me(b)} />
    </Section>
  );
}

function YearCells({
  days,
  firstDay,
  side,
  max,
  labels,
}: {
  days: readonly number[];
  firstDay: number;
  side: Side;
  max: number;
  labels: boolean;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(807);
  const lead = (firstDay + 3) % 7;
  const cols = Math.max(1, Math.ceil((days.length + lead) / 7));
  const step = Math.min(18, Math.max(5, width / cols));
  const cell = Math.max(3, step - (step > 10 ? 2.6 : 1.5));
  const top = labels ? 20 : 0;
  const level = (n: number) => (n <= 0 ? 0 : Math.min(5, Math.max(1, Math.ceil((n / max) * 5))));
  const ticks: { x: number; text: string }[] = [];
  if (labels)
    days.forEach((_, i) => {
      const d = new Date((firstDay + i) * DAY * 1000);
      if (d.getUTCDate() !== 1 && i !== 0) return;
      const col = Math.floor((i + lead) / 7);
      const m = d.getUTCMonth();
      const text =
        m === 0 || (i === 0 && days.length > 200)
          ? `${MONTHS[m]} ${d.getUTCFullYear()}`
          : (MONTHS[m] ?? "");
      const prev = ticks.at(-1);
      if (prev && col * step - prev.x < prev.text.length * 6 + 8) return;
      if (col * step + text.length * 6 > cols * step) return;
      ticks.push({ x: col * step, text });
    });
  return (
    <div ref={ref} className="min-w-0 flex-1">
      <svg
        width={cols * step}
        height={top + 7 * step}
        viewBox={`0 0 ${cols * step} ${top + 7 * step}`}
        role="img"
        aria-label={`A square a day, ${grouped(days.reduce((s, n) => s + n, 0))} contributions`}
        className="block max-w-full"
      >
        {ticks.map((t) => (
          <text key={t.x} x={t.x} y={11} className="t-tick" fill="var(--chart-tick)">
            {t.text}
          </text>
        ))}
        {days.map((n, i) => {
          const at = i + lead;
          return (
            <rect
              key={i}
              x={Math.floor(at / 7) * step}
              y={top + (at % 7) * step}
              width={cell}
              height={cell}
              rx={Math.min(3, cell / 4)}
              fill={SIDE[side].heat(level(n))}
            >
              <title>{`${grouped(n)} on ${new Date((firstDay + i) * DAY * 1000).toUTCString().slice(5, 16)}`}</title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
}

function YearRow({
  p,
  side,
  span,
  max,
  labels,
  you,
}: {
  p: VersusPerson;
  side: Side;
  span: VersusSpan;
  max: number;
  labels: boolean;
  you: boolean;
}) {
  const { firstDay, days } = shownDays(p, span);
  const total = days.reduce((s, n) => s + n, 0);
  const active = days.filter((n) => n > 0).length;
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:gap-10">
      <div className="flex w-full shrink-0 flex-col gap-2 lg:w-ledger">
        <span className="flex items-center gap-2">
          <Avatar login={p.identity.login} name={nameOf(p)} size={20} />
          <span className="t-body-m text-ink">{first(p)}</span>
          {you && <Badge tone="brand">You</Badge>}
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="t-figure-l tabular-nums" style={{ color: SIDE[side].ink }}>
            {grouped(total)}
          </span>
          <span className="t-small text-ink-3">contributions</span>
        </span>
        <span className="t-small text-ink-2">
          {grouped(active)} active {active === 1 ? "day" : "days"}, longest streak{" "}
          {daysWord(streakOf(days))}
        </span>
      </div>
      <YearCells days={days} firstDay={firstDay} side={side} max={max} labels={labels} />
    </div>
  );
}

function busy(lists: readonly (readonly number[])[]): number {
  const all = lists
    .flat()
    .filter((n) => n > 0)
    .sort((x, y) => x - y);
  return all[Math.floor(all.length * 0.95)] ?? all.at(-1) ?? 1;
}

/** Both people's days, a square each, one calendar above the other in their own colours, on one scale. */
export function YearSideBySide({
  v,
  span,
  you,
}: {
  v: VersusFull;
  span: VersusSpan;
  you: string | null;
}) {
  const { a, b } = v.people;
  const max = busy([shownDays(a, span).days, shownDays(b, span).days]);
  const me = (p: VersusPerson) => !!you && p.identity.login.toLowerCase() === you.toLowerCase();
  const title =
    span === "30d"
      ? "The month, side by side"
      : span === "90d"
        ? "The quarter, side by side"
        : "The year, side by side";
  const sub =
    span === "all"
      ? "The last 12 months, a square a day for each: commits, pull requests, reviews and issues as GitHub counts them. All time is in the views below."
      : "A square a day for each of them: commits, pull requests, reviews and issues, as GitHub counts them.";
  return (
    <Block label={title} gap={5}>
      <SecHead title={title} sub={sub} />
      <div className="flex w-full flex-col gap-5">
        <YearRow p={a} side="a" span={span} max={max} labels you={me(a)} />
        <RuleH />
        <YearRow p={b} side="b" span={span} max={max} labels={false} you={me(b)} />
      </div>
    </Block>
  );
}

type Row = {
  key: string;
  label: string;
  a: number | null;
  b: number | null;
  lowerWins: boolean;
  winner: Side | "tie" | null;
  format: (n: number) => string;
  reading: boolean;
};

const formatOf = (view: string, a: number | null, b: number | null): ((n: number) => string) => {
  if (view === "hoursToMerge") return hours;
  if (view === "longestStreak") return daysWord;
  return Math.max(a ?? 0, b ?? 0) >= 10_000 ? compact : grouped;
};

function rowsOf(v: VersusFull, mode: "window" | "all", span: VersusSpan, reading: boolean): Row[] {
  const wa = span !== "all" ? v.people.a.windows?.[span] : undefined;
  const wb = span !== "all" ? v.people.b.windows?.[span] : undefined;
  const list = mode === "window" && wa && wb ? windowRows(wa, wb) : v.rows;
  return list.map((r) => ({
    key: r.view,
    label: r.label,
    a: r.a,
    b: r.b,
    lowerWins: r.view === "hoursToMerge",
    winner: winnerOf({ a: r.a, b: r.b, lowerWins: r.view === "hoursToMerge", winner: r.winner }),
    format: formatOf(r.view, r.a, r.b),
    reading,
  }));
}

function Bar({ value, side, lead }: { value: number; side: Side; lead: boolean }) {
  return (
    <div
      className={cx("hidden h-2.5 min-w-0 sm:flex", side === "a" ? "justify-end" : "justify-start")}
    >
      {value > 0 && (
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.max(2, value * 100)}%`,
            background: lead ? SIDE[side].fill : SIDE[side].soft,
          }}
        />
      )}
    </div>
  );
}

function Figure({ r, side }: { r: Row; side: Side }) {
  const n = side === "a" ? r.a : r.b;
  const lead = r.winner === side;
  return (
    <span
      className={cx(
        "tabular-nums whitespace-nowrap",
        lead ? "t-figure-m text-ink" : "t-body text-ink-2",
      )}
    >
      {n === null ? (
        r.reading ? (
          <span className="t-small text-ink-3">Reading</span>
        ) : (
          <span title="not known">–</span>
        )
      ) : (
        r.format(n)
      )}
    </span>
  );
}

function ViewRow({ r }: { r: Row }) {
  const most = Math.max(r.a ?? 0, r.b ?? 0);
  const least = Math.min(r.a ?? Infinity, r.b ?? Infinity);
  const width = (n: number | null) =>
    n === null || most <= 0 ? 0 : r.lowerWins ? least / Math.max(n, 0.01) : n / most;
  const both = r.winner === "tie";
  return (
    <div className="grid min-h-12 grid-cols-[1fr_auto_1fr] items-center gap-4 px-2 py-1 sm:grid-cols-[96px_minmax(0,1fr)_167px_minmax(0,1fr)_96px]">
      <span className="flex justify-start sm:justify-end">
        <Figure r={r} side="a" />
      </span>
      <Bar value={width(r.a)} side="a" lead={r.winner === "a" || both} />
      <span className="flex flex-col items-center text-center">
        <span className="t-body-m text-ink">{r.label}</span>
        {r.lowerWins && <span className="t-micro text-ink-3">lower wins</span>}
        {both && <span className="t-micro text-ink-3">a tie</span>}
      </span>
      <Bar value={width(r.b)} side="b" lead={r.winner === "b" || both} />
      <span className="flex justify-end sm:justify-start">
        <Figure r={r} side="b" />
      </span>
    </div>
  );
}

/** Each view with its winner and never a total: the Window's own views, or everything GitHub and the read repositories show of them; `reading` says a missing number is still on its way. */
export function ViewByView({
  v,
  span,
  reading = false,
}: {
  v: VersusFull;
  span: VersusSpan;
  reading?: boolean;
}) {
  const windowed = span !== "all" && !!v.people.a.windows && !!v.people.b.windows;
  const [chosen, setChosen] = useState<"window" | "all">("window");
  const mode = windowed ? chosen : "all";
  const rows = rowsOf(v, mode, span, reading);
  const { a, b } = v.people;
  const sub =
    mode === "window"
      ? `A winner for each, never a total. Contributions and merged pull requests in the Window, as GitHub counts them.`
      : "A winner for each, never a total. Everything GitHub shows of them; lines that still run count only repositories commitscape has read.";
  return (
    <Block label="View by view" gap={4}>
      <SecHead
        title="View by view"
        sub={sub}
        right={
          windowed && (
            <Segmented
              label="Which numbers"
              value={mode}
              onChange={setChosen}
              options={[
                { value: "window", label: "Window" },
                { value: "all", label: "All time" },
              ]}
            />
          )
        }
      />
      <div className="flex w-full flex-col">
        <div className="grid h-7 grid-cols-[1fr_auto_1fr] items-center gap-4 px-2 sm:grid-cols-[96px_minmax(0,1fr)_167px_minmax(0,1fr)_96px]">
          <span className="flex items-center justify-start gap-1.5 t-small-m text-ink-2 sm:justify-end">
            <Swatch colour={SIDE.a.fill} />
            {first(a)}
          </span>
          <span className="hidden sm:block" />
          <span />
          <span className="hidden sm:block" />
          <span className="flex items-center justify-end gap-1.5 t-small-m text-ink-2 sm:justify-start">
            <Swatch colour={SIDE.b.fill} />
            {first(b)}
          </span>
        </div>
        <RuleH />
        <Rows label="Views">
          {rows.map((r) => (
            <ViewRow key={r.key} r={r} />
          ))}
        </Rows>
      </div>
    </Block>
  );
}

type Bucket = { key: string; label: string; a: number; b: number };

function buckets(v: VersusFull, span: VersusSpan, now: number): { list: Bucket[]; unit: string } {
  const { a, b } = v.people;
  if (span === "all") {
    const years = new Map<number, Bucket>();
    for (const [side, p] of [["a", a] as const, ["b", b] as const])
      for (const y of p.years) {
        const k = years.get(y.year) ?? { key: String(y.year), label: String(y.year), a: 0, b: 0 };
        k[side] += y.contributions;
        years.set(y.year, k);
      }
    const list = [...years.values()].sort((x, y) => Number(x.key) - Number(y.key));
    const from = list.findIndex((y) => y.a + y.b > 0);
    return { list: from < 0 ? [] : list.slice(from), unit: "a year" };
  }
  const weekly = span !== "1y";
  const map = new Map<string, Bucket>();
  const today = Math.floor(now / DAY);
  for (const [side, p] of [["a", a] as const, ["b", b] as const]) {
    const { firstDay, days } = shownDays(p, span);
    days.forEach((n, i) => {
      const d = firstDay + i;
      const date = new Date(d * DAY * 1000);
      let key: string;
      let label: string;
      if (weekly) {
        const monday = d - ((d + 3) % 7);
        const m = new Date(monday * DAY * 1000);
        key = String(monday);
        label = `${m.getUTCDate()} ${MONTHS[m.getUTCMonth()]}`;
      } else {
        key = `${date.getUTCFullYear()}-${String(date.getUTCMonth()).padStart(2, "0")}`;
        const m = date.getUTCMonth();
        label = m === 0 ? `${MONTHS[m]} ${date.getUTCFullYear()}` : (MONTHS[m] ?? "");
        if (
          date.getUTCFullYear() === new Date(today * DAY * 1000).getUTCFullYear() &&
          m === new Date(today * DAY * 1000).getUTCMonth()
        )
          label = `${MONTHS[m]}, so far`;
      }
      const k = map.get(key) ?? { key, label, a: 0, b: 0 };
      k[side] += n;
      map.set(key, k);
    });
  }
  const list = [...map.values()].sort((x, y) =>
    weekly ? Number(x.key) - Number(y.key) : x.key < y.key ? -1 : 1,
  );
  if (!weekly && list.length > 0)
    list[0] = {
      ...list[0]!,
      label: `${list[0]!.label.split(",")[0]} ${list[0]!.key.slice(0, 4)}`.replace(
        /(\d{4}) \1/,
        "$1",
      ),
    };
  return { list, unit: weekly ? "a week" : "a month" };
}

function PairedColumns({ list }: { list: readonly Bucket[] }) {
  const [ref, width] = useChartWidth<HTMLDivElement>(1079);
  const height = 208;
  const gutter = 34;
  const top = 18;
  const bottom = height - 26;
  const max = Math.max(1, ...list.flatMap((k) => [k.a, k.b]));
  const { top: ceiling, ticks } = niceMax(max, 3);
  const plot = Math.max(40, width - gutter);
  const step = plot / Math.max(1, list.length);
  const bw = Math.max(3, Math.min(26, step * 0.34));
  const y = (n: number) => bottom - (n / ceiling) * (bottom - top);
  const roomy = step >= 46;
  const every = Math.max(1, Math.ceil(56 / step));
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Contributions side by side"
        className="block overflow-visible"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={gutter}
              x2={width}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"}
            />
            <text
              x={gutter - 8}
              y={y(t) + 3.5}
              textAnchor="end"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {compact(t)}
            </text>
          </g>
        ))}
        {list.map((k, i) => {
          const cx = gutter + i * step + step / 2;
          return (
            <g key={k.key}>
              {(
                [
                  ["a", k.a, -bw - 1, k.a >= k.b],
                  ["b", k.b, 1, k.b > k.a],
                ] as const
              ).map(([side, n, dx, lead]) => (
                <g key={side}>
                  {n > 0 && (
                    <rect
                      x={cx + dx}
                      y={y(n)}
                      width={bw}
                      height={Math.max(1, bottom - y(n))}
                      rx={Math.min(3, bw / 3)}
                      fill={SIDE[side].fill}
                    >
                      <title>{`${grouped(n)}`}</title>
                    </rect>
                  )}
                  {roomy && (
                    <text
                      x={cx + dx + bw / 2}
                      y={y(n) - 5}
                      textAnchor="middle"
                      className="t-tick"
                      fontWeight={lead && n > 0 ? 600 : 400}
                      fill={lead && n > 0 ? "var(--color-text-primary)" : "var(--chart-tick)"}
                    >
                      {compact(n)}
                    </text>
                  )}
                </g>
              ))}
              {i % every === 0 && (
                <text
                  x={cx}
                  y={bottom + 17}
                  textAnchor="middle"
                  className="t-tick"
                  fill="var(--chart-tick)"
                >
                  {k.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function WhoLegend({ v, you }: { v: VersusFull; you: string | null }) {
  const me = (p: VersusPerson) => !!you && p.identity.login.toLowerCase() === you.toLowerCase();
  return (
    <Legend
      items={[
        {
          label: me(v.people.a) ? `${first(v.people.a)}, you` : first(v.people.a),
          colour: SIDE.a.fill,
        },
        {
          label: me(v.people.b) ? `${first(v.people.b)}, you` : first(v.people.b),
          colour: SIDE.b.fill,
        },
      ]}
    />
  );
}

/** Contributions side by side, a pair of columns a month (a week in a short Window, a year for all time); the larger of each pair is labelled in ink. */
export function MonthByMonth({
  v,
  span,
  you,
  now = Date.now() / 1000,
}: {
  v: VersusFull;
  span: VersusSpan;
  you: string | null;
  now?: number;
}) {
  const { list, unit } = buckets(v, span, now);
  const title = span === "all" ? "Year by year" : span === "1y" ? "Month by month" : "Week by week";
  return (
    <Block label={title} gap={4}>
      <SecHead
        title={title}
        sub={`Contributions ${unit}, as GitHub counts them. The larger of each pair is in ink.`}
        right={<WhoLegend v={v} you={you} />}
      />
      {list.some((k) => k.a + k.b > 0) ? (
        <PairedColumns list={list} />
      ) : (
        <SectionState
          title="No contributions in the Window"
          text="Neither of them has public work on GitHub in this span."
          minHeight={208}
        />
      )}
    </Block>
  );
}

function Pair({ a, b }: { a: number; b: number }) {
  const max = Math.max(1, a, b);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {(
        [
          ["a", a, a >= b && a > 0],
          ["b", b, b > a],
        ] as const
      ).map(([side, n, lead]) => (
        <span key={side} className="flex items-center gap-2.5">
          <span
            className={cx(
              "w-9 shrink-0 text-end tabular-nums",
              lead ? "t-body-m text-ink" : "t-body text-ink-2",
            )}
          >
            {compact(n)}
          </span>
          <Meter value={n} max={max} tone={SIDE[side].tone} className="max-w-[150px] flex-1" />
        </span>
      ))}
    </div>
  );
}

const SHOWN = 6;

/** The public repositories where both have work, each measure as two meters, purple over teal. */
export function BothWork({
  v,
  you,
  last = true,
}: {
  v: VersusFull;
  you: string | null;
  last?: boolean;
}) {
  const [all, setAll] = useState(false);
  const list: readonly SharedRepo[] = all ? v.shared : v.shared.slice(0, SHOWN);
  const n = v.shared.length;
  return (
    <Block label="Where they both work" last={last} gap={4}>
      <SecHead
        title="Where they both work"
        sub={
          n === 0
            ? "Public repositories where both of them have work."
            : `${grouped(n)} ${n === 1 ? "repository" : "repositories"} in common, all time.`
        }
        right={n > 0 && <WhoLegend v={v} you={you} />}
      />
      {n === 0 ? (
        <SectionState
          icon={Users}
          title="No repository in common"
          text="Neither has public work in a repository the other worked in."
        />
      ) : (
        <div className="flex w-full flex-col">
          <Th className="hidden sm:flex">
            <Cell grow>Repository</Cell>
            <Cell w={216}>Pull requests merged</Cell>
            <Cell w={216}>Commits</Cell>
            <Cell w={216}>Reviews given</Cell>
          </Th>
          <RuleH className="hidden sm:block" />
          <Rows label="Repositories in common">
            {list.map((r) => (
              <Tr
                key={`${r.owner}/${r.name}`}
                className="flex-col items-stretch gap-3 py-3 sm:flex-row sm:items-center sm:py-0"
              >
                <Cell grow>
                  <RepoCell
                    owner={r.owner}
                    name={r.name}
                    href={`/gh/${r.owner}/${r.name}`}
                    language={r.language}
                    meta={r.stars > 0 ? <span>· {grouped(r.stars)} stars</span> : undefined}
                  />
                </Cell>
                <div className="grid grid-cols-3 gap-3 sm:contents">
                  {(["prsMerged", "commits", "reviews"] as const).map((k) => (
                    <span
                      key={k}
                      className="flex min-w-0 flex-col gap-1 sm:w-[216px] sm:shrink-0 sm:py-3"
                    >
                      <span className="t-micro text-ink-3 sm:hidden">
                        {k === "prsMerged" ? "Merged" : k === "commits" ? "Commits" : "Reviews"}
                      </span>
                      <Pair a={r.a[k]} b={r.b[k]} />
                    </span>
                  ))}
                </div>
              </Tr>
            ))}
          </Rows>
          {n > SHOWN && (
            <>
              <RuleH />
              <div className="flex h-10 items-center justify-between px-2">
                <span className="t-small text-ink-3">
                  {all
                    ? `All ${grouped(n)}`
                    : `${grouped(n - SHOWN)} more ${n - SHOWN === 1 ? "repository" : "repositories"}`}
                </span>
                <MoreLink onClick={() => setAll((x) => !x)}>
                  {all ? "Fewer" : `All ${grouped(n)}`}
                </MoreLink>
              </div>
            </>
          )}
        </div>
      )}
    </Block>
  );
}

/** A loading Versus in the shape of the sheet: the two people, their calendars, then the views. */
export function VersusSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <Section className="md:items-center md:justify-between">
        {[0, 1].map((i) => (
          <div key={i} className={cx("flex items-center gap-4", i === 1 && "md:flex-row-reverse")}>
            <Skel w={68} h={68} round />
            <div className="flex flex-col gap-2">
              <Skel w={180} h={26} />
              <Skel w={120} h={14} />
            </div>
          </div>
        ))}
      </Section>
      <Block gap={5}>
        <Skel w={200} h={18} />
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-4 lg:flex-row lg:gap-10">
            <div className="flex w-full flex-col gap-2 lg:w-ledger">
              <Skel w={90} />
              <Skel w={120} h={24} />
              <Skel w={180} />
            </div>
            <Skel h={100} className="flex-1" />
          </div>
        ))}
      </Block>
      <Block last gap={4}>
        <Skel w={140} h={18} />
        <SkelRows n={8} avatar={false} />
      </Block>
    </div>
  );
}

/** One side of a Versus while the other is not there yet: the person in their colour and a dashed place for the other. */
export function Facing({
  login,
  name,
  side,
  other,
}: {
  login: string;
  name: string;
  side: Side;
  other?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4">
      <span
        className="grid size-[68px] shrink-0 place-items-center rounded-full border-[2.5px]"
        style={{ borderColor: SIDE[side].fill }}
      >
        <Face login={login} name={name} size={56} decorative />
      </span>
      <span className="t-small-m text-ink-3">versus</span>
      {other ?? (
        <span
          aria-hidden
          className="grid size-[68px] shrink-0 place-items-center rounded-full border-[2.5px] border-dashed border-rule-strong t-figure-l text-ink-3"
        >
          ?
        </span>
      )}
    </div>
  );
}
