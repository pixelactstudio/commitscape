import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Check, Copy } from "lucide-react";
import { NOT_IN_REPORT, TOP_MAX, totalOf, type Params, type ReleaseArea, type ReleasePerson, type ReleaseReport, type ReleaseRow, type Releases } from "@commitscape/data";
import { copyText } from "../clipboard";
import { Name, Path } from "../components/Name";
import { useData, useSource } from "../data";
import { Explain } from "../explain";
import { date, grouped, many } from "../format";
import { useGitOptional } from "../git/source";
import { Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { Nothing } from "../motion/Nothing";
import { baseChoices, chosenRow, hasRange, releaseAsk, UNRELEASED, unreleasedRow } from "../releases/picker";
import type { Route } from "../route";
import { folderLabel } from "../risk/lookup";
import { BarList, Failed, NumberCell, NumberStrip, ScreenFrame } from "./kit";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";

const DEFAULT_FAMILY = "~default";
const ONLY_DEFAULT = "This Report holds only each tag’s default comparison";

type Open = { person: (id: number) => void; path?: (path: string) => void };

/** The Report's tags, newest first, filtered by family and channel (stable tags of the main family by default), the Unreleased work on HEAD first, and one release against its base: who made it, the areas it changed, its Commit Kinds, and a thank-you list and release notes to copy. */
export function ReleasesScreen({ route, go }: ScreenProps) {
  const { data, error, stale } = useData<Releases>("/api/releases", { top: TOP_MAX, ...(route.family ? { family: route.family } : {}), ...(route.channel ? { channel: route.channel } : {}) });
  const reload = useReload();
  const anyPair = useSource().ranges === true;
  const git = useGitOptional();
  const open = openers(go, route);
  const opens: Open = { person: open.person, path: git ? (p) => open.code(p) : undefined };
  if (error || !data) {
    const missing = error === NOT_IN_REPORT;
    return <Failed words={missing ? "This Report was written before the Releases screen. Share it again with a newer commitscape to add it." : error} retry={missing ? undefined : reload} />;
  }
  const head = unreleasedRow(data, Number.MAX_SAFE_INTEGER);
  const rows = head ? [head, ...data.tags] : data.tags;
  const row = chosenRow(rows, route.tag);
  if (!row && (data.families ?? []).length === 0) {
    return (
      <ScreenFrame stale={stale}>
        <div className="surface">
          <Nothing compact title="No version tags yet" words="Tags named like v1.2.0 show here, each with what it brought since the tag before it." />
        </div>
      </ScreenFrame>
    );
  }
  return (
    <ScreenFrame stale={stale}>
      <div className="grid items-start gap-gutter @min-[56rem]:grid-cols-[18rem_minmax(0,1fr)]">
        <TagList data={data} rows={rows} total={totalOf(data, "tags", data.tags)} chosen={row?.name ?? ""} route={route} go={go} />
        <div className="flex min-w-0 flex-col gap-gutter">
          {row ? (
            <Suspense fallback={<DetailSkeleton />}>
              <Detail rows={rows} row={row} base={route.base} anyPair={anyPair} onBase={(base) => go({ base: base ?? undefined }, true)} opens={opens} />
            </Suspense>
          ) : (
            <div className="surface">
              <Quiet>No tag is of this family and channel.</Quiet>
            </div>
          )}
        </div>
      </div>
    </ScreenFrame>
  );
}

const familyLabel = (family: string | null) => (family === null ? "Tags without a version" : family === "" ? "Plain version tags" : family);

function Filters({ data, route, go }: { data: Releases; route: Route; go: ScreenProps["go"] }) {
  const families = [
    { value: DEFAULT_FAMILY, label: `${familyLabel(data.main_family)} (main)` },
    ...(data.families ?? []).filter((f) => f.family !== null && f.family !== data.main_family).map((f) => ({ value: f.family ?? "", label: `${familyLabel(f.family)} (${grouped(f.tags)})` })),
    { value: "all", label: "Every family" },
  ];
  const channels = [
    { value: "stable", label: "Stable" },
    { value: "pre-release", label: "Pre-releases" },
    { value: "all", label: "Every channel" },
  ];
  return (
    <div className="flex flex-wrap gap-2 px-5 pb-3">
      <Selector label="Family" size="sm" value={route.family ?? DEFAULT_FAMILY} onChange={(v: string) => go({ family: v === DEFAULT_FAMILY ? undefined : v, tag: undefined, base: undefined }, true)} options={families} width={180} />
      <Selector label="Channel" size="sm" value={route.channel ?? "stable"} onChange={(v: string) => go({ channel: v === "stable" ? undefined : v, tag: undefined, base: undefined }, true)} options={channels} width={140} />
    </div>
  );
}

function TagLine({ r }: { r: ReleaseRow }) {
  if (r.name === UNRELEASED) {
    return (
      <span className="type-caption tnum">
        {many(r.commits, "commit", "commits")}, {many(r.people, "person", "people")} {r.base ? `since ${r.base}` : "with no stable tag before"}
      </span>
    );
  }
  if (!hasRange(r)) return <span className="type-caption">No Release range</span>;
  return (
    <span className="type-caption tnum">
      {many(r.commits, "commit", "commits")}, {many(r.people, "person", "people")}
      {r.first_time > 0 && <>, {grouped(r.first_time)} new</>}
      {!r.mainline && <>, on a branch</>}
    </span>
  );
}

function TagList({ data, rows, total, chosen, route, go }: { data: Releases; rows: ReleaseRow[]; total: number; chosen: string; route: Route; go: ScreenProps["go"] }) {
  const shown = data.tags.length;
  return (
    <Panel title="Tags" description={shown < total ? `The newest ${grouped(shown)} of ${many(total, "tag", "tags")}` : `${many(total, "tag", "tags")}, newest first`} padding={0}>
      <Filters data={data} route={route} go={go} />
      <ol aria-label="Tags" className="m-0 flex max-h-[70vh] list-none flex-col overflow-y-auto border-t border-separator p-0 pb-2">
        {rows.map((r) => {
          const on = r.name === chosen;
          const head = r.name === UNRELEASED;
          return (
            <li key={r.name} className="border-t border-separator first:border-t-0">
              <button type="button" aria-current={on ? "true" : undefined} onClick={() => go({ tag: r.name, base: undefined })} className={`plain-button row-hover flex w-full flex-col gap-1 px-5 py-3 text-start ${on ? "bg-sunken" : ""}`}>
                <span className="flex min-w-0 items-center justify-between gap-2">
                  <span className={`truncate type-ui ${head ? "" : "mono"} ${on ? "font-semibold text-primary" : "text-primary"}`}>{head ? "Unreleased" : r.name}</span>
                  <span className="flex-none type-caption tnum">{head ? (data.unreleased?.days_waiting != null ? `waiting ${many(data.unreleased.days_waiting, "day", "days")}` : "") : date(r.time)}</span>
                </span>
                <TagLine r={r} />
              </button>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

function Detail({ rows, row, base, anyPair, onBase, opens }: { rows: ReleaseRow[]; row: ReleaseRow; base: string | undefined; anyPair: boolean; onBase: (base: string | null) => void; opens: Open }) {
  const ask = releaseAsk(rows, row, base, anyPair);
  const choices = baseChoices(rows, row, anyPair);
  const chosen = ask.kind === "ask" ? ask.base : null;
  const picker =
    choices.length > 0 ? (
      <Selector label="Compare with" size="sm" value={chosen ?? undefined} onChange={(v: string) => onBase(v === row.base ? null : v)} options={choices} width={200} isDisabled={!anyPair} disabledMessage={anyPair ? undefined : ONLY_DEFAULT} />
    ) : null;
  const head = (description: ReactNode) => (
    <Panel title={row.name === UNRELEASED ? "Unreleased" : <span className="mono">{row.name}</span>} description={description} actions={picker}>
      {!anyPair && hasRange(row) && <p className="m-0 type-caption">{ONLY_DEFAULT}; on the Site any earlier tag can be chosen.</p>}
    </Panel>
  );
  if (ask.kind === "none") {
    return (
      <>
        {head(`Tagged ${date(row.time)}`)}
        <div className="surface">
          <Quiet>{ask.why}.</Quiet>
        </div>
      </>
    );
  }
  if (ask.kind === "not-held") {
    return (
      <>
        {head(`Tagged ${date(row.time)}`)}
        <div className="surface">
          <Quiet>{ONLY_DEFAULT}, and {row.name} has no earlier version tag to compare with. On the Site it is shown from the start of the history.</Quiet>
        </div>
      </>
    );
  }
  return <Release key={`${ask.base ?? ""}|${row.name}`} params={ask.params} row={row} head={head} opens={opens} />;
}

function Release({ params, row, head, opens }: { params: Params; row: ReleaseRow; head: (description: ReactNode) => ReactNode; opens: Open }) {
  const { data, error } = useData<ReleaseReport>("/api/release", params);
  const reload = useReload();
  if (error === NOT_IN_REPORT) {
    return (
      <>
        {head(`Tagged ${date(row.time)}`)}
        <div className="surface">
          <Quiet>{ONLY_DEFAULT} for its 20 newest tags.</Quiet>
        </div>
      </>
    );
  }
  if (error) return <Failed words={error} retry={reload} />;
  if (!data) {
    return (
      <>
        {head(`Tagged ${date(row.time)}`)}
        <div className="surface">
          <Quiet>There is no Release range from the tag it is compared with.</Quiet>
        </div>
      </>
    );
  }
  return (
    <>
      {head(data.base ? `Since ${data.base}, ${date(data.base_time ?? 0)} to ${date(data.tag_time)}${data.tag === UNRELEASED ? ", the head" : ""}` : `From the start of the history to ${date(data.tag_time)}`)}
      <ReleaseView r={data} opens={opens} />
    </>
  );
}

function lines(added: number | null, removed: number | null): ReactNode {
  if (added === null || removed === null) return "—";
  return (
    <>
      <span className="text-added">+{grouped(added)}</span> <span className="text-removed">−{grouped(removed)}</span>
    </>
  );
}

function ReleaseView({ r, opens }: { r: ReleaseReport; opens: Open }) {
  const firsts = r.people.filter((p) => p.first_time).length;
  const kinds = r.kinds.filter((k) => k.commits > 0);
  return (
    <>
      <section aria-label="This release in numbers">
        <NumberStrip>
          <NumberCell id="commits" value={grouped(r.commits)} label="commits" note={r.merges > 0 ? `and ${many(r.merges, "merge", "merges")}` : undefined} />
          <NumberCell id="people" value={grouped(totalOf(r, "people", r.people))} label="people" note={r.bots.length > 0 ? `and ${many(r.bots.length, "bot", "bots")}` : undefined} />
          <NumberCell id="first" value={grouped(firsts)} label="first-time contributors" tone={firsts > 0 ? "brand" : undefined} />
          <NumberCell id="lines" value={lines(r.lines_added, r.lines_removed)} label="Lines Changed" note={`in ${many(r.files, "file", "files")}`} />
        </NumberStrip>
      </section>
      {(r.diverged || r.lines_note) && (
        <div className="flex flex-col gap-1 surface px-5 py-3">
          {r.diverged && (
            <Quiet>
              {r.tag} does not reach {r.base}: these are the commits it holds that {r.base} does not.
            </Quiet>
          )}
          {r.lines_note && <Quiet>{r.lines_note}.</Quiet>}
        </div>
      )}
      <div className="grid items-start gap-gutter @min-[64rem]:grid-cols-2">
        <Contributors people={r.people} bots={r.bots.map((b) => b.person.name)} opens={opens} />
        {kinds.length > 0 && (
          <Panel title="Commit Kinds" description="What the commits in this release did">
            <BarList label="Commits by kind" items={kinds.map((k) => ({ key: k.kind, label: k.kind, value: k.commits, shown: grouped(k.commits) }))} />
          </Panel>
        )}
      </div>
      <Areas areas={r.areas} opens={opens} />
      <div className="grid items-start gap-gutter @min-[64rem]:grid-cols-2">
        <Copyable title="Thank-you list" what="thank-you list" description="One sentence to end the release notes with" text={r.thanks} />
        <Copyable title="Release notes (Markdown)" what="release notes" description="The commits by kind, with the thank-you list last" text={r.notes} />
      </div>
      <Explain>
        A release is the commits its tag reaches that its base does not, merges left out. Its base is by default the stable tag of the same family with the highest version below its own that it reaches; a tag with no base
        brings every commit it reaches. A first-time contributor made no commit the base reaches. Bots are counted, never thanked. Areas are folders two levels deep; their changes are the release&apos;s commits that
        touched them.
      </Explain>
    </>
  );
}

function Contributors({ people, bots, opens }: { people: ReleasePerson[]; bots: string[]; opens: Open }) {
  return (
    <Panel title="Contributors" description="Who made this release, by commits" padding={0}>
      {people.length === 0 ? (
        <Quiet>No one but bots made a commit in this release.</Quiet>
      ) : (
        <ul aria-label="Contributors" className="m-0 flex list-none flex-col p-0 pb-2">
          {people.map((p) => (
            <li key={p.person.id} className="flex min-w-0 items-center justify-between gap-3 border-t border-separator px-5 py-2.5 first:border-t-0">
              <span className="flex min-w-0 items-center gap-2">
                <Name p={p.person} onOpen={opens.person} size={20} className="type-ui" />
                {p.first_time && <Pill tone="brand">first time</Pill>}
              </span>
              <span className="flex flex-none items-baseline gap-3 type-caption tnum">
                <span>{many(p.commits, "commit", "commits")}</span>
                <span className="hidden @min-[30rem]:inline">{lines(p.lines_added, p.lines_removed)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {bots.length > 0 && <p className="m-0 border-t border-separator px-5 py-3 type-caption">Also bots: {bots.join(", ")}</p>}
    </Panel>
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

function Areas({ areas, opens }: { areas: ReleaseArea[]; opens: Open }) {
  return (
    <Panel title="Areas changed" description="Folders two levels deep, by commits" padding={0}>
      {areas.length === 0 ? (
        <Quiet>No files changed in this release.</Quiet>
      ) : (
        <div className="@container min-w-0 overflow-x-auto pb-2">
          <table className="w-full border-collapse text-start type-ui tnum">
            <caption className="sr-only">Areas changed, by commits</caption>
            <thead>
              <tr>
                <Head className="ps-5">Folder</Head>
                <Head align="end" className="w-24">Churn</Head>
                <Head align="end" className="hidden w-20 @min-[32rem]:table-cell">Files</Head>
                <Head align="end" className="w-36 pe-5">Lines Changed</Head>
              </tr>
            </thead>
            <tbody className="[&>tr]:border-t [&>tr]:border-separator [&>tr:first-child]:border-t-0">
              {areas.map((a) => (
                <tr key={a.folder} className="row-hover">
                  <th scope="row" className="py-2.5 ps-5 pe-3 text-start align-middle font-normal break-all">
                    {a.folder === "" ? <code className="mono type-caption">{folderLabel(a.folder)}</code> : <Path path={a.folder} onOpen={opens.path} />}
                  </th>
                  <td className={`${CELL} text-end`} title={many(a.commits, "commit", "commits")}>
                    {grouped(a.commits)}
                  </td>
                  <td className={`${CELL} hidden text-end @min-[32rem]:table-cell`}>{grouped(a.files)}</td>
                  <td className={`${CELL} pe-5 text-end whitespace-nowrap`}>{lines(a.lines_added, a.lines_removed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function CopyAction({ text, what }: { text: string; what: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const press = () => {
    copyText(text).then(
      () => setState("done"),
      () => setState("failed"),
    );
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  };
  return (
    <>
      <Button label={`Copy the ${what}`} variant="secondary" size="sm" icon={<Icon icon={state === "done" ? Check : Copy} size="sm" />} onClick={press}>
        {state === "done" ? "Copied" : "Copy"}
      </Button>
      <span role="status" className="sr-only">
        {state === "done" ? `The ${what} is on the clipboard` : state === "failed" ? "Could not copy: select the text and copy it yourself" : ""}
      </span>
    </>
  );
}

function Copyable({ title, what, description, text }: { title: string; what: string; description: string; text: string }) {
  return (
    <Panel title={title} description={description} actions={<CopyAction text={text} what={what} />}>
      <pre className="m-0 max-h-96 overflow-auto rounded-md border border-line bg-sunken p-3 mono type-caption whitespace-pre-wrap text-primary">{text}</pre>
    </Panel>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-gutter" aria-hidden>
      <div className="flex flex-col gap-2 surface px-5 py-5">
        <Skeleton height={18} width={120} radius={1} index={0} />
        <Skeleton height={13} width={240} radius={1} index={0} />
      </div>
      <div className="grid grid-cols-2 overflow-hidden surface @min-[40rem]:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 px-5 py-4">
            <Skeleton height={28} width={56} radius={1} index={i} />
            <Skeleton height={13} width={120} radius={1} index={i} />
          </div>
        ))}
      </div>
      <Skeleton height={240} radius={2} index={5} />
    </div>
  );
}

/** The Releases screen while its tags are fetched: the list on the left and a release on the right. */
export function ReleasesSkeleton() {
  return (
    <ScreenFrame label="Loading">
      <div className="grid items-start gap-gutter @min-[56rem]:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex flex-col surface" aria-hidden>
          <div className="flex flex-col gap-2 px-5 pt-5 pb-3">
            <Skeleton height={18} width={120} radius={1} />
            <Skeleton height={13} width={160} radius={1} />
          </div>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-1.5 border-t border-separator px-5 py-3">
              <Skeleton height={14} width={80} radius={1} index={i} />
              <Skeleton height={12} width={150} radius={1} index={i} />
            </div>
          ))}
        </div>
        <DetailSkeleton />
      </div>
    </ScreenFrame>
  );
}
