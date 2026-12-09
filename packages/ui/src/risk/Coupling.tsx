import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { X } from "lucide-react";
import { NOT_IN_REPORT, type CoupledRow, type File as FileData, type Params, type Risk } from "@commitscape/data";
import { Path } from "../components/Name";
import { useLazyData } from "../data";
import { RiskExplain } from "../explain";
import { grouped, many, within } from "../format";
import { Meter, Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { percent } from "./charts";
import { lookup } from "./lookup";
import { CELL, FIRST, Head, LAST, Pager, Table, usePage, type Open } from "./table";

export type CouplingTab = "across" | "same" | "groups" | "files";

export function tabOf(text: string | undefined): CouplingTab {
  return text === "same" || text === "groups" || text === "files" ? text : "across";
}

const LIST: Record<CouplingTab, { name: string; size: number }> = {
  across: { name: "coupling", size: 50 },
  same: { name: "coupling_same_folder", size: 50 },
  groups: { name: "groups", size: 30 },
  files: { name: "coupled_files", size: 30 },
};

const KIND_WORDS: Record<CoupledRow["kind"], string> = { test_with_source: "test with its source", same_group: "one group", pair: "pair" };

function StrengthPill({ strength }: { strength: CoupledRow["strength"] }) {
  return <Pill tone={strength === "strong" ? "strong" : strength === "weak" ? "quiet" : "neutral"}>{strength}</Pill>;
}

function FileButton({ path, onPick, picked }: { path: string; onPick: (p: string) => void; picked: boolean }) {
  return (
    <button type="button" onClick={() => onPick(path)} aria-pressed={picked} title="Show what this file changes with" className={`plain-button mono inline-link hit min-w-0 text-start type-caption break-all ${picked ? "font-semibold text-primary" : ""}`}>
      {path}
    </button>
  );
}

/** Change Coupling: pairs across folders first, then pairs in one folder, groups of files that always move together, and the files coupled to the most others; picking a file shows what it changes with. */
export function Coupling({ risk, asked, span, opens, tab, onTab, file, onFile }: { risk: Risk; asked: Params; span: string; opens: Open; tab: CouplingTab; onTab: (t: CouplingTab) => void; file: string | undefined; onFile: (p: string | undefined) => void }) {
  const [weak, setWeak] = useState(false);
  const [page, setPage] = useState(0);
  const spec = LIST[tab];
  const pairs = tab === "across" || tab === "same";
  const got = usePage("/api/risk", risk, asked, spec.name, page, { strength: pairs && weak ? "all" : undefined }, spec.size);
  const data = got.data ?? risk;
  const list = data.lists?.[spec.name];
  const counts = list?.by_strength ?? null;
  const hidden = pairs && !weak && counts ? (counts.weak ?? 0) : 0;
  const s = risk.summary;
  const total = (name: string, fallback: number) => risk.lists?.[name]?.total ?? fallback;
  const go = (t: CouplingTab) => {
    setPage(0);
    onTab(t);
  };
  const shown = tab === "across" ? data.coupling : tab === "same" ? data.coupling_same_folder : tab === "groups" ? data.groups : data.coupled_files;
  return (
    <Panel
      title="Change Coupling"
      description={`Files that change in the same commits, ${span}. Across folders first: those are the surprising ones`}
      padding={0}
      actions={pairs && (hidden > 0 || weak) ? <Button label={weak ? "Hide weak pairs" : `Show ${many(hidden, "weak pair", "weak pairs")}`} variant="secondary" size="sm" isLoading={weak && got.loading} onClick={() => setWeak(!weak)} /> : undefined}
    >
      <div className="px-5">
        <SegmentedControl label="Which coupling" size="sm" value={tab} onChange={(v) => go(tabOf(v))}>
          <SegmentedControlItem value="across" label={`Across folders (${grouped(total("coupling", s.cross_folder_pairs))})`} />
          <SegmentedControlItem value="same" label={`In one folder (${grouped(total("coupling_same_folder", s.same_folder_pairs))})`} />
          <SegmentedControlItem value="groups" label={`Groups (${grouped(total("groups", s.groups))})`} />
          <SegmentedControlItem value="files" label={`Most coupled files (${grouped(total("coupled_files", risk.coupled_files.length))})`} />
        </SegmentedControl>
      </div>
      <div className={`grid items-start ${file ? "@min-[64rem]:grid-cols-[minmax(0,1fr)_22rem]" : ""}`}>
        <div className="min-w-0">
          {shown.length === 0 ? (
            <Quiet>{page > 0 ? "No more rows." : pairs ? couplingWhy(risk, hidden) : tab === "groups" ? "No three or more code files all change together here." : "No code file is coupled to another here."}</Quiet>
          ) : tab === "groups" ? (
            <Groups risk={data} file={file} onFile={onFile} />
          ) : tab === "files" ? (
            <Most risk={data} file={file} onFile={onFile} />
          ) : (
            <Pairs rows={tab === "across" ? data.coupling : data.coupling_same_folder} file={file} onFile={onFile} />
          )}
          <Pager page={page} size={spec.size} shown={shown.length} list={list} what={pairs ? ["pair", "pairs"] : tab === "groups" ? ["group", "groups"] : ["file", "files"]} onPage={setPage} loading={got.loading} />
        </div>
        {file && <Partners risk={risk} asked={asked} path={file} span={span} opens={opens} onFile={onFile} />}
      </div>
      <div className="px-5 pb-5 empty:hidden">
        <RiskExplain parts={["coupling"]} />
      </div>
    </Panel>
  );
}

function Pairs({ rows, file, onFile }: { rows: CoupledRow[]; file: string | undefined; onFile: (p: string) => void }) {
  return (
    <Table
      caption="Pairs of files that change together"
      head={
        <>
          <Head className="ps-5">Files</Head>
          <Head align="end" className="w-20">Together</Head>
          <Head className="w-36">Coupling</Head>
          <Head align="end" className="hidden w-28 @min-[44rem]:table-cell">If the 1st changes</Head>
          <Head align="end" className="hidden w-28 pe-5 @min-[44rem]:table-cell">If the 2nd changes</Head>
        </>
      }
    >
      {rows.map((c) => (
        <tr key={`${c.first}|${c.second}`} className="row-hover">
          <th scope="row" className={FIRST}>
            <span className="flex min-w-0 flex-col items-start gap-0.5">
              <FileButton path={c.first} onPick={onFile} picked={file === c.first} />
              <FileButton path={c.second} onPick={onFile} picked={file === c.second} />
              {c.kind !== "pair" && <span className="type-caption">{KIND_WORDS[c.kind]}</span>}
            </span>
          </th>
          <td className={`${CELL} text-end`} title={many(c.together, "commit", "commits")}>
            {grouped(c.together)}
          </td>
          <td className={CELL}>
            <span className="flex flex-col gap-1">
              <span className="flex items-center justify-between gap-2">
                <span className="tnum">{percent(c.degree)}</span>
                <StrengthPill strength={c.strength} />
              </span>
              <Meter value={c.degree} label={`${c.first} and ${c.second}, coupling`} tone="neutral" />
            </span>
          </td>
          <td className={`${CELL} hidden text-end @min-[44rem]:table-cell`}>{percent(c.second_given_first)}</td>
          <td className={`${CELL} ${LAST} hidden text-end @min-[44rem]:table-cell`}>{percent(c.first_given_second)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Groups({ risk, file, onFile }: { risk: Risk; file: string | undefined; onFile: (p: string) => void }) {
  return (
    <Table
      caption="Groups of files that all change together"
      head={
        <>
          <Head className="ps-5">Files</Head>
          <Head align="end" className="w-28">All together</Head>
          <Head align="end" className="w-28 pe-5">Weakest pair</Head>
        </>
      }
    >
      {risk.groups.map((g) => (
        <tr key={`${g.folder}|${g.files[0] ?? ""}`} className="row-hover">
          <th scope="row" className={FIRST}>
            <span className="flex min-w-0 flex-col items-start gap-0.5">
              <span className="type-caption">
                {many(g.file_count, "file", "files")} in <span className="mono">{g.folder || "(root)"}</span>
              </span>
              {g.files.map((f) => (
                <FileButton key={f} path={f} onPick={onFile} picked={file === f} />
              ))}
              {g.file_count > g.files.length && <span className="type-caption">and {grouped(g.file_count - g.files.length)} more</span>}
            </span>
          </th>
          <td className={`${CELL} text-end`} title={`${grouped(g.together)} of ${many(g.commits, "commit", "commits")} touching any of them`}>
            {grouped(g.together)}
            <span className="block type-caption">of {grouped(g.commits)}</span>
          </td>
          <td className={`${CELL} ${LAST} text-end`}>{percent(g.degree)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Most({ risk, file, onFile }: { risk: Risk; file: string | undefined; onFile: (p: string) => void }) {
  const most = Math.max(1, ...risk.coupled_files.map((c) => c.partners));
  return (
    <Table
      caption="Files coupled to the most other files"
      head={
        <>
          <Head className="ps-5">File</Head>
          <Head className="w-40">Partners</Head>
          <Head align="end" className="w-24">Strong</Head>
          <Head align="end" className="w-28">Across folders</Head>
          <Head className="hidden pe-5 @min-[48rem]:table-cell">Strongest partner</Head>
        </>
      }
    >
      {risk.coupled_files.map((c) => (
        <tr key={c.path} className="row-hover">
          <th scope="row" className={FIRST}>
            <FileButton path={c.path} onPick={onFile} picked={file === c.path} />
          </th>
          <td className={CELL}>
            <span className="flex flex-col gap-1">
              <span className="tnum">{grouped(c.partners)}</span>
              <Meter value={c.partners / most} label={`${c.path}, partners`} tone="neutral" />
            </span>
          </td>
          <td className={`${CELL} text-end`}>{grouped(c.strong)}</td>
          <td className={`${CELL} text-end`}>{grouped(c.cross_folder)}</td>
          <td className={`${CELL} ${LAST} hidden @min-[48rem]:table-cell`}>
            <span className="flex min-w-0 flex-col items-start gap-0.5">
              <FileButton path={c.strongest} onPick={onFile} picked={file === c.strongest} />
              <span className="type-caption">
                {percent(c.strongest_degree)}, {many(c.strongest_together, "commit", "commits")} together
              </span>
            </span>
          </td>
        </tr>
      ))}
    </Table>
  );
}

/** What one file changes with: on the Site from its own commits, in a Shared Report from the pairs listed. */
function Partners({ risk, asked, path, span, opens, onFile }: { risk: Risk; asked: Params; path: string; span: string; opens: Open; onFile: (p: string | undefined) => void }) {
  const file = useLazyData<FileData>("/api/file", { window: asked.window, from: asked.from, to: asked.to, path });
  const held = file.error === NOT_IN_REPORT || (file.error !== null && file.data === null);
  const found = lookup(risk, path);
  const rows = file.data && !file.stale ? file.data.coupled.map((c) => ({ path: c.path, share: c.share, together: c.together, strength: c.strength as CoupledRow["strength"] | null })) : held && found?.kind === "file" ? found.partners.map((p) => ({ path: p.path, share: p.chance, together: p.together, strength: null })) : [];
  const loading = !held && (file.data === null || file.stale);
  return (
    <aside aria-label={`What ${path} changes with`} className="m-3 flex min-w-0 flex-col gap-3 rounded-lg border border-line p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="type-eyebrow">Changes with</span>
          <span className="min-w-0 break-all">
            <Path path={path} onOpen={opens.path} />
          </span>
          <span className="type-caption">{file.data && !file.stale ? `${many(file.data.coupled_commits, "commit", "commits")} of it ${span}` : held ? "From the pairs listed above" : ""}</span>
        </span>
        <IconButton label="Close" variant="ghost" size="sm" icon={<X size={14} />} onClick={() => onFile(undefined)} />
      </div>
      {loading ? (
        <p className="m-0 type-caption">Reading its commits…</p>
      ) : rows.length === 0 ? (
        <p className="m-0 type-caption">No file changes with it in 15% of its commits {span}.</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((r) => (
            <li key={r.path} className="flex min-w-0 flex-col gap-1">
              <FileButton path={r.path} onPick={(p) => onFile(p)} picked={false} />
              <span className="flex items-center gap-2">
                <Meter value={r.share} label={`${r.path}, share of its commits`} tone="brand" className="max-w-32" />
                <span className="type-caption tnum">
                  {percent(r.share)} of its commits, {grouped(r.together)}
                </span>
                {r.strength && <StrengthPill strength={r.strength} />}
              </span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

/** Why the Change Coupling list is empty: what a pair needs, how many files had enough commits, and a longer Window that has pairs. */
export function couplingWhy(risk: Risk, hidden: number): string {
  const b = risk.basis;
  if (!b) return "No files changed together often enough in this window.";
  const c = b.coupling;
  const weak = hidden > 0 ? ` ${many(hidden, "weak pair is", "weak pairs are")} hidden.` : "";
  const then = c.wider ? ` There are pairs ${within(c.wider)}.` : "";
  return `No pair of files changed together in ${c.support} commits with a coupling of ${percent(c.weak)} or more: ${many(c.files, "file", "files")} had ${c.support} commits here.${weak}${then}`;
}
