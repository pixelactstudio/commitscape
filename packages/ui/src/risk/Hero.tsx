import type { FileRow, FileTable, Params, Risk } from "@commitscape/data";
import { useLazyData } from "../data";
import { compact, grouped } from "../format";
import {
  fill,
  Hero,
  Ledger,
  Legend,
  SectionState,
  SecHead,
  SkelBars,
  useChartWidth,
} from "../sheet";
import { churnTicks, lineTicks, pct, placeLabels } from "./model";
import type { Open } from "./parts";
import { useIsYou } from "../story/context";

const H = 292;
const GUTTER = 34;
const TOP = 30;
const BASE = H - 36;
const LABELLED = 8;

const tick = (n: number) => (n >= 1000 ? `${n / 1000}k` : String(n));

const dotR = (fixes: number) => 3 + Math.sqrt(fixes) * 1.35;

const nameOf = (path: string) => path.split("/").at(-1) ?? path;
const folderOf = (path: string) => path.split("/").at(-2) ?? "";

function ChangeMap({
  files,
  risk,
  opens,
  width,
}: {
  files: FileRow[];
  risk: Risk;
  opens: Open;
  width: number;
}) {
  const isYou = useIsYou();
  const rows = files.filter((f) => f.churn > 0 && f.lines > 0);
  const right = width;
  const lo = Math.max(1, Math.min(...rows.map((f) => f.lines)));
  const hi = Math.max(10, ...rows.map((f) => f.lines)) * 1.25;
  const low = 10 ** Math.floor(Math.log10(lo));
  const lx = (l: number) =>
    GUTTER +
    6 +
    ((Math.log(Math.max(low, l)) - Math.log(low)) / (Math.log(hi) - Math.log(low))) *
      (right - GUTTER - 12);
  const top = Math.max(4, ...rows.map((f) => f.churn)) * 1.12;
  const cy = (c: number) => BASE - (Math.sqrt(c) / Math.sqrt(top)) * (BASE - TOP);
  const yTicks = churnTicks(top, BASE - TOP);
  const xTicks = lineTicks(low, hi);
  const h = risk.basis.hotspots;
  const zone =
    h.least_lines !== null && h.least_churn !== null
      ? { x: lx(h.least_lines), y: cy(Math.max(h.min_churn, h.least_churn)) }
      : null;
  const order = new Map(risk.hotspots.map((s, i) => [s.path, i]));
  const hot = rows
    .filter((f) => f.hot)
    .sort((a, b) => (order.get(a.path) ?? 999) - (order.get(b.path) ?? 999));
  const rest = rows.filter((f) => !f.hot);
  const named = hot.slice(0, LABELLED);
  const sides = placeLabels(
    named.map((f) => ({
      x: lx(f.lines),
      y: cy(f.churn),
      r: dotR(f.fixes),
      w: nameOf(f.path).length * 6.6 + 6 + folderOf(f.path).length * 5.8,
    })),
    { x: GUTTER, y: TOP - 14, w: right - GUTTER, h: BASE - TOP + 14 },
  );
  const pick = (f: FileRow) => (opens.path ? () => opens.path?.(f.path) : undefined);
  const titleOf = (f: FileRow) =>
    `${f.path}\n${grouped(f.churn)} commits, ${grouped(f.lines)} lines, ${grouped(f.fixes)} fixes${f.owner ? `\nMain owner ${f.owner.person.name}, ${f.owner.state}` : ""}`;
  return (
    <svg
      width={width}
      height={H}
      role="img"
      aria-label={`${grouped(rows.length)} code files that changed, ${grouped(hot.length)} of them Hotspots`}
      className="block overflow-visible"
    >
      <text x={0} y={12} className="t-tick" fill="var(--color-text-secondary)" fontSize={11}>
        Churn: commits that touched the file
      </text>
      {zone && (
        <>
          <rect
            x={zone.x}
            y={TOP - 14}
            width={Math.max(0, right - zone.x)}
            height={Math.max(0, zone.y - TOP + 14)}
            rx={6}
            fill="var(--brand-50)"
          />
          <line
            x1={zone.x}
            x2={zone.x}
            y1={TOP - 14}
            y2={BASE}
            stroke="var(--color-text-disabled)"
            strokeDasharray="2 3"
          />
          <line
            x1={GUTTER}
            x2={right}
            y1={zone.y}
            y2={zone.y}
            stroke="var(--color-text-disabled)"
            strokeDasharray="2 3"
          />
          {width >= 520 && (
            <text
              x={right}
              y={12}
              textAnchor="end"
              fontSize={11}
              fontWeight={500}
              fill="var(--brand-700)"
            >
              Hotspots: churn and lines both in the top quarter
            </text>
          )}
        </>
      )}
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={GUTTER} x2={right} y1={cy(t)} y2={cy(t)} stroke="var(--chart-grid)" />
          <text
            x={GUTTER - 8}
            y={cy(t) + 3.5}
            textAnchor="end"
            className="t-tick"
            fill="var(--chart-tick)"
          >
            {t}
          </text>
        </g>
      ))}
      <line x1={GUTTER} x2={right} y1={BASE} y2={BASE} stroke="var(--chart-axis)" />
      {xTicks.map((t) => (
        <g key={t}>
          <line x1={lx(t)} x2={lx(t)} y1={BASE} y2={BASE + 4} stroke="var(--chart-axis)" />
          <text
            x={lx(t)}
            y={BASE + 16}
            textAnchor="middle"
            className="t-tick"
            fill="var(--chart-tick)"
          >
            {tick(t)}
          </text>
        </g>
      ))}
      <text
        x={right}
        y={BASE + 32}
        textAnchor="end"
        fontSize={11}
        fill="var(--color-text-secondary)"
      >
        Lines in the file
      </text>
      {rest.map((f) => (
        <circle
          key={f.path}
          cx={lx(f.lines)}
          cy={cy(f.churn)}
          r={2.5}
          fill="var(--data-past)"
          onClick={pick(f)}
          className={opens.path ? "cursor-pointer" : undefined}
        >
          <title>{titleOf(f)}</title>
        </circle>
      ))}
      {[...hot].reverse().map((f) => (
        <g key={f.path} onClick={pick(f)} className={opens.path ? "cursor-pointer" : undefined}>
          {isYou(f.owner?.person) && (
            <circle
              cx={lx(f.lines)}
              cy={cy(f.churn)}
              r={dotR(f.fixes) + 3.5}
              fill="none"
              stroke="var(--data)"
              strokeWidth={1.5}
            />
          )}
          <circle
            cx={lx(f.lines)}
            cy={cy(f.churn)}
            r={dotR(f.fixes)}
            fill={f.owner ? fill(f.owner.state) : "var(--presence-nobody)"}
            stroke="var(--color-bg-page)"
            strokeWidth={1.5}
          >
            <title>{titleOf(f)}</title>
          </circle>
        </g>
      ))}
      {named.map((f, i) => {
        const side = sides[i];
        if (!side) return null;
        const r = dotR(f.fixes);
        const x = lx(f.lines);
        const y = cy(f.churn) + 4;
        return side === "right" ? (
          <text key={f.path} x={x + r + 5} y={y} fontSize={12} pointerEvents="none">
            <tspan fontWeight={600} fill="var(--color-text-primary)">
              {nameOf(f.path)}
            </tspan>
            <tspan dx={5} fontSize={11} fill="var(--color-text-tertiary)">
              {folderOf(f.path)}
            </tspan>
          </text>
        ) : (
          <text
            key={f.path}
            x={x - r - 5}
            y={y}
            fontSize={12}
            textAnchor="end"
            pointerEvents="none"
          >
            <tspan fontSize={11} fill="var(--color-text-tertiary)">
              {folderOf(f.path)}
            </tspan>
            <tspan dx={5} fontWeight={600} fill="var(--color-text-primary)">
              {nameOf(f.path)}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}

function MapColumn({ asked, risk, opens }: { asked: Params; risk: Risk; opens: Open }) {
  const files = useLazyData<FileTable>("/api/files", {
    window: asked.window,
    from: asked.from,
    to: asked.to,
    list: "files",
    roles: "code",
    sort: "-churn",
    top: 300,
  });
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const rows = files.data?.files.filter((f) => f.role === "code" && f.churn > 0) ?? [];
  return (
    <div ref={ref} className="w-full">
      {files.error ? (
        <SectionState
          kind="error"
          title="The files could not be read"
          text={files.error}
          minHeight={H}
        />
      ) : !files.data ? (
        <SkelBars h={H} n={32} />
      ) : rows.length === 0 ? (
        <SectionState
          title="No code file changed"
          text="Nothing to place in this Window: pick a longer one."
          minHeight={H}
        />
      ) : (
        <ChangeMap files={rows} risk={risk} opens={opens} width={width} />
      )}
    </div>
  );
}

/** The Risk screen's hero: the Hotspots and the numbers around them, beside every changed code file placed by its lines and its churn, coloured by its main owner's Presence. */
export function RiskHero({
  risk,
  asked,
  opens,
  busFactor,
}: {
  risk: Risk;
  asked: Params;
  opens: Open;
  busFactor: number | null;
}) {
  const s = risk.summary;
  const k = s.knowledge;
  const away = k.quiet + k.gone + k.nobody;
  const five = s.concentration.find((c) => c.busiest === 5);
  const isYou = useIsYou();
  const yours = risk.hotspots.some((h) => isYou(h.owner?.person));
  return (
    <Hero
      ledger={
        <Ledger
          label="Hotspots"
          figure={grouped(s.hotspots)}
          below={
            <span className="t-small text-ink-2 text-pretty">
              {s.hotspots > 0
                ? `They are ${pct(s.hotspot_lines_share)} of the code lines and took ${pct(s.hotspot_commits_share)} of the changes.`
                : "No code file is both large and busy enough in this Window."}
            </span>
          }
          rows={[
            {
              label: "Code files changed",
              value: grouped(s.changed_files),
              aux: `of ${grouped(s.code_files)}`,
            },
            {
              label: "Busiest 5% of files",
              value: five ? pct(five.share) : "–",
              aux: "of changes",
            },
            {
              label: "Fix commits",
              value: grouped(s.fix_commits),
              aux: s.commits > 0 ? pct(s.fix_commits / s.commits) : undefined,
            },
            {
              label: "No Active owner",
              value: compact(away),
              aux: `${pct(k.lines > 0 ? away / k.lines : 0)} of lines`,
            },
            { label: "Knowledge Islands", value: grouped(s.islands) },
            {
              label: "Coupled pairs",
              value: grouped(s.coupled_pairs),
              aux:
                s.cross_folder_pairs > 0
                  ? `${grouped(s.cross_folder_pairs)} across folders`
                  : undefined,
            },
            {
              label: "Bus Factor",
              value: busFactor === null ? "–" : grouped(busFactor),
              explain: "The fewest people who made more than 80% of the Window's commits",
            },
          ]}
        />
      }
      head={
        <SecHead
          title="Where it changes most"
          sub="Every code file that changed in the Window, the Hotspots coloured by their main owner's Presence."
        />
      }
      chart={<MapColumn asked={asked} risk={risk} opens={opens} />}
      foot={
        <Legend
          items={[
            { label: "Owner Active", tone: "active", shape: "dot" },
            { label: "Quiet", tone: "quiet", shape: "dot" },
            { label: "Gone", tone: "gone", shape: "dot" },
            ...(yours ? [{ label: "Yours", tone: "brand" as const, shape: "ring" as const }] : []),
          ]}
        />
      }
      footRight={
        <span className="t-small text-ink-3">The larger the dot, the more fix commits</span>
      }
    />
  );
}
