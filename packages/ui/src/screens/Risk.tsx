import { useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Download, Search } from "lucide-react";
import { NOT_IN_REPORT, totalOf, type CodeOwners, type File as FileData, type OwnerShare, type Params, type Risk } from "@commitscape/data";
import { Name, Path } from "../components/Name";
import { PresenceBadge } from "../components/Presence";
import { useData, useLazyData } from "../data";
import { ICON } from "../design/tokens";
import { RiskExplain } from "../explain";
import { grouped, many, within } from "../format";
import { useGitOptional } from "../git/source";
import { Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { riskAsked } from "../route";
import { Coupling, tabOf } from "../risk/Coupling";
import { FilesTable, sortOf } from "../risk/Files";
import { HotspotMap, lensOf } from "../risk/HotspotMap";
import { Hotspots } from "../risk/Hotspots";
import { Away, FolderTree, Islands } from "../risk/Knowledge";
import { folderLabel, lookup, suggest, type Found } from "../risk/lookup";
import { IfLeft } from "../risk/Person";
import { OwnersFileCheck } from "../risk/OwnersFile";
import { Headline, Knowing } from "../risk/Summary";
import { useSettled, type Open } from "../risk/table";
import { RiskOverTime } from "../risk/Trend";
import { Failed, ScreenFrame } from "./kit";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";

const percent = (n: number) => `${Math.round(n * 100)}%`;

const ASK_FILE_AFTER_MS = 300;

/** Where this codebase is fragile and who can deal with it: the headline, how the changes spread, a map of Hotspots, the Hotspots, Change Coupling, who knows the code, how that moved over time, what one person holds alone, and every file. Where the screen is lives in the address. */
export function RiskScreen({ meta, route, params, go }: ScreenProps) {
  const asked = riskAsked(route, params);
  const { data, error, stale } = useData<Risk>("/api/risk", asked);
  const reload = useReload();
  const git = useGitOptional();
  const open = openers(go, route);
  const opens: Open = { person: open.person, path: git ? (p) => open.code(p) : undefined, folder: open.folder };
  if (error || !data) {
    const missing = error === NOT_IN_REPORT;
    return <Failed words={missing ? "This Report was written before the Risk screen. Share it again with a newer commitscape to add it." : error} retry={missing ? undefined : reload} />;
  }
  const span = within(data.window);
  const rank = data.rank === "complexity" ? "complexity" : "lines";
  const set = (change: Parameters<typeof go>[0]) => go(change, true);
  return (
    <ScreenFrame stale={stale}>
      <Headline risk={data} span={span} />
      <Knowing risk={data} span={span} />
      <HotspotMap asked={asked} lens={lensOf(route.lens)} onLens={(l) => set({ lens: l === "hotspot" ? undefined : l })} span={span} onFolder={open.folder} />
      <Hotspots risk={data} asked={asked} anchor={meta.anchor} span={span} opens={opens} rank={rank} onRank={(r) => set({ rank: r === "complexity" ? r : undefined, page: undefined })} page={route.page ?? 0} onPage={(p) => set({ page: p > 0 ? p : undefined })} roles={route.roles} onRoles={(r) => set({ roles: r, page: undefined })} />
      <Coupling risk={data} asked={asked} span={span} opens={opens} tab={tabOf(route.tab)} onTab={(t) => set({ tab: t === "across" ? undefined : t })} file={route.file} onFile={(f) => set({ file: f })} />
      <Away risk={data} asked={asked} opens={opens} name="departed" />
      <Away risk={data} asked={asked} opens={opens} name="quiet" />
      <Islands risk={data} asked={asked} span={span} opens={opens} />
      <FolderTree risk={data} span={span} opens={opens} />
      <RiskOverTime />
      <IfLeft asked={asked} id={route.id} onPick={(id) => set({ id })} span={span} opens={opens} />
      <FilesTable asked={asked} span={span} opens={opens} sort={sortOf(route.by)} onSort={(s) => set({ by: s === "-churn" ? undefined : s, fpage: undefined })} prefix={route.prefix} onPrefix={(p) => set({ prefix: p, fpage: undefined })} roles={route.froles} onRoles={(r) => set({ froles: r, fpage: undefined })} page={route.fpage ?? 0} onPage={(p) => set({ fpage: p > 0 ? p : undefined })} />
      <WhoKnows risk={data} asked={asked} opens={opens} />
      <OwnersFileCheck asked={asked} span={span} opens={opens} />
    </ScreenFrame>
  );
}

function Folder({ folder, opens }: { folder: string; opens: Open }) {
  if (folder === "") return opens.path ? <Path path={folderLabel(folder)} onOpen={() => opens.path?.("")} /> : <code className="mono type-caption">{folderLabel(folder)}</code>;
  return <Path path={folder} onOpen={opens.path} />;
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

function WhoKnows({ risk, asked, opens }: { risk: Risk; asked: Params; opens: Open }) {
  const [text, setText] = useState("");
  const found = lookup(risk, text);
  const ideas = suggest(risk, text, 6).filter((p) => p !== found?.path);
  const filePath = useSettled(found?.kind === "file" ? found.path : "", ASK_FILE_AFTER_MS);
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
