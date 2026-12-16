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
import { Language, Swatch, cx } from "../sheet/atoms";
import { Segmented } from "../sheet/controls";
import { GroupHead, Rows, SecHead, Section } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { SectionState, Skel } from "../sheet/states";
import { niceMax, useChartWidth } from "../sheet/chart";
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

const faded = (tone: Tone) => `color-mix(in srgb, var(--cat-${tone}) 32%, transparent)`;

function grid(n: number): CSSProperties {
  return {
    gridTemplateColumns: `minmax(150px, 200px) repeat(${n}, minmax(190px, 1fr))`,
    columnGap: 24,
  };
}

function Months({
  vitals,
  tone,
  solid,
  measure,
  name,
}: {
  vitals: Vitals;
  tone: Tone;
  solid: number;
  measure: "commits" | "people";
  name: string;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(269);
  const months = vitals.months.slice(-24);
  const H = 92;
  const top = 14;
  const bottom = H - 18;
  const max = Math.max(1, ...months.map((m) => m[measure]));
  const scale = niceMax(max, 1).top;
  const step = width / Math.max(1, months.length);
  const bw = Math.max(1.5, step - 2.5);
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={H}
        role="img"
        aria-label={`${measure === "commits" ? "Commits" : "People"} a month, ${name}`}
        className="block overflow-visible"
      >
        <line x1={0} x2={width} y1={top} y2={top} stroke="var(--chart-grid)" />
        <line x1={0} x2={width} y1={bottom} y2={bottom} stroke="var(--chart-axis)" />
        <text x={width} y={top - 4} textAnchor="end" className="t-tick" fill="var(--chart-tick)">
          {compact(scale)} a month
        </text>
        {months.map((m, i) => {
          const h = (Math.min(m[measure], scale) / scale) * (bottom - top);
          const on = i >= months.length - solid;
          return h > 0 ? (
            <rect
              key={m.start}
              x={i * step + 1.25}
              y={bottom - h}
              width={bw}
              height={h}
              rx={Math.min(2, bw / 3)}
              fill={on ? fill(tone) : faded(tone)}
            />
          ) : null;
        })}
        {months.map((m, i) => {
          const d = new Date(m.start * 1000);
          if (d.getUTCMonth() !== 0 && i !== 0) return null;
          if (i === 0 && d.getUTCMonth() !== 0 && months.length > 6) return null;
          return (
            <g key={`t${m.start}`}>
              <line
                x1={i * step}
                x2={i * step}
                y1={bottom}
                y2={bottom + 4}
                stroke="var(--chart-axis)"
              />
              <text x={i * step + 3} y={bottom + 14} className="t-tick" fill="var(--chart-tick)">
                {`${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`}
              </text>
            </g>
          );
        })}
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
      {column.absent ? (
        <div className="flex h-[92px] items-center rounded-md bg-sunken px-3 t-small text-ink-3">
          {column.absent}
        </div>
      ) : vitals ? (
        <Months vitals={vitals} tone={tone} solid={solid} measure={measure} name={entry.name} />
      ) : column.vitals.state === "loading" ? (
        <Skel h={92} />
      ) : (
        <div className="flex h-[92px] items-center rounded-md bg-sunken px-3 t-small text-ink-3">
          {column.reading ? "Reading it…" : "Not in this Report"}
        </div>
      )}
      <div className="flex items-baseline gap-1.5">
        {figure !== null ? (
          <>
            <span className="t-figure-l tabular-nums" style={{ color: fill(tone) }}>
              {grouped(figure)}
            </span>
            <span className="t-small text-ink-3">{words}</span>
          </>
        ) : (
          <Skel w={120} h={24} />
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
  const most =
    measure.flag === "gone" &&
    cell.n !== null &&
    cell.n ===
      Math.max(...measure.cells.map((c) => (c.kind === "value" && c.n !== null ? c.n : -1))) &&
    measure.cells.filter((c) => c.kind === "value" && c.n !== null).length > 1;
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span
        className={cx(
          "flex min-w-0 items-baseline gap-1.5",
          share !== null ? "w-[118px] shrink-0" : "",
        )}
      >
        <span
          className={cx(
            "truncate tabular-nums",
            cell.n === null && share === null && cell.text === "–"
              ? "t-body text-ink-4"
              : share !== null
                ? "t-body-m text-ink"
                : "t-body text-ink",
            most && "text-presence-gone-ink",
          )}
        >
          {cell.text}
        </span>
        {cell.aux && <span className="truncate t-small text-ink-3">{cell.aux}</span>}
      </span>
      {share !== null && (
        <Meter value={share} tone={most ? "gone" : tone} className="min-w-10 flex-1" />
      )}
    </span>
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
  return (
    <>
      <Section className="lg:flex-col! lg:gap-5!" label="Side by side">
        <SecHead
          title="Side by side"
          sub="The same measures for each repository, counted the same way. None is combined into a score."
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
        <div
          className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
          role="region"
          aria-label="The repositories"
          tabIndex={0}
        >
          <div className="grid px-2" style={{ ...grid(n), minWidth: min }}>
            <p className="m-0 pt-1.5 pe-2 t-small text-ink-3 text-pretty">{`${measure === "commits" ? "Commits" : "People"} a month over 24 months, each on its own scale. The Window is the solid part.`}</p>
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
      <Section last className="lg:flex-col! lg:gap-5!" label="Measure by measure">
        <div
          className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
          role="region"
          aria-label="Measure by measure"
          tabIndex={0}
        >
          <div className="flex flex-col gap-5" style={{ minWidth: min }}>
            {groups.map((g) => (
              <div key={g.title} className="flex flex-col">
                <GroupHead>{g.title}</GroupHead>
                <Rows>
                  {g.measures.map((m) => (
                    <div
                      key={m.key}
                      className="grid min-h-10 items-center px-2 py-1.5"
                      style={grid(n)}
                    >
                      <span className="t-body text-ink-2" title={m.about}>
                        {m.label}
                      </span>
                      {m.cells.map((c, i) => (
                        <CellView
                          key={entries[i]?.name ?? i}
                          cell={c}
                          measure={m}
                          i={i}
                          tone={tones[i] ?? "violet"}
                        />
                      ))}
                    </div>
                  ))}
                </Rows>
              </div>
            ))}
          </div>
        </div>
        <p className="m-0 flex items-center gap-2 px-2 t-small text-ink-3">
          <Info size={14} aria-hidden className="shrink-0" />
          Bars compare a row across the repositories: against the largest of the row, or against
          100% for shares.
        </p>
      </Section>
    </>
  );
}
