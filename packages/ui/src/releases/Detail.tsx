import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Check, Copy, ExternalLink } from "lucide-react";
import { NOT_IN_REPORT, totalOf, type GitHubRelease, type HostedRelease, type HostedReleaseRow, type Params, type ReleaseArea, type ReleasePerson, type ReleaseRow } from "@commitscape/data";
import { copyText } from "../clipboard";
import { Name, Path } from "../components/Name";
import { useData } from "../data";
import { Explain } from "../explain";
import { date, grouped, many } from "../format";
import { Panel } from "../kit/layout";
import { Pill, Quiet } from "../kit/primitives";
import { folderLabel } from "../risk/lookup";
import { BarList, Failed, NumberCell, NumberStrip } from "../screens/kit";
import { useReload } from "../screens/reload";
import { daysText, KIND_COLOUR, noteItems, revertingItems } from "./model";
import { baseChoices, hasRange, releaseAsk, UNRELEASED } from "./picker";

export const ONLY_DEFAULT = "This Report holds only each tag’s default comparison";

export type Open = { person: (id: number) => void; path?: (path: string) => void };

function GitHubLine({ github }: { github: GitHubRelease | null | undefined }) {
  if (!github) return null;
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 type-caption">
      <span>GitHub release:</span>
      <a href={github.url} target="_blank" rel="noreferrer" className="inline-link inline-flex items-center gap-1 text-primary">
        {github.name || "untitled"}
        <ExternalLink size={12} aria-hidden />
      </a>
      {github.prerelease && <Pill tone="quiet">pre-release</Pill>}
      {github.published_at !== null && <span>published {date(github.published_at)}</span>}
    </p>
  );
}

/** One release against its base, or why it has none: the base picker, its GitHub release, and the release in numbers, people, kinds, areas and notes. */
export function Detail({ rows, row, base, anyPair, onBase, opens }: { rows: ReleaseRow[]; row: ReleaseRow; base: string | undefined; anyPair: boolean; onBase: (base: string | null) => void; opens: Open }) {
  const ask = releaseAsk(rows, row, base, anyPair);
  const choices = baseChoices(rows, row, anyPair);
  const chosen = ask.kind === "ask" ? ask.base : null;
  const picker =
    choices.length > 0 ? (
      <Selector label="Compare with" size="sm" value={chosen ?? undefined} onChange={(v: string) => onBase(v === row.base ? null : v)} options={choices} width={200} isDisabled={!anyPair} disabledMessage={anyPair ? undefined : ONLY_DEFAULT} />
    ) : null;
  const rowGithub = (row as HostedReleaseRow).github;
  const head = (description: ReactNode, github: GitHubRelease | null | undefined = rowGithub) => (
    <Panel title={row.name === UNRELEASED ? "Unreleased" : <span className="mono">{row.name}</span>} description={description} actions={picker}>
      <GitHubLine github={github} />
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

function Release({ params, row, head, opens }: { params: Params; row: ReleaseRow; head: (description: ReactNode, github?: GitHubRelease | null) => ReactNode; opens: Open }) {
  const { data, error } = useData<HostedRelease>("/api/release", params);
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
  const github = data.github === undefined ? (row as HostedReleaseRow).github : data.github;
  return (
    <>
      {head(data.base ? `Since ${data.base}, ${date(data.base_time ?? 0)} to ${date(data.tag_time)}${data.tag === UNRELEASED ? ", the head" : ""}` : `From the start of the history to ${date(data.tag_time)}`, github)}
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

function ReleaseView({ r, opens }: { r: HostedRelease; opens: Open }) {
  const firsts = r.people.filter((p) => p.first_time);
  const kinds = r.kinds.filter((k) => k.commits > 0);
  const counted = r.lines_added !== null && r.lines_removed !== null;
  const range = r.base ? `since ${r.base}` : "from the start of the history";
  return (
    <>
      <section aria-label="This release in numbers" className="flex flex-col gap-gutter">
        <NumberStrip>
          <NumberCell id="commits" value={grouped(r.commits)} label="commits" note={r.merges > 0 ? `and ${many(r.merges, "merge", "merges")}, ${range}` : range} />
          <NumberCell id="people" value={grouped(totalOf(r, "people", r.people))} label="people" note={r.bots.length > 0 ? `and ${many(r.bots.length, "bot", "bots")}` : undefined} />
          <NumberCell id="first" value={grouped(firsts.length)} label="first-time contributors" tone={firsts.length > 0 ? "brand" : undefined} note="no commit the base reaches" />
          <NumberCell id="lines" value={counted ? lines(r.lines_added, r.lines_removed) : "Not counted"} label="Lines Changed" note={counted ? `in ${many(r.files, "file", "files")}` : (r.lines_note ?? `in ${many(r.files, "file", "files")}`)} />
        </NumberStrip>
        <NumberStrip>
          <NumberCell id="since-base" value={daysText(r.days_since_base)} label="since its base" note={r.base ? `${r.base} to ${r.tag}` : "no base"} />
          <NumberCell id="wait" value={daysText(r.wait_median_days)} label="median wait to release" note={r.wait_p90_days != null ? `90th percentile ${daysText(r.wait_p90_days)}` : undefined} />
          <NumberCell id="breaking" value={grouped(r.breaking ?? 0)} label="breaking changes" note="feat!:, fix!: or BREAKING" />
          <NumberCell id="reverts" value={grouped(r.reverts ?? 0)} label="reverts" />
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
        <Contributors people={r.people} firsts={firsts.length} bots={r.bots.map((b) => b.person.name)} opens={opens} />
        <div className="flex min-w-0 flex-col gap-gutter">
          {kinds.length > 0 && (
            <Panel title="Commit Kinds" description={`What the ${many(r.commits, "commit", "commits")} in this release did, ${range}`}>
              <BarList label="Commits by kind" items={kinds.map((k) => ({ key: k.kind, label: k.kind, value: k.commits, shown: grouped(k.commits), colour: KIND_COLOUR[k.kind] }))} />
            </Panel>
          )}
          {r.scopes.length > 0 && (
            <Panel title="Scopes" description={`${many(r.scoped_commits, "commit names", "commits name")} a scope, in ${many(r.scopes_total, "scope", "scopes")}; the biggest`}>
              <BarList label="Commits by scope" items={r.scopes.map((s) => ({ key: s.scope, label: <code className="mono">{s.scope}</code>, value: s.commits, shown: grouped(s.commits) }))} />
            </Panel>
          )}
        </div>
      </div>
      <Changes notes={r.notes} breaking={r.breaking ?? 0} reverts={r.reverts ?? 0} />
      <Areas areas={r.areas} total={totalOf(r, "areas", r.areas)} opens={opens} />
      <Pulls pulls={r.pulls ?? []} />
      <div className="grid items-start gap-gutter @min-[64rem]:grid-cols-2">
        <Copyable title="Thank-you list" what="thank-you list" description="One sentence to end the release notes with" text={r.thanks} />
        <Copyable title="Release notes (Markdown)" what="release notes" description={r.notes_left > 0 ? `${many(r.notes_lines, "commit line", "commit lines")}; ${grouped(r.notes_left)} more left out past the 200-line cap` : "The commits by kind, breaking changes first, with the thank-you list last"} text={r.notes} />
      </div>
      <Explain>
        A release is the commits its tag reaches that its base does not, merges left out. Its base is by default the stable tag of the same family with the highest version below its own that it reaches; a tag with no base
        brings every commit it reaches. A first-time contributor made no commit the base reaches. Bots are counted, never thanked. Areas are folders two levels deep; their changes are the release&apos;s commits that
        touched them. The wait is the days from a commit to the release&apos;s tag.
      </Explain>
    </>
  );
}

function Contributors({ people, firsts, bots, opens }: { people: ReleasePerson[]; firsts: number; bots: string[]; opens: Open }) {
  return (
    <Panel title="Contributors" description={firsts > 0 ? `Who made this release, by commits; ${many(firsts, "is", "are")} here for the first time` : "Who made this release, by commits"} padding={0}>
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

function NoteList({ label, items }: { label: string; items: string[] }) {
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col gap-1 p-0">
      {items.map((i) => (
        <li key={i} className="type-caption break-words text-primary">
          {i}
        </li>
      ))}
    </ul>
  );
}

function Changes({ notes, breaking, reverts }: { notes: string; breaking: number; reverts: number }) {
  if (breaking === 0 && reverts === 0) return null;
  const broke = noteItems(notes, "Breaking changes");
  const reverted = noteItems(notes, "Reverted in this release");
  const reverting = revertingItems(notes);
  return (
    <Panel title="Breaking changes and reverts" description={`${many(breaking, "breaking change", "breaking changes")} and ${many(reverts, "revert", "reverts")} in this release`}>
      <div className="grid gap-gutter @min-[48rem]:grid-cols-2">
        {breaking > 0 && (
          <div className="flex flex-col gap-2">
            <span className="type-label">Breaking changes</span>
            {broke.length > 0 ? <NoteList label="Breaking changes" items={broke} /> : <Quiet>Past the notes&apos; 200-line cap.</Quiet>}
          </div>
        )}
        {reverts > 0 && (
          <div className="flex flex-col gap-2">
            <span className="type-label">Reverts</span>
            {reverted.length + reverting.length > 0 ? <NoteList label="Reverts" items={[...reverted, ...reverting]} /> : <Quiet>Past the notes&apos; 200-line cap.</Quiet>}
          </div>
        )}
      </div>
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

function Areas({ areas, total, opens }: { areas: ReleaseArea[]; total: number; opens: Open }) {
  return (
    <Panel title="Areas changed" description={total > areas.length ? `The ${grouped(areas.length)} biggest of ${many(total, "folder", "folders")} two levels deep, by commits` : "Folders two levels deep, by commits"} padding={0}>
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

function Pulls({ pulls }: { pulls: HostedRelease["pulls"] }) {
  if (pulls.length === 0) return null;
  return (
    <Panel title="Pull requests" description={`${many(pulls.length, "pull request", "pull requests")} named in this release's commit subjects`} padding={0}>
      <ul aria-label="Pull requests" className="m-0 flex max-h-96 list-none flex-col overflow-y-auto p-0 pb-2">
        {pulls.map((p) => (
          <li key={p.number} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-separator px-5 py-2.5 first:border-t-0">
            {p.url ? (
              <a href={p.url} target="_blank" rel="noreferrer" className="inline-link type-ui tnum">
                #{p.number}
              </a>
            ) : (
              <span className="type-ui tnum">#{p.number}</span>
            )}
            <span className="min-w-0 flex-1 truncate type-ui text-primary">{p.title ?? <span className="text-secondary">not read from GitHub</span>}</span>
            {p.author && <span className="type-caption">@{p.author}</span>}
            {(p.labels ?? []).slice(0, 3).map((l) => (
              <Pill key={l.name} tone="quiet">
                {l.name}
              </Pill>
            ))}
          </li>
        ))}
      </ul>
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

/** The release detail while it is fetched. */
export function DetailSkeleton() {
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
