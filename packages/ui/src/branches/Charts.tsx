import type { BranchState, GitBranch } from "@commitscape/data";
import { grouped, many } from "../format";
import { useChartWidth } from "../sheet/chart";
import { BRANCH, fill, ink, tint } from "../sheet/tones";
import { useChartTip } from "../charts/tip";
import { Tooltip, type TooltipRow } from "../charts/Tip";
import { AGES, BANDS, ageColumn } from "./ages";

const DAY = 86_400;

export type BranchRow = { b: GitBranch; position: number; state: BranchState };

const WORD: Record<BranchState, string> = {
  flight: "In flight",
  waiting: "Waiting",
  abandoned: "Abandoned",
  merged: "Merged",
};

const BAND_NOTE: Record<string, string> = {
  flight: "a commit in the last 30 days",
  waiting: "30 to 90 days quiet",
  abandoned: "quiet for 90 days or more",
};

const STATES = ["flight", "waiting", "abandoned"] as const;

const withPull = (r: BranchRow) => r.b.pull?.state === "OPEN";

const H = 250;
const HEAD = 44;
const AXIS = 22;

/** Every open branch in a column by the time since its last commit, the columns inside three counted bands: In flight, Waiting and Abandoned. The darker part of a column has a pull request, and a ring marks the viewer's own. */
export function AgeColumns({
  rows,
  anchor,
  conflicts,
  isYours,
  onPick,
}: {
  rows: readonly BranchRow[];
  anchor: number;
  conflicts: (r: BranchRow) => number;
  isYours: (r: BranchRow) => boolean;
  onPick: (column: number) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const cols = AGES.map((a, i) => ({
    ...a,
    rows: rows.filter((r) => ageColumn((anchor - r.b.at) / DAY) === i),
  }));
  const tip = useChartTip(
    cols.length,
    (i) => {
      const c = cols[i];
      if (!c) return null;
      const lines: TooltipRow[] = [];
      for (const s of STATES) {
        const mine = c.rows.filter((r) => r.state === s);
        const pr = mine.filter(withPull).length;
        if (pr > 0)
          lines.push({
            label: `${WORD[s]}, with a pull request`,
            value: grouped(pr),
            colour: fill(BRANCH[s] ?? "slate"),
          });
        if (mine.length - pr > 0)
          lines.push({
            label: `${WORD[s]}, no pull request`,
            value: grouped(mine.length - pr),
            colour: tint(BRANCH[s] ?? "slate"),
          });
      }
      const yours = c.rows.filter(isYours);
      if (yours.length > 0)
        lines.push({
          label: "Yours",
          value: yours.length === 1 ? (yours[0]?.b.name ?? "") : grouped(yours.length),
          shape: "none",
        });
      const clash = c.rows.reduce((n, r) => n + conflicts(r), 0);
      if (clash > 0)
        lines.push({
          label: "Likely conflicts",
          value: many(clash, "file", "files"),
          shape: "none",
        });
      return (
        <Tooltip
          title={`${c.label === "Today" ? "Today" : c.label} since the last commit`}
          rows={lines}
          hint={
            c.rows.length > 0
              ? `Click to list ${c.rows.length === 1 ? "this branch" : `these ${c.rows.length} branches`}`
              : undefined
          }
        />
      );
    },
    { onPick, skip: (i) => (cols[i]?.rows.length ?? 0) === 0 },
  );
  const step = width / cols.length;
  const barW = Math.min(52, step * 0.72);
  const max = Math.max(1, ...cols.map((c) => c.rows.length));
  const plot = H - HEAD - AXIS - 18;
  const y = (v: number) => H - AXIS - (v / max) * plot;
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={H}
        role="group"
        aria-label={`${many(rows.length, "open branch", "open branches")} by the time since their last commit. Use the arrow keys to read each column.`}
        className="focus-ring block overflow-visible rounded-sm"
        {...tip.chart}
      >
        {BANDS.map((band) => {
          const n = rows.filter((r) => r.state === band.state).length;
          const tone = BRANCH[band.state] ?? "slate";
          return (
            <g key={band.state}>
              <rect
                x={band.from * step}
                y={0}
                width={(band.to - band.from + 1) * step - 2}
                height={H - AXIS}
                rx={6}
                fill={tint(tone)}
                fillOpacity={0.55}
              />
              <text
                x={band.from * step + 12}
                y={20}
                fontSize={12.5}
                fontWeight={600}
                fill={ink(tone)}
              >
                {WORD[band.state]}
                <tspan dx={10} fill="var(--color-text-primary)">
                  {grouped(n)}
                </tspan>
              </text>
              <text x={band.from * step + 12} y={35} className="t-tick" fill="var(--chart-tick)">
                {BAND_NOTE[band.state]}
              </text>
            </g>
          );
        })}
        {tip.at !== null && (
          <rect
            x={tip.at * step + 3}
            y={HEAD}
            width={step - 8}
            height={H - AXIS - HEAD}
            rx={4}
            fill="var(--color-bg-page)"
            fillOpacity={0.7}
          />
        )}
        <line x1={0} x2={width} y1={H - AXIS} y2={H - AXIS} stroke="var(--chart-axis)" />
        {cols.map((c, i) => {
          const x = i * step + (step - barW) / 2;
          let base = 0;
          const parts: { v: number; colour: string }[] = [];
          for (const s of STATES) {
            const mine = c.rows.filter((r) => r.state === s);
            const pr = mine.filter(withPull).length;
            parts.push({ v: pr, colour: fill(BRANCH[s] ?? "slate") });
            parts.push({ v: mine.length - pr, colour: tint(BRANCH[s] ?? "slate") });
          }
          const yours = c.rows.some(isYours);
          const dim = tip.at !== null && tip.at !== i;
          return (
            <g key={c.label} opacity={dim ? 0.45 : 1}>
              {parts.map((p, j) => {
                if (p.v <= 0) return null;
                const y1 = y(base + p.v);
                const y0 = y(base);
                base += p.v;
                return (
                  <rect
                    key={j}
                    x={x}
                    width={barW}
                    y={y1}
                    height={Math.max(1, y0 - y1 - 1)}
                    rx={2}
                    fill={p.colour}
                  />
                );
              })}
              {c.rows.length > 0 && (
                <text
                  x={x + barW / 2}
                  y={y(c.rows.length) - 6}
                  textAnchor="middle"
                  className="t-tick"
                  fontWeight={600}
                  fill="var(--color-text-primary)"
                >
                  {grouped(c.rows.length)}
                </text>
              )}
              {yours && (
                <circle
                  cx={x + barW / 2}
                  cy={H - AXIS - 8}
                  r={3}
                  fill="var(--color-bg-page)"
                  stroke="var(--data)"
                  strokeWidth={1.5}
                />
              )}
              <text
                x={i * step + step / 2}
                y={H - 6}
                textAnchor="middle"
                className="t-tick"
                fontWeight={tip.at === i ? 600 : 400}
                fill={tip.at === i ? "var(--color-text-primary)" : "var(--chart-tick)"}
              >
                {c.label}
              </text>
              <rect
                x={i * step}
                y={HEAD}
                width={step}
                height={H - HEAD}
                fill="transparent"
                className={c.rows.length > 0 ? "cursor-pointer" : undefined}
                {...tip.mark(i)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const DRIFT_H = 280;
const GUTTER = 40;

const log = (v: number) => Math.log10(Math.max(1, v));

/** Every open branch placed by the days since its last commit against the commits it is behind main, on the three bands. Its size is the commits it is ahead; a hollow dot has no pull request, and a ring marks the viewer's own. */
export function DriftMap({
  rows,
  anchor,
  conflicts,
  isYours,
}: {
  rows: readonly BranchRow[];
  anchor: number;
  conflicts: (r: BranchRow) => number;
  isYours: (r: BranchRow) => boolean;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const days = (r: BranchRow) => Math.max(1, (anchor - r.b.at) / DAY);
  const maxDays = Math.max(365, ...rows.map(days));
  const maxBehind = Math.max(10, ...rows.map((r) => r.b.behind + 1));
  const plotW = width - GUTTER - 8;
  const x = (d: number) => GUTTER + (log(d) / log(maxDays)) * plotW;
  const y = (b: number) => DRIFT_H - 30 - (log(b + 1) / log(maxBehind)) * (DRIFT_H - 50);
  const order = [...rows].sort((a, b) => b.b.ahead - a.b.ahead);
  const tip = useChartTip(order.length, (i) => {
    const r = order[i];
    if (!r) return null;
    const pr = withPull(r) ? r.b.pull : null;
    const clash = conflicts(r);
    return (
      <Tooltip
        title={<span className="mono break-all">{r.b.name}</span>}
        rows={[
          {
            label: WORD[r.state],
            value: `${grouped(Math.round(days(r)))} days quiet`,
            colour: fill(BRANCH[r.state] ?? "slate"),
            shape: pr ? "dot" : "ring",
          },
          { label: "Behind main", value: grouped(r.b.behind), shape: "none" },
          { label: "Ahead", value: grouped(r.b.ahead), shape: "none" },
          { label: "Pull request", value: pr ? `#${pr.number}` : "None", shape: "none" },
          ...(clash > 0
            ? [
                {
                  label: "Likely conflicts",
                  value: many(clash, "file", "files"),
                  shape: "none" as const,
                },
              ]
            : []),
        ]}
      />
    );
  });
  const ticksX = [1, 7, 30, 90, 365, 730, 1825].filter((t) => t <= maxDays);
  const ticksY = [0, 9, 99, 999, 9999].filter((t) => t + 1 <= maxBehind);
  const bands = [
    { state: "flight" as const, from: 1, to: 30 },
    { state: "waiting" as const, from: 30, to: 90 },
    { state: "abandoned" as const, from: 90, to: maxDays },
  ];
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={DRIFT_H}
        role="group"
        aria-label={`${many(rows.length, "open branch", "open branches")} by days quiet and commits behind main. Use the arrow keys to read each.`}
        className="focus-ring block overflow-visible rounded-sm"
        {...tip.chart}
      >
        {bands.map((b) => (
          <g key={b.state}>
            <rect
              x={x(b.from)}
              y={0}
              width={Math.max(0, x(b.to) - x(b.from) - 2)}
              height={DRIFT_H - 30}
              rx={6}
              fill={tint(BRANCH[b.state] ?? "slate")}
              fillOpacity={0.45}
            />
            <text
              x={x(b.from) + 8}
              y={14}
              fontSize={11.5}
              fontWeight={600}
              fill={ink(BRANCH[b.state] ?? "slate")}
            >
              {WORD[b.state]}
            </text>
          </g>
        ))}
        {ticksY.map((t) => (
          <g key={t}>
            <line x1={GUTTER} x2={width} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" />
            <text
              x={GUTTER - 6}
              y={y(t) + 3.5}
              textAnchor="end"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {t === 0 ? "0" : grouped(t + 1)}
            </text>
          </g>
        ))}
        <text
          x={0}
          y={DRIFT_H - 36}
          className="t-tick"
          fill="var(--chart-tick)"
          transform={`rotate(-90 8 ${DRIFT_H - 36})`}
        >
          Behind main
        </text>
        <line
          x1={GUTTER}
          x2={width}
          y1={DRIFT_H - 30}
          y2={DRIFT_H - 30}
          stroke="var(--chart-axis)"
        />
        {ticksX.map((t) => (
          <text
            key={t}
            x={x(t)}
            y={DRIFT_H - 14}
            textAnchor="middle"
            className="t-tick"
            fill="var(--chart-tick)"
          >
            {t === 1
              ? "1 day"
              : t === 7
                ? "1 week"
                : t === 30
                  ? "1 month"
                  : t === 90
                    ? "3 months"
                    : t === 365
                      ? "1 year"
                      : `${Math.round(t / 365)} years`}
          </text>
        ))}
        <text x={width} y={DRIFT_H} textAnchor="end" className="t-tick" fill="var(--chart-tick)">
          Days since the last commit
        </text>
        {order.map((r, i) => {
          const cx = x(days(r));
          const cy = y(r.b.behind);
          const rad = Math.min(11, 3 + Math.sqrt(r.b.ahead) * 0.9);
          const colour = fill(BRANCH[r.state] ?? "slate");
          const dim = tip.at !== null && tip.at !== i;
          return (
            <g key={r.b.name} opacity={dim ? 0.35 : 1}>
              {isYours(r) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={rad + 3.5}
                  fill="none"
                  stroke="var(--data)"
                  strokeWidth={1.5}
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={rad}
                fill={withPull(r) ? colour : "var(--color-bg-page)"}
                stroke={colour}
                strokeWidth={withPull(r) ? 1 : 1.75}
                {...tip.mark(i)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
