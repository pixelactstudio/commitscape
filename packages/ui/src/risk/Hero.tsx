import { useContext, useState } from "react";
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
  Segmented,
  SkelBars,
  useChartWidth,
} from "../sheet";
import { churnTicks, churnTop, lineTicks, pct } from "./model";
import type { Open } from "./parts";
import { useIsYou } from "../story/context";
import { Tooltip } from "../charts/Tip";
import { TipContext } from "../charts/tip";
import { MousePointerClick } from "lucide-react";

const H = 292;
const GUTTER = 34;
const TOP = 30;
const BASE = H - 36;

const tick = (n: number) => (n >= 1000 ? `${n / 1000}k` : String(n));

const dotR = (fixes: number) => 3 + Math.sqrt(fixes) * 1.35;

const nameOf = (path: string) => path.split("/").at(-1) ?? path;
const folderOf = (path: string) => path.split("/").at(-2) ?? "";

function Chip({ x, y, text, anchor }: { x: number; y: number; text: string; anchor: "x" | "y" }) {
  const w = text.length * 6.4 + 10;
  const left = anchor === "y" ? x - w : x - w / 2;
  return (
    <g pointerEvents="none">
      <rect x={left} y={y - 8} width={w} height={16} rx={4} fill="var(--color-text-primary)" />
      <text
        x={left + w / 2}
        y={y + 3.5}
        textAnchor="middle"
        className="t-tick"
        fontWeight={600}
        fill="var(--color-bg-page)"
      >
        {text}
      </text>
    </g>
  );
}

type Rank = "lines" | "complexity";

function Label({
  f,
  x,
  y,
  r,
  right,
}: {
  f: FileRow;
  x: number;
  y: number;
  r: number;
  right: number;
}) {
  const w = nameOf(f.path).length * 6.6 + 6 + folderOf(f.path).length * 5.8;
  const flip = x + r + 6 + w > right;
  return (
    <text
      x={flip ? x - r - 6 : x + r + 6}
      y={y + 4}
      fontSize={12}
      textAnchor={flip ? "end" : "start"}
      pointerEvents="none"
      stroke="var(--color-bg-page)"
      strokeWidth={4}
      strokeLinejoin="round"
      paintOrder="stroke"
    >
      <tspan fontWeight={600} fill="var(--color-text-primary)">
        {nameOf(f.path)}
      </tspan>
      {folderOf(f.path) && (
        <tspan dx={5} fontSize={11} fill="var(--color-text-tertiary)">
          {folderOf(f.path)}
        </tspan>
      )}
    </text>
  );
}

function ChangeMap({
  files,
  risk,
  opens,
  width,
  rank,
}: {
  files: FileRow[];
  risk: Risk;
  opens: Open;
  width: number;
  rank: Rank;
}) {
  const isYou = useIsYou();
  const [at, setAt] = useState<string | null>(null);
  const size = (f: FileRow) => (rank === "complexity" ? (f.complexity ?? 0) : f.lines);
  const rows = files.filter((f) => f.churn > 0 && size(f) > 0);
  const right = width;
  const lo = Math.max(1, Math.min(...rows.map(size)));
  const hi = Math.max(10, ...rows.map(size)) * 1.25;
  const low = 10 ** Math.floor(Math.log10(lo));
  const lx = (l: number) =>
    GUTTER +
    6 +
    ((Math.log(Math.max(low, l)) - Math.log(low)) / (Math.log(hi) - Math.log(low))) *
      (right - GUTTER - 12);
  const top = churnTop(Math.max(4, ...rows.map((f) => f.churn)));
  const cy = (c: number) => BASE - (Math.sqrt(c) / Math.sqrt(top)) * (BASE - TOP);
  const yTicks = churnTicks(top, BASE - TOP);
  const xTicks = lineTicks(low, hi);
  const h = risk.basis.hotspots;
  const zone =
    h.least_lines !== null && h.least_churn !== null
      ? {
          x: rank === "lines" ? lx(h.least_lines) : null,
          y: cy(Math.max(h.min_churn, h.least_churn)),
        }
      : null;
  const order = new Map(risk.hotspots.map((s, i) => [s.path, i]));
  const hot = rows
    .filter((f) => f.hot)
    .sort((a, b) => (order.get(a.path) ?? 999) - (order.get(b.path) ?? 999));
  const rest = rows.filter((f) => !f.hot);
  const tip = useContext(TipContext);
  const pick = (f: FileRow) => (opens.path ? () => opens.path?.(f.path) : undefined);
  const titleOf = (f: FileRow) =>
    `${f.path}: ${grouped(f.churn)} commits, ${grouped(f.lines)} lines, ${grouped(f.fixes)} fixes${f.owner ? `, main owner ${f.owner.person.name}, ${f.owner.state}` : ""}`;
  const tipOf = (f: FileRow) => (
    <Tooltip
      title={
        <span className="mono break-all">
          {nameOf(f.path)}
          {folderOf(f.path) && <span className="text-ink-3"> · {folderOf(f.path)}</span>}
        </span>
      }
      rows={[
        { label: "Churn", value: `${grouped(f.churn)} commits`, shape: "none" },
        { label: "Lines", value: grouped(f.lines), shape: "none" },
        ...(f.complexity !== null
          ? [{ label: "Complexity", value: grouped(f.complexity), shape: "none" as const }]
          : []),
        {
          label: "Fix commits",
          value: `${grouped(f.fixes)}${f.churn > 0 ? `, ${pct(f.fixes / f.churn)}` : ""}`,
          shape: "none",
        },
        ...(f.owner
          ? [
              {
                label: "Main owner",
                value: `${isYou(f.owner.person) ? "You" : f.owner.person.name} ${pct(f.owner.share)}`,
                tone: f.owner.state,
                shape: "dot" as const,
              },
            ]
          : []),
        { label: "Authors", value: grouped(f.authors), shape: "none" },
      ]}
      hint={opens.path ? `Click to open ${nameOf(f.path)} in Code` : undefined}
    />
  );
  const marks = (f: FileRow) => ({
    onMouseMove: (e: React.MouseEvent) => {
      if (at !== f.path) setAt(f.path);
      tip.show(e, tipOf(f));
    },
    onMouseLeave: () => {
      setAt(null);
      tip.hide();
    },
    onFocus: (e: React.FocusEvent<SVGGElement>) => {
      setAt(f.path);
      const r = e.currentTarget.getBoundingClientRect();
      tip.show({ clientX: r.right, clientY: r.top + r.height / 2 }, tipOf(f));
    },
    onBlur: () => {
      setAt(null);
      tip.hide();
    },
    onClick: pick(f),
    onKeyDown: (e: React.KeyboardEvent) => {
      const go = pick(f);
      if (go && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        go();
      }
    },
  });
  const over = rows.find((f) => f.path === at) ?? null;
  return (
    <svg
      width={width}
      height={H}
      role="group"
      aria-label={`${grouped(rows.length)} code files that changed, ${grouped(hot.length)} of them Hotspots`}
      className="block overflow-visible"
    >
      <text x={0} y={12} className="t-tick" fill="var(--color-text-secondary)" fontSize={11}>
        Churn: commits that touched the file
      </text>
      {zone && zone.x === null && (
        <line
          x1={GUTTER}
          x2={right}
          y1={zone.y}
          y2={zone.y}
          stroke="var(--color-text-disabled)"
          strokeDasharray="2 3"
        />
      )}
      {zone && zone.x !== null && (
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
        {rank === "complexity" ? "Complexity of the file" : "Lines in the file"}
      </text>
      {over && (
        <g pointerEvents="none">
          <line
            x1={GUTTER}
            x2={lx(size(over))}
            y1={cy(over.churn)}
            y2={cy(over.churn)}
            stroke="var(--color-text-secondary)"
            strokeDasharray="3 3"
          />
          <line
            x1={lx(size(over))}
            x2={lx(size(over))}
            y1={cy(over.churn)}
            y2={BASE}
            stroke="var(--color-text-secondary)"
            strokeDasharray="3 3"
          />
        </g>
      )}
      <g>
        {rest.map((f) => (
          <g key={f.path} {...marks(f)} className={opens.path ? "cursor-pointer" : undefined}>
            <circle
              cx={lx(size(f))}
              cy={cy(f.churn)}
              r={at === f.path ? 4 : 2.5}
              fill={at === f.path ? "var(--color-text-secondary)" : "var(--data-past)"}
            />
          </g>
        ))}
      </g>
      {[...hot].reverse().map((f) => (
        <g
          key={f.path}
          tabIndex={0}
          role={opens.path ? "button" : "img"}
          aria-label={titleOf(f)}
          className={`outline-none focus-visible:opacity-80 ${opens.path ? "cursor-pointer" : ""}`}
          opacity={over && over.path !== f.path ? 0.45 : 1}
          {...marks(f)}
        >
          {isYou(f.owner?.person) && (
            <circle
              cx={lx(size(f))}
              cy={cy(f.churn)}
              r={dotR(f.fixes) + 3.5}
              fill="none"
              stroke="var(--data)"
              strokeWidth={1.5}
            />
          )}
          <circle
            cx={lx(size(f))}
            cy={cy(f.churn)}
            r={dotR(f.fixes) + (at === f.path ? 1.5 : 0)}
            fill={f.owner ? fill(f.owner.state) : "var(--presence-nobody)"}
            stroke={at === f.path ? "var(--color-text-primary)" : "var(--color-bg-page)"}
            strokeWidth={1.5}
          />
        </g>
      ))}
      {over && (
        <Label
          f={over}
          x={lx(size(over))}
          y={cy(over.churn)}
          r={over.hot ? dotR(over.fixes) : 4}
          right={right}
        />
      )}
      {over && (
        <>
          <Chip x={GUTTER - 2} y={cy(over.churn)} text={grouped(over.churn)} anchor="y" />
          <Chip x={lx(size(over))} y={BASE + 12} text={grouped(size(over))} anchor="x" />
        </>
      )}
    </svg>
  );
}

function MapColumn({
  asked,
  risk,
  opens,
  rank,
}: {
  asked: Params;
  risk: Risk;
  opens: Open;
  rank: Rank;
}) {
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
        <ChangeMap files={rows} risk={risk} opens={opens} width={width} rank={rank} />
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
  solo,
  rank,
  onRank,
}: {
  risk: Risk;
  asked: Params;
  opens: Open;
  busFactor: number | null;
  solo: boolean;
  rank: Rank;
  onRank: (r: Rank) => void;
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
          sub={
            solo
              ? "Every code file that changed in the Window. Yours, all of them."
              : "Every code file that changed in the Window, coloured by its main owner's Presence."
          }
          right={
            <Segmented
              label="Place and rank the files by"
              value={rank}
              onChange={onRank}
              options={[
                { value: "lines", label: "Churn × lines" },
                { value: "complexity", label: "Churn × complexity" },
              ]}
            />
          }
        />
      }
      chart={<MapColumn asked={asked} risk={risk} opens={opens} rank={rank} />}
      foot={
        <Legend
          items={
            solo
              ? [
                  { label: "Yours", tone: "brand", shape: "ring" },
                  { label: "Not a Hotspot", tone: "past", shape: "dot" },
                ]
              : [
                  { label: "Owner Active", tone: "active", shape: "dot" },
                  { label: "Quiet", tone: "quiet", shape: "dot" },
                  { label: "Gone", tone: "gone", shape: "dot" },
                  ...(yours
                    ? [{ label: "Yours", tone: "brand" as const, shape: "ring" as const }]
                    : []),
                ]
          }
        />
      }
      footRight={
        <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
          <MousePointerClick size={14} aria-hidden />
          Hover a dot for its file; the larger, the more fix commits
        </span>
      }
    />
  );
}
