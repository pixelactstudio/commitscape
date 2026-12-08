import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Download, Search } from "lucide-react";
import { NOT_IN_REPORT, TOP_MAX, totalOf, type CodeOwners, type File as FileData, type ListPage, type OwnerShare, type Params, type PersonCommits, type Risk } from "@commitscape/data";
import { Name, Path } from "../components/Name";
import { PresenceBadge } from "../components/Presence";
import { useData, useLazyData } from "../data";
import { ICON } from "../design/tokens";
import { RiskExplain, type RiskPart } from "../explain";
import { date, duration, grouped, many, within } from "../format";
import { useGitOptional } from "../git/source";
import { Meter, Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { folderLabel, lookup, suggest, type Found } from "../risk/lookup";
import { Failed, NumberCell, NumberStrip, ScreenFrame } from "./kit";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";

const percent = (n: number) => `${Math.round(n * 100)}%`;

const ASK_FILE_AFTER_MS = 300;

const MORE = 50;

type Listed = "hotspots" | "coupling" | "departed" | "quiet" | "islands";

type Paged<K extends Listed> = { rows: Risk[K]; page: ListPage | undefined; more: (() => void) | null; loading: boolean };

/** One list of the Risk answer, with a way to ask for 50 more rows while the source holds them, up to a thousand; `extra` asks the list again with more params, such as weaker pairs. */
function usePaged<K extends Listed>(risk: Risk, name: K, asked: Params, extra?: Params): Paged<K> {
  const [top, setTop] = useState<number | null>(null);
  const want = top !== null || extra !== undefined;
  const bigger = useLazyData<Risk>(want ? "/api/risk" : null, { ...asked, list: name, ...extra, top: top ?? undefined });
  const from = want && bigger.data ? bigger.data : risk;
  const rows = from[name] ?? [];
  const page = from.lists?.[name];
  const can = page !== undefined && page.complete && rows.length < page.total && rows.length < TOP_MAX;
  return { rows, page, more: can ? () => setTop(Math.min(TOP_MAX, rows.length + MORE)) : null, loading: want && (bigger.data === null || bigger.stale) };
}

const ROLE_NAMES: Record<string, [string, string]> = { code: ["code file", "code files"], test: ["test file", "test files"], docs: ["docs file", "docs files"], ci: ["CI file", "CI files"], dependencies: ["dependency file", "dependency files"] };

/** How many rows a list shows of how many, which Roles it holds when it is filtered by them, and a button for more. */
function Shown({ paged, what }: { paged: Paged<Listed>; what: [string, string] }) {
  const { rows, page, more, loading } = paged;
  const total = page?.total ?? rows.length;
  const others = page?.by_role && page.roles ? Object.entries(page.by_role).filter(([r, n]) => n > 0 && !page.roles?.includes(r)) : [];
  if (total === 0 && others.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-5 py-3">
      <p className="m-0 type-caption">
        {rows.length < total ? `${grouped(rows.length)} of ${many(total, ...what)}` : `All ${many(total, ...what)}`}
        {page?.complete === false && rows.length < total ? "; this Shared Report holds only these" : ""}
        {others.length > 0 ? `. Left out: ${others.map(([r, n]) => many(n, ...(ROLE_NAMES[r] ?? [r, r]))).join(", ")}` : ""}
      </p>
      {more && <Button label={`Show ${Math.min(MORE, total - rows.length)} more`} variant="secondary" size="sm" isLoading={loading} onClick={more} />}
    </div>
  );
}

/** The Window a Risk answer is asked over: a Report Section reads no person or folder filter. */
function riskParams(params: Params): Params {
  return { window: params.window, from: params.from, to: params.to };
}

type Open = { person: (id: number) => void; path?: (path: string) => void };

/** What needs care in a repository: the files that change most, files that change together, code whose owners left, folders one person holds, and who knows a path. */
export function RiskScreen({ meta, route, params, go }: ScreenProps) {
  const asked = riskParams(params);
  const { data, error, stale } = useData<Risk>("/api/risk", asked);
  const reload = useReload();
  const git = useGitOptional();
  const open = openers(go, route);
  const opens: Open = { person: open.person, path: git ? (p) => open.code(p) : undefined };
  if (error || !data) {
    const missing = error === NOT_IN_REPORT;
    return <Failed words={missing ? "This Report was written before the Risk screen. Share it again with a newer commitscape to add it." : error} retry={missing ? undefined : reload} />;
  }
  const span = within(data.window);
  return (
    <ScreenFrame stale={stale}>
      <section aria-label="Risk in numbers">
        <NumberStrip>
          <NumberCell id="hotspots" value={grouped(totalOf(data, "hotspots", data.hotspots))} label="hotspots in code" note={span} />
          <NumberCell id="coupled" value={grouped(totalOf(data, "coupling", data.coupling))} label="coupled pairs across folders" note={span} />
          <NumberCell id="departed" value={grouped(totalOf(data, "departed", data.departed))} label="folders whose owners left" note="over all time" />
          <NumberCell id="quiet" value={grouped(totalOf(data, "quiet", data.quiet ?? []))} label="folders whose owners went quiet" note="over all time" />
          <NumberCell id="islands" value={grouped(totalOf(data, "islands", data.islands))} label="knowledge islands" note={span} />
        </NumberStrip>
      </section>
      <Hotspots risk={data} asked={asked} anchor={meta.anchor} span={span} opens={opens} />
      <Coupling risk={data} asked={asked} span={span} opens={opens} />
      <div className="grid items-start gap-gutter @min-[64rem]:grid-cols-2">
        <Departed risk={data} asked={asked} opens={opens} name="departed" />
        <Departed risk={data} asked={asked} opens={opens} name="quiet" />
      </div>
      <Islands risk={data} asked={asked} span={span} opens={opens} />
      <WhoKnows risk={data} asked={asked} opens={opens} />
    </ScreenFrame>
  );
}

function Table({ caption, head, children }: { caption: string; head: ReactNode; children: ReactNode }) {
  return (
    <div className="@container min-w-0 overflow-x-auto">
      <table className="w-full border-collapse text-start type-ui tnum">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{head}</tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-separator [&>tr:first-child]:border-t-0">{children}</tbody>
      </table>
    </div>
  );
}

const CELL = "px-3 py-2.5 align-middle";

function Head({ children, align = "start", className = "" }: { children: ReactNode; align?: "start" | "end"; className?: string }) {
  return (
    <th scope="col" className={`h-10 border-b border-separator px-3 py-0 type-caption font-medium whitespace-nowrap ${align === "end" ? "text-end" : "text-start"} ${className}`}>
      {children}
    </th>
  );
}
const FIRST = "py-2.5 ps-5 pe-3 align-middle text-start font-normal";
const LAST = "pe-5";

function Folder({ folder, opens }: { folder: string; opens: Open }) {
  if (folder === "") return opens.path ? <Path path={folderLabel(folder)} onOpen={() => opens.path?.("")} /> : <code className="mono type-caption">{folderLabel(folder)}</code>;
  return <Path path={folder} onOpen={opens.path} />;
}

function Owners({ owners, opens }: { owners: PersonCommits[]; opens: Open }) {
  if (owners.length === 0) return <span className="type-caption">—</span>;
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0">
      {owners.map((o) => (
        <li key={o.person.id} className="flex min-w-0 items-center gap-1.5" title={many(o.commits, "commit", "commits")}>
          <Name p={o.person} onOpen={opens.person} size={16} className="type-caption" />
        </li>
      ))}
    </ul>
  );
}

function Status({ owner }: { owner: OwnerShare }) {
  if (owner.state) return <PresenceBadge state={owner.state} last={owner.last_commit} />;
  return owner.active ? <Pill tone="quiet">active</Pill> : <Pill tone="warning">left</Pill>;
}

function Shares({ owners, opens }: { owners: OwnerShare[]; opens: Open }) {
  if (owners.length === 0) return <span className="type-caption">—</span>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {owners.map((o) => (
        <li key={o.person.id} className="flex min-w-0 items-center justify-between gap-2">
          <Name p={o.person} onOpen={opens.person} size={16} className="type-caption" />
          <span className="flex flex-none items-center gap-2">
            <span className="type-caption tnum" title={many(o.commits, "commit", "commits")}>
              {percent(o.share)}
            </span>
            <Status owner={o} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Words({ part }: { part: RiskPart }) {
  return (
    <div className="px-5 pb-5 empty:hidden">
      <RiskExplain parts={[part]} />
    </div>
  );
}

function Hotspots({ risk, asked, anchor, span, opens }: { risk: Risk; asked: Params; anchor: number; span: string; opens: Open }) {
  const paged = usePaged(risk, "hotspots", asked);
  const hotspots = paged.rows;
  const top = Math.max(1, ...hotspots.map((h) => h.score));
  return (
    <Panel title="Hotspots" description={`Code files that change often and are large, ${span}`} padding={0}>
      {hotspots.length === 0 ? (
        <Quiet>{hotspotsWhy(risk)}</Quiet>
      ) : (
        <Table
          caption="Hotspots, ranked by changes times lines"
          head={
            <>
              <Head className="ps-5">File</Head>
              <Head align="end" className="w-24">Changes</Head>
              <Head align="end" className="w-24">Lines</Head>
              <Head className="hidden w-64 @min-[48rem]:table-cell">Who changes it</Head>
              <Head align="end" className="hidden w-32 pe-5 @min-[36rem]:table-cell">Last changed</Head>
            </>
          }
        >
          {hotspots.map((h) => (
            <tr key={h.path} className="row-hover">
              <th scope="row" className={FIRST}>
                <span className="flex min-w-0 flex-col gap-1.5">
                  <span className="min-w-0 break-all">
                    <Path path={h.path} onOpen={opens.path} />
                  </span>
                  <Meter value={h.score / top} label={`${h.path}, its changes times lines against the top hotspot`} tone="neutral" className="max-w-40" />
                  <span className="@min-[48rem]:hidden">
                    <Owners owners={h.owners} opens={opens} />
                  </span>
                </span>
              </th>
              <td className={`${CELL} text-end`}>{grouped(h.churn)}</td>
              <td className={`${CELL} text-end`}>{grouped(h.lines)}</td>
              <td className={`${CELL} hidden @min-[48rem]:table-cell`}>
                <Owners owners={h.owners} opens={opens} />
              </td>
              <td className={`${CELL} ${LAST} hidden text-end type-caption @min-[36rem]:table-cell`} title={date(h.last_touched)}>
                {h.last_touched > 0 ? `${duration((anchor - h.last_touched) / 86_400)} ago` : "—"}
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Shown paged={paged} what={["code file", "code files"]} />
      <Words part="hotspots" />
    </Panel>
  );
}

function Coupling({ risk, asked, span, opens }: { risk: Risk; asked: Params; span: string; opens: Open }) {
  const [weak, setWeak] = useState(false);
  const paged = usePaged(risk, "coupling", asked, weak ? { strength: "all" } : undefined);
  const coupling = paged.rows;
  const counts = paged.page?.by_strength ?? null;
  const hidden = !weak && counts ? (counts.weak ?? 0) : 0;
  return (
    <Panel
      title="Change Coupling"
      description={`Files in different folders that change in the same commits, ${span}`}
      padding={0}
      actions={hidden > 0 || weak ? <Button label={weak ? "Hide weak pairs" : `Show ${many(hidden, "weak pair", "weak pairs")}`} variant="secondary" size="sm" isLoading={weak && paged.loading} onClick={() => setWeak(!weak)} /> : undefined}
    >
      {coupling.length === 0 ? (
        <Quiet>{couplingWhy(risk, hidden)}</Quiet>
      ) : (
        <Table
          caption="Pairs of files in different folders that change together"
          head={
            <>
              <Head className="ps-5">Files</Head>
              <Head align="end" className="w-24">Together</Head>
              <Head align="end" className="w-28">Coupling</Head>
              <Head align="end" className="hidden w-36 @min-[44rem]:table-cell">If the 1st changes</Head>
              <Head align="end" className="hidden w-36 pe-5 @min-[44rem]:table-cell">If the 2nd changes</Head>
            </>
          }
        >
          {coupling.map((c) => (
            <tr key={`${c.first}|${c.second}`} className="row-hover">
              <th scope="row" className={FIRST}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="break-all">
                    <Path path={c.first} onOpen={opens.path} />
                  </span>
                  <span className="break-all">
                    <Path path={c.second} onOpen={opens.path} />
                  </span>
                  <span className="type-caption @min-[44rem]:hidden">
                    {percent(c.second_given_first)} if the 1st changes, {percent(c.first_given_second)} if the 2nd does
                  </span>
                </span>
              </th>
              <td className={`${CELL} text-end`} title={many(c.together, "commit", "commits")}>
                {grouped(c.together)}
              </td>
              <td className={`${CELL} text-end`}>
                <span className="inline-flex flex-col items-end gap-1">
                  {percent(c.degree)}
                  {c.strength && <Pill tone={c.strength === "strong" ? "strong" : c.strength === "weak" ? "quiet" : "neutral"}>{c.strength}</Pill>}
                </span>
              </td>
              <td className={`${CELL} hidden text-end @min-[44rem]:table-cell`}>{percent(c.second_given_first)}</td>
              <td className={`${CELL} ${LAST} hidden text-end @min-[44rem]:table-cell`}>{percent(c.first_given_second)}</td>
            </tr>
          ))}
        </Table>
      )}
      <Shown paged={paged} what={["pair across folders", "pairs across folders"]} />
      <Words part="coupling" />
    </Panel>
  );
}

/** Why the Hotspots list is empty: what the Window changed, what a Hotspot needs, and a longer Window that has some. */
function hotspotsWhy(risk: Risk): string {
  const b = risk.basis;
  if (!b) return "No hotspots in this window.";
  const h = b.hotspots;
  const needs = h.least_churn !== null && h.least_lines !== null ? `at least ${Math.max(h.min_churn, h.least_churn)} changes and ${many(h.least_lines, "line", "lines")} (the top quarter of both)` : `at least ${h.min_churn} changes and to be in the top quarter by changes and lines`;
  const then = h.wider ? ` There are some ${within(h.wider)}.` : "";
  return `No hotspots: ${many(b.commits, "commit", "commits")} changed ${many(b.code_files, "code file", "code files")} here, and a hotspot needs ${needs}.${then}`;
}

/** Why the Change Coupling list is empty: what a pair needs, how many files had enough commits, and a longer Window that has pairs. */
function couplingWhy(risk: Risk, hidden: number): string {
  const b = risk.basis;
  if (!b) return "No files changed together often enough in this window.";
  const c = b.coupling;
  const weak = hidden > 0 ? ` ${many(hidden, "weak pair is", "weak pairs are")} hidden.` : "";
  const then = c.wider ? ` There are pairs ${within(c.wider)}.` : "";
  return `No pair of files changed together in ${c.support} commits with a coupling of ${percent(c.weak)} or more: ${many(c.files, "file", "files")} had ${c.support} commits here.${weak}${then}`;
}

const AWAY = {
  departed: {
    title: "Code whose owners left",
    description: "Folders mostly written by people with no commit on the default branch in the last year, over all time",
    empty: "No folder is mostly owned by people who left.",
    column: "Left",
    meter: "the share of commits by people who left",
  },
  quiet: {
    title: "Code whose owners went quiet",
    description: "Folders mostly written by people with no commit in the last 180 days (some gone a year), over all time",
    empty: "No other folder is mostly owned by people who went quiet.",
    column: "Quiet",
    meter: "the share of commits by people who went quiet or left",
  },
} as const;

function Departed({ risk, asked, opens, name }: { risk: Risk; asked: Params; opens: Open; name: "departed" | "quiet" }) {
  const paged = usePaged(risk, name, asked);
  const rows = paged.rows;
  const words = AWAY[name];
  const away = (d: (typeof rows)[number]) => (name === "departed" ? d.departed_share : d.departed_share + (d.quiet_share ?? 0));
  if (name === "quiet" && risk.quiet === undefined) return null;
  return (
    <Panel title={words.title} description={words.description} padding={0}>
      {rows.length === 0 ? (
        <Quiet>{words.empty}</Quiet>
      ) : (
        <Table
          caption={words.title}
          head={
            <>
              <Head className="ps-5">Folder</Head>
              <Head align="end" className="w-24 pe-5 @min-[36rem]:pe-3">{words.column}</Head>
              <Head align="end" className="hidden w-24 @min-[36rem]:table-cell">Lines</Head>
              <Head className="hidden pe-5 @min-[36rem]:table-cell">Owners</Head>
            </>
          }
        >
          {rows.map((d) => (
            <tr key={d.folder} className="row-hover">
              <th scope="row" className={FIRST}>
                <span className="flex min-w-0 flex-col gap-1.5">
                  <span className="break-all">
                    <Folder folder={d.folder} opens={opens} />
                  </span>
                  <span className="type-caption">
                    {many(d.commits, "commit", "commits")}
                    {(d.quiet_share ?? 0) > 0 && name === "departed" ? `, ${percent(d.quiet_share)} by people now quiet` : ""}
                    {name === "quiet" && d.departed_share > 0 ? `, ${percent(d.departed_share)} by people who left` : ""}
                    <span className="@min-[36rem]:hidden">, {many(d.lines, "line", "lines")}</span>
                  </span>
                  <span className="@min-[36rem]:hidden">
                    <Shares owners={d.owners} opens={opens} />
                  </span>
                </span>
              </th>
              <td className={`${CELL} text-end @max-[36rem]:pe-5`}>
                <span className="inline-flex w-16 flex-col items-end gap-1">
                  {percent(away(d))}
                  <Meter value={away(d)} label={`${folderLabel(d.folder)}, ${words.meter}`} tone="neutral" />
                </span>
              </td>
              <td className={`${CELL} hidden text-end @min-[36rem]:table-cell`}>{grouped(d.lines)}</td>
              <td className={`${CELL} ${LAST} hidden min-w-52 @min-[36rem]:table-cell`}>
                <Shares owners={d.owners} opens={opens} />
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Shown paged={paged} what={["folder", "folders"]} />
      {name === "departed" ? <Words part="departed" /> : <Words part="quiet" />}
    </Panel>
  );
}

function Islands({ risk, asked, span, opens }: { risk: Risk; asked: Params; span: string; opens: Open }) {
  const paged = usePaged(risk, "islands", asked);
  const islands = paged.rows;
  return (
    <Panel title="Knowledge islands" description={`Folders one person holds, ${span}`} padding={0}>
      {islands.length === 0 ? (
        <Quiet>{risk.basis?.owners.islands_wider ? `No folder is held by one Active person in this window; there are some ${within(risk.basis.owners.islands_wider)}.` : "No folder is held by one Active person in this window."}</Quiet>
      ) : (
        <Table
          caption="Knowledge islands"
          head={
            <>
              <Head className="ps-5">Folder</Head>
              <Head align="end" className="w-24">Lines</Head>
              <Head align="end" className="w-24">Commits</Head>
              <Head className="pe-5">Held by</Head>
            </>
          }
        >
          {islands.map((i) => (
            <tr key={i.folder} className="row-hover">
              <th scope="row" className={`${FIRST} break-all`}>
                <Folder folder={i.folder} opens={opens} />
              </th>
              <td className={`${CELL} text-end`}>{grouped(i.lines)}</td>
              <td className={`${CELL} text-end`}>{grouped(i.commits)}</td>
              <td className={`${CELL} ${LAST}`}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <Name p={i.owner.person} onOpen={opens.person} size={16} className="type-caption" />
                  <span className="type-caption">{percent(i.owner.share)} of its commits</span>
                </span>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Shown paged={paged} what={["folder", "folders"]} />
      <Words part="islands" />
    </Panel>
  );
}

function download(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "CODEOWNERS";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CodeOwnersButton({ asked }: { asked: Params }) {
  const owners = useData<CodeOwners>("/api/codeowners", asked);
  const text = owners.data?.text ?? null;
  const rules = owners.data ? totalOf(owners.data, "rules", owners.data.rules) : 0;
  const basis = owners.data?.basis;
  const from = basis?.fell_back ? `${many(rules, "rule", "rules")} from the whole history: this Window had too few commits` : `${many(rules, "rule", "rules")} for this Window`;
  const why = owners.error === NOT_IN_REPORT ? "This Report was written without CODEOWNERS" : (owners.error ?? (basis?.why_none ? `No rule: ${basis.why_none}` : from));
  return (
    <span className="flex max-w-md flex-wrap items-center gap-2">
      <span className="type-caption">{why}</span>
      <Button label="Download CODEOWNERS" variant="secondary" size="sm" icon={<Icon icon={Download} size="sm" />} isDisabled={text === null} onClick={() => text !== null && download(text)} />
    </span>
  );
}

function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ASK_FILE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function WhoKnows({ risk, asked, opens }: { risk: Risk; asked: Params; opens: Open }) {
  const [text, setText] = useState("");
  const found = lookup(risk, text);
  const ideas = suggest(risk, text, 6).filter((p) => p !== found?.path);
  const filePath = useSettled(found?.kind === "file" ? found.path : "");
  const file = useLazyData<FileData>(filePath ? "/api/file" : null, { ...asked, path: filePath });
  const read = found?.kind === "file" && filePath === found.path && file.data && !file.stale ? file.data : null;
  return (
    <Panel title="Who knows this path" description="Type a folder or a file to see who knows it" actions={<CodeOwnersButton asked={asked} />}>
      <div className="flex flex-col gap-2">
        <TextInput label="A folder or a file" isLabelHidden placeholder="src/parser/ or src/parser/lex.rs" value={text} onChange={setText} hasClear width="100%" autoComplete="off" startIcon={<Search size={ICON.sm} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />} />
        {ideas.length > 0 && (
          <ul aria-label="Paths named on this screen" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {ideas.map((p) => (
              <li key={p} className="min-w-0">
                <button type="button" onClick={() => setText(p)} className="plain-button row-hover mono inline-flex h-7 max-w-full items-center truncate rounded-md border border-line px-2 type-caption text-primary">
                  {p}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div role="status" aria-live="polite" className="flex min-w-0 flex-col gap-4">
        {found === null ? (
          <Quiet>Pick a path above, or type one.</Quiet>
        ) : (
          <Answer found={found} file={read} opens={opens} />
        )}
      </div>
      <RiskExplain parts={["lookup", "codeowners"]} extra="On the Site a file also shows who changes it and what changes with it; in a Shared Report it is answered from the panels above." />
    </Panel>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2.5 border-t border-separator pt-4 first:border-t-0 first:pt-0">
      <h3 className="m-0 type-eyebrow">{title}</h3>
      {children}
    </section>
  );
}

function Answer({ found, file, opens }: { found: Found; file: FileData | null; opens: Open }) {
  const holder = found.folder;
  const folderPart = holder ? (
    <Part title={found.kind === "folder" && found.exact ? "Who knows this folder" : `Nearest folder listed: ${folderLabel(holder.folder)}`}>
      <p className="m-0 type-caption">
        {many(holder.commits, "commit", "commits")}, bus factor {grouped(holder.bus_factor)}
      </p>
      <Shares owners={holder.owners} opens={opens} />
    </Part>
  ) : (
    <Part title="Who knows this folder">
      <p className="m-0 type-description">No folder above it has 10 commits in this window.</p>
    </Part>
  );
  if (found.kind === "folder") {
    return (
      <>
        <div className="flex flex-wrap items-center gap-2">
          <Folder folder={found.path} opens={opens} />
          {found.departed && <Pill tone="warning">{percent(found.departed.departed_share)} by people who left</Pill>}
          {found.island && <Pill tone="brand">knowledge island</Pill>}
        </div>
        {folderPart}
      </>
    );
  }
  const owners = file?.owners ?? found.hotspot?.owners ?? [];
  const partners = file ? file.coupled.map((c) => ({ path: c.path, words: `changes with it in ${percent(c.share)} of its commits, ${many(c.together, "commit", "commits")}` })) : found.partners.map((p) => ({ path: p.path, words: `changes with it in ${percent(p.chance)} of its commits, ${many(p.together, "commit", "commits")}` }));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-all">
          <Path path={found.path} onOpen={opens.path} />
        </span>
        {found.hotspot && <Pill tone="warning">hotspot</Pill>}
      </div>
      <Part title="Who changes it">
        {owners.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {owners.map((o) => (
              <li key={o.person.id} className="flex min-w-0 items-center justify-between gap-2">
                <Name p={o.person} onOpen={opens.person} size={16} className="type-caption" />
                <span className="flex-none type-caption tnum">{many(o.commits, "commit", "commits")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 type-description">Not known for this file here: see its folder below.</p>
        )}
      </Part>
      <Part title="Changes with">
        {partners.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {partners.map((p) => (
              <li key={p.path} className="flex min-w-0 flex-col gap-0.5">
                <span className="min-w-0 break-all">
                  <Path path={p.path} onOpen={opens.path} />
                </span>
                <span className="type-caption">{p.words}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 type-description">No file changes with it often enough to say.</p>
        )}
      </Part>
      {folderPart}
    </>
  );
}

function TableSkeleton({ rows, index }: { rows: number; index: number }) {
  return (
    <div className="flex flex-col surface" aria-hidden>
      <div className="flex flex-col gap-2 px-5 pt-5 pb-3">
        <Skeleton height={18} width={160} radius={1} index={index} />
        <Skeleton height={13} width={260} radius={1} index={index} />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-12 items-center gap-4 border-t border-separator px-5">
          <Skeleton height={14} width={`${30 + ((i * 17) % 35)}%`} radius={1} index={index + i} />
          <span className="flex-1" />
          <Skeleton height={14} width={48} radius={1} index={index + i} />
          <Skeleton height={14} width={48} radius={1} index={index + i} />
        </div>
      ))}
    </div>
  );
}

/** The Risk screen while its answer is fetched: the numbers and the panels' rows. */
export function RiskSkeleton() {
  return (
    <ScreenFrame label="Loading">
      <div className="grid grid-cols-2 overflow-hidden surface @min-[40rem]:grid-cols-4" aria-hidden>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 px-5 py-4">
            <Skeleton height={28} width={56} radius={1} index={i} />
            <Skeleton height={13} width={120} radius={1} index={i} />
            <Skeleton height={12} width={80} radius={1} index={i} />
          </div>
        ))}
      </div>
      <TableSkeleton rows={8} index={1} />
      <TableSkeleton rows={5} index={2} />
    </ScreenFrame>
  );
}
