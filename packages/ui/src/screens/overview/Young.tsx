import { CheckCircle, ChevronRight } from "@untitledui/icons";
import type { CommitRow, FileTable, Outline, PersonRef } from "@commitscape/data";
import { cx, PaneHeader, Pressable, ringInside, useReportClock } from "../../ds";
import { CommitPeaks, peakRange } from "../../drawings";
import { useGitOptional } from "../../git/source";
import { useTo } from "../../entityLink";
import { dayAt } from "../../format";
import * as to from "../../to";
import { About, LookAtFirst } from "./Aside";
import type { Later } from "./Drawing";
import { Head, type RepoInfo } from "./Head";
import { useRows, type Look, type Merged } from "./View";
import { ago, capital, grouped, namer, plural, word } from "./words";

const DAY = 86_400;
const FILES_SHOWN = 10;

export const YOUNG_COMMITS = 200;

export type YoungCommits = { rows: CommitRow[]; people: Record<string, PersonRef> };

/** A repository under two weeks old, small enough that every commit can be drawn. */
export const isYoung = (
  outline: Pick<Outline, "first_commit" | "commits"> | null,
  anchor: number,
): boolean =>
  !!outline &&
  outline.first_commit !== null &&
  anchor - outline.first_commit < 14 * DAY &&
  outline.commits <= YOUNG_COMMITS;

const agoInWords = (seconds: number): string => {
  const [n, unit] =
    seconds < 3600
      ? [Math.max(1, Math.round(seconds / 60)), "minute"]
      : seconds < DAY
        ? [Math.round(seconds / 3600), "hour"]
        : [Math.round(seconds / DAY), "day"];
  return `${word(n)} ${unit}${n === 1 ? "" : "s"} ago`;
};

/** What a young repository's commits say: who made how many and since when, on the Report's clock, with what Bots made beside one person's own. */
export function youngWords(
  oldestFirst: readonly CommitRow[],
  people: Record<string, PersonRef>,
  outline: Pick<Outline, "commits" | "people"> & { most?: Outline["most"] },
  you: number | null,
  now: number,
  offset = 0,
): { title: string; when: string } {
  const first = oldestFirst[0];
  if (!first) return { title: "No commit yet", when: "" };
  const sole = outline.people === 1 ? (outline.most ?? null) : null;
  const author = sole?.person ?? people[first.personId];
  const who =
    outline.people === 1 && author ? namer(you)(author) : `${capital(word(outline.people))} people`;
  const since = dayAt(now, offset) - dayAt(first.at, offset);
  const morning = oldestFirst.every(
    (c) => (((c.at + offset * 60) % DAY) + DAY) % DAY < DAY / 2,
  );
  const when = since <= 0 ? (morning ? "this morning" : "today") : `in ${word(since + 1)} days`;
  if (outline.commits === 1)
    return { title: `${who} made the first commit ${agoInWords(now - first.at)}`, when };
  const own = sole?.commits ?? outline.commits;
  const bots = outline.commits - own;
  const besides = bots > 0 ? `, Bots ${word(bots)} more` : "";
  return {
    title: `${who} made ${word(own)} ${own === 1 ? "commit" : "commits"} ${when}${besides}`,
    when,
  };
}

function Figures({
  outline,
  rows,
  you,
  people,
  when,
  merged,
}: {
  outline: Outline;
  rows: readonly CommitRow[];
  you: number | null;
  people: Record<string, PersonRef>;
  when: string;
  merged: Merged;
}) {
  const author = outline.most?.person ?? (rows[0] ? people[rows[0].personId] : undefined);
  const added = outline.year.lines_added;
  const figures: [string, string | null, string | null, string][] = [
    [
      "Commits",
      grouped(outline.commits),
      when === "today" || when === "this morning" ? "all today" : when,
      "None yet",
    ],
    [
      "People",
      grouped(outline.people),
      outline.people === 1 && author?.id === you && you !== null ? "just you" : null,
      "None yet",
    ],
    [
      "Lines added",
      added === null ? null : grouped(added),
      outline.year.uncounted_commits > 0
        ? `${plural(outline.year.uncounted_commits, "big commit")} not counted`
        : outline.files === 1
          ? "in 1 file"
          : `in ${grouped(outline.files)} files`,
      "Not counted yet",
    ],
    [
      "Pull requests merged",
      merged.merged ? grouped(merged.merged) : null,
      null,
      merged.merged === 0 ? "None yet" : merged.why,
    ],
  ];
  return (
    <dl className="grid grid-cols-2 border-b border-line-default sm:flex">
      {figures.map(([label, value, detail, none]) => (
        <div
          key={label}
          className="flex h-22 min-w-0 flex-1 flex-col gap-1 pt-4 pl-6 max-sm:h-21 max-sm:px-4 max-sm:pt-3"
        >
          <dt className="truncate type-body-14 text-secondary">{label}</dt>
          {value === null ? (
            <dd className="flex h-8 items-center type-body-14 text-tertiary">{none}</dd>
          ) : (
            <dd className="flex h-8 items-baseline gap-2 whitespace-nowrap">
              <span className="type-figure-28 text-primary">{value}</span>
              {detail && <span className="type-small-13 text-tertiary">{detail}</span>}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

const link = cx(
  "flex h-6.5 shrink-0 items-center gap-1 rounded-sm type-body-14 text-primary no-underline hov:underline",
  ringInside,
);

function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

function filesTitle(table: FileTable): string {
  const { files } = table;
  const total = table.lists.files?.total ?? files.length;
  const first = files[0];
  if (!first) return "No files yet";
  if (total === 1) return `${first.path} is the only file`;
  if (total > files.length) return `${first.path} is the longest of ${grouped(total)} files`;
  const lines = files.reduce((a, f) => a + f.lines, 0);
  const folders = new Map<string, number>();
  for (const f of files) {
    const folder = folderOf(f.path);
    if (folder) folders.set(folder, (folders.get(folder) ?? 0) + f.lines);
  }
  const [folder, most] = [...folders].sort((a, b) => b[1] - a[1])[0] ?? [];
  return folder && most! > first.lines
    ? `${folder.replace(/\/$/, "")} has ${grouped(most!)} of the ${grouped(lines)} lines`
    : `${first.path} has ${grouped(first.lines)} of the ${grouped(lines)} lines`;
}

function Files({ files }: { files: Later<FileTable> }) {
  const { href } = useTo();
  const git = useGitOptional() !== null;
  const table = files.data;
  const shown = table?.files.slice(0, FILES_SHOWN) ?? [];
  const max = Math.max(1, ...shown.map((f) => f.lines));
  const only = (table?.lists.files?.total ?? shown.length) === 1;
  return (
    <section
      aria-labelledby="files-title"
      className="flex flex-col gap-3 border-t border-line-default p-6 max-sm:p-4"
    >
      <PaneHeader
        id="files-title"
        title={table ? filesTitle(table) : "Files"}
        note={
          only && shown[0]
            ? `${grouped(shown[0].lines)} lines. The next files stand under it, longest first.`
            : "Every file at the last commit, longest first."
        }
      >
        {git && (
          <Pressable href={href({ screen: "code", code: "/" })} className={link}>
            Open files
            <ChevronRight size={16} className="text-tertiary" aria-hidden />
          </Pressable>
        )}
      </PaneHeader>
      {!table ? (
        <p role="status" className="type-body-14 text-tertiary">
          {files.loading ? "Loading" : (files.error ?? "The files are not in this Report.")}
        </p>
      ) : (
        <ul data-list className="flex flex-col divide-y divide-line-subtle">
          {shown.map((f) => {
            const name = f.path.slice(folderOf(f.path).length);
            const row = (
              <>
                <span className="w-60 min-w-0 truncate type-body-14 max-sm:w-40">
                  <span className="text-tertiary">{folderOf(f.path)}</span>
                  <span className="text-primary">{name}</span>
                </span>
                <span className="flex min-w-0 flex-1">
                  <span
                    className="h-1.5 rounded-xs bg-data-you"
                    style={{ width: `${(f.lines * 100) / max}%` }}
                  />
                </span>
                <span className="w-11 shrink-0 text-right type-body-14 text-primary">
                  {grouped(f.lines)}
                  <span className="sr-only"> lines</span>
                </span>
              </>
            );
            const box = "flex h-8 items-center gap-4";
            return (
              <li key={f.path}>
                {git ? (
                  <Pressable
                    data-stretch=""
                    href={href(to.file(f.path))}
                    title={f.path}
                    className={cx(box, "no-underline hov:bg-surface-hover", ringInside)}
                  >
                    {row}
                  </Pressable>
                ) : (
                  <span title={f.path} className={box}>
                    {row}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Visitors({ repo, files }: { repo: RepoInfo; files: Later<FileTable> }) {
  const { now, offset } = useReportClock();
  const readme = files.data?.files.find((f) => /^readme(\.|$)/i.test(f.path));
  const license = repo.license === "NOASSERTION" ? null : repo.license;
  const checks: [string, boolean, string][] = [
    [
      "README",
      !!readme,
      readme?.first_seen
        ? `Added ${ago(readme.first_seen, now, offset)}`
        : readme
          ? readme.path
          : "Says what this is and how to run it",
    ],
    ["Description", !!repo.about, repo.about ?? "One line under the name"],
    ["Licence", !!license, license ?? "Says what others may do with it"],
  ];
  return (
    <section
      aria-labelledby="visitors-title"
      className="flex min-w-0 flex-1 flex-col gap-4 p-6 max-sm:border-t max-sm:border-line-default max-sm:p-4 xl:flex-none"
    >
      <PaneHeader
        id="visitors-title"
        title="What visitors look for"
        note="GitHub shows these beside your code."
      />
      <ul className="flex flex-col gap-4">
        {checks.map(([name, there, words]) => (
          <li key={name} className="flex gap-2.5">
            <span className="flex h-5 w-4 shrink-0 items-center justify-center">
              {there ? (
                <CheckCircle size={16} className="text-secondary" aria-hidden />
              ) : (
                <span className="size-3.5 rounded-full border-[1.4px] border-line-strong" />
              )}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="type-body-14 text-primary">
                {name}
                <span className="sr-only">{there ? ": there" : ": not there"}</span>
              </span>
              <span className="type-small-13 text-tertiary">{words}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A young repository on one page: every commit on its own, its files, and what a visitor looks for. */
export function YoungView({
  repo,
  anchor,
  you,
  outline,
  commits,
  files,
  merged,
  look,
}: {
  repo: RepoInfo;
  anchor: number;
  you: number | null;
  outline: Outline;
  commits: Later<YoungCommits>;
  files: Later<FileTable>;
  merged: Merged;
  look: Look;
}) {
  const root = useRows();
  const { href, go } = useTo();
  const clock = useReportClock();
  const rows = [...(commits.data?.rows ?? [])].sort((a, b) => a.at - b.at);
  const people = commits.data?.people ?? {};
  const { title, when } = youngWords(rows, people, outline, you, clock.now, clock.offset);
  const peaks = rows.map((c) => ({
    id: c.sha,
    title: c.subject,
    at: (c.at + clock.offset * 60) * 1000,
    lines: c.added,
    you: c.personId === you,
  }));
  const now = (clock.now + clock.offset * 60) * 1000;
  const [from, until] = peakRange(
    peaks.map((p) => p.at),
    now,
  );
  const note = rows.some((c) => c.added !== null)
    ? "Every commit at the time it was made. A higher one added more lines."
    : "Every commit at the time it was made.";
  return (
    <div ref={root}>
      <Head repo={repo} outline={outline} anchor={anchor} />
      <div className="flex flex-col xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          <Figures
            outline={outline}
            rows={rows}
            you={you}
            people={people}
            when={when}
            merged={merged}
          />
          <div className="flex flex-col gap-5 p-6 max-sm:p-4">
            <PaneHeader lead id="hills-title" title={commits.data ? title : "Commits"} note={note}>
              <Pressable href={href({ screen: "commits" })} className={link}>
                All commits
                <ChevronRight size={16} className="text-tertiary" aria-hidden />
              </Pressable>
            </PaneHeader>
            {commits.data ? (
              <CommitPeaks
                commits={peaks}
                from={from}
                to={until}
                now={now}
                label={`${title}. ${note}`}
                onSelect={(sha) => go({ sha })}
              />
            ) : (
              <p role="status" className="h-42 type-body-14 text-tertiary">
                {commits.loading ? "Loading" : (commits.error ?? "The commits could not be read.")}
              </p>
            )}
          </div>
          <Files files={files} />
        </div>
        <div className="flex flex-col divide-line-default border-line-default max-xl:border-t max-xl:border-b xl:w-85 xl:divide-y xl:border-l">
          <LookAtFirst {...look} young />
          {repo.stars !== null && <Visitors repo={repo} files={files} />}
          <About outline={outline} loading={false} you={you} />
          <section className="flex flex-col gap-2 p-6 max-sm:border-t max-sm:border-line-default max-sm:p-4">
            <h2 className="type-heading-16 text-primary">Hills start after two weeks</h2>
            <p className="text-pretty type-body-14 text-secondary">
              Until then every commit is drawn on its own, at the time it was made.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
