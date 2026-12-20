import { useMemo, useState, type CSSProperties } from "react";
import { useQueries } from "@tanstack/react-query";
import { Info, Lock } from "lucide-react";
import {
  isGathering,
  type Affiliation,
  type Responses,
  type Signals,
  type Vitals,
  type VitalsStatus,
} from "@commitscape/data";
import { dataQuery, GATHERING_POLL_MS, type Answer } from "../data";
import { compact, grouped } from "../format";
import { Language, Legend, Swatch, cx } from "../sheet/atoms";
import { Segmented } from "../sheet/controls";
import { Rows, SecHead, Section } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { SectionState, Skel } from "../sheet/states";
import { useChartWidth } from "../sheet/chart";
import { useChartTip } from "../charts/tip";
import { Tooltip } from "../charts/Tip";
import { fill, ink, type Mark, type Tone } from "../sheet/tones";
import {
  absentOf,
  AFFILIATION,
  COMPARED,
  fillOf,
  gotOf,
  inWindow,
  isReading,
  measuresOf,
  RESPONSES,
  SIGNALS,
  statusOf,
  VITALS,
  type Cell,
  type Column,
  type CompareEntry,
  type Measure,
  type MeasureGroup,
} from "./model";

export type CompareSpan = "30d" | "90d" | "1y" | "all";

const SPAN_MONTHS: Record<CompareSpan, number> = { "30d": 1, "90d": 3, "1y": 12, all: 24 };

const COLUMN_TONES: readonly Tone[] = ["violet", "pink", "teal", "orange", "blue", "slate"];

const STATUS: Record<VitalsStatus, { word: string; tone: Mark }> = {
  active: { word: "Active", tone: "active" },
  quiet: { word: "Quiet", tone: "quiet" },
  abandoned: { word: "Abandoned", tone: "gone" },
  archived: { word: "Archived", tone: "nobody" },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Each repository's colour by its column, from one fixed order, so neighbours never share a hue or sit close to one. */
function tonesOf(names: string[]): Tone[] {
  return names.map((_, i) => COLUMN_TONES[i % COLUMN_TONES.length] ?? "violet");
}

function grid(n: number): CSSProperties {
  return {
    gridTemplateColumns: `minmax(150px, 200px) repeat(${n}, minmax(190px, 1fr))`,
    columnGap: 24,
  };
}

function bounds(values: readonly number[]): { lo: number; hi: number; ticks: number[] } {
  const shown = values.filter((v) => v > 0);
  const lo = shown.length ? 10 ** Math.floor(Math.log10(Math.min(...shown))) : 1;
  const hi = Math.max(lo * 10, 10 ** Math.ceil(Math.log10(Math.max(1, ...shown))));
  const ticks: number[] = [];
  for (let d = lo; d < hi; d *= 10) ticks.push(d, d * 3);
  ticks.push(hi);
  return { lo, hi, ticks: ticks.filter((t) => t <= hi) };
}

/** Commits or people a month for every repository on one log scale, a line each in its colour that ends at the last whole month; the month so far is a hollow point, and each line is named at its end. */
function MonthLines({
  entries,
  columns,
  tones,
  measure,
  solid,
}: {
  entries: CompareEntry[];
  columns: Column[];
  tones: Tone[];
  measure: "commits" | "people";
  solid: number;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(900);
  const series = columns.map((c) =>
    c.vitals.state === "ok" ? c.vitals.data.months.slice(-24) : null,
  );
  const n = Math.max(0, ...series.map((s) => s?.length ?? 0));
  const base = series.find((s) => s && s.length === n) ?? [];
  const { lo, hi, ticks } = bounds(series.flatMap((s) => (s ?? []).map((m) => m[measure])));
  const H = 232;
  const top = 12;
  const bottom = H - 26;
  const gx = 40;
  const right = 132;
  const step = (width - gx - right) / Math.max(1, n - 1);
  const xOf = (i: number) => gx + i * step;
  const y = (v: number) =>
    bottom -
    ((Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) *
      (bottom - top);
  const at = (s: readonly Vitals["months"][number][], i: number) => s[i - (n - s.length)];
  const label = (start: number, year = false) => {
    const d = new Date(start * 1000);
    return `${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ""}`;
  };
  const tip = useChartTip(n, (i) => {
    const m = base[i];
    if (!m) return null;
    return (
      <Tooltip
        title={`${label(m.start, true)}${i === n - 1 ? ", so far" : ""}`}
        rows={series.flatMap((s, k) => {
          const v = s ? at(s, i) : undefined;
          return v
            ? [
                {
                  label: entries[k]?.name ?? "",
                  value: grouped(v[measure]),
                  colour: fill(tones[k] ?? "violet"),
                  shape: i === n - 1 ? ("hollow" as const) : ("line" as const),
                },
              ]
            : [];
        })}
      />
    );
  });
  const ends = series
    .map((s, k) => {
      const last = s?.at(-2);
      return s && last ? { k, v: last[measure], y: y(last[measure]), start: last.start } : null;
    })
    .filter((e) => e !== null)
    .sort((p, q) => p.y - q.y);
  for (let i = 1; i < ends.length; i++) {
    const prev = ends[i - 1];
    const cur = ends[i];
    if (prev && cur && cur.y - prev.y < 16) cur.y = prev.y + 16;
  }
  const from = Math.max(0, n - solid);
  if (n < 2) return <Skel h={H} />;
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={H}
        role="group"
        aria-label={`${measure === "commits" ? "Commits" : "People"} a month for each repository, on a log scale. Use the arrow keys to read each month.`}
        className="focus-ring block overflow-visible rounded-sm"
        {...tip.chart}
      >
        {solid < n && (
          <>
            <rect
              x={xOf(from) - step / 2}
              y={top - 6}
              width={xOf(n - 1) - xOf(from) + step}
              height={bottom - top + 6}
              rx={4}
              fill="var(--brand-50)"
            />
            <text
              x={xOf(n - 1) + step / 2 - 6}
              y={top + 6}
              textAnchor="end"
              className="t-tick"
              fontWeight={500}
              fill="var(--brand-600)"
            >
              The Window
            </text>
          </>
        )}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={gx}
              x2={xOf(n - 1)}
              y1={y(t)}
              y2={y(t)}
              stroke={t === lo ? "var(--chart-axis)" : "var(--chart-grid)"}
            />
            <text
              x={gx - 8}
              y={y(t) + 3.5}
              textAnchor="end"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {compact(t)}
            </text>
          </g>
        ))}
        {tip.at !== null && (
          <rect
            x={xOf(tip.at) - step / 2}
            y={top - 6}
            width={step}
            height={bottom - top + 6}
            rx={2}
            fill="var(--color-bg-hover)"
          />
        )}
        {base.map((m, i) => {
          const d = new Date(m.start * 1000);
          if (d.getUTCMonth() % 3 !== 0) return null;
          return (
            <text
              key={m.start}
              x={xOf(i)}
              y={bottom + 16}
              textAnchor="middle"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {label(m.start, d.getUTCMonth() === 0)}
            </text>
          );
        })}
        {series.map((s, k) => {
          if (!s || s.length < 2) return null;
          const colour = fill(tones[k] ?? "violet");
          const whole = s.slice(0, -1);
          const off = n - s.length;
          const last = s.at(-1);
          return (
            <g key={entries[k]?.name ?? k}>
              <polyline
                points={whole.map((m, i) => `${xOf(off + i)},${y(m[measure])}`).join(" ")}
                fill="none"
                stroke={colour}
                strokeWidth={1.75}
                strokeLinejoin="round"
              />
              {whole.length > 0 && (
                <circle
                  cx={xOf(n - 2)}
                  cy={y(whole.at(-1)?.[measure] ?? 0)}
                  r={2.5}
                  fill={colour}
                />
              )}
              {last && (
                <circle
                  cx={xOf(n - 1)}
                  cy={y(last[measure])}
                  r={3}
                  fill="var(--color-canvas)"
                  stroke={colour}
                  strokeWidth={1.5}
                />
              )}
            </g>
          );
        })}
        {ends.map((e) => (
          <text key={e.k} x={xOf(n - 1) + 14} y={e.y + 4} className="t-small">
            <tspan fontWeight={600} fill="var(--color-text-primary)">
              {(entries[e.k]?.name ?? "").split("/").pop()}
            </tspan>
            <tspan dx={6} fill="var(--chart-tick)">
              {`${compact(e.v)} in ${label(e.start)}`}
            </tspan>
          </text>
        ))}
        {base.map((m, i) => (
          <rect
            key={`h${m.start}`}
            x={xOf(i) - step / 2}
            y={top - 6}
            width={step}
            height={bottom - top + 6}
            fill="transparent"
            {...tip.mark(i)}
          />
        ))}
      </svg>
    </div>
  );
}

function Head({
  entry,
  column,
  tone,
  solid,
  measure,
  span,
}: {
  entry: CompareEntry;
  column: Column;
  tone: Tone;
  solid: number;
  measure: "commits" | "people";
  span: CompareSpan;
}) {
  const [owner, name] = entry.name.includes("/")
    ? [entry.name.slice(0, entry.name.indexOf("/")), entry.name.slice(entry.name.indexOf("/") + 1)]
    : [null, entry.name];
  const href =
    entry.href ?? (entry.lookup ? `/gh/${entry.lookup.owner}/${entry.lookup.name}` : null);
  const vitals = column.vitals.state === "ok" ? column.vitals.data : null;
  const responses = column.responses.state === "ok" ? column.responses.data : null;
  const facts = entry.lookup?.facts ?? null;
  const language = facts?.languages[0]?.name ?? null;
  const stars = responses?.stars ?? facts?.stars ?? null;
  const status = vitals ? STATUS[statusOf(vitals, responses)] : null;
  const figure = vitals ? inWindow(vitals, solid, measure) : null;
  const words =
    measure === "commits"
      ? "commits in the Window"
      : span === "90d"
        ? "people in 90 days"
        : "people in the busiest month";
  const title = (
    <span className="flex min-w-0 items-baseline gap-1 t-figure-m">
      {owner && <span className="shrink-0 text-ink-3">{owner} /</span>}
      <span className="truncate text-ink">{name}</span>
    </span>
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <span
        aria-hidden
        className="block h-1 w-full rounded-full"
        style={{ background: fill(tone) }}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {href ? (
            <a href={href} className="min-w-0 no-underline hover:underline">
              {title}
            </a>
          ) : (
            title
          )}
          {entry.lookup?.access === "allowed" && (
            <Lock size={12} aria-label="Private" className="shrink-0 text-ink-3" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 t-small text-ink-3">
          {(language || stars !== null) && (
            <span className="inline-flex items-center gap-1">
              {language && <Language name={language} />}
              {language && stars !== null && ","}
              {stars !== null && <span>{grouped(stars)} stars</span>}
            </span>
          )}
          {status && (
            <span className="inline-flex items-center gap-1.5">
              <Swatch tone={status.tone} shape="dot" size={6} />
              <span
                style={{
                  color:
                    status.tone === "active" ? "var(--color-text-secondary)" : ink(status.tone),
                }}
              >
                {status.word}
              </span>
            </span>
          )}
        </div>
      </div>
      <div className="flex items-baseline gap-1.5">
        {column.absent ? (
          <span className="t-small text-ink-3">{column.absent}</span>
        ) : figure !== null ? (
          <>
            <span className="t-figure-l tabular-nums" style={{ color: fill(tone) }}>
              {grouped(figure)}
            </span>
            <span className="t-small text-ink-3">{words}</span>
          </>
        ) : column.vitals.state === "loading" ? (
          <Skel w={120} h={24} />
        ) : (
          <span className="t-small text-ink-3">
            {column.reading ? "Reading it…" : "Not in this Report"}
          </span>
        )}
      </div>
    </div>
  );
}

function CellView({
  cell,
  measure,
  i,
  tone,
}: {
  cell: Cell;
  measure: Measure;
  i: number;
  tone: Tone;
}) {
  if (cell.kind === "loading") return <Skel w={96} h={14} />;
  if (cell.kind === "note") return <span className="t-small text-ink-3">{cell.words}</span>;
  const share = fillOf(measure, i);
  const values = measure.cells.filter((c) => c.kind === "value" && c.n !== null);
  const most =
    measure.flag === "gone" &&
    cell.n !== null &&
    values.length > 1 &&
    cell.n === Math.max(...values.map((c) => (c.kind === "value" && c.n !== null ? c.n : -1)));
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {share !== null && (
        <Meter value={share} tone={most ? "gone" : tone} width={120} className="shrink-0" />
      )}
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span
          className={cx(
            "truncate tabular-nums",
            cell.n === null && share === null && cell.text === "–"
              ? "t-body text-ink-4"
              : "t-body text-ink",
            most && "text-presence-gone-ink",
          )}
        >
          {cell.text}
        </span>
        {cell.aux && <span className="truncate t-small text-ink-3">{cell.aux}</span>}
      </span>
    </span>
  );
}

function RepoName({ name, tone }: { name: string; tone: Tone }) {
  const cut = name.indexOf("/");
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Swatch tone={tone} />
      <span className="min-w-0 truncate t-body">
        {cut >= 0 && <span className="text-ink-3">{name.slice(0, cut)} / </span>}
        <span className="text-ink">{cut >= 0 ? name.slice(cut + 1) : name}</span>
      </span>
    </span>
  );
}

function tableGrid(n: number): CSSProperties {
  return {
    gridTemplateColumns: `minmax(150px, 190px) repeat(${n}, minmax(170px, 1fr))`,
    columnGap: 24,
  };
}

/** One group of measures as a small table: a row for each repository, a column for each measure, each value beside a bar against the row's largest or 100%. */
function GroupTable({
  group,
  entries,
  tones,
}: {
  group: MeasureGroup;
  entries: CompareEntry[];
  tones: Tone[];
}) {
  const style = tableGrid(group.measures.length);
  return (
    <div role="table" aria-label={group.title} className="flex flex-col">
      <div role="row" className="grid h-7 items-center px-2 t-th text-ink-3" style={style}>
        <span role="columnheader">Repository</span>
        {group.measures.map((m) => (
          <span key={m.key} role="columnheader" title={m.about} className="truncate">
            {m.label}
          </span>
        ))}
      </div>
      <Rows className="border-t border-rule">
        {entries.map((e, i) => (
          <div
            key={e.name}
            role="row"
            className="grid min-h-[37px] items-center px-2 py-1"
            style={style}
          >
            <span role="rowheader" className="min-w-0">
              <RepoName name={e.name} tone={tones[i] ?? "violet"} />
            </span>
            {group.measures.map((m) => (
              <span key={m.key} role="cell" className="min-w-0">
                <CellView
                  cell={m.cells[i] ?? { kind: "loading" }}
                  measure={m}
                  i={i}
                  tone={tones[i] ?? "violet"}
                />
              </span>
            ))}
          </div>
        ))}
      </Rows>
    </div>
  );
}

const HELD = [
  { key: "active", label: "Active", tone: "active", pale: true },
  { key: "quiet", label: "Quiet", tone: "quiet", pale: false },
  { key: "gone", label: "Gone", tone: "gone", pale: false },
  { key: "nobody", label: "Nobody", tone: "nobody", pale: false },
] as const;

/** Each repository's code lines by their main owner's Presence, one bar each: Active a pale tint with dark text, Quiet and Gone saturated, Nobody left empty. */
function WhoHoldsIt({
  entries,
  columns,
  tones,
}: {
  entries: CompareEntry[];
  columns: Column[];
  tones: Tone[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 t-body-m text-ink">Who holds it</h3>
        <Legend
          items={HELD.map((h) => ({
            label: h.label,
            colour: h.pale ? "var(--color-presence-active-bg)" : undefined,
            tone: h.pale ? undefined : h.tone,
          }))}
        />
      </div>
      {entries.map((e, i) => {
        const c = columns[i];
        const k = c?.vitals.state === "ok" ? c.vitals.data.knowledge : null;
        return (
          <div key={e.name} className="grid items-center gap-x-6" style={tableGrid(1)}>
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className="h-4 w-[3px] shrink-0 rounded-full"
                style={{ background: fill(tones[i] ?? "violet") }}
              />
              <span className="truncate t-body text-ink">{e.name}</span>
            </span>
            {!k ? (
              <Skel h={22} />
            ) : k.lines === 0 ? (
              <span className="t-small text-ink-3">No code lines at HEAD</span>
            ) : (
              <span
                role="img"
                aria-label={`${e.name}: ${HELD.map((h) => `${h.label} ${Math.round((k[h.key] * 100) / k.lines)}%`).join(", ")}`}
                className="flex h-[22px] w-full gap-0.5 overflow-hidden rounded-[4px] bg-sunken"
              >
                {HELD.map((h) => {
                  const part = k[h.key] / k.lines;
                  if (h.key === "nobody" || part <= 0) return null;
                  const pct = Math.round(part * 100);
                  return (
                    <span
                      key={h.key}
                      className="flex h-full items-center px-2 t-micro font-medium tabular-nums"
                      style={{
                        width: `${part * 100}%`,
                        background: h.pale ? "var(--color-presence-active-bg)" : fill(h.tone),
                        color: h.pale ? "var(--color-presence-active-ink)" : "white",
                      }}
                    >
                      {pct >= 6 ? `${pct}%` : ""}
                    </span>
                  );
                })}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Two to four repositories side by side, a column each in its own colour: who it is and its 24 months on its own scale, then the same measures row by row in groups, each with a Meter against the row. No winner, and nothing combined into a score. Each column reads its own Data Source; one without a source says why. */
export function CompareView({
  entries,
  span = "1y",
}: {
  entries: CompareEntry[];
  span?: CompareSpan;
}) {
  const [measure, setMeasure] = useState<"commits" | "people">("commits");
  const asked = entries.flatMap(({ source }) =>
    source ? COMPARED.map((path) => ({ source, path })) : [],
  );
  const results = useQueries({
    queries: asked.map(({ source, path }) => ({
      ...dataQuery<unknown>(source, path, {}),
      refetchInterval:
        path === RESPONSES || path === SIGNALS
          ? (q: { state: { data?: Answer<unknown> } }) =>
              isGathering(q.state.data?.data) ? GATHERING_POLL_MS : false
          : false,
    })),
  });
  const cycles = useQueries({
    queries: entries.map((e) => ({
      queryKey: ["compare-cycle", e.name],
      queryFn: () => (e.cycle ? e.cycle() : Promise.reject(new Error("Not kept."))),
      enabled: !!e.cycle,
      staleTime: 5 * 60_000,
      retry: 1,
    })),
  });
  let at = 0;
  const columns = entries.map((e, i): Column => {
    const cycle = cycles[i];
    const pulled: Column["cycle"] = !e.cycle
      ? undefined
      : cycle?.data
        ? { state: "ok", data: cycle.data }
        : cycle?.error
          ? { state: "error", error: cycle.error.message }
          : { state: "loading" };
    if (!e.source)
      return {
        absent: absentOf(e.lookup),
        vitals: { state: "loading" },
        affiliation: { state: "loading" },
        responses: { state: "loading" },
        cycle: pulled,
      };
    const found: Record<string, Answer<unknown> | undefined> = {};
    for (const path of COMPARED) found[path] = results[at++]?.data;
    return {
      absent: null,
      reading: isReading(e.lookup),
      vitals: gotOf(found[VITALS] as Answer<Vitals> | undefined),
      affiliation: gotOf(found[AFFILIATION] as Answer<Affiliation> | undefined),
      responses: gotOf(found[RESPONSES] as Answer<Responses> | undefined),
      cycle: pulled,
      signals: gotOf(found[SIGNALS] as Answer<Signals> | undefined),
    };
  });
  const tones = useMemo(() => tonesOf(entries.map((e) => e.name)), [entries]);
  const groups = measuresOf(columns);
  const solid = SPAN_MONTHS[span];
  const n = entries.length;
  const min = 200 + n * 214;
  if (n === 0)
    return <SectionState title="Nothing to compare" text="Add two to four repositories." />;
  const sub = (title: string) =>
    title === "Is it kept?"
      ? "Who works on each one, and how many it leans on."
      : title === "Who holds the code"
        ? "How much there is, how old it is, and who holds it."
        : title === "How it ships"
          ? "Releases in a year, how far apart, and how long since the last."
          : "Issues and pull requests, from GitHub.";
  const last = groups.length - 1;
  const current = columns
    .map((c) => (c.vitals.state === "ok" ? c.vitals.data.months.at(-1)?.start : undefined))
    .find((t) => t !== undefined);
  return (
    <>
      <Section className="lg:flex-col! lg:gap-5!" label="Side by side">
        <div
          className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
          role="region"
          aria-label="The repositories"
          tabIndex={0}
        >
          <div className="grid px-2" style={{ ...grid(n), minWidth: min }}>
            <SecHead
              title="Side by side"
              sub="The same measures, counted the same way. Each repository keeps its colour."
            />
            {entries.map((e, i) => (
              <Head
                key={e.name}
                entry={e}
                column={columns[i] as Column}
                tone={tones[i] ?? "violet"}
                solid={solid}
                measure={measure}
                span={span}
              />
            ))}
          </div>
        </div>
      </Section>
      <Section className="lg:flex-col! lg:gap-5!" label="Commits a month">
        <SecHead
          title={measure === "commits" ? "Commits a month" : "People a month"}
          sub={`The last 24 months on one scale that grows tenfold at each step, so a small repository's rhythm shows beside a large one.${current ? ` ${MONTHS[new Date(current * 1000).getUTCMonth()]} so far is a hollow point.` : ""}`}
          right={
            <Segmented
              label="Measure"
              value={measure}
              onChange={setMeasure}
              options={[
                { value: "commits", label: "Commits" },
                { value: "people", label: "People" },
              ]}
            />
          }
        />
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div style={{ minWidth: 640 }}>
            <MonthLines
              entries={entries}
              columns={columns}
              tones={tones}
              measure={measure}
              solid={solid}
            />
          </div>
        </div>
      </Section>
      {groups.map((g, gi) => (
        <Section
          key={g.title}
          last={gi === last}
          className="lg:flex-col! lg:gap-5!"
          label={g.title}
        >
          <SecHead title={g.title} sub={sub(g.title)} />
          <div
            className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
            role="region"
            aria-label={g.title}
            tabIndex={0}
          >
            <div
              className="flex flex-col gap-6"
              style={{ minWidth: 200 + g.measures.length * 194 }}
            >
              <GroupTable group={g} entries={entries} tones={tones} />
              {g.title === "Who holds the code" && (
                <WhoHoldsIt entries={entries} columns={columns} tones={tones} />
              )}
            </div>
          </div>
          {gi === last && (
            <p className="m-0 flex items-center gap-2 px-2 t-small text-ink-3">
              <Info size={14} aria-hidden className="shrink-0" />
              Bars compare a column across the repositories: against the largest of the column, or
              against 100% for shares.
            </p>
          )}
        </Section>
      ))}
    </>
  );
}
