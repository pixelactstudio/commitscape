import { useContext, useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { File02, FileX02, Link03, Package, Scales02 } from "@untitledui/icons";
import {
  FILE_BINARY,
  FILE_BYTES_MAX,
  FILE_LINK,
  NOT_IN_REPORT,
  rawPath,
  type File as FileData,
  type FileFacts,
  type GitPerson,
} from "@commitscape/data";
import { reasonOf } from "../arriving/failureWords";
import { useLazyData } from "../data";
import { date } from "../format";
import { num } from "../drawings/format";
import { Button } from "../ds/Button";
import { useReportClock } from "../ds/now";
import { Spinner } from "../ds/Spinner";
import { gitKey, type GitSource } from "../git/source";
import { highlight, type Marked } from "../git/highlight";
import { find } from "../git/tree";
import { LoginsContext, useReader } from "../reader";
import { useTo } from "../entityLink";
import { codeLink, nameOf, repoPathOf } from "../code/address";
import {
  bytes,
  isImage,
  lfsOf,
  readable,
  SHOW_MAX,
  storyQuery,
  textQuery,
  treeQuery,
} from "../code/data";
import type { ScreenProps } from "../screens/props";
import { person, pull as toPull } from "../to";
import { CodePanel, type Colours } from "./CodePanel";
import {
  byWho,
  byYear,
  chosenLines,
  linesOf,
  notesOf,
  partsOf,
  thisYear,
  type Mode,
} from "./fileModel";
import { FileView, type FileTab, type FolderCrumb } from "./FileView";
import { FileHistory, Picture, Plain } from "./FileStates";
import { Story, StoryWaiting, type Owner, type StoryProps } from "./Story";
import { fileSentence, languageName, onlyBigCommits, spanWords, windowStart } from "./words";

const PULLS_SHOWN = 3;

/** The folders above a file, each with its own address. */
const foldersOf = (path: string) => {
  const parts = path.split("/").slice(0, -1);
  return parts.map((name, i) => ({ name, path: `${parts.slice(0, i + 1).join("/")}/` }));
};

const iso = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** One file: its text with who wrote it and when, what stands beside it, and its history. */
export function OneFile({
  git,
  meta,
  route,
  go,
  params,
  path,
}: ScreenProps & { git: GitSource; path: string }) {
  const logins = useContext(LoginsContext);
  const { login: viewer, id: reader } = useReader();
  const to = useTo();
  const { now, offset } = useReportClock();
  const story = useQuery(storyQuery(git, path));
  const span =
    route.from !== undefined || route.to !== undefined ? "range" : (params.window as string);
  const file = useLazyData<FileData>("/api/file", { ...params, path });
  const ever = useLazyData<FileData>("/api/file", { window: "all", path });
  const facts = useLazyData<FileFacts>("/api/file/facts", {
    ...params,
    path,
    ...(reader === null ? {} : { id: reader }),
  });
  const tree = useQuery({ ...treeQuery(git), enabled: story.data?.kind === "missing" });

  const tab: FileTab = route.view === "history" || route.view === "owners" ? route.view : "code";
  const mode: Mode = route.by === "who" || route.by === "plain" ? route.by : "year";

  const kind = story.data?.kind;
  useEffect(() => {
    if (kind === "folder") go({ code: `${path}/`, line: undefined, end: undefined }, true);
  }, [kind, path, go]);

  const told = story.data?.file ?? null;
  const raw = story.data?.raw ?? null;
  const limit = raw ? SHOW_MAX : FILE_BYTES_MAX;
  const binary = !!told && (told.flags & FILE_BINARY) !== 0;
  const big = !!told && !binary && told.bytes > limit;
  const text = useQuery({
    ...textQuery(git, raw, path, told?.sha ?? ""),
    enabled: !!story.data && readable(story.data),
  });
  const pointer = text.data ? lfsOf(text.data) : null;
  const link = !!told && (told.flags & FILE_LINK) !== 0;
  const source = !!story.data && readable(story.data) && !pointer && !link && !!text.data;
  const lines = useMemo(() => (source && text.data ? linesOf(text.data) : []), [source, text.data]);
  const [marked, setMarked] = useState<{ text: string; value: Marked | null } | null>(null);
  useEffect(() => {
    const code = text.data;
    if (!source || code === undefined || !told) return;
    let current = true;
    void highlight(code, told.lang).then((value) => {
      if (current) setMarked({ text: code, value });
    });
    return () => {
      current = false;
    };
  }, [source, text.data, told]);
  const blame = useQuery({
    queryKey: gitKey(git, "blame", path),
    queryFn: () => git.blame(path),
    enabled: source && mode !== "plain",
    staleTime: Infinity,
    retry: false,
  });
  const log = useInfiniteQuery({
    queryKey: gitKey(git, "log", path, "pages"),
    queryFn: ({ pageParam }) => git.log(path, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
    staleTime: Infinity,
    retry: 1,
  });
  const reviewers = useQuery({
    queryKey: gitKey(git, "file-reviewers", path),
    queryFn: () =>
      git.fileReviewers ? git.fileReviewers(path) : Promise.reject(new Error("Not kept.")),
    enabled: !!git.fileReviewers,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const isYou = (p: GitPerson) => !!viewer && p.login?.toLowerCase() === viewer;
  const ranges = blame.data?.ranges;
  const total = lines.length;
  const painted = useMemo(
    () =>
      ranges
        ? mode === "who"
          ? byWho(ranges, total, isYou)
          : byYear(ranges, total, offset)
        : null,
    [ranges, total, mode, viewer, offset],
  );
  const notes = useMemo(
    () =>
      new Map(
        (ranges ? notesOf(ranges, now, isYou, offset) : []).map((n) => [
          n.line,
          { words: n.words, title: n.title, onOpen: () => go({ sha: n.sha }) },
        ]),
      ),
    [ranges, now, offset, viewer, go],
  );
  const parts = useMemo(() => partsOf(lines, told?.lang ?? ""), [lines, told?.lang]);
  const chosen = chosenLines(route.line, route.end, total);

  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = (words: string, said: string) =>
    void navigator.clipboard?.writeText(words).then(
      () => setCopied(said),
      () => setCopied("Could not copy"),
    );

  const address = (change: Parameters<typeof go>[0]) => go(change, true);
  const openFolder = (folder: string) =>
    go({ ...codeLink(route, folder), view: undefined, end: undefined });
  const openFile = (next: string) =>
    go({ ...codeLink(route, next), view: undefined, end: undefined, by: route.by });
  const lineHref = (from: number, last?: number) =>
    git.href({ ...codeLink(route, path, from), end: last === from ? undefined : last });
  const personHref = (id: number) => to.href(person(id));
  const loginHref = (login: string) => {
    for (const [id, l] of logins)
      if (l.toLowerCase() === login.toLowerCase()) return personHref(id);
    return undefined;
  };

  const folders: FolderCrumb[] = foldersOf(path).map((f) => ({
    ...f,
    href: git.href({ ...codeLink(route, f.path), view: undefined, end: undefined }),
    onOpen: () => openFolder(f.path),
  }));

  const github = `${git.github}/blob/${story.data?.head ?? git.status.head}/${rawPath(path)}`;
  const rawHref = told ? (raw ? `${raw}${rawPath(path)}` : git.rawUrl(told.sha)) : null;
  const gone = kind === "missing";
  const factsMissing = facts.error === NOT_IN_REPORT;

  const data = file.data?.path === path ? file.data : null;
  const all = ever.data?.path === path ? ever.data : null;
  const known = facts.data?.path === path ? facts.data : null;
  const settled = (part: { data: unknown; error: string | null }) =>
    part.data !== null || part.error !== null;
  const beside =
    !!story.data &&
    settled(file) &&
    settled(ever) &&
    settled(facts) &&
    !log.isPending &&
    (!git.fileReviewers || !reviewers.isPending);
  const since = windowStart(
    span,
    meta.anchor,
    route.from === undefined ? undefined : route.from * 86_400,
  );
  const lastAt =
    known?.last?.time ?? (route.to === undefined ? (data?.last_touched ?? null) : null);
  const inWindow = known?.commits ?? (data ? data.churn : null);
  const bigWindow = onlyBigCommits(inWindow, lastAt, since);
  const bigEver = !!all && all.churn === 0 && lastAt !== null;

  const owner = (o: FileData["owners"][number]): Owner => ({
    person: o.person,
    commits: o.commits,
    state: o.state,
    you: reader === o.person.id,
    href: personHref(o.person.id),
  });
  let owners: StoryProps["owners"] = null;
  if (data && all) {
    const rows = data.owners.map(owner);
    const count = data.lists.owners?.total ?? rows.length;
    const shown = rows.slice(0, 3).reduce((a, r) => a + r.commits, 0);
    const rest = rows.slice(3).reduce((a, r) => a + r.commits, 0);
    owners = {
      main: all.owners[0] ? owner(all.owners[0]) : null,
      rows,
      total: count,
      others: count > rows.length && known ? known.commits - shown : rest,
      big: { window: bigWindow, ever: bigEver },
    };
  }

  const pulls: StoryProps["pulls"] = [];
  for (const c of log.data?.pages[0]?.commits ?? []) {
    if (!c.pull || pulls.length >= PULLS_SHOWN) continue;
    const number = c.pull.number;
    if (pulls.some((p) => p.number === number)) continue;
    pulls.push({ ...c.pull, href: to.href(toPull(number)) });
  }

  const starts = known?.periods.starts;
  const history: StoryProps["history"] =
    known && starts && starts.length && !bigWindow
      ? {
          counts: known.counts,
          mine: known.yours?.counts ?? null,
          start: iso(starts[0]!),
          per: known.periods.step === "month" ? "month" : "week",
          commits: known.commits,
          yours: known.yours?.commits ?? null,
        }
      : null;

  const listed: StoryProps["facts"] = [];
  if (known && known.commits > 0 && known.repo_commits > 0)
    listed.push({
      name: "Fixes",
      value: `${num(known.fixes)} of ${num(known.commits)}`,
      detail: `${Math.round((100 * known.fixes) / known.commits)}%. The repository: ${Math.round((100 * known.repo_fixes) / known.repo_commits)}%`,
    });
  if (known?.first)
    listed.push({
      name: "First commit",
      value: date(known.first.time, offset),
      detail: known.first.person
        ? `By ${reader === known.first.person.id ? "you" : known.first.person.name}`
        : undefined,
    });
  else if (factsMissing && all?.first_seen)
    listed.push({ name: "First commit", value: date(all.first_seen, offset) });
  if (known?.released)
    listed.push({
      name: "Released in",
      value: `${num(known.released.held)} of ${num(known.released.of)} tags`,
      detail: `Since ${known.released.since}`,
    });

  const coupled: StoryProps["coupled"] = data
    ? [...data.coupled]
        .sort((a, b) => b.degree - a.degree || a.path.localeCompare(b.path))
        .map((c) => ({
          ...c,
          href: git.href(codeLink(route, c.path)),
          onOpen: () => openFile(c.path),
        }))
    : null;

  const note = factsMissing
    ? "Some of what stands here was not counted when this Report was written."
    : file.error && file.error !== NOT_IN_REPORT
      ? "What the Report knows of this file could not be read."
      : file.error === NOT_IN_REPORT
        ? "This Report does not hold this file's numbers."
        : null;

  const lineCount = data?.lines ?? (told && !binary ? told.lines || null : null);
  const uncounted = story.data ? story.data.commits - story.data.counted : 0;
  const sentence = gone
    ? data || all
      ? `It is not at HEAD any more. It was deleted or moved.`
      : "No file at HEAD, or before it, goes by this name."
    : !told
      ? "Reading the file."
      : fileSentence({
          lines: binary ? null : lineCount,
          language: binary ? "A binary file" : languageName(told.lang),
          window: span,
          commits: inWindow,
          rank: known?.churn_rank ?? null,
          last: lastAt,
          since,
          now,
          offset,
          uncounted: uncounted > 0,
        });

  let colours: Colours = { state: "loading" };
  if (painted) colours = { state: "ready", painted };
  else if (blame.isError)
    colours = {
      state: "none",
      words:
        blame.error instanceof Error && blame.error.message
          ? reasonOf(blame.error)
          : "Who wrote each line could not be read.",
      retry: () => void blame.refetch(),
    };

  const gitHubButton = (
    <Button href={github} target="_blank" rel="noreferrer">
      Open on GitHub
    </Button>
  );

  const body = (() => {
    if (story.isError)
      return (
        <Plain
          icon={FileX02}
          failed
          title="This file could not be read"
          actions={<Button onClick={() => void story.refetch()}>Try again</Button>}
        >
          The Site did not answer. Check the connection, then try again.
        </Plain>
      );
    if (gone) {
      const near = tree.data
        ? find(tree.data.paths, nameOf(path), 5).map((i) => tree.data!.paths[i]!)
        : [];
      return (
        <Plain
          icon={FileX02}
          title={`There is no ${nameOf(path)} at ${git.status.head.slice(0, 7)}`}
          actions={<Button onClick={() => openFolder("")}>All files</Button>}
        >
          It may have moved or been deleted.
          {near.length > 0 && (
            <span className="mt-3 flex flex-col items-center gap-1">
              <span>Files with a name like it</span>
              {near.map((p) => (
                <Button key={p} size="xs" variant="tertiary" href={git.href(codeLink(route, p))}>
                  {p}
                </Button>
              ))}
            </span>
          )}
        </Plain>
      );
    }
    if (!told) return <CodeLoading />;
    if (binary) {
      if (isImage(path) && raw)
        return <Picture src={`${raw}${rawPath(path)}`} alt={nameOf(path)} />;
      return (
        <Plain icon={File02} title={`A binary file of ${bytes(told.bytes)}`} actions={gitHubButton}>
          It holds no text to read here.
        </Plain>
      );
    }
    if (big)
      return (
        <Plain
          icon={Scales02}
          title={`Too large to show here: ${bytes(told.bytes)}`}
          actions={
            <>
              {rawHref && (
                <Button href={rawHref} target="_blank" rel="noreferrer" variant="tertiary">
                  Raw
                </Button>
              )}
              {gitHubButton}
            </>
          }
        >
          Files up to {bytes(limit)} are read here.
        </Plain>
      );
    if (text.isError)
      return (
        <Plain
          icon={FileX02}
          failed
          title="The file's text could not be read"
          actions={<Button onClick={() => void text.refetch()}>Try again</Button>}
        >
          {text.error instanceof Error
            ? reasonOf(text.error)
            : "Neither GitHub nor the Site answered."}
        </Plain>
      );
    if (text.data === undefined) return <CodeLoading />;
    if (pointer)
      return (
        <Plain icon={Package} title="Stored with Git LFS" actions={gitHubButton}>
          The repository holds a pointer to a file of {bytes(pointer.size)}, kept outside git.
        </Plain>
      );
    if (link) {
      const target = repoPathOf(path, text.data.trim());
      return (
        <Plain
          icon={Link03}
          title="A symbolic link"
          actions={
            target !== null ? (
              <Button onClick={() => openFile(target)}>Open what it points to</Button>
            ) : undefined
          }
        >
          It points to {text.data.trim()}.
        </Plain>
      );
    }
    if (text.data === "")
      return (
        <Plain icon={File02} title="This file is empty">
          It has no text at {git.status.head.slice(0, 7)}.
        </Plain>
      );
    return (
      <>
        {(told.class === "generated" || told.class === "vendored") && (
          <p className="border-b border-line-default bg-surface-sunken px-6 py-2.5 type-small-13 text-secondary max-sm:px-4">
            A {told.class} file: it is left out of Hotspots, ownership and the largest files.
          </p>
        )}
        <CodePanel
          key={told.sha}
          lines={lines}
          tokens={marked && marked.text === text.data ? (marked.value?.lines ?? null) : null}
          parts={parts}
          mode={mode}
          onMode={(m) => address({ by: m === "year" ? undefined : m })}
          colours={colours}
          fresh={ranges ? thisYear(ranges, total, now, offset) : null}
          now={now}
          notes={notes}
          chosen={chosen}
          onChoose={(line, more) => {
            if (more && chosen)
              address({ line: Math.min(chosen[0], line), end: Math.max(chosen[0], line) });
            else if (chosen && chosen[0] === line && chosen[1] === line)
              address({ line: undefined, end: undefined });
            else address({ line, end: undefined });
          }}
          onClear={() => address({ line: undefined, end: undefined })}
          lineHref={(n) => lineHref(n)}
          onCopy={(what) => {
            if (what === "link" && chosen)
              copy(new URL(lineHref(chosen[0], chosen[1]), location.href).href, "Link copied");
            else if (chosen) copy(lines.slice(chosen[0] - 1, chosen[1]).join("\n"), "Lines copied");
            else copy(text.data!, "File copied");
          }}
          copied={copied}
          rawHref={rawHref}
          label={`${nameOf(path)}, its text`}
        />
      </>
    );
  })();

  const commits = log.data?.pages.flatMap((p) => p.commits) ?? null;
  return (
    <FileView
      name={nameOf(path)}
      folders={folders}
      hotspot={known?.hotspot ?? false}
      sentence={sentence}
      githubHref={gone ? null : github}
      onCopyPath={() => copy(path, "Path copied")}
      copied={copied === "Path copied"}
      tab={tab}
      onTab={(t) => address({ view: t === "code" ? undefined : t })}
      commits={story.data?.commits ?? null}
      body={body}
      history={
        <FileHistory
          commits={
            commits?.map((c) => ({
              sha: c.sha,
              subject: c.subject,
              author: c.person
                ? { name: c.person.name, login: c.person.login ?? logins.get(c.person.id) ?? null }
                : { name: "Unknown", login: null },
              at: c.at,
              pull: c.pull?.number ?? null,
              added: c.added,
              removed: c.removed,
              href: git.href({ ...route, sha: c.sha }),
              onOpen: () => go({ sha: c.sha }),
            })) ?? null
          }
          total={log.data?.pages[0]?.total ?? 0}
          uncounted={uncounted}
          now={now}
          failed={log.isError ? () => void log.refetch() : null}
          more={log.hasNextPage ? () => void log.fetchNextPage() : null}
          loadingMore={log.isFetchingNextPage}
          allHref={to.href({ screen: "commits", under: path }) ?? null}
        />
      }
      story={
        !beside ? (
          <StoryWaiting />
        ) : (
          <Story
            owners={owners}
            span={spanWords(span)}
            coupled={coupled}
            pulls={pulls}
            history={history}
            facts={listed}
            reviewers={(reviewers.data?.reviewers ?? []).slice(0, 5).map((r) => ({
              login: r.login,
              words: `${num(r.comments)} ${r.comments === 1 ? "comment" : "comments"}`,
              href: loginHref(r.login),
            }))}
            note={note}
          />
        )
      }
    />
  );
}

/** A file's lines while its text is on its way, laid out as the text will be. */
export function CodeLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Reading the file"
      className="relative flex h-[clamp(35.5rem,calc(100dvh-13rem),61.25rem)] flex-col overflow-hidden pt-4 max-sm:h-110"
    >
      <span
        aria-hidden
        className="wait-sign pointer-events-none absolute top-3 right-4 flex items-center gap-2 text-secondary"
      >
        <span className="wait-sign-late type-small-13">Reading the file</span>
        <Spinner size={16} />
      </span>
      {Array.from({ length: 40 }, (_, i) => (
        <div key={i} className="flex h-5 shrink-0 items-center pl-17">
          {(i * 37) % 9 !== 0 && (
            <span
              className="h-2.5 rounded-[3px] bg-data-track"
              style={{ width: `${18 + ((i * 41) % 52)}%` }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
