import { useState } from "react";
import { ArrowRight, Link2 } from "lucide-react";
import type { CoupledRow, Risk } from "@commitscape/data";
import { grouped, many } from "../format";
import {
  Badge,
  Col,
  fill,
  Legend,
  Meter,
  MoreLink,
  RuleV,
  Section,
  SecHead,
  SectionState,
  useChartWidth,
} from "../sheet";
import { arcLayout, arcsOf, CHAR } from "./model";
import { FolderCoupling } from "./FolderCoupling";
import { FileName, type Open } from "./parts";

const H = 238;
const BASE = 178;
const SHOWN = 4;

const stem = (path: string) => (path.split("/").at(-1) ?? path).split(".")[0] ?? path;

function Arcs({ pairs, width }: { pairs: CoupledRow[]; width: number }) {
  const { groups, arcs } = arcsOf(pairs);
  const { files, spans, scale } = arcLayout(groups, width - 36);
  const pos = new Map(files.map((r) => [r.path, 18 + r.x * scale]));
  const degree = new Map<string, number>();
  for (const a of arcs) for (const p of [a.a, a.b]) degree.set(p, (degree.get(p) ?? 0) + 1);
  const ordered = [...arcs].sort((a, b) => Number(a.across) - Number(b.across));
  return (
    <svg
      width={width}
      height={H}
      role="img"
      aria-label={`${many(arcs.length, "pair", "pairs")} of files that change together, in ${many(groups.length, "folder", "folders")}`}
      className="block"
    >
      {ordered.map((a) => {
        const xa = Math.min(pos.get(a.a) ?? 0, pos.get(a.b) ?? 0);
        const xb = Math.max(pos.get(a.a) ?? 0, pos.get(a.b) ?? 0);
        const r = (xb - xa) / 2;
        const ry = Math.min(r, BASE - 12);
        return (
          <path
            key={`${a.a}|${a.b}`}
            d={`M${xa} ${BASE} A${r} ${ry} 0 0 1 ${xb} ${BASE}`}
            fill="none"
            strokeLinecap="round"
            stroke={a.across ? fill("orange") : "var(--brand-300)"}
            strokeWidth={1 + a.degree * 5}
          >
            <title>{`${a.a} and ${a.b}: degree ${a.degree.toFixed(2)}`}</title>
          </path>
        );
      })}
      {spans.map(({ g, x0, x1, room }) => {
        const a = 18 + x0 * scale;
        const b = 18 + x1 * scale;
        const mid = (a + b) / 2;
        const fit = Math.max(3, Math.floor((room * scale) / CHAR));
        const label = g.label.length > fit ? `${g.label.slice(0, fit - 1)}…` : g.label;
        return (
          <g key={g.key}>
            <path
              d={`M${a - 9} ${BASE + 14} v5 H${b + 9} v-5`}
              stroke="var(--color-text-disabled)"
              fill="none"
            />
            <text
              x={mid}
              y={BASE + 37}
              textAnchor="middle"
              fontSize={12}
              fontWeight={500}
              fill="var(--color-text-primary)"
            >
              <title>{g.key || "The top of the repository"}</title>
              {label}
            </text>
            <text
              x={mid}
              y={BASE + 53}
              textAnchor="middle"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {many(g.files.length, "file", "files")}
            </text>
          </g>
        );
      })}
      {files.map((r) => (
        <circle
          key={r.path}
          cx={18 + r.x * scale}
          cy={BASE}
          r={4.5}
          fill={fill("slate")}
          stroke="var(--color-bg-page)"
          strokeWidth={1.5}
        >
          <title>{r.path}</title>
        </circle>
      ))}
    </svg>
  );
}

function ArcColumn({ risk }: { risk: Risk }) {
  const [ref, width] = useChartWidth<HTMLDivElement>(600);
  const pairs = [...risk.coupling, ...risk.coupling_same_folder];
  return (
    <Col className="lg:flex-[600_1_0%]">
      <SecHead
        title="What changes together"
        sub="Change Coupling between the files that change most. The thicker the arc, the higher the degree."
        right={
          <Legend
            items={[
              { label: "In one folder", colour: "var(--brand-300)", shape: "line" },
              { label: "Across folders", tone: "orange", shape: "line" },
            ]}
          />
        }
      />
      <div ref={ref} className="w-full">
        <Arcs pairs={pairs} width={width} />
      </div>
    </Col>
  );
}

function Pair({ c, opens }: { c: CoupledRow; opens: Open }) {
  const a = stem(c.first);
  const b = stem(c.second);
  return (
    <div className="flex flex-col gap-1 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <FileName path={c.first} onOpen={opens.path} />
          <Link2 size={14} aria-label="and" className="shrink-0 text-ink-3" />
          <FileName path={c.second} onOpen={opens.path} />
        </span>
        <span className="flex shrink-0 items-center gap-2.5">
          <Meter value={c.degree} max={1} tone="orange" width={56} />
          <span className="w-8 text-end t-body-m text-ink tabular-nums">{c.degree.toFixed(2)}</span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 t-small text-ink-3">
        <span>{grouped(c.together)} together</span>
        <span className="inline-flex items-center gap-1">
          {a}
          <ArrowRight size={12} aria-label="then" />
          {b}
          <span className="t-small-m text-ink-2 tabular-nums">
            {Math.round(c.second_given_first * 100)}%
          </span>
        </span>
        <span className="inline-flex items-center gap-1">
          {b}
          <ArrowRight size={12} aria-label="then" />
          {a}
          <span className="t-small-m text-ink-2 tabular-nums">
            {Math.round(c.first_given_second * 100)}%
          </span>
        </span>
      </div>
    </div>
  );
}

function AcrossColumn({ risk, opens }: { risk: Risk; opens: Open }) {
  const [all, setAll] = useState(false);
  const across = risk.coupling;
  const same = risk.coupling_same_folder;
  const rows = all ? [...across, ...same] : across.slice(0, SHOWN);
  const sameTotal = risk.lists.coupling_same_folder?.total ?? same.length;
  const left = across.length - Math.min(across.length, SHOWN);
  return (
    <Col className="lg:flex-[479_1_0%]">
      <SecHead
        title="Across folders"
        sub="Pairs nothing in the code ties together."
        right={
          across.length > 0 ? (
            <Badge tone="orange">
              {many(risk.lists.coupling?.total ?? across.length, "pair", "pairs")}
            </Badge>
          ) : undefined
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
            <Pair key={`${c.first}|${c.second}`} c={c} opens={opens} />
          ))}
        </div>
      )}
      {(left > 0 || sameTotal > 0) && (
        <div className="flex h-9 items-center justify-between border-t border-rule">
          <span className="t-small text-ink-3">
            {all
              ? `${many(across.length + same.length, "pair", "pairs")}, strong and moderate`
              : [
                  left > 0 ? `${grouped(left)} more across` : "",
                  sameTotal > 0 ? `${many(sameTotal, "pair", "pairs")} in one folder` : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
          </span>
          <MoreLink onClick={() => setAll((a) => !a)}>{all ? "Fewer" : "All pairs"}</MoreLink>
        </div>
      )}
    </Col>
  );
}

/** Change Coupling: the files that change most together as arcs grouped by folder, beside the pairs across folders that nothing in the code ties together. */
export function Coupling({ risk, opens }: { risk: Risk; opens: Open }) {
  if (risk.coupling.length + risk.coupling_same_folder.length === 0)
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
        <FolderCoupling risk={risk} />
      </>
    );
  return (
    <>
      <Section label="What changes together">
        <ArcColumn risk={risk} />
        <RuleV />
        <AcrossColumn risk={risk} opens={opens} />
      </Section>
      <FolderCoupling risk={risk} />
    </>
  );
}
