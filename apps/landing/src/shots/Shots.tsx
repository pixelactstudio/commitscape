import type { ReactNode } from "react";
import { Lock, Share, TrendingUp } from "lucide-react";
import { gosper, hexX, hexZ } from "@commitscape/data/universe";
import { Face } from "@commitscape/ui/components/Face";
import {
  HELD,
  ISLANDS,
  KINDS,
  LEDGER,
  PEOPLE,
  RELEASES,
  STANDINGS,
  WEEKS,
  levels,
  noise,
  type Presence,
} from "./data";

const pale = (token: string, k = 42) => `color-mix(in srgb, ${token} ${k}%, var(--surface))`;

const HELD_FILL: Record<Presence, string> = {
  active: pale("var(--presence-active)", 38),
  quiet: pale("var(--presence-quiet)", 50),
  gone: pale("var(--presence-gone)", 42),
  nobody: "var(--color-bg-hover)",
};

const HEX_FILL: Record<Presence | "you", string> = {
  you: "var(--data)",
  active: pale("var(--presence-active)"),
  quiet: "var(--presence-quiet)",
  gone: "var(--presence-gone)",
  nobody: "var(--presence-nobody)",
};

const KIND_FILL: Record<string, string> = {
  Feature: "var(--cat-violet)",
  Fix: "var(--cat-orange)",
  Refactor: "var(--cat-teal)",
  Chore: "var(--cat-slate)",
  Docs: "var(--cat-blue)",
  Test: "var(--cat-sky)",
  Other: "var(--cat-mist)",
};

/** A product shot: a screen of the Report or the Site in a frame, cut where the tile ends. */
export function Frame({
  children,
  className = "",
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) {
  return (
    <figure
      aria-label={label}
      className={`m-0 overflow-hidden border border-rule bg-canvas ${className}`}
    >
      {children}
    </figure>
  );
}

function Pills({ items, on }: { items: string[]; on: string }) {
  return (
    <span className="inline-flex h-[26px] shrink-0 items-center rounded-[7px] bg-hover p-0.5">
      {items.map((i) => (
        <span
          key={i}
          className={`flex h-[22px] items-center rounded-md px-2 text-[12px] font-medium whitespace-nowrap ${i === on ? "bg-canvas text-ink shadow-raise" : "text-ink-2"}`}
        >
          {i}
        </span>
      ))}
    </span>
  );
}

/** Activity's ledger: the commits in the Window and the weeks behind them. */
export function Ledger({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-col ${className}`}>
      <span className="flex items-center gap-2 t-small text-ink-2">
        <span aria-hidden className="size-2 rounded-[2px] bg-data" />
        Commits in the Window
      </span>
      <span className="mt-1 text-[44px] leading-[52px] font-medium tracking-[-0.03em] text-ink tabular-nums">
        2,184
      </span>
      <span className="flex items-center gap-1 t-small text-ink-3">
        <TrendingUp size={14} aria-hidden className="text-ink-2" />
        <span className="font-medium text-ink-2">12%</span> on the 12 months before
      </span>
      <dl className="m-0 mt-5 flex flex-col border-t border-rule">
        {LEDGER.map(([label, value, note]) => (
          <div
            key={label}
            className="flex h-[39px] items-center justify-between border-b border-rule"
          >
            <dt className="t-small text-ink-2">{label}</dt>
            <dd className="m-0 flex items-baseline gap-1.5">
              <span className="t-body-m text-ink tabular-nums">{value}</span>
              {note && <span className="t-small text-ink-3">{note}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const MONTHS = [
  "Dec",
  "Jan 2026",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Activity's Commits by week: this Window's bars over last year's, the releases above, lines added and removed below. */
export function CommitsByWeek({ legend = true }: { legend?: boolean }) {
  const W = 800;
  const left = 34;
  const step = (W - left) / WEEKS.length;
  const x = (i: number) => left + i * step + 2;
  const bw = step - 4;
  const top = 44;
  const base = 164;
  const y = (v: number) => base - (v / 100) * (base - top);
  const mid = 222;
  const ly = (v: number) => (v / 10_000) * 30;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-4">
        <span className="flex flex-col gap-0.5">
          <span className="t-h2 text-ink">Commits by week</span>
          <span className="t-small text-ink-2">
            Weeks start on Monday. Behind each bar, the same week a year before.
          </span>
        </span>
        <Pills items={["Commits", "People"]} on="Commits" />
      </div>
      <svg viewBox={`0 0 ${W} 286`} className="h-auto w-full" aria-hidden>
        {RELEASES.map((r) =>
          r.name ? (
            <g key={r.week}>
              <rect
                x={x(r.week) + bw / 2 - 4}
                y={14}
                width={8}
                height={8}
                transform={`rotate(45 ${x(r.week) + bw / 2} 18)`}
                fill="var(--data)"
              />
              <text
                x={x(r.week) + bw / 2 + (r.week > 48 ? -10 : 8)}
                y={22}
                textAnchor={r.week > 48 ? "end" : "start"}
                className="fill-(--color-text-primary) text-[11px] font-medium"
              >
                {r.name}
              </text>
            </g>
          ) : (
            <circle
              key={r.week}
              cx={x(r.week) + bw / 2}
              cy={18}
              r={3.2}
              fill="none"
              stroke="var(--data-soft)"
              strokeWidth={1.4}
            />
          ),
        )}
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke="var(--chart-grid)" />
            <text
              x={left - 8}
              y={y(v) + 3.5}
              textAnchor="end"
              className="fill-(--chart-tick) text-[10.5px]"
            >
              {v}
            </text>
          </g>
        ))}
        {WEEKS.map((w, i) => (
          <g key={i}>
            <rect
              x={x(i)}
              y={y(w.before)}
              width={bw}
              height={base - y(w.before)}
              fill="var(--data-past-soft)"
            />
            <rect
              x={x(i) + 1.5}
              y={y(w.commits)}
              width={bw - 3}
              height={base - y(w.commits)}
              fill="var(--data)"
            />
          </g>
        ))}
        <line x1={left} x2={W} y1={mid} y2={mid} stroke="var(--chart-axis)" />
        {[
          [10_000, "+10k", "var(--added)"],
          [0, "0", "var(--chart-tick)"],
          [-10_000, "−10k", "var(--removed)"],
        ].map(([v, label, c]) => (
          <text
            key={String(label)}
            x={left - 8}
            y={mid - ly(v as number) + 3.5}
            textAnchor="end"
            className="text-[10.5px]"
            fill={c as string}
          >
            {label}
          </text>
        ))}
        {WEEKS.map((w, i) => (
          <g key={i}>
            <rect
              x={x(i) + 1.5}
              y={mid - ly(w.added) - 1}
              width={bw - 3}
              height={ly(w.added)}
              fill="var(--added)"
            />
            <rect
              x={x(i) + 1.5}
              y={mid + 1}
              width={bw - 3}
              height={Math.min(48, ly(w.removed))}
              fill="var(--removed)"
            />
          </g>
        ))}
        <text x={x(21) + bw + 4} y={mid + 46} className="fill-(--removed) text-[10.5px]">
          −21k, a clean-up
        </text>
        {MONTHS.map((m, i) => (
          <text
            key={`${m}${i}`}
            x={left + (i * (W - left)) / 12 + 4}
            y={280}
            className="fill-(--chart-tick) text-[10.5px]"
          >
            {m}
          </text>
        ))}
      </svg>
      {legend && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 t-micro text-ink-3">
          {[
            ["var(--data)", "This Window"],
            ["var(--data-past-soft)", "A year before"],
            ["var(--added)", "Added"],
            ["var(--removed)", "Removed"],
          ].map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-[2px]" style={{ background: c }} />
              {l}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rotate-45 bg-data" />
            Minor release
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full border-[1.4px] border-data-soft" />
            Patch
          </span>
        </div>
      )}
    </div>
  );
}

/** Activity as the Report shows it: its top bar, the ledger and Commits by week. */
export function ActivityShot() {
  return (
    <div className="flex min-w-[1100px] flex-col">
      <div className="flex h-[52px] items-center gap-4 border-b border-rule px-6">
        <span className="t-body-m text-ink">Activity</span>
        <Pills items={["30 days", "90 days", "12 months", "All time"]} on="12 months" />
        <span className="t-small text-ink-3">10 Dec 2025 – 10 Dec 2026</span>
        <span className="flex-1" />
        <span className="flex h-8 items-center gap-1.5 rounded-lg border border-rule-strong px-3 t-body-m text-ink">
          <Share size={16} aria-hidden className="text-ink-2" />
          Share
        </span>
      </div>
      <div className="grid grid-cols-[250px_minmax(0,1fr)] gap-10 px-6 pt-7 pb-8">
        <Ledger />
        <CommitsByWeek />
      </div>
    </div>
  );
}

/** Risk's Who holds the code: every folder sized by its code, coloured by whether the people who wrote it are still around. */
export function HoldsShot() {
  const columns = [
    ["render", "router"],
    ["server", "adapters", "devtools"],
    ["i18n", "build", "cli", "scripts"],
  ].map((names) => names.map((n) => HELD.find((h) => h.name === n)).filter((h) => h !== undefined));
  return (
    <div className="flex flex-1 gap-1.5 p-3">
      {columns.map((col, c) => (
        <div
          key={c}
          className="flex min-w-0 flex-col gap-1.5"
          style={{ flex: `${col.reduce((s, f) => s + f.share, 0) * 100} 1 0` }}
        >
          {col.map((f) => (
            <div
              key={f.name}
              className="flex min-h-0 flex-col gap-1 overflow-hidden rounded-[5px] border border-rule bg-canvas p-1.5"
              style={{ flex: `${f.share * 100} 1 0` }}
            >
              <span className="flex items-baseline justify-between gap-2 px-0.5">
                <span className="truncate font-mono text-[11px] font-semibold text-ink">
                  {f.name}
                </span>
                <span className="truncate text-[10px] text-ink-3">
                  {f.lines}
                  {f.bus ? ` · Bus Factor ${f.bus}` : ""}
                </span>
              </span>
              <div className="flex min-h-0 flex-1 flex-wrap gap-1">
                {f.inside.map((s) => (
                  <span
                    key={s.name}
                    className={`relative flex min-h-[38px] min-w-[44%] flex-col rounded-[3px] px-1.5 py-1 ${s.state === "nobody" ? "border border-dashed border-rule-strong" : ""}`}
                    style={{ flex: `${s.share * 100} 1 0`, background: HELD_FILL[s.state] }}
                  >
                    <span className="truncate text-[10.5px] font-medium text-ink">{s.name}</span>
                    <span className="text-[10px] text-ink-2">{s.lines}</span>
                    {s.island && (
                      <span className="absolute right-1 bottom-1 rounded-[3px] bg-canvas px-1 text-[9px] font-medium text-ink-2">
                        Island
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const WHOLE: [Presence, string, string, string][] = [
  ["active", "Active", "434k", "71%"],
  ["quiet", "Quiet", "86k", "14%"],
  ["gone", "Gone", "73k", "12%"],
  ["nobody", "Nobody", "19k", "3%"],
];

/** Risk's whole repository, narrow: the code by whether its owners are still around, and the folders without an Active owner. */
export function HoldsSummary() {
  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      <span className="flex h-2.5 gap-[2px]">
        {WHOLE.map(([p, , , share]) => (
          <span
            key={p}
            className="first:rounded-s-[3px] last:rounded-e-[3px]"
            style={{ flex: Number.parseInt(share), background: HEX_FILL[p] }}
          />
        ))}
      </span>
      <div className="flex flex-col">
        {WHOLE.map(([p, label, lines, share]) => (
          <span key={p} className="flex h-7 items-center gap-2">
            <span
              aria-hidden
              className="size-2 rounded-[2px]"
              style={{ background: HEX_FILL[p] }}
            />
            <span className="flex-1 t-small text-ink">{label}</span>
            <span className="t-small-m text-ink tabular-nums">{lines}</span>
            <span className="w-9 text-end t-small text-ink-3 tabular-nums">{share}</span>
          </span>
        ))}
      </div>
      <span className="flex flex-col border-t border-rule pt-2">
        {[
          ["Bus Factor", "3", "Jordan, Maya and Priya"],
          ["Knowledge Islands", "14", "5 shown on the map"],
          ["Folders with one holder", "4", "cli, build, i18n, devtools"],
        ].map(([label, n, note]) => (
          <span
            key={label}
            className="flex h-8 items-center gap-2 border-b border-rule last:border-b-0"
          >
            <span className="flex-1 t-small text-ink-2">{label}</span>
            <span className="t-small-m text-ink">{n}</span>
            <span className="max-w-36 truncate t-micro text-ink-3">{note}</span>
          </span>
        ))}
      </span>
    </div>
  );
}

const R = 5;

function island(n: number, parts: [Presence | "you", number][], seed: number) {
  const cells = gosper(n);
  const pts = Array.from(
    cells.q,
    (q, i) => [hexX(q, cells.r[i] as number) * R, hexZ(cells.r[i] as number) * R] as const,
  );
  const cx = pts.reduce((s, p) => s + p[0], 0) / n;
  const cy = pts.reduce((s, p) => s + p[1], 0) / n;
  return pts.map(([x, y], i) => {
    const a = (Math.atan2(y - cy, x - cx) + Math.PI) / (2 * Math.PI);
    let run = 0;
    let fill: Presence | "you" = parts[parts.length - 1]?.[0] ?? "active";
    for (const [p, share] of parts) {
      run += share;
      if (a <= run) {
        fill = p;
        break;
      }
    }
    return { x: x - cx, y: y - cy, fill, gone: noise(i, seed) < 0.08 };
  });
}

function hexD(x: number, y: number, r: number): string {
  const w = (Math.sqrt(3) * r) / 2;
  return `M${x.toFixed(1)} ${(y - r).toFixed(1)}l${w.toFixed(2)} ${(r / 2).toFixed(2)}v${r.toFixed(2)}l${(-w).toFixed(2)} ${(r / 2).toFixed(2)}l${(-w).toFixed(2)} ${(-r / 2).toFixed(2)}v${(-r).toFixed(2)}z`;
}

/** The Universe: a hexagon per file, grouped by folder into islands, coloured by who holds each file. */
export function IslandsShot({
  count = ISLANDS.length,
  columns = 2,
}: {
  count?: number;
  columns?: number;
}) {
  const cw = 200;
  const ch = 176;
  const rows = Math.ceil(count / columns);
  return (
    <svg
      viewBox={`0 0 ${cw * columns} ${ch * rows}`}
      className="block h-auto w-full bg-panel"
      aria-hidden
    >
      {ISLANDS.slice(0, count).map((isl, k) => {
        const ox = (k % columns) * cw + cw / 2;
        const oy = Math.floor(k / columns) * ch + ch / 2 + 12;
        const cells = island(isl.files, isl.parts, k + 3);
        const top = Math.min(...cells.map((c) => c.y));
        const fills = new Map<string, string[]>();
        const ruins: string[] = [];
        for (const c of cells) {
          if (c.gone) ruins.push(hexD(ox + c.x, oy + c.y, R * 0.78));
          else
            fills.set(c.fill, [...(fills.get(c.fill) ?? []), hexD(ox + c.x, oy + c.y, R * 0.86)]);
        }
        const tw = isl.name.length * 7.1 + 16;
        return (
          <g key={isl.name}>
            {[...fills].map(([f, d]) => (
              <path key={f} d={d.join("")} fill={HEX_FILL[f as Presence | "you"]} />
            ))}
            <path
              d={ruins.join("")}
              fill="none"
              stroke="var(--color-text-disabled)"
              strokeWidth={1.1}
              strokeLinecap="round"
              strokeDasharray="0.1 2.1"
            />
            <rect
              x={ox - tw / 2}
              y={oy + top - R - 21}
              width={tw}
              height={19}
              rx={9.5}
              fill="var(--color-bg-page)"
            />
            <text
              x={ox}
              y={oy + top - R - 7.5}
              textAnchor="middle"
              className="fill-(--color-text-primary) font-mono text-[11.5px] font-semibold"
            >
              {isl.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Activity's What the work was: the Commit Kinds, read from each commit's own message. */
export function KindsShot() {
  const most = Math.max(...KINDS.map((k) => k[1]));
  return (
    <div className="flex flex-col px-4 pt-3 pb-3">
      <div className="grid h-8 grid-cols-[96px_1fr_52px_40px_64px] items-center gap-3 border-b border-rule t-th text-ink-3">
        <span>Commit Kind</span>
        <span>Share of the Window</span>
        <span className="text-end">Commits</span>
        <span className="text-end">Share</span>
        <span className="text-end">On last year</span>
      </div>
      {KINDS.map(([kind, n, share, trend]) => (
        <div
          key={kind}
          className="grid h-[34px] grid-cols-[96px_1fr_52px_40px_64px] items-center gap-3 border-b border-rule"
        >
          <span className="flex items-center gap-2 t-small text-ink">
            <span
              aria-hidden
              className="size-2 rounded-[2px]"
              style={{ background: KIND_FILL[kind] }}
            />
            {kind}
          </span>
          <span className="block h-1.5 overflow-hidden rounded-full bg-track">
            <span
              className="block h-full rounded-full"
              style={{ width: `${(n / most) * 100}%`, background: KIND_FILL[kind] }}
            />
          </span>
          <span className="text-end t-small-m text-ink tabular-nums">{n}</span>
          <span className="text-end t-small text-ink-3 tabular-nums">{share}</span>
          <span className="text-end t-small text-ink-2 tabular-nums">{trend}</span>
        </div>
      ))}
      <span className="pt-2.5 t-micro text-ink-3">
        Told by a prefix 71%, by the first word 22%, by the files changed 7%.
      </span>
    </div>
  );
}

function MonthBars({ seed, tone }: { seed: number; tone: string }) {
  return (
    <span aria-hidden className="flex h-4 items-end gap-[2px]">
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className="w-[3px] rounded-[1px]"
          style={{ height: `${25 + noise(i, seed) * 75}%`, background: tone }}
        />
      ))}
    </span>
  );
}

/** Overview's Who built it: the Bus Factor set and the people the work rests on, month by month. */
export function PeopleShot() {
  return (
    <div className="flex flex-col px-4 pt-3 pb-3">
      <span className="flex items-baseline gap-2 t-small-m text-ink">
        Bus Factor set{" "}
        <span className="t-small font-normal text-ink-3">3 people, 81.5% of commits</span>
      </span>
      <span className="mt-2 flex h-2 gap-[2px]">
        <span className="rounded-s-[3px] bg-ink-3" style={{ flex: 35 }} />
        <span className="bg-data" style={{ flex: 28 }} />
        <span className="bg-ink-3" style={{ flex: 18 }} />
        <span className="rounded-e-[3px] bg-hover" style={{ flex: 19 }} />
      </span>
      <div className="mt-3 grid h-8 grid-cols-[1fr_96px_52px_40px_60px] items-center gap-3 border-b border-rule t-th text-ink-3">
        <span>Person, last commit</span>
        <span>A month each</span>
        <span className="text-end">Commits</span>
        <span className="text-end">Share</span>
        <span className="text-end">On last year</span>
      </div>
      {PEOPLE.map((p, i) => (
        <div
          key={p.name}
          className={`grid h-[38px] grid-cols-[1fr_96px_52px_40px_60px] items-center gap-3 border-b border-rule ${p.you ? "bg-brand-50" : ""}`}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Face login={null} name={p.name} size={20} decorative />
            <span className="truncate t-small-m text-ink">{p.name}</span>
            <span className="t-micro text-ink-3">{p.seen}</span>
            {p.you && (
              <span className="rounded-[5px] bg-brand-100 px-1.5 text-[11px] font-medium text-brand-700">
                You
              </span>
            )}
          </span>
          <MonthBars seed={i + 7} tone={p.you ? "var(--data)" : "var(--color-text-tertiary)"} />
          <span className="text-end t-small-m text-ink tabular-nums">{p.commits}</span>
          <span className="text-end t-small text-ink-3 tabular-nums">{p.share}</span>
          <span className="text-end t-small text-ink-2 tabular-nums">{p.trend}</span>
        </div>
      ))}
    </div>
  );
}

const HEAT = ["var(--heat-0)", "var(--heat-1)", "var(--heat-2)", "var(--heat-3)", "var(--heat-4)"];

/** Home's year: a square a day, every commit, pull request, review and issue GitHub counts. */
export function YearShot() {
  const days = levels(53 * 7, 4);
  const s = 12;
  const g = 3;
  const left = 30;
  return (
    <div className="flex flex-col gap-2 px-4 pt-3 pb-3">
      <svg
        viewBox={`0 0 ${left + 53 * (s + g)} ${18 + 7 * (s + g)}`}
        className="h-auto w-full"
        aria-hidden
      >
        {[
          "Jan 2026",
          "Feb",
          "Mar",
          "Apr",
          "May",
          "Jun",
          "Jul",
          "Aug",
          "Sep",
          "Oct",
          "Nov",
          "Dec",
        ].map((m, i) => (
          <text
            key={m}
            x={left + i * 4.42 * (s + g)}
            y={10}
            className="fill-(--chart-tick) text-[10px]"
          >
            {m}
          </text>
        ))}
        {["Mon", "Wed", "Fri"].map((d, i) => (
          <text
            key={d}
            x={0}
            y={18 + (1 + i * 2) * (s + g) - 3}
            className="fill-(--chart-tick) text-[10px]"
          >
            {d}
          </text>
        ))}
        {days.map((l, i) => (
          <rect
            key={i}
            x={left + Math.floor(i / 7) * (s + g)}
            y={18 + (i % 7) * (s + g)}
            width={s}
            height={s}
            rx={2.5}
            fill={i === 201 ? "var(--heat-5)" : HEAT[l]}
            stroke={i === 201 ? "var(--color-text-primary)" : undefined}
            strokeWidth={i === 201 ? 1.5 : undefined}
          />
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 t-micro text-ink-3">
        <span>
          Active days <span className="font-medium text-ink">231</span> of 365
        </span>
        <span>
          Longest streak <span className="font-medium text-ink">46 days</span> 8 Jan – 22 Feb
        </span>
        <span className="ms-auto flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full border-[1.5px] border-ink" />
          412 on 14 May, over the scale
        </span>
      </div>
    </div>
  );
}

/** Home's Where you stand: your rank in each repository you work in, view by view. */
export function StandShot() {
  return (
    <div className="flex flex-col px-4 pt-3 pb-2">
      <div className="grid h-8 grid-cols-[1.3fr_1fr_0.8fr_0.8fr_0.8fr] items-center gap-3 border-b border-rule t-th text-ink-3">
        <span>Repository</span>
        <span>Your commits</span>
        <span>Surviving Lines</span>
        <span>Merged</span>
        <span>Reviews</span>
      </div>
      {STANDINGS.map((r, i) => (
        <div
          key={r.name}
          className="grid h-[52px] grid-cols-[1.3fr_1fr_0.8fr_0.8fr_0.8fr] items-center gap-3 border-b border-rule"
        >
          <span className="flex min-w-0 flex-col">
            <span className="truncate t-small text-ink-3">
              {r.owner} / <span className="font-medium text-ink">{r.name}</span>
              {r.locked && <Lock size={11} aria-label="Private" className="ms-1 inline" />}
            </span>
            <span className="truncate t-micro text-ink-3">{r.about}</span>
          </span>
          <span className="flex items-center gap-2">
            <MonthBars seed={i + 20} tone="var(--data-soft)" />
            <span className="t-small-m text-ink tabular-nums">{r.commits}</span>
          </span>
          {r.ranks.map(([rank, of, what], k) => (
            <span key={what} className="flex flex-col">
              <span className="flex items-baseline gap-1">
                <span
                  className={`t-body-m tabular-nums ${rank === "#1" || (k === 1 && rank === "#2") ? "text-data" : "text-ink"}`}
                >
                  {rank}
                </span>
                <span className="t-micro text-ink-3">{of}</span>
              </span>
              <span className="t-micro text-ink-3">{what}</span>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
