import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, Copy01, Rss01 } from "@untitledui/icons";
import {
  NOT_IN_REPORT,
  RELEASE_COMMITS,
  TOP_MAX,
  type HostedRelease,
  type HostedReleaseRow,
  type HostedReleases,
  type Params,
  type ReleaseCommits,
  type WaitingDays,
  type Yours,
} from "@commitscape/data";
import { copyText } from "../clipboard";
import { useData, useLazyData, useSection, useSource } from "../data";
import { Button } from "../ds/Button";
import { PageFailed } from "../ds/frame/Frame";
import { useReportClock } from "../ds/now";
import { PaneHeader } from "../ds/PaneHeader";
import { SkeletonRow } from "../ds/SkeletonRow";
import { date, dayAt, grouped, many } from "../format";
import { useGitOptional } from "../git/source";
import { useIsReader, useReader } from "../reader";
import { useRepo } from "../repo";
import { clock } from "../commits/stream";
import {
  buildUp,
  changedFolders,
  headline,
  inYear,
  isPre,
  kindTotals,
  linesOf,
  majorsOf,
  noteGroups,
  notesOf,
  note,
  tideOf,
  waitingCommits,
  wordsOf,
  yearTitle,
} from "../releases/model";
import { withWords } from "../releases/description";
import { releaseAsk, UNRELEASED, unreleasedRow } from "../releases/picker";
import { ReleaseView } from "../releases/ReleaseView";
import { ReleasesView } from "../releases/ReleasesView";
import type { NamedProps, ScreenBar, ScreenProps } from "./props";

const OLDER = 100;
const RECENT = 10;
const YEAR = 365 * 86_400;

const listed = (family: string | undefined) => ({
  top: TOP_MAX,
  channel: "all",
  ...(family ? { family } : {}),
});

const repoUrl = (repo: { owner: string; name: string } | null) =>
  repo ? `https://github.com/${repo.owner}/${repo.name}` : null;

/** The Releases screen: what is out and what waits, or one release when the address names it. */
export function ReleasesScreen(props: ScreenProps) {
  if (props.route.tag) return <OneRelease {...props} tag={props.route.tag} />;
  return <ReleaseList {...props} />;
}

function useReleases(family: string | undefined) {
  return useData<HostedReleases>("/api/releases", listed(family));
}

/** The Release range a tag is asked with, its row, or why there is nothing to ask. */
function useAsk(list: HostedReleases | null, tag: string, base: string | undefined) {
  const anyPair = useSource().ranges === true;
  const rows = list?.tags ?? [];
  const row: HostedReleaseRow | null =
    tag === UNRELEASED
      ? list
        ? unreleasedRow(list, Number.MAX_SAFE_INTEGER)
        : null
      : (rows.find((r) => r.name === tag) ?? null);
  return { row, ask: row ? releaseAsk(rows, row, base, anyPair) : null };
}

function ReleaseList({ meta, route, go }: ScreenProps) {
  const repo = useRepo();
  const git = useGitOptional();
  const list = useReleases(route.family);
  const { now, offset } = useReportClock();
  const { id: me } = useReader();
  const yours = useLazyData<Yours>(me === null ? null : "/api/yours", {
    window: "all",
    id: me ?? 0,
  });
  const data = list.data;
  const lately = data?.tags.some((t) => t.time > meta.anchor - YEAR) ?? true;
  const waiting = useSection<WaitingDays>("/api/waiting", { window: lately ? "1y" : "all" });
  const count = data?.unreleased?.commits ?? 0;
  const { ask } = useAsk(data, UNRELEASED, undefined);
  const params = ask?.kind === "ask" && count > 0 ? ask.params : null;
  const commits = useLazyData<ReleaseCommits>(params ? RELEASE_COMMITS : null, {
    ...params,
    list: "commits",
    top: 4,
  });
  const notes = useLazyData<HostedRelease>(params ? "/api/release" : null, params ?? {});
  if (list.error !== null || !data)
    return (
      <PageFailed
        words={
          list.error === NOT_IN_REPORT
            ? "This Report was written before commitscape counted releases."
            : "The releases could not be read."
        }
      />
    );
  const anchor = meta.anchor;
  const trunk = git?.status.branch ?? "main";
  const name = repo?.name ?? "This repository";
  const stable = linesOf(data.tags, { pre: false, offset });
  const hasPre = data.tags.some(isPre);
  const pre = route.channel === "all";
  const major = route.rline === undefined ? null : Number(route.rline);
  const lines = linesOf(data.tags, { pre, major, offset });
  const mainFamily = !route.family || route.family === (data.main_family ?? "");
  const tide = !mainFamily
    ? null
    : waiting.missing
      ? "missing"
      : !waiting.data
        ? null
        : waiting.data.released
          ? tideOf(waiting.data)
          : stable.length > 0
            ? "none"
            : null;
  const year = lines.filter((l) => l.time > anchor - YEAR);
  const recent = year.length > 0 ? year : lines.slice(0, RECENT);
  const extra = Math.max(0, (route.page ?? 1) - 1) * OLDER;
  const shown = major !== null ? lines : lines.slice(0, recent.length + extra);
  const title =
    major !== null
      ? `${many(lines.length, "tag", "tags")} in v${major}`
      : stable.length === 0 && lines.length === 0
        ? "No releases"
        : yearTitle(
            inYear(lines, anchor),
            mainFamily && !pre ? (data.summary?.in_year ?? null) : null,
          );
  const families = data.families
    .filter((f) => f.family !== null && f.tags > 0)
    .map((f) => ({ value: f.family ?? "", label: f.family || (repo?.name ?? "Main") }));
  const empty = data.tags.every((t) => t.channel === null);
  return (
    <ReleasesView
      headline={headline(stable[0], count, now, offset)}
      note={
        empty
          ? "This repository has no version tags. Tag a commit such as v1.0.0 and it shows here; until then every commit waits."
          : note(data.summary, name, typeof tide === "object" && tide !== null)
      }
      anchor={anchor}
      trunk={trunk}
      copy={
        params ? (
          <CopyNotes
            label={count === 1 ? "Copy it as notes" : `Copy the ${grouped(count)} as notes`}
            text={notes.data?.notes ?? null}
          />
        ) : undefined
      }
      tide={tide}
      title={title}
      lines={shown}
      older={major !== null ? 0 : lines.length - shown.length}
      onOlder={() => go({ page: (route.page ?? 1) + 1 }, true)}
      yours={new Map((yours.data?.releases ?? []).map((r) => [r.tag, r.commits]))}
      pre={hasPre ? pre : null}
      onPre={(v) => go({ channel: v ? "all" : undefined, page: undefined }, true)}
      families={families}
      family={route.family ?? data.main_family ?? ""}
      onFamily={(f) =>
        go({
          family: f === (data.main_family ?? "") ? undefined : f,
          page: undefined,
          rline: undefined,
        })
      }
      major={major}
      onMajor={(m) => go({ rline: m === null ? undefined : String(m), page: undefined }, true)}
      waiting={commits.data ? waitingCommits(commits.data) : null}
      waitingCount={count}
      majors={majorsOf(data.tags)}
    />
  );
}

function Said({ title, note: text, go }: { title: string; note?: string; go: ScreenProps["go"] }) {
  return (
    <div className="flex flex-col items-start gap-4 px-6 py-7 max-sm:px-4">
      <PaneHeader lead title={title} note={text} />
      <Button onClick={() => go({ tag: undefined, base: undefined })}>Every release</Button>
    </div>
  );
}

function releasedWords(
  row: HostedReleaseRow,
  commits: number,
  base: string | null,
  now: number,
  offset: number,
) {
  if (row.name === UNRELEASED)
    return `Not released yet. ${many(commits, "commit", "commits")} since ${base ?? "the first"}`;
  const days = dayAt(now, offset) - dayAt(row.time, offset);
  const day = days === 0 ? "today" : days === 1 ? "yesterday" : date(row.time, offset);
  const pre = row.channel === "pre-release" ? "Pre-release, released " : "Released ";
  return `${pre}${day}, ${clock(row.time, offset)}`;
}

function OneRelease({ meta, route, go, tag }: ScreenProps & { tag: string }) {
  const repo = useRepo();
  const git = useGitOptional();
  const list = useReleases(route.family);
  const { row, ask } = useAsk(list.data, tag, route.base);
  if (list.error !== null) return <PageFailed words="The releases could not be read." />;
  if (!row || !ask)
    return (
      <Said
        title={`No tag named ${tag}`}
        note="It may have been deleted since the last read."
        go={go}
      />
    );
  if (ask.kind !== "ask")
    return (
      <Said
        title={`${tag} has no Release range`}
        note={
          ask.kind === "none" ? ask.why : "This Report holds only each tag’s default comparison."
        }
        go={go}
      />
    );
  return (
    <Release
      row={row}
      params={ask.params}
      anchor={meta.anchor}
      trunk={git?.status.branch ?? "main"}
      url={repoUrl(repo)}
      go={go}
    />
  );
}

function Release({
  row,
  params,
  anchor,
  trunk,
  url,
  go,
}: {
  row: HostedReleaseRow;
  params: Params;
  anchor: number;
  trunk: string;
  url: string | null;
  go: ScreenProps["go"];
}) {
  const release = useData<HostedRelease>("/api/release", params);
  const isYou = useIsReader();
  const { now, offset } = useReportClock();
  if (release.error !== null || !release.data) {
    if (release.error === NOT_IN_REPORT)
      return <Said title="This Report does not hold this release" go={go} />;
    return <PageFailed words="This release could not be read." />;
  }
  const r = release.data;
  const unreleased = row.name === UNRELEASED;
  const people = [...r.people]
    .sort((a, b) => b.commits - a.commits || a.person.name.localeCompare(b.person.name))
    .map((p) => ({
      id: p.person.id,
      name: p.person.name,
      login: p.person.login,
      commits: p.commits,
      you: isYou(p.person),
    }));
  const firsts = r.people
    .filter((p) => p.first_time)
    .map((p) => {
      const login = p.person.login?.toLowerCase();
      return {
        id: p.person.id,
        name: p.person.name,
        login: p.person.login,
        pull: (login && r.pulls.find((x) => x.author?.toLowerCase() === login)?.number) || null,
      };
    });
  const tag = unreleased ? "Unreleased work" : r.tag;
  const words = unreleased ? "What waits for the next release" : wordsOf(row);
  const days =
    r.base_time !== null ? Math.max(1, Math.round((r.tag_time - r.base_time) / 86_400)) : null;
  const from = r.base_time ?? null;
  const short = (t: number, on = offset) => date(t, on).replace(/ \d{4}$/, "");
  return (
    <ReleaseView
      tag={tag}
      title={words || `What went into ${r.tag}`}
      released={releasedWords(row, r.commits, r.base, now, offset)}
      compare={
        r.base && url
          ? {
              base: r.base,
              href: `${url}/compare/${encodeURIComponent(r.base)}...${unreleased ? "HEAD" : encodeURIComponent(r.tag)}`,
            }
          : null
      }
      commits={r.commits}
      days={days}
      rows={buildUp(r.build_up ?? [], from, r.tag_time, offset)}
      from={from}
      to={unreleased ? anchor : r.tag_time}
      fromWords={from !== null ? short(from) : short(r.build_up?.[0]?.day ?? 0, 0)}
      toWords={short(unreleased ? anchor : r.tag_time)}
      kinds={kindTotals(r.kinds)}
      sha={row.commit || null}
      onTrunk={!unreleased && row.mainline ? trunk : null}
      before={r.base && from !== null ? { tag: r.base, date: date(from, offset) } : null}
      yours={people.find((p) => p.you)?.commits ?? 0}
      breaking={r.breaking}
      description={r.github?.body ?? null}
      groups={withWords(noteGroups(notesOf(r.notes), r, isYou), r.github?.body)}
      empty={r.why_empty ?? "No commit in this release."}
      left={r.notes_left}
      people={people}
      firsts={firsts}
      folders={changedFolders(r.areas)}
      copy={<CopyNotes label="Copy the notes" text={r.notes} />}
    />
  );
}

function CopyNotes({ label, text }: { label: string; text: string | null }) {
  const [done, setDone] = useState(false);
  const [ready, setReady] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setReady(true);
    return () => window.clearTimeout(timer.current);
  }, []);
  return (
    <>
      <Button
        icon={done ? Check : Copy01}
        disabled={!ready || text === null}
        onClick={() => {
          void copyText(text ?? "").then(() => {
            setDone(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setDone(false), 2000);
          });
        }}
      >
        {done ? "Copied" : label}
      </Button>
      <span role="status" className="sr-only">
        {done ? "The notes are on the clipboard" : ""}
      </span>
    </>
  );
}

function ReleaseBar({
  tag,
  route,
  share,
}: {
  tag: string;
  route: ScreenProps["route"];
  share?: ReactNode;
}) {
  const repo = useRepo();
  const list = useReleases(route.family);
  const { ask } = useAsk(list.data, tag, route.base);
  const notes = useLazyData<HostedRelease>(
    ask?.kind === "ask" ? "/api/release" : null,
    ask?.kind === "ask" ? ask.params : {},
  );
  const url = repoUrl(repo);
  return (
    <span className="contents max-sm:hidden">
      <CopyNotes label="Copy the notes" text={notes.data?.notes ?? null} />
      {share}
      {url && (
        <Button
          href={
            tag === UNRELEASED ? `${url}/commits` : `${url}/releases/tag/${encodeURIComponent(tag)}`
          }
          trailing={ArrowUpRight}
        >
          Open on GitHub
        </Button>
      )}
    </span>
  );
}

/** What the page bar of Releases holds: the feed and the way to GitHub, or one release's notes, share and page. */
function ReleasesActions({ route, share }: ScreenProps & { share?: ReactNode }) {
  const repo = useRepo();
  if (route.tag) return <ReleaseBar tag={route.tag} route={route} share={share} />;
  const url = repoUrl(repo);
  if (!url) return null;
  return (
    <span className="contents max-sm:hidden">
      {repo?.visibility !== "Private" && (
        <Button href={`${url}/releases.atom`} icon={Rss01}>
          Follow by RSS
        </Button>
      )}
      <Button href={`${url}/releases`} trailing={ArrowUpRight}>
        Open on GitHub
      </Button>
    </span>
  );
}

/** What the Releases page puts in its bar, with the way back from one release. */
export function releasesBar(props: NamedProps): ScreenBar {
  const { route, hrefOf } = props;
  return {
    ...(route.tag === undefined
      ? {}
      : {
          title: route.tag === UNRELEASED ? "Unreleased work" : route.tag,
          crumb: { page: "Releases", href: hrefOf({ screen: "releases", tag: undefined }) },
        }),
    instead: <ReleasesActions {...props} />,
    phoneActions: false,
  };
}

/** The Releases screen while its tags are read, in its final shape. */
export function ReleasesSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading the releases"
      className="flex w-full flex-col"
    >
      <div className="flex flex-col gap-1 px-6 pt-7 pb-5 max-sm:px-4 max-sm:pt-5">
        <span className="h-8.5 w-120 max-w-full rounded-sm bg-data-track" />
        <span className="h-5 w-160 max-w-full rounded-sm bg-data-track" />
      </div>
      <SkeletonRow shape="chart" className="h-63.5" />
      <div className="border-t border-line-default" />
      {Array.from({ length: 9 }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}
