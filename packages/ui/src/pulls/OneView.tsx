import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  CheckCircle,
  ChevronRight,
  GitBranch01,
  Loading02,
  MinusCircle,
  XCircle,
} from "@untitledui/icons";
import type {
  GitPullCommit,
  GitTree,
  PullFile,
  PullHeader,
  PullInsight,
  PullLive,
  PullWaits,
  ReviewPairs,
} from "@commitscape/data";
import {
  Button,
  ChangeMark,
  Checks,
  cx,
  GroupHeader,
  Key,
  Label,
  NotReadYet,
  Person,
  ringInside,
  Size,
  SkeletonRow,
  Step,
  useReportClock,
  ViewTab,
} from "../ds";
import { date, grouped, many, tight } from "../format";
import { PullLand } from "../lands/PullLand";
import { changeAnchor, filesUnknown } from "./changes";
import { foldersOf, nameOf, namesOf, reviewNotes, type ChangedFolder } from "./insight";
import { checksNow, journeyOf } from "./journey";
import { landingOf, PLACES_DRAWN, placesOf } from "./land";
import { NEW_TAB, type PullLinks } from "./links";
import { Notes } from "./Notes";
import { reviewersRows, Who } from "./Peek";
import { ago, capital, lasted, spelled } from "./time";

const FILES_SHOWN = 40;
const FOLDERS_ON_A_PHONE = 6;
const COMMITS_SHOWN = 3;
const RUNS_SHOWN = 8;

const lower = (s: string) => s.toLowerCase();

const NOT_BUILT = "Its files are not in the last Build yet.";

export type KeptCommit = GitPullCommit;

export type ListedFiles = {
  files: PullFile[];
  total: number | null;
  read: boolean;
  loading: boolean;
};

export type OneViewProps = {
  h: PullHeader;
  now: number;
  you: string | null;
  links: PullLinks;
  insight: PullInsight | null | undefined;
  insightFailed?: boolean;
  onRetry?: () => void;
  waits?: PullWaits | null | undefined;
  live?: PullLive | null | undefined;
  tree?: GitTree | null | undefined;
  pairs?: ReviewPairs | null | undefined;
  asked?: { login: string; at: number | null }[] | undefined;
  commits?: KeptCommit[] | null | undefined;
  description?: ReactNode;
  conversation?: ReactNode;
  branch?: string | undefined;
  view?: "conversation" | "changes";
  changes?: ReactNode;
  listed?: ListedFiles | undefined;
  onWarmChanges?: (() => void) | undefined;
};

/** One pull request for its reviewer: what it is, what to know first, where it lands, how far it has come, its files, and who and what goes with it. */
export function OneView({
  h,
  now,
  you,
  links,
  insight,
  insightFailed,
  onRetry,
  waits,
  live,
  tree,
  pairs,
  asked,
  commits,
  description,
  conversation,
  branch,
  view = "conversation",
  changes,
  listed,
  onWarmChanges,
}: OneViewProps) {
  const names = namesOf(insight);
  const nameOfLogin = (login: string | null) => (login ? names.get(lower(login)) : undefined);
  const author = nameOfLogin(h.author) ?? h.author ?? "Someone";
  const lines = h.additions + h.deletions;
  const checks = checksNow(h, live);
  const open = h.state === "open";
  const journey = journeyOf({ h, waits, live, now });
  const notes = insight
    ? reviewNotes({
        insight,
        you,
        it: true,
        behind: open ? live?.behind : null,
        mergeable: open ? live?.mergeable : undefined,
        base: h.base,
      })
    : [];
  const placed = insight?.files.length !== 0;
  const unknown = filesUnknown(h, insight);
  const nothingToSay = !open && !insightFailed && notes.length === 0 && unknown;
  const opened =
    h.state === "merged"
      ? `opened it ${ago(now, h.createdAt)}, merged ${h.mergedAt ? ago(now, h.mergedAt) : ""}`
      : `opened it ${ago(now, h.createdAt)}`;
  const route = h.head
    ? `, from ${h.fork && h.headOwner ? `${h.headOwner}:${h.head}` : h.head} into ${h.base ?? "main"}`
    : h.base
      ? `, into ${h.base}`
      : "";
  return (
    <div className="flex flex-col divide-y divide-line-default sm:min-h-[calc(100dvh-4.25rem)]">
      <section className="flex flex-wrap items-start gap-x-16 gap-y-4 px-6 py-7 max-sm:px-4 max-sm:pt-2 max-sm:pb-4">
        <div className="flex min-w-0 flex-1 basis-120 flex-col gap-3">
          <h2 className="type-title-28 text-balance break-words text-primary">{h.title}</h2>
          <div className="flex flex-wrap items-center gap-2 type-body-14 text-secondary">
            <Person
              name={author}
              login={h.author}
              size={20}
              {...(links.person(h.author ?? "") ? { href: links.person(h.author ?? "") } : {})}
            />
            <span className="max-sm:hidden">
              {opened}
              {route}
            </span>
            <span className="-ml-2 sm:hidden">, {ago(now, h.createdAt)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            {h.checks && <Checks state={checks.state} words={checks.words} />}
            <span className="flex items-center gap-2 type-small-13 text-secondary">
              <Size lines={lines} className="max-sm:hidden" />
              <span>
                {h.changedFiles !== null ? `${many(h.changedFiles, "file", "files")}, ` : ""}
                <span className="max-sm:hidden">
                  +{grouped(h.additions)} −{grouped(h.deletions)}
                </span>
                <span className="sm:hidden">{tight(lines)} lines</span>
              </span>
            </span>
            {h.labels.map((l) => (
              <Label key={l.name} name={l.name} className="max-sm:hidden" />
            ))}
          </div>
          {description && (
            <div className="min-h-15 max-w-170 type-body-14 text-primary max-sm:hidden">
              {description}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          {branch && (
            <Button href={branch} icon={GitBranch01} size="md" className="max-sm:hidden">
              Open the branch
            </Button>
          )}
          <Button
            variant={open ? "primary" : "secondary"}
            size="md"
            href={`${links.github}/pull/${h.number}`}
            trailing={ArrowUpRight}
            className="max-sm:h-11 max-sm:w-full"
            {...NEW_TAB}
          >
            {open ? "Review on GitHub" : "On GitHub"}
          </Button>
        </div>
      </section>

      <nav aria-label="This pull request" className="flex gap-6 px-6 max-sm:gap-5 max-sm:px-4">
        <ViewTab
          label="Conversation"
          current={view === "conversation"}
          href={links.pullTab(h.number, undefined)}
        />
        <ViewTab
          label="Changes"
          current={view === "changes"}
          count={h.changedFiles}
          href={links.pullTab(h.number, "changes")}
          onPointerEnter={onWarmChanges}
          onFocus={onWarmChanges}
        />
      </nav>

      {view === "changes" && (
        <section aria-label="What it changes" className="flex min-w-0 flex-col">
          {changes}
        </section>
      )}

      {view === "conversation" && !nothingToSay && (
        <div className="flex flex-col divide-y divide-line-default lg:flex-row lg:divide-x lg:divide-y-0">
          <section
            aria-label="Before you review"
            className={cx(
              "flex flex-col gap-5 p-6 max-sm:gap-4.5 max-sm:px-4",
              placed ? "shrink-0 lg:w-98" : "min-w-0 flex-1",
            )}
          >
            <h2 className="type-heading-20 text-primary">Before you review</h2>
            {insightFailed ? (
              <div className="flex flex-col items-start gap-3">
                <p className="type-body-14 text-secondary">What it changes could not be read.</p>
                <Button onClick={onRetry}>Try again</Button>
              </div>
            ) : !insight ? (
              <div aria-busy="true" aria-label="Loading">
                <SkeletonRow shape="two" />
                <SkeletonRow shape="two" />
                <SkeletonRow shape="two" />
              </div>
            ) : (
              <div className="min-h-17">
                {notes.length > 0 ? (
                  <Notes notes={notes} roomy wide={!placed} />
                ) : open && live === undefined ? (
                  <div aria-busy="true" aria-label="Loading">
                    <SkeletonRow shape="two" />
                  </div>
                ) : (
                  <p className="type-body-14 text-secondary">
                    {unknown ? NOT_BUILT : "Nothing in its files asks for care."}
                  </p>
                )}
              </div>
            )}
          </section>
          {placed && <Lands insight={insight} tree={tree} you={you} links={links} />}
        </div>
      )}

      {view === "conversation" && (
        <section className="flex flex-col gap-5 p-6 pb-7 max-sm:px-4" aria-labelledby="pull-course">
          <div className="flex flex-col gap-1">
            <h2 id="pull-course" className="type-heading-16 text-primary max-sm:type-heading-20">
              <span className="max-sm:hidden">{journey.title}</span>
              <span className="sm:hidden">{journey.short.title}</span>
            </h2>
            <p className="type-small-13 text-secondary">
              <span className="max-sm:hidden">{journey.note}</span>
              <span className="sm:hidden">{journey.short.note}</span>
            </p>
          </div>
          <ol className="flex gap-4 max-sm:hidden">
            {journey.steps.map((s, i) => (
              <Step
                key={s.key}
                state={s.state}
                title={s.title}
                when={s.when}
                last={i === journey.steps.length - 1}
              />
            ))}
          </ol>
          <ol className="flex flex-col sm:hidden">
            {journey.steps.map((s, i) => (
              <Step
                key={s.key}
                down
                state={s.state}
                title={s.title}
                when={s.when}
                last={i === journey.steps.length - 1}
              />
            ))}
          </ol>
        </section>
      )}

      {view === "conversation" && (
        <div className="flex flex-col divide-y divide-line-default xl:flex-row xl:divide-x xl:divide-y-0">
          <Files h={h} insight={insight} tree={tree} you={you} links={links} listed={listed} />
          <Beside
            h={h}
            now={now}
            you={you}
            links={links}
            live={live}
            asked={asked}
            pairs={pairs}
            nameOfLogin={nameOfLogin}
            commits={commits}
            insight={insight}
          />
        </div>
      )}
      {view === "conversation" && conversation && (
        <section className="flex flex-col gap-3 p-6 max-sm:px-4" aria-labelledby="pull-talk">
          <h2 id="pull-talk" className="type-heading-16 text-primary max-sm:type-heading-20">
            What was said
          </h2>
          {conversation}
        </section>
      )}
    </div>
  );
}

function Lands({
  insight,
  tree,
  you,
  links,
}: Pick<OneViewProps, "insight" | "tree" | "you" | "links">) {
  const landing = useMemo(
    () => (insight && tree ? landingOf(tree, insight, you) : null),
    [insight, tree, you],
  );
  const places = insight && tree !== null ? placesOf(insight).length : 0;
  const drawn = Math.min(PLACES_DRAWN, places);
  return (
    <section aria-labelledby="pull-lands" className="flex min-w-0 flex-1 flex-col max-sm:hidden">
      <div className="flex flex-wrap items-start gap-4 px-6 pt-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id="pull-lands" className="type-heading-16 text-primary">
            {places > 0
              ? `It lands in ${places === 1 ? "one place" : `${spelled(places)} places`}`
              : "Where it lands"}
          </h2>
          <p className="type-small-13 text-secondary">
            {places > drawn
              ? `The ${spelled(drawn)} folders it changes most. A column is a file, as tall as it has lines.`
              : "The folders it touches. A column is a file, as tall as it has lines. The named ones change most."}
          </p>
        </div>
        {places > 0 && (
          <div className="flex h-5.5 gap-4">
            <Key tone="changed">It changes</Key>
            {landing?.mine && <Key tone="you">And you look after it</Key>}
          </div>
        )}
      </div>
      {landing && landing.files.length > 0 ? (
        <PullLand
          label={`Where this pull request lands: ${many(places, "folder", "folders")}`}
          files={landing.files}
          height={432}
          onSelect={(chosen) => {
            const file = landing.files[chosen];
            const href = file ? links.file(file.id) : undefined;
            if (href) window.location.assign(href);
          }}
        />
      ) : insight === undefined || tree === undefined ? (
        <div className="p-6">
          <NotReadYet shape="land" className="h-96" />
        </div>
      ) : (
        <p className="p-6 type-body-14 text-secondary">{NOT_BUILT}</p>
      )}
    </section>
  );
}

const churnOf = (tree: GitTree | null | undefined) => {
  if (!tree) return null;
  return new Map(tree.paths.map((p, i) => [p, tree.churn[i] ?? 0]));
};

const COLUMNS = "flex items-center gap-3.5 px-6 @container";

function Files({
  h,
  insight,
  tree,
  you,
  links,
  listed,
}: Pick<OneViewProps, "h" | "insight" | "tree" | "you" | "links" | "listed">) {
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [all, setAll] = useState(false);
  const [every, setEvery] = useState(false);
  const folders = insight ? foldersOf(insight, you) : [];
  const inFolders = folders.reduce((n, f) => n + f.files.length, 0);
  const churn = churnOf(tree);
  const owners = new Map((insight?.owners ?? []).map((o) => [o.path, o.person]));
  const hot = new Set((insight?.companion?.hotspots ?? []).map((x) => x.path));
  const before = folders.map((_, i) => folders.slice(0, i).reduce((n, f) => n + f.files.length, 0));
  const limit = all ? Infinity : FILES_SHOWN;
  const flip = (folder: string) =>
    setFolded((s) => {
      const next = new Set(s);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  const row = (f: ChangedFolder["files"][number]) => {
    const owner = owners.get(f.path);
    const href = links.file(f.path);
    const added = f.added ?? 0;
    const removed = f.removed ?? 0;
    const commits = churn?.get(f.path);
    const flag = hot.has(f.path) ? "Hotspot" : !owner ? "New" : "";
    return (
      <li
        key={f.path}
        className={cx(
          COLUMNS,
          "relative h-9 border-b border-line-subtle hov:bg-surface-hover max-sm:h-auto max-sm:min-h-11 max-sm:px-4",
        )}
      >
        <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
          {href ? (
            <a
              href={href}
              title={f.path}
              className={cx("no-underline after:absolute after:inset-0 hov:underline", ringInside)}
            >
              {nameOf(f.path)}
            </a>
          ) : (
            <span title={f.path}>{nameOf(f.path)}</span>
          )}
        </span>
        <span
          className={cx(
            "w-18 shrink-0 type-small-13 @max-2xl:hidden",
            flag === "Hotspot" ? "text-watch" : "text-secondary",
          )}
        >
          {flag}
        </span>
        <span className="w-11 shrink-0 @max-2xl:hidden">
          <ChangeMark added={added} removed={removed} />
        </span>
        <span className="w-8.5 shrink-0 text-right type-small-13 text-primary">
          +{grouped(added)}
        </span>
        <span className="w-8.5 shrink-0 text-right type-small-13 text-tertiary">
          −{grouped(removed)}
        </span>
        <span
          className={cx(
            "w-23 shrink-0 text-right type-small-13 whitespace-nowrap @max-lg:hidden",
            commits ? "text-secondary" : "text-tertiary",
          )}
        >
          {commits ? many(commits, "commit", "commits") : tree === undefined ? "" : "–"}
        </span>
        <span className="w-33 shrink-0 @max-xl:hidden">
          {owner ? (
            <Person
              name={owner.name}
              login={owner.login}
              who={you && owner.login && lower(owner.login) === lower(you) ? "you" : "somebody"}
              size={20}
            />
          ) : null}
        </span>
      </li>
    );
  };
  return (
    <section className="flex min-w-0 flex-1 flex-col" aria-labelledby="pull-files">
      <div className="flex px-6 pt-6 pb-3 max-sm:px-4">
        <h2 id="pull-files" className="type-heading-16 text-primary max-sm:type-heading-20">
          What it changes
        </h2>
      </div>
      {!insight ? (
        <div aria-busy="true" aria-label="Loading">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonRow key={i} />
          ))}
        </div>
      ) : insight.files.length === 0 ? (
        filesUnknown(h, insight) ? (
          <Listed h={h} links={links} listed={listed} />
        ) : (
          <p className="px-6 pb-6 type-body-14 text-secondary max-sm:px-4">It changes no file.</p>
        )
      ) : (
        <>
          {!every && (
            <div className="flex flex-col px-4 pb-4 sm:hidden">
              <ul>
                {[...folders]
                  .sort((a, b) => b.added + b.removed - (a.added + a.removed))
                  .slice(0, FOLDERS_ON_A_PHONE)
                  .map((f) => (
                    <li key={f.folder} className="flex min-h-13 items-center gap-4">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate type-body-16-medium text-primary">
                          {f.folder || "the root"}
                        </span>
                        <span className="truncate type-small-13 text-secondary">
                          {many(f.files.length, "file", "files")}
                          {f.note ? `, ${f.note}` : ""}
                        </span>
                      </span>
                      <span className="type-body-14 text-primary">+{grouped(f.added)}</span>
                      <span className="type-body-14 text-tertiary">−{grouped(f.removed)}</span>
                    </li>
                  ))}
              </ul>
              <button
                type="button"
                onClick={() => setEvery(true)}
                className={cx(
                  "flex h-11 cursor-pointer items-center gap-1 type-body-16-medium text-primary",
                  ringInside,
                )}
              >
                All {many(inFolders, "file", "files")}
                <ChevronRight size={16} className="text-tertiary" aria-hidden />
              </button>
            </div>
          )}
          <div className={every ? "contents" : "contents max-sm:hidden"}>
            <div
              className={cx(
                COLUMNS,
                "h-8 border-b border-line-default type-small-13 text-tertiary max-sm:hidden",
              )}
            >
              <span className="min-w-0 flex-1">File</span>
              <span className="w-18 shrink-0 @max-2xl:hidden" />
              <span className="w-11 shrink-0 @max-2xl:hidden" />
              <span className="w-20.5 shrink-0 text-right">Lines</span>
              <span className="w-23 shrink-0 text-right @max-lg:hidden">All time</span>
              <span className="w-33 shrink-0 @max-xl:hidden">Main owner</span>
            </div>
            {folders.map((f, i) => {
              const open = !folded.has(f.folder);
              const shown = f.files.slice(0, Math.max(0, limit - (before[i] ?? 0)));
              if (shown.length === 0) return null;
              return (
                <div key={f.folder}>
                  <GroupHeader
                    title={f.folder || "the root"}
                    count={f.files.length}
                    note={f.note}
                    open={open}
                    onClick={() => flip(f.folder)}
                    className="sm:top-13 max-sm:h-11 max-sm:px-4"
                  />
                  {open && <ul>{shown.map(row)}</ul>}
                </div>
              );
            })}
            {(inFolders > limit || insight.filesTotal > inFolders) && (
              <div className="flex min-h-11 items-center gap-4 px-6 max-sm:px-4">
                {inFolders > limit ? (
                  <Button onClick={() => setAll(true)} className="max-sm:h-11">
                    All {grouped(inFolders)} files
                  </Button>
                ) : (
                  <span className="type-small-13 text-tertiary">
                    {grouped(insight.filesTotal - inFolders)} more past the first{" "}
                    {grouped(inFolders)}
                  </span>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

const folderPart = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const namePart = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function Listed({
  h,
  links,
  listed,
}: Pick<OneViewProps, "h" | "links"> & { listed: ListedFiles | undefined }) {
  const tab = links.pullTab(h.number, "changes");
  if (!listed || listed.loading)
    return (
      <div aria-busy="true" aria-label="Loading" className="pb-11">
        {Array.from({ length: Math.min(h.changedFiles ?? 5, FILES_SHOWN) }, (_, i) => (
          <div
            key={i}
            className="flex min-h-9 items-center border-b border-line-subtle px-6 max-sm:min-h-11 max-sm:px-4"
          >
            <span className="block h-2.5 w-65 max-w-[50%] rounded-[3px] bg-data-track" />
          </div>
        ))}
      </div>
    );
  if (!listed.read || listed.files.length === 0)
    return (
      <p className="px-6 pb-6 type-body-14 text-secondary max-sm:px-4">
        {NOT_BUILT}{" "}
        <a href={tab} className={cx("text-primary underline", ringInside)}>
          Its lines are on the Changes tab.
        </a>
      </p>
    );
  const shown = listed.files.slice(0, FILES_SHOWN);
  const all = listed.total ?? listed.files.length;
  return (
    <>
      <ul>
        {shown.map((f, i) => (
          <li
            key={f.path}
            className="relative flex min-h-9 items-center gap-3.5 border-b border-line-subtle px-6 hov:bg-surface-hover max-sm:min-h-11 max-sm:px-4"
          >
            <a
              href={`${tab}#${changeAnchor(i)}`}
              title={f.path}
              className={cx(
                "flex min-w-0 flex-1 no-underline after:absolute after:inset-0 hov:underline",
                ringInside,
              )}
            >
              <span className="min-w-0 shrink-[999] truncate type-body-14 text-tertiary max-sm:hidden">
                {folderPart(f.path)}
              </span>
              <span className="min-w-0 truncate type-body-14 text-primary">{namePart(f.path)}</span>
            </a>
            <span className="w-11 shrink-0 max-sm:hidden">
              <ChangeMark added={f.added} removed={f.removed} />
            </span>
            <span className="w-8.5 shrink-0 text-right type-small-13 text-primary">
              +{grouped(f.added)}
            </span>
            <span className="w-8.5 shrink-0 text-right type-small-13 text-tertiary">
              −{grouped(f.removed)}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex min-h-11 items-center px-6 max-sm:px-4">
        <a href={tab} className={cx("type-small-13 text-primary underline", ringInside)}>
          {all > shown.length
            ? `All ${grouped(all)} files and their lines`
            : "Their lines, on the Changes tab"}
        </a>
      </div>
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 p-6 max-sm:px-4">
      <h2 className="type-heading-16 text-primary max-sm:type-heading-20">{title}</h2>
      {children}
    </section>
  );
}

const RUN_LOOK = {
  passed: { Icon: CheckCircle, tone: "text-secondary", word: "passed" },
  failed: { Icon: XCircle, tone: "text-act", word: "failed" },
  running: { Icon: Loading02, tone: "text-watch", word: "running" },
  skipped: { Icon: MinusCircle, tone: "text-tertiary", word: "skipped" },
} as const;

const RUN_ORDER = { failed: 0, running: 1, passed: 2, skipped: 3 } as const;

function Beside({
  h,
  now,
  you,
  links,
  live,
  asked,
  pairs,
  nameOfLogin,
  commits,
  insight,
}: Pick<
  OneViewProps,
  "h" | "now" | "you" | "links" | "live" | "asked" | "pairs" | "commits" | "insight"
> & {
  nameOfLogin: (login: string | null) => string | undefined;
}) {
  const { offset } = useReportClock();
  const [allRuns, setAllRuns] = useState(false);
  const [allCommits, setAllCommits] = useState(false);
  const reviewers = reviewersRows({ ...h, asked: live?.read ? live.asked : asked }, now);
  const askedOnly = h.reviewers.filter((r) => !reviewers.some((x) => lower(x.login) === lower(r)));
  const rows = [...reviewers, ...askedOnly.map((login) => ({ login, words: "asked" }))];
  const read = rows.slice(0, 2).flatMap((r) => {
    const pair = pairs?.pairs.find(
      (p) =>
        lower(p.reviewer) === lower(r.login) && !!h.author && lower(p.author) === lower(h.author),
    );
    return pair ? [{ login: r.login, pulls: pair.pulls }] : [];
  });
  const authorFirst = (nameOfLogin(h.author) ?? h.author ?? "").split(" ")[0] ?? "";
  const readWords = read
    .map((r, i) => {
      const mine = !!you && lower(r.login) === lower(you);
      const name = mine ? "You" : (nameOfLogin(r.login)?.split(" ")[0] ?? r.login);
      return i === 0
        ? `${name} read ${grouped(r.pulls)} of ${authorFirst}’s pull requests in 12 months`
        : `${name} ${grouped(r.pulls)}`;
    })
    .join(", ");
  const runs = (live?.runs ?? [])
    .filter((r) => r.state !== "skipped")
    .sort((a, b) => RUN_ORDER[a.state] - RUN_ORDER[b.state]);
  const ran = Math.max(runs.length, live?.counts?.total ?? 0);
  const issues = (h.closes ?? []).map((c) => ({
    number: c.issue,
    title: c.title,
    seen: live?.issues.find((i) => i.number === c.issue),
  }));
  const list = [
    ...(commits && commits.length > 0
      ? commits
      : (insight?.landed ?? []).map((l) => ({
          sha: l.sha,
          subject: l.subject,
          author: l.person?.name ?? "",
          at: l.at,
        }))),
  ].sort((a, b) => b.at - a.at);
  const byAuthor = new Map<string, number>();
  for (const c of list) if (c.author) byAuthor.set(c.author, (byAuthor.get(c.author) ?? 0) + 1);
  const who = [...byAuthor.entries()].sort((a, b) => b[1] - a[1]);
  const total = h.commits ?? list.length;
  return (
    <aside
      aria-label="About this pull request"
      className="flex shrink-0 flex-col divide-y divide-line-default xl:w-85"
    >
      <Part title="Who reviews it">
        {rows.length === 0 ? (
          <p className="type-small-13 text-secondary">Nobody was asked, and nobody has.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {rows.map((r) => (
              <Who
                key={r.login}
                login={r.login}
                name={nameOfLogin(r.login)}
                you={you}
                detail={r.words}
              />
            ))}
          </div>
        )}
        {readWords && <p className="type-small-13 text-tertiary">{readWords}.</p>}
      </Part>
      {h.checks && (
        <Part title={checksNow(h, live).words}>
          {runs.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {runs.slice(0, allRuns ? runs.length : RUNS_SHOWN).map((r, i) => {
                const look = RUN_LOOK[r.state];
                const lasting =
                  r.startedAt !== null && r.finishedAt !== null
                    ? `in ${lasted(r.finishedAt - r.startedAt)}`
                    : look.word;
                return (
                  <li key={`${r.name}-${i}`} className="flex items-center gap-2">
                    <look.Icon size={16} className={cx("shrink-0", look.tone)} aria-hidden />
                    <span className="sr-only">{capital(look.word)}: </span>
                    {r.url ? (
                      <a
                        href={r.url}
                        {...NEW_TAB}
                        className={cx(
                          "min-w-0 flex-1 truncate type-body-14 text-primary no-underline hov:underline",
                          ringInside,
                        )}
                      >
                        {r.name}
                      </a>
                    ) : (
                      <span className="min-w-0 flex-1 truncate type-body-14 text-primary">
                        {r.name}
                      </span>
                    )}
                    <span className="shrink-0 type-small-13 text-secondary">{lasting}</span>
                  </li>
                );
              })}
            </ul>
          ) : live === undefined ? (
            <ul aria-busy="true" aria-label="Loading" className="flex flex-col gap-3">
              {Array.from({ length: Math.min(h.checkCounts?.total ?? 3, RUNS_SHOWN) }, (_, i) => (
                <li key={i} className="flex h-5 items-center">
                  <span className="block h-2.5 w-40 rounded-[3px] bg-data-track" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-small-13 text-secondary">
              {live && !live.read
                ? "Sign in to see each check by name."
                : "On its last commit, as GitHub said."}
            </p>
          )}
          {runs.length > RUNS_SHOWN && !allRuns && (
            <Button onClick={() => setAllRuns(true)} size="xs" className="self-start max-sm:h-11">
              {runs.length < ran
                ? `${grouped(runs.length)} of ${grouped(ran)}`
                : `All ${grouped(ran)}`}{" "}
              checks
            </Button>
          )}
        </Part>
      )}
      {issues.length > 0 && (
        <Part
          title={`It closes ${issues.length === 1 ? "an issue" : `${grouped(issues.length)} issues`}`}
        >
          <ul className="flex flex-col gap-3">
            {issues.map((i) => {
              const href = links.issue(i.number);
              return (
                <li key={i.number} className="flex flex-col">
                  {href ? (
                    <a
                      href={href}
                      className={cx(
                        "truncate type-body-14 text-primary no-underline hov:underline",
                        ringInside,
                      )}
                      title={i.title}
                    >
                      {i.title}
                    </a>
                  ) : (
                    <span className="truncate type-body-14 text-primary">{i.title}</span>
                  )}
                  <span className="type-small-13 text-tertiary">
                    #{i.number}
                    {i.seen && h.state === "open"
                      ? `, open for ${lasted(now - i.seen.openedAt)}`
                      : ""}
                    {i.seen && i.seen.people > 1
                      ? `, ${grouped(i.seen.people)} people follow it`
                      : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </Part>
      )}
      {total > 0 && list.length > 0 && (
        <Part title={total === 1 ? "Its commit" : `Its ${grouped(total)} commits`}>
          <ul className="flex flex-col gap-2.5">
            {list.slice(0, allCommits ? list.length : COMMITS_SHOWN).map((c) => {
              const href = links.commit(c.sha);
              return (
                <li key={c.sha} className="flex flex-col">
                  {href ? (
                    <a
                      href={href}
                      className={cx(
                        "truncate type-body-14 text-primary no-underline hov:underline",
                        ringInside,
                      )}
                      title={c.subject}
                    >
                      {c.subject}
                    </a>
                  ) : (
                    <span className="truncate type-body-14 text-primary">{c.subject}</span>
                  )}
                  <span className="type-small-13 text-tertiary" title={date(c.at, offset)}>
                    {ago(now, c.at)}
                  </span>
                </li>
              );
            })}
          </ul>
          {who.length > 1 && (
            <p className="type-small-13 text-secondary">
              {who
                .slice(0, 3)
                .map(([name, n]) => `${grouped(n)} by ${name.split(" ")[0]}`)
                .join(", ")}
            </p>
          )}
          {list.length > COMMITS_SHOWN && !allCommits && (
            <Button
              onClick={() => setAllCommits(true)}
              size="xs"
              className="self-start max-sm:h-11"
            >
              {list.length < total ? "Show" : "All"} {grouped(list.length)}
            </Button>
          )}
        </Part>
      )}
    </aside>
  );
}

export function PullSkeletonView() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className="flex flex-col divide-y divide-line-default"
    >
      <div className="flex flex-col gap-3 px-6 py-7 max-sm:px-4">
        <span className="block h-7 w-105 max-w-full rounded-[3px] bg-data-track" />
        <span className="block h-4 w-90 max-w-full rounded-[3px] bg-data-track" />
        <span className="block h-4 w-60 max-w-full rounded-[3px] bg-data-track" />
      </div>
      <div className="flex flex-col divide-y divide-line-default lg:flex-row lg:divide-x lg:divide-y-0">
        <div className="shrink-0 lg:w-98">
          <SkeletonRow shape="two" />
          <SkeletonRow shape="two" />
          <SkeletonRow shape="two" />
        </div>
        <div className="flex-1 p-6 max-sm:hidden">
          <NotReadYet shape="land" className="h-96" />
        </div>
      </div>
      <div>
        {[0, 1, 2, 3, 4].map((i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}
