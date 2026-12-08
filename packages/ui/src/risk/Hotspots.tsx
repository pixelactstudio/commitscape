import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import type { FileTable, Params, Risk } from "@commitscape/data";
import { TipCard } from "../charts/Tip";
import { Path } from "../components/Name";
import { useLazyData } from "../data";
import { RiskExplain } from "../explain";
import { compact, date, duration, grouped, many, within } from "../format";
import { Meter, Panel } from "../kit/layout";
import { Quiet } from "../kit/primitives";
import { percent, Scatter, Sparkline, STATE_WORDS } from "./charts";
import { CELL, FIRST, Head, LAST, Owner, Pager, RolePicker, Table, usePage, type Open } from "./table";

const HOT_PAGE = 50;

const STEP_WORDS: Record<string, string> = { month: "month", quarter: "quarter", year: "year" };

/** Changed files as dots, Churn against complexity or lines, so the Hotspots show where they sit among the rest. */
export function HotspotScatter({ asked, rank, span, opens }: { asked: Params; rank: "lines" | "complexity"; span: string; opens: Open }) {
  const files = useLazyData<FileTable>("/api/files", { window: asked.window, from: asked.from, to: asked.to, list: "files", roles: "code", sort: "-churn", top: 300 });
  const rows = (files.data?.files ?? []).filter((f) => f.role === "code" && f.churn > 0 && (rank === "lines" || (f.complexity ?? 0) > 0));
  const y = (f: (typeof rows)[number]) => (rank === "complexity" ? (f.complexity ?? 0) : f.lines);
  const yLabel = rank === "complexity" ? "Complexity (indent levels in the file)" : "Lines at HEAD";
  if (files.error) return <p className="m-0 px-5 type-caption">{files.error}</p>;
  if (!files.data) return <Skeleton height={260} />;
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 px-5">
      <Scatter
        label={`The ${grouped(rows.length)} most changed code files ${span}: changes against ${rank === "complexity" ? "complexity" : "lines"}`}
        xLabel={`Changes ${span}`}
        yLabel={yLabel}
        dots={rows.map((f) => ({
          key: f.path,
          x: f.churn,
          y: y(f),
          size: f.lines,
          hot: f.hot,
          onPick: opens.path ? () => opens.path?.(f.path) : undefined,
          tip: (
            <TipCard
              kicker={f.hot ? "Hotspot" : "Code file"}
              title={f.path}
              mono
              value={grouped(f.churn)}
              unit={`changes ${span}`}
              rows={[
                { label: "Lines", value: grouped(f.lines) },
                { label: "Complexity", value: f.complexity === null ? "—" : `${grouped(f.complexity)} (${f.complexity_mean ?? 0} a line)` },
                { label: "Fix commits", value: grouped(f.fixes) },
                { label: "Authors", value: grouped(f.authors) },
                { label: "Main owner", value: f.owner ? `${f.owner.person.name}, ${STATE_WORDS[f.owner.state]}` : "—" },
              ]}
            />
          ),
        }))}
      />
      <p className="m-0 type-caption">
        The {many(rows.length, "code file", "code files")} changed most {span}
        {files.data.lists.files && files.data.lists.files.total > rows.length ? ` (of ${grouped(files.data.lists.files.total)})` : ""}, dot size by lines. Both axes are logarithmic.
      </p>
    </div>
  );
}

/** The Hotspots: a scatter of changed files, then the ranked table with each file's changes over time, authors, fixes and owner, paged and filtered by Role. */
export function Hotspots({ risk, asked, anchor, span, opens, rank, onRank, page, onPage, roles, onRoles }: { risk: Risk; asked: Params; anchor: number; span: string; opens: Open; rank: "lines" | "complexity"; onRank: (r: "lines" | "complexity") => void; page: number; onPage: (p: number) => void; roles: string | undefined; onRoles: (r: string | undefined) => void }) {
  const got = usePage("/api/risk", risk, asked, "hotspots", page, { roles }, HOT_PAGE);
  const data = got.data ?? risk;
  const rows = data.hotspots;
  const list = data.lists?.hotspots;
  const key = rank === "complexity" ? "complexity_score" : "score";
  const top = Math.max(1, ...rows.map((h) => h[key]));
  const step = STEP_WORDS[risk.periods.step] ?? risk.periods.step;
  const starts = risk.periods.starts;
  return (
    <Panel
      title="Hotspots"
      description={`Code files that change often and are ${rank === "complexity" ? "complex" : "large"}, ${span}`}
      padding={0}
      actions={
        <span className="flex flex-wrap items-center gap-2">
          <SegmentedControl label="Rank Hotspots by" size="sm" value={rank} onChange={(v) => onRank(v === "complexity" ? "complexity" : "lines")}>
            <SegmentedControlItem value="lines" label="Changes × lines" />
            <SegmentedControlItem value="complexity" label="Changes × complexity" />
          </SegmentedControl>
          <RolePicker value={roles} onChange={onRoles} placeholder="Code" />
        </span>
      }
    >
      <HotspotScatter asked={asked} rank={rank} span={span} opens={opens} />
      {rows.length === 0 ? (
        <Quiet>{page > 0 ? "No more Hotspots." : hotspotsWhy(risk)}</Quiet>
      ) : (
        <Table
          caption={`Hotspots, ranked by changes times ${rank}`}
          head={
            <>
              <Head className="ps-5">File</Head>
              <Head className="w-28">{`Changes by ${step}`}</Head>
              <Head align="end" className="w-20">Changes</Head>
              <Head align="end" className="w-20">Lines</Head>
              <Head align="end" className="w-24">Complexity</Head>
              <Head align="end" className="w-16">Authors</Head>
              <Head align="end" className="w-16">Fixes</Head>
              <Head className="pe-5 @min-[76rem]:pe-3">Main owner {span}</Head>
              <Head align="end" className="hidden w-28 pe-5 @min-[76rem]:table-cell">Last changed</Head>
            </>
          }
        >
          {rows.map((h) => (
            <tr key={h.path} className="row-hover">
              <th scope="row" className={FIRST}>
                <span className="flex min-w-48 flex-col gap-1.5">
                  <span className="flex max-w-[16rem] min-w-0 @min-[80rem]:max-w-[28rem]" title={h.path}>
                    <Path path={h.path} onOpen={opens.path} />
                  </span>
                  <Meter value={h[key] / top} label={`${h.path}, its changes times ${rank} against the top row`} tone="neutral" className="max-w-40" />
                </span>
              </th>
              <td className={CELL}>
                <Sparkline values={h.churn_by} label={`${h.path}: changes by ${step} from ${starts[0] ? date(starts[0]) : ""}: ${h.churn_by.join(", ")}`} />
              </td>
              <td className={`${CELL} text-end`}>{grouped(h.churn)}</td>
              <td className={`${CELL} text-end`} title={h.net_lines === null ? undefined : `${h.net_lines >= 0 ? "+" : ""}${grouped(h.net_lines)} lines net ${span}`}>
                {grouped(h.lines)}
              </td>
              <td className={`${CELL} text-end`} title={`${grouped(h.complexity)} indent levels in all`}>
                {compact(h.complexity)}
                <span className="block type-caption">{h.complexity_mean} a line</span>
              </td>
              <td className={`${CELL} text-end`}>{grouped(h.authors)}</td>
              <td className={`${CELL} text-end`} title={`${percent(h.churn ? h.fixes / h.churn : 0)} of its changes`}>
                {grouped(h.fixes)}
              </td>
              <td className={`${CELL} ${LAST} @min-[76rem]:pe-3`}>
                <Owner owner={h.owner} opens={opens} />
              </td>
              <td className={`${CELL} ${LAST} hidden text-end type-caption @min-[76rem]:table-cell`} title={date(h.last_touched)}>
                {h.last_touched > 0 ? `${duration((anchor - h.last_touched) / 86_400)} ago` : "—"}
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Pager page={page} size={HOT_PAGE} shown={rows.length} list={list} what={["hotspot", "hotspots"]} onPage={onPage} loading={got.loading} />
      <div className="px-5 pb-5 empty:hidden">
        <RiskExplain parts={["hotspots"]} />
      </div>
    </Panel>
  );
}

/** Why the Hotspots list is empty: what the Window changed, what a Hotspot needs, and a longer Window that has some. */
export function hotspotsWhy(risk: Risk): string {
  const b = risk.basis;
  if (!b) return "No hotspots in this window.";
  const h = b.hotspots;
  const needs = h.least_churn !== null && h.least_lines !== null ? `at least ${Math.max(h.min_churn, h.least_churn)} changes and ${many(h.least_lines, "line", "lines")} (the top quarter of both)` : `at least ${h.min_churn} changes and to be in the top quarter by changes and lines`;
  const then = h.wider ? ` There are some ${within(h.wider)}.` : "";
  return `No hotspots: ${many(b.commits, "commit", "commits")} changed ${many(b.code_files, "code file", "code files")} here, and a hotspot needs ${needs}.${then}`;
}
