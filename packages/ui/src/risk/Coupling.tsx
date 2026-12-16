import { useState, type ReactNode } from "react";
import { ArrowLeftRight, FileCode2, FlaskConical, MousePointerClick } from "lucide-react";
import type { CoupledRow, Risk, RiskTrend } from "@commitscape/data";
import { grouped, many } from "../format";
import {
  Col,
  COUPLING,
  fill,
  ink,
  Legend,
  Meter,
  MoreLink,
  RuleV,
  Section,
  SecHead,
  SectionState,
  Segmented,
  tint,
  useChartWidth,
} from "../sheet";
import { arcsOf, commitsOf, networkOf, pairKind, type Coupled } from "./model";
import { FolderCoupling } from "./FolderCoupling";
import { PairTrends } from "./PairTrends";
import type { Open } from "./parts";
import { Tooltip } from "../charts/Tip";
import { useTip } from "../charts/tip";
import { useLazyData } from "../data";

const ROW = 28;
const GAP = 24;
const CHAR = 6.6;
const PAD = 14;
const SHOWN = 16;
const LISTED = 7;
const QUARTERS = 12;

const WORDS: Record<Coupled, string> = {
  folder: "In one folder",
  across: "Across folders",
  test: "Test with source",
};

const nameOf = (path: string) => path.split("/").at(-1) ?? path;
const folderOf = (path: string) => path.split("/").at(-2) ?? "";
const keyOf = (c: CoupledRow) => `${c.first}|${c.second}`;
const pctOf = (n: number) => `${Math.round(n * 100)}%`;
const fit = (text: string, room: number) => {
  const max = Math.max(6, Math.floor(room / CHAR));
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
};

function allPairs(risk: Risk): CoupledRow[] {
  const seen = new Set<string>();
  return [...risk.coupling, ...risk.coupling_same_folder]
    .filter((c) => (seen.has(keyOf(c)) ? false : (seen.add(keyOf(c)), true)))
    .sort((a, b) => b.degree - a.degree || b.together - a.together);
}

function Pill({ x, y, value, kind }: { x: number; y: number; value: number; kind: Coupled }) {
  const tone = COUPLING[kind] ?? "violet";
  const text = pctOf(value);
  const w = text.length * 6 + 10;
  return (
    <g pointerEvents="none">
      <rect x={x - w / 2} y={y - 7.5} width={w} height={15} rx={7.5} fill={tint(tone)} />
      <text
        x={x}
        y={y + 3.5}
        textAnchor="middle"
        className="t-tick"
        fontWeight={600}
        fill={ink(tone)}
      >
        {text}
      </text>
    </g>
  );
}

function Edge({ d, c, lit, dim }: { d: string; c: CoupledRow; lit: boolean; dim: boolean }) {
  const kind = pairKind(c);
  const tip = useTip()(
    <Tooltip
      title={
        <span className="mono">
          {nameOf(c.first)} ⇆ {nameOf(c.second)}
        </span>
      }
      rows={[
        {
          label: WORDS[kind],
          value: pctOf(c.degree),
          colour: fill(COUPLING[kind] ?? "violet"),
          shape: "line",
        },
        { label: "Commits together", value: grouped(c.together), shape: "none" },
      ]}
    />,
  );
  return (
    <path
      d={d}
      fill="none"
      strokeLinecap="round"
      stroke={fill(COUPLING[kind] ?? "violet")}
      strokeOpacity={dim ? 0.12 : lit ? 1 : 0.55}
      strokeWidth={lit ? 1.5 + c.degree * 2.5 : 1 + c.degree * 2}
      onMouseMove={tip.onMouseMove}
      onMouseLeave={tip.onMouseLeave}
    />
  );
}

function Network({
  pairs,
  file,
  onFile,
}: {
  pairs: CoupledRow[];
  file: string | undefined;
  onFile: (path: string | undefined) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(640);
  const picked = file ? pairs.filter((c) => c.first === file || c.second === file) : [];
  const chosen = [
    ...pairs.slice(0, SHOWN),
    ...picked.filter((c) => !pairs.slice(0, SHOWN).includes(c)),
  ];
  const { groups } = arcsOf(chosen, chosen.length);
  const { rows, height } = networkOf(groups, ROW, GAP);
  const left = Math.max(150, Math.round(width * 0.36));
  const right = Math.min(width - 150, Math.round(width * 0.62));
  const at = new Map(
    rows
      .filter((r) => r.file)
      .map((r) => [r.key, { x: r.side === 0 ? left : right, y: r.y + PAD, side: r.side }]),
  );
  const partners = new Map<string, number>();
  for (const c of chosen)
    for (const p of [c.first, c.second]) partners.set(p, (partners.get(p) ?? 0) + 1);
  const near = new Set(picked.flatMap((c) => [c.first, c.second]));
  const on = file !== undefined && at.has(file);
  const taken: { x: number; y: number }[] = [];
  const edges = [...chosen]
    .sort((a, b) => a.degree - b.degree)
    .flatMap((c) => {
      const a = at.get(c.first);
      const b = at.get(c.second);
      if (!a || !b) return [];
      let d: string;
      let mid: { x: number; y: number };
      if (a.side === b.side) {
        const bulge = (a.side === 0 ? 1 : -1) * (18 + Math.abs(a.y - b.y) * 0.45);
        d = `M${a.x} ${a.y} C${a.x + bulge} ${a.y} ${b.x + bulge} ${b.y} ${b.x} ${b.y}`;
        mid = { x: a.x + bulge * 0.75, y: (a.y + b.y) / 2 };
      } else {
        const [l, r] = a.side === 0 ? [a, b] : [b, a];
        const dx = (r.x - l.x) * 0.5;
        d = `M${l.x} ${l.y} C${l.x + dx} ${l.y} ${r.x - dx} ${r.y} ${r.x} ${r.y}`;
        mid = { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 };
      }
      const lit = on && (c.first === file || c.second === file);
      return [{ c, d, mid, lit, dim: on && !lit }];
    });
  const pills = edges
    .filter((e) => (on ? e.lit : true))
    .sort((a, b) => b.c.degree - a.c.degree)
    .filter((e) => {
      if (taken.some((t) => Math.abs(t.x - e.mid.x) < 34 && Math.abs(t.y - e.mid.y) < 15))
        return false;
      taken.push(e.mid);
      return true;
    });
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height + PAD * 2}
        role="group"
        aria-label={`${many(chosen.length, "pair", "pairs")} of files that change together, in ${many(groups.length, "folder", "folders")}. Pick a file to light up its pairs.`}
        className="block overflow-visible"
      >
        {edges.map((e) => (
          <Edge key={keyOf(e.c)} d={e.d} c={e.c} lit={e.lit} dim={e.dim} />
        ))}
        {pills.map((e) => (
          <Pill key={keyOf(e.c)} x={e.mid.x} y={e.mid.y} value={e.c.degree} kind={pairKind(e.c)} />
        ))}
        {rows.map((r) => {
          const x = r.side === 0 ? left : right;
          const y = r.y + PAD;
          if (!r.file)
            return (
              <text
                key={`h${r.key}`}
                x={r.side === 0 ? x - 6 : x + 6}
                y={y + 6}
                textAnchor={r.side === 0 ? "end" : "start"}
                className="mono"
                fontSize={11}
                fill="var(--color-text-tertiary)"
              >
                {fit(r.label, (r.side === 0 ? x : width - x) - 24)}
              </text>
            );
          return (
            <FileMark
              key={r.key}
              path={r.key}
              x={x}
              y={y}
              side={r.side}
              partners={partners.get(r.key) ?? 0}
              room={(r.side === 0 ? x : width - x) - 16}
              state={!on ? "rest" : r.key === file ? "picked" : near.has(r.key) ? "near" : "far"}
              onPick={() => onFile(r.key === file ? undefined : r.key)}
            />
          );
        })}
      </svg>
    </div>
  );
}

function FileMark({
  path,
  x,
  y,
  side,
  partners,
  room,
  state,
  onPick,
}: {
  path: string;
  x: number;
  y: number;
  side: 0 | 1;
  partners: number;
  room: number;
  state: "rest" | "picked" | "near" | "far";
  onPick: () => void;
}) {
  const tip = useTip()(
    <Tooltip
      title={<span className="mono break-all">{path}</span>}
      rows={[{ label: "Changes with", value: many(partners, "file", "files"), shape: "none" }]}
      hint={
        state === "picked" ? "Click to show every pair" : "Click to light up what changes with it"
      }
    />,
  );
  const r = state === "picked" ? 6 : Math.min(6, 2 + partners);
  const strong = state === "picked" || state === "near";
  return (
    <g
      tabIndex={0}
      role="button"
      aria-pressed={state === "picked"}
      aria-label={`${path}, changes with ${many(partners, "file", "files")}`}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
      }}
      className="cursor-pointer outline-none focus-visible:opacity-80"
      opacity={state === "far" ? 0.4 : 1}
      {...tip}
    >
      <rect
        x={side === 0 ? x - room : x - 8}
        y={y - 12}
        width={room + 8}
        height={24}
        fill="transparent"
      />
      {state === "picked" && (
        <circle
          cx={x}
          cy={y}
          r={r + 4}
          fill="none"
          stroke="var(--color-text-primary)"
          strokeWidth={1.5}
        />
      )}
      <circle
        cx={x}
        cy={y}
        r={r}
        fill={strong ? "var(--color-text-primary)" : fill("slate")}
        stroke="var(--color-bg-page)"
        strokeWidth={1.5}
      />
      <text
        x={side === 0 ? x - r - 6 : x + r + 6}
        y={y + 4}
        textAnchor={side === 0 ? "end" : "start"}
        fontSize={12}
        fontWeight={strong ? 600 : 400}
        fill={strong ? "var(--color-text-primary)" : "var(--color-text-secondary)"}
      >
        {fit(nameOf(path), room - r)}
      </text>
    </g>
  );
}

function Names({ a, b, icon }: { a: string; b: string; icon: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {icon}
      <span className="truncate t-body-m text-ink" title={a}>
        {nameOf(a)}
      </span>
      <ArrowLeftRight size={12} aria-label="and" className="shrink-0 text-ink-3" />
      <span className="truncate t-body-m text-ink" title={b}>
        {nameOf(b)}
      </span>
    </span>
  );
}

function Strength({ c }: { c: CoupledRow }) {
  return (
    <span className="flex shrink-0 items-center gap-3">
      <Meter value={c.degree} max={1} tone={COUPLING[pairKind(c)] ?? "violet"} width={48} />
      <span className="w-9 text-end t-body-m text-ink tabular-nums">{pctOf(c.degree)}</span>
    </span>
  );
}

const fileIcon = (path: string) =>
  /\.(test|spec)\.|(^|\/)tests?\//.test(path) ? (
    <FlaskConical size={14} aria-hidden className="shrink-0 text-ink-3" />
  ) : (
    <FileCode2 size={14} aria-hidden className="shrink-0 text-ink-3" />
  );

function Hint({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
      <MousePointerClick size={14} aria-hidden />
      {children}
    </span>
  );
}

function Strongest({
  risk,
  pairs,
  onFile,
}: {
  risk: Risk;
  pairs: CoupledRow[];
  onFile: (path: string) => void;
}) {
  const [scope, setScope] = useState<"all" | "across">("all");
  const across = pairs.filter((c) => c.cross_folder);
  const rows = (scope === "all" ? pairs : across).slice(0, LISTED);
  const total = risk.summary.coupled_pairs;
  const cross = risk.summary.cross_folder_pairs;
  return (
    <>
      <SecHead
        title="Strongest pairs"
        sub={`Of ${many(total, "pair", "pairs")}, ${grouped(cross)} across folders.`}
        right={
          <Segmented
            label="Which pairs"
            value={scope}
            onChange={setScope}
            options={[
              { value: "all", label: "All", count: grouped(total) },
              { value: "across", label: "Across folders", count: grouped(cross) },
            ]}
          />
        }
      />
      {rows.length === 0 ? (
        <SectionState
          kind="clear"
          title="No pair across folders"
          text="Files that change together sit in one folder."
        />
      ) : (
        <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
          {rows.map((c) => (
            <button
              key={keyOf(c)}
              type="button"
              onClick={() => onFile(c.first)}
              className="plain-button row-hover flex items-center justify-between gap-3 rounded-md py-2.5 text-start"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <Names a={c.first} b={c.second} icon={fileIcon(c.first)} />
                <span className="truncate t-small text-ink-3">
                  <span className="text-ink-2">{WORDS[pairKind(c)]}</span>
                  {"  "}
                  {grouped(c.together)} commits together
                </span>
              </span>
              <Strength c={c} />
            </button>
          ))}
        </div>
      )}
      <Hint>Select a file to light up what changes with it</Hint>
    </>
  );
}

function Partners({
  file,
  pairs,
  opens,
  onFile,
}: {
  file: string;
  pairs: CoupledRow[];
  opens: Open;
  onFile: (path: string) => void;
}) {
  const mine = pairs.filter((c) => c.first === file || c.second === file);
  const commits = commitsOf(file, mine);
  const name = nameOf(file);
  return (
    <>
      <SecHead
        title={
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="flex items-center gap-1.5">
              {fileIcon(file)}
              {name}
            </span>
            <span className="t-small font-normal text-ink-3">{folderOf(file)}</span>
          </span>
        }
        sub={`${commits === null ? "" : `${many(commits, "commit", "commits")} in the Window. `}It changes with ${many(mine.length, "file", "files")}.`}
        right={
          opens.path ? (
            <MoreLink onClick={() => opens.path?.(file)}>Open in Code</MoreLink>
          ) : undefined
        }
      />
      <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-rule">
        {mine.map((c) => {
          const other = c.first === file ? c.second : c.first;
          const mineShare = c.first === file ? c.second_given_first : c.first_given_second;
          const theirs = c.first === file ? c.first_given_second : c.second_given_first;
          return (
            <button
              key={keyOf(c)}
              type="button"
              onClick={() => onFile(other)}
              className="plain-button row-hover flex items-center justify-between gap-3 rounded-md py-2 text-start"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  {fileIcon(other)}
                  <span className="truncate t-body-m text-ink" title={other}>
                    {nameOf(other)}
                  </span>
                </span>
                <span className="truncate t-small text-ink-3">
                  <span className="text-ink-2">{WORDS[pairKind(c)]}</span>
                  {"  "}
                  {grouped(c.together)} commits together
                </span>
                <span className="truncate t-small text-ink-3">
                  in {pctOf(mineShare)} of {name} commits, {pctOf(theirs)} of its own
                </span>
              </span>
              <Strength c={c} />
            </button>
          );
        })}
      </div>
      <Hint>Select another file, or press Esc for the strongest pairs</Hint>
    </>
  );
}

function Beyond({ risk }: { risk: Risk }) {
  const trend = useLazyData<RiskTrend>("/api/risk/trend", {});
  const pairs = trend.data?.pairs ?? [];
  return (
    <Section label="Folders that change together and coupled pairs over time">
      <FolderCoupling risk={risk} />
      {pairs.length > 0 && (
        <>
          <RuleV />
          <Col className="lg:flex-[399_1_0%]">
            <PairTrends pairs={pairs} quarters={QUARTERS} />
          </Col>
        </>
      )}
    </Section>
  );
}

/** Change Coupling: the files that change together most as a network across the full column, folders split between two sides with each pair's strength on its line, beside the strongest pairs or, once a file is picked, the files that change with it. */
export function Coupling({
  risk,
  opens,
  file,
  onFile,
}: {
  risk: Risk;
  opens: Open;
  file: string | undefined;
  onFile: (path: string | undefined) => void;
}) {
  const pairs = allPairs(risk);
  if (pairs.length === 0)
    return (
      <>
        <Section label="What changes together">
          <Col className="flex-1">
            <SecHead
              title="What changes together"
              sub="Change Coupling between the files that change most."
            />
            <SectionState
              title="No files change together"
              text={`No two code files changed in ${risk.basis.coupling.support} or more of the same commits in this Window.`}
            />
          </Col>
        </Section>
        <Beyond risk={risk} />
      </>
    );
  const known = file !== undefined && pairs.some((c) => c.first === file || c.second === file);
  return (
    <>
      <Section label="What changes together">
        <Col className="lg:flex-[640_1_0%]">
          <SecHead
            title="What changes together"
            sub="Change Coupling between the files that change most: the thicker the line, the more often they change in one commit."
            right={
              <Legend
                items={[
                  { label: WORDS.folder, tone: COUPLING.folder, shape: "line" },
                  { label: WORDS.across, tone: COUPLING.across, shape: "line" },
                  { label: WORDS.test, tone: COUPLING.test, shape: "line" },
                ]}
              />
            }
          />
          <Network pairs={pairs} file={known ? file : undefined} onFile={onFile} />
        </Col>
        <RuleV />
        <Col className="lg:flex-[399_1_0%]">
          {known && file ? (
            <Partners file={file} pairs={pairs} opens={opens} onFile={onFile} />
          ) : (
            <Strongest risk={risk} pairs={pairs} onFile={onFile} />
          )}
        </Col>
      </Section>
      <Beyond risk={risk} />
    </>
  );
}
