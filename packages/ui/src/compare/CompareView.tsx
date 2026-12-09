import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useQueries } from "@tanstack/react-query";
import { Crown, X } from "lucide-react";
import { isGathering, type Affiliation, type Dependencies, type MonthCount, type Responses, type Vitals } from "@commitscape/data";
import { AreaTrend, type Point } from "../charts/Trend";
import { avatarUrl } from "../components/avatar";
import { dataQuery, GATHERING_POLL_MS, type Answer } from "../data";
import { ICON } from "../design/tokens";
import { date } from "../format";
import { A } from "../kit/A";
import { absentOf, AFFILIATION, DEPS, isReading, COMPARED, gotOf, RESPONSES, rowsOf, VITALS, type Cell, type Column, type CompareEntry, type CompareRow } from "./model";

const STICKY = "sticky start-0 z-1 bg-(--surface)";

function trendPoints(months: MonthCount[]): Point[] {
  return months.map((m, i) => {
    const label = new Date(m.start * 1000).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
    return { key: String(m.start), label, title: date(m.start), tick: i === 0 || i === months.length - 1 ? label : undefined, commits: m.commits };
  });
}

function CellView({ cell, strong }: { cell: Cell; strong: boolean }) {
  if (cell.kind === "loading") return <Skeleton height={20} width={96} radius={1} />;
  if (cell.kind === "note") return <span className="type-caption text-pretty">{cell.words}</span>;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className={`inline-flex items-center gap-1.5 tnum ${strong ? "font-semibold text-primary" : "text-primary"}`}>
        {strong && <Crown size={ICON.sm} className="flex-none text-brand" aria-label="strongest" />}
        {cell.text}
      </span>
      {cell.sub && <span className="type-caption text-pretty">{cell.sub}</span>}
      {cell.months && cell.months.length > 0 && (
        <div className="pt-1">
          <AreaTrend points={trendPoints(cell.months)} series={{ key: "commits", label: "Commits", colour: "var(--brand)" }} unit="commits" height={72} plain />
        </div>
      )}
    </div>
  );
}

function Owner({ name }: { name: string }) {
  const owner = name.includes("/") ? name.split("/")[0] : null;
  if (!owner) return null;
  return <img src={avatarUrl(owner, 20)} alt="" width={20} height={20} className="size-5 flex-none rounded-md bg-muted" />;
}

function Heading({ entry, onRemove, removable }: { entry: CompareEntry; onRemove?: (name: string) => void; removable: boolean }) {
  const href = entry.href ?? (entry.lookup ? `/gh/${entry.lookup.owner}/${entry.lookup.name}` : null);
  return (
    <th scope="col" className="min-w-44 border-b border-separator px-3 py-3 text-start align-top font-normal">
      <div className="flex min-w-0 items-start gap-2">
        <Owner name={entry.name} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="type-label font-semibold break-words text-primary">
            {entry.name.includes("/") ? (
              <>
                {entry.name.slice(0, entry.name.indexOf("/") + 1)}
                <wbr />
                {entry.name.slice(entry.name.indexOf("/") + 1)}
              </>
            ) : (
              entry.name
            )}
          </span>
          {href && (
            <A href={href} className="inline-link type-caption">
              Full Report
            </A>
          )}
        </div>
        {onRemove && removable && (
          <button type="button" onClick={() => onRemove(entry.name)} aria-label={`Remove ${entry.name}`} title={`Remove ${entry.name}`} className="plain-button grid size-6 flex-none place-items-center rounded-md text-secondary hover:bg-hover hover:text-primary">
            <X size={ICON.sm} aria-hidden />
          </button>
        )}
      </div>
    </th>
  );
}

function Row({ row }: { row: CompareRow }) {
  return (
    <tr className="border-t border-separator">
      <th scope="row" className={`${STICKY} w-32 min-w-28 py-3 ps-4 pe-3 text-start align-top font-normal sm:w-52`}>
        <span className="block type-label text-primary">{row.label}</span>
        <span className="hidden type-caption text-pretty sm:block">{row.about}</span>
      </th>
      {row.cells.map((cell, i) => (
        <td key={i} className="px-3 py-3 align-top" data-strongest={row.strongest.includes(i) || undefined}>
          <CellView cell={cell} strong={row.strongest.includes(i)} />
        </td>
      ))}
    </tr>
  );
}

/** Two to four repositories side by side: Status, stars, Maintainers, Bus Factor, release rhythm, response times, code age, who does the work and 24 months of activity, each row marking its strongest without an overall winner. Each column reads its own Data Source; one without a source says why. */
export function CompareView({ entries, onRemove }: { entries: CompareEntry[]; onRemove?: (name: string) => void }) {
  const asked = entries.flatMap(({ source }) => (source ? COMPARED.map((path) => ({ source, path })) : []));
  const results = useQueries({
    queries: asked.map(({ source, path }) => ({
      ...dataQuery<unknown>(source, path, {}),
      refetchInterval: path === RESPONSES || path === DEPS ? (q: { state: { data?: Answer<unknown> } }) => (isGathering(q.state.data?.data) ? GATHERING_POLL_MS : false) : false,
    })),
  });
  let at = 0;
  const columns = entries.map((e): Column => {
    if (!e.source) return { absent: absentOf(e.lookup), vitals: { state: "loading" }, affiliation: { state: "loading" }, responses: { state: "loading" } };
    const found: Record<string, Answer<unknown> | undefined> = {};
    for (const path of COMPARED) found[path] = results[at++]?.data;
    return {
      absent: null,
      reading: isReading(e.lookup),
      vitals: gotOf(found[VITALS] as Answer<Vitals> | undefined),
      affiliation: gotOf(found[AFFILIATION] as Answer<Affiliation> | undefined),
      responses: gotOf(found[RESPONSES] as Answer<Responses> | undefined),
      deps: gotOf(found[DEPS] as Answer<Dependencies> | undefined),
    };
  });
  const rows = rowsOf(columns);
  return (
    <div className="surface max-w-full min-w-0 overflow-x-auto" role="region" aria-label="Comparison" tabIndex={0}>
      <table className="w-full border-collapse type-ui">
        <caption className="sr-only">{entries.map((e) => e.name).join(", ")} compared</caption>
        <thead>
          <tr>
            <td className={`${STICKY} border-b border-separator`} />
            {entries.map((e) => (
              <Heading key={e.name} entry={e} onRemove={onRemove} removable={entries.length > 1} />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Row key={r.key} row={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
