import { useCallback, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp } from "@untitledui/icons";
import {
  UNKNOWN_PERSON,
  type CommitPage,
  type CommitRow,
  type Days,
  type Folders,
  type Meta,
  type Outline,
  type People,
} from "@commitscape/data";
import { CommitsView, type ListCommit, type ListDay } from "../commits/CommitsView";
import { CommitView } from "../commits/CommitView";
import { CopySha, Peek, type CommitFact } from "../commits/Peek";
import {
  commitQueryOf,
  dayGroups,
  dayRelease,
  dayTitle,
  filteredOf,
  inWords,
  kindLine,
  kindWord,
  listSub,
  listTitle,
  stableTags,
  titleOf,
  toldByMessage,
} from "../commits/model";
import { commitListOptions, commitRowOptions, windowCountOptions } from "../commits/queries";
import { clock, DAY } from "../commits/stream";
import { useCommit, useReleases } from "../commits/useCommit";
import { dataQuery, useLazyData, useSource } from "../data";
import { WEEKDAYS } from "../drawings/format";
import { Filter, FilterMenu, IconButton, SkeletonRow } from "../ds";
import { PageBar } from "../ds/frame/PageBar";
import { day, grouped, many, short } from "../format";
import { useShortcuts } from "../keys";
import { useTo } from "../entityLink";
import { NO_DRILL, screenRoute, TITLES, type Go, type Route } from "../route";
import * as to from "../to";
import type { BarProps, OwnBar } from "./bar";
import type { ScreenProps } from "./props";

const SPINE_DAYS = 364;

/** The Commits screen: the list by day, or one commit's page when the address names one. */
export function Commits({ meta, route, go }: ScreenProps) {
  return route.sha ? (
    <OneCommit key={route.sha} sha={route.sha} meta={meta} route={route} go={go} />
  ) : (
    <CommitList meta={meta} route={route} go={go} />
  );
}

function CommitList({ meta, route, go }: Pick<ScreenProps, "meta" | "route" | "go">) {
  const source = useSource();
  const link = useTo();
  const list = useInfiniteQuery({
    ...commitListOptions(source, route),
    placeholderData: keepPreviousData,
  });
  const outline = useQuery(dataQuery<Outline>(source, "/api/outline", {}));
  const days = useQuery(dataQuery<Days>(source, "/api/days", { window: "all" }));
  const count = useQuery(windowCountOptions(source, "1y", meta));
  const releases = useReleases();
  const people = useLazyData<People>("/api/people", { window: "all" });
  const folders = useLazyData<Folders>(source.folders ? "/api/folders" : null, { window: "all" });

  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const names = Object.assign(
    {},
    ...(list.data?.pages.map((p) => p.people) ?? []),
  ) as CommitPage["people"];
  const filtered = filteredOf(route);
  const tags = stableTags(releases);
  const all = days.data?.data ?? null;
  const groups = dayGroups(rows);
  const today = Math.max(Math.floor(meta.anchor / DAY), filtered ? 0 : (groups[0]?.day ?? 0));
  const commitsOn = (d: number) => all?.commits[d - all.first_day] ?? 0;

  const item = (r: CommitRow): ListCommit => {
    const { title, pull } = titleOf(r.subject);
    const person = names[String(r.personId)];
    return {
      sha: r.sha,
      href: link.href(to.commit(r.sha)) ?? "#",
      title,
      pull,
      person: {
        name: person && person.id !== UNKNOWN_PERSON ? person.name : "Someone unknown",
        login: person?.login ?? null,
      },
      kind: kindLine(first?.kinds[r.kind], r.scope),
      added: r.added,
      removed: r.removed,
      time: clock(r.landed, r.offset),
    };
  };

  const shown: ListDay[] | null = first
    ? groups.map((g, i) => {
        const cut = !!list.hasNextPage && i === groups.length - 1;
        const release = dayRelease(g.rows, tags);
        return {
          day: g.day,
          title: dayTitle(g.day, today),
          count: cut && !filtered ? Math.max(g.rows.length, commitsOn(g.day)) : g.rows.length,
          release: release && {
            ...release,
            href: release.tag ? link.href(to.release(release.tag)) : undefined,
          },
          hours: cut
            ? null
            : g.rows.map((r) => ((((r.at + r.offset * 60) % DAY) + DAY) % DAY) / 3600),
          rows: g.rows.map(item),
          cut,
        };
      })
    : null;

  const spine = (() => {
    if (!all || all.commits.length === 0) return null;
    let busy = all.commits.length - 1;
    while (busy > 0 && !all.commits[busy]) busy--;
    const newest = all.first_day + busy;
    const end =
      route.until !== undefined && route.until <= newest - SPINE_DAYS ? route.until : newest;
    const from = end - SPINE_DAYS + 1;
    return {
      first: from,
      days: Array.from(
        { length: SPINE_DAYS },
        (_, i) => all.commits[from + i - all.first_day] ?? 0,
      ),
    };
  })();

  const total = first?.total ?? rows.length;
  const outlined = outline.data?.data ?? null;
  const title = outlined
    ? listTitle(outlined.commits, outlined.people)
    : first
      ? many(first.all, "commit", "commits")
      : null;
  const waiting = releases ? (releases.unreleased?.commits ?? 0) : null;
  const sub = !first
    ? null
    : filtered
      ? `${grouped(total)} ${total === 1 ? "matches" : "match"}.`
      : releases || count.data
        ? listSub({
            window: "1y",
            inWindow: count.data?.total ?? null,
            waiting,
            today: commitsOn(today),
            released: releases ? tags.length > 0 : true,
          })
        : null;

  const clear = () =>
    go(
      {
        ...NO_DRILL,
        q: undefined,
        person: undefined,
        folder: undefined,
        from: undefined,
        to: undefined,
        tag: undefined,
        base: undefined,
        peek: undefined,
      },
      true,
    );
  const onQuery = useCallback((q: string) => go({ q: q.trim() || undefined }, true), [go]);
  const picked = route.peek === "none" ? null : (route.peek ?? shown?.[0]?.rows[0]?.sha ?? null);
  const loaded = shown?.flatMap((d) => d.rows.map((r) => r.sha)) ?? [];
  const at = picked === null ? -1 : loaded.indexOf(picked);
  const pick = (sha: string | undefined) => sha && go({ peek: sha }, true);
  const moreRows = list.hasNextPage;

  const under = route.under;
  const inner = (folders.data?.folders ?? []).flatMap((f) => [f, ...f.inside]);
  const who = route.who ?? route.person;
  const filters = first && (
    <>
      <FilterMenu
        name="Person"
        search="Find a person"
        value={who === undefined ? null : String(who)}
        options={[...(people.data?.people ?? [])]
          .sort((a, b) => b.commits - a.commits)
          .slice(0, 300)
          .map((p) => ({
            value: String(p.person.id),
            label: p.person.name,
            hint: short(p.commits),
            person: p.person,
          }))}
        onChange={(v) =>
          go({ who: v === null ? undefined : Number(v), person: undefined, peek: undefined }, true)
        }
      />
      <FilterMenu
        name="Kind"
        value={route.kind ?? null}
        options={first.kinds.map((k, i) => ({ value: String(i), label: kindWord(k) }))}
        onChange={(v) => go({ kind: v ?? undefined, peek: undefined }, true)}
      />
      {source.folders && (
        <FilterMenu
          name="Folder"
          search="Find a folder"
          value={under ?? null}
          options={inner.map((f) => ({ value: f.path, label: f.path, hint: short(f.commits) }))}
          onChange={(v) => go({ under: v ?? undefined, folder: undefined, peek: undefined }, true)}
        />
      )}
      {(tags.length > 0 || route.tag) && (
        <FilterMenu
          name="Release"
          search="Find a release"
          value={route.tag ?? null}
          options={[...tags]
            .reverse()
            .slice(0, 200)
            .map((t) => ({ value: t.name, label: t.name, hint: day(Math.floor(t.time / DAY)) }))}
          onChange={(v) => go({ tag: v ?? undefined, base: undefined, peek: undefined }, true)}
        />
      )}
      <Narrowed route={route} go={go} />
    </>
  );

  return (
    <CommitsView
      title={title}
      sub={sub}
      filters={filters}
      query={route.q ?? ""}
      onQuery={onQuery}
      spine={spine}
      onJump={(d) =>
        go({ until: d, since: undefined, from: undefined, to: undefined, peek: undefined }, true)
      }
      back={
        route.until !== undefined && route.since === undefined
          ? {
              label: "Back to the newest",
              onBack: () => go({ until: undefined, peek: undefined }, true),
            }
          : null
      }
      days={shown}
      error={list.error?.message ?? null}
      nothing={
        first && rows.length === 0
          ? filtered
            ? {
                title: "No commit matches",
                reason: commitQueryOf(route).q
                  ? `Nothing mentions “${commitQueryOf(route).q}” with these filters.`
                  : "Nothing is left with these filters.",
                onClear: clear,
              }
            : {
                title: "No commits yet",
                reason: "Nothing has reached the default branch.",
              }
          : null
      }
      selected={picked}
      onPick={(sha) => pick(sha)}
      onClose={picked ? () => go({ peek: "none" }, true) : undefined}
      more={
        moreRows ? { onMore: () => void list.fetchNextPage(), busy: list.isFetchingNextPage } : null
      }
      stale={list.isPlaceholderData}
      peek={
        picked ? (
          <PickedPeek
            key={picked}
            sha={picked}
            meta={meta}
            onPrevious={at > 0 ? () => pick(loaded[at - 1]) : undefined}
            onNext={at >= 0 && at < loaded.length - 1 ? () => pick(loaded[at + 1]) : undefined}
            onClose={() => go({ peek: "none" }, true)}
          />
        ) : undefined
      }
    />
  );
}

/** The narrowing that came with the address and has no menu of its own, each to be taken off. */
function Narrowed({ route, go }: { route: Route; go: Go }) {
  const off = (change: Partial<Route>) => () => go({ ...change, peek: undefined }, true);
  const chips: { name: string; value: string; clear: () => void }[] = [];
  if (route.scope)
    chips.push({ name: "Scope", value: route.scope, clear: off({ scope: undefined }) });
  if (route.since !== undefined || route.until !== undefined)
    chips.push({
      name: "Days",
      value:
        route.since === route.until && route.since !== undefined
          ? day(route.since)
          : [route.since, route.until].map((d) => (d === undefined ? "…" : day(d))).join(" to "),
      clear: off({ since: undefined, until: undefined }),
    });
  if (route.from !== undefined || route.to !== undefined)
    chips.push({
      name: "Dates",
      value: [route.from, route.to].map((d) => (d === undefined ? "…" : day(d))).join(" to "),
      clear: off({ from: undefined, to: undefined }),
    });
  if (route.weekday !== undefined || route.hour !== undefined)
    chips.push({
      name: "Time",
      value: [
        route.weekday === undefined ? null : WEEKDAYS[route.weekday],
        route.hour === undefined ? null : `${String(route.hour).padStart(2, "0")}:00`,
      ]
        .filter(Boolean)
        .join(" "),
      clear: off({ weekday: undefined, hour: undefined }),
    });
  if (route.branches === "all")
    chips.push({ name: "Branches", value: "All", clear: off({ branches: undefined }) });
  if (route.merges === "in")
    chips.push({ name: "Merges", value: "Shown", clear: off({ merges: undefined }) });
  return (
    <>
      {chips.map((c) => (
        <Filter key={c.name} name={c.name} value={c.value} onClear={c.clear} />
      ))}
    </>
  );
}

function PickedPeek({
  sha,
  meta,
  onPrevious,
  onNext,
  onClose,
}: {
  sha: string;
  meta: Meta;
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
}) {
  const link = useTo();
  const c = useCommit(sha, meta);
  if (c.missing) return null;
  if (c.loading || !c.title)
    return (
      <div aria-busy className="flex flex-col pt-13">
        {Array.from({ length: 5 }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    );
  const facts: CommitFact[] = [];
  if (c.kind)
    facts.push({
      name: "Kind",
      value: c.kind,
      detail: toldByMessage(c.subject) ? "Told from its message" : undefined,
    });
  if (c.pullNumber !== null) {
    const approvals = (c.pull?.reviews ?? []).filter((r) => r.approvedAt !== null);
    const who = approvals[0]?.login;
    facts.push({
      name: "Pull request",
      value: (
        <a href={link.href(to.pull(c.pullNumber))} className="hover:underline">
          #{c.pullNumber}
        </a>
      ),
      detail: who
        ? approvals.length === 1
          ? `${c.nameOf(who) === "you" ? "You" : c.nameOf(who)} approved it`
          : `${inWords(approvals.length)} approvals`
        : undefined,
    });
  }
  const closes = c.pull?.closes?.[0];
  if (closes) facts.push({ name: "Closes", value: `#${closes.issue}`, detail: closes.title });
  if (c.released !== null || c.waiting !== null)
    facts.push({
      name: "Release",
      value: c.released ? (
        <a href={link.href(to.release(c.released))} className="hover:underline">
          {c.released}
        </a>
      ) : (
        "Not released yet"
      ),
      detail:
        !c.released && c.waiting ? `${many(c.waiting, "commit waits", "commits wait")}` : undefined,
    });
  const lines = c.totals ? c.totals.added + c.totals.removed : null;
  const moment = dayTitle(Math.floor((c.at + c.offset * 60) / DAY), c.today);
  return (
    <Peek
      sha={c.sha}
      href={link.href(to.commit(c.sha)) ?? "#"}
      github={c.github}
      title={c.title}
      author={{
        ...c.author,
        href: c.author.id === null ? undefined : link.href(to.person(c.author.id)),
      }}
      coauthors={c.coauthors}
      when={`${moment === "Today" || moment === "Yesterday" ? moment.toLowerCase() : moment} ${clock(c.at, c.offset)}`}
      message={c.body}
      files={c.files}
      lines={lines}
      facts={facts}
      onPrevious={onPrevious}
      onNext={onNext}
      onClose={onClose}
    />
  );
}

function OneCommit({ sha, meta, route, go }: { sha: string; meta: Meta; route: Route; go: Go }) {
  const link = useTo();
  const c = useCommit(sha, meta);
  const [shut, setShut] = useState(false);
  const open = shut ? null : (route.path ?? c.files?.[0]?.path ?? null);
  const onOpen = (path: string | null) => {
    setShut(path === null);
    if (path === null) return;
    go({ path }, true);
    requestAnimationFrame(() =>
      document.getElementById(`file-${path}`)?.scrollIntoView({ block: "nearest" }),
    );
  };
  if (c.missing)
    return (
      <div className="flex flex-col gap-1 px-6 py-10 max-sm:px-4">
        <h2 className="type-heading-20 text-primary">No commit {sha.slice(0, 7)} here</h2>
        <p className="type-body-14 text-secondary">
          {c.missingWords ?? "Nothing in this Report's history has that id."}
        </p>
      </div>
    );
  if (c.loading || !c.title) return <CommitLoading />;
  const written = Math.floor((c.at + c.offset * 60) / DAY);
  const wrote =
    written === c.today
      ? "wrote it today"
      : written === c.today - 1
        ? "wrote it yesterday"
        : `wrote it on ${dayTitle(written, c.today).replace(/^\w+ /, "")}`;
  return (
    <CommitView
      title={c.title}
      author={{
        ...c.author,
        href: c.author.id === null ? undefined : link.href(to.person(c.author.id)),
      }}
      coauthors={c.coauthors}
      when={wrote}
      pull={
        c.pullNumber === null
          ? null
          : { number: c.pullNumber, href: link.href(to.pull(c.pullNumber)) }
      }
      github={c.github}
      body={c.body}
      journey={c.journey}
      files={c.files}
      totals={c.totals}
      noLines={c.linesError}
      loadingLines={c.linesPending}
      open={open}
      onOpen={onOpen}
      fileHref={(path) => link.href(to.file(path))}
      worth={c.worth}
    />
  );
}

function CommitLoading() {
  return (
    <div aria-busy className="flex flex-col">
      <div className="flex flex-col gap-4 px-6 py-7 max-sm:px-4">
        <span aria-hidden className="h-6.5 w-140 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-3 w-60 rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-3 w-180 max-w-full rounded-[3px] bg-data-track" />
      </div>
      <div className="border-t border-line-default">
        {Array.from({ length: 6 }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}

/** The newer and older commit beside the one on the page, found from where it stands in the history. */
function useNeighbours(sha: string) {
  const source = useSource();
  const found = useQuery(commitRowOptions(source, sha));
  const row = found.data?.rows[0];
  const near = (query: { from?: number; to?: number; limit: number }) => ({
    queryKey: ["commits", source.id, { ...query, mainline: 1 as const, merges: 0 as const }],
    queryFn: () => source.commits({ ...query, mainline: 1, merges: 0 }),
    enabled: !!row,
    staleTime: Infinity,
    retry: false,
  });
  const older = useQuery(near({ to: row?.landed, limit: 3 }));
  const newer = useQuery(
    near({ from: row?.landed, to: (row?.landed ?? 0) + 30 * DAY, limit: 200 }),
  );
  const next = (page: CommitPage | undefined, by: 1 | -1) => {
    const rows = page?.rows ?? [];
    const at = rows.findIndex((r) => r.sha === row?.sha);
    return at < 0 ? undefined : rows[at + by]?.sha;
  };
  return { older: next(older.data, 1), newer: next(newer.data, -1) };
}

/** The way to the newer and the older commit, on the page bar of one commit; J and K do the same. */
function CommitSteps({ sha, go }: { sha: string; go: Go }) {
  const { older, newer } = useNeighbours(sha);
  const open = (next: string | undefined) =>
    next ? () => go({ sha: next, path: undefined }) : undefined;
  const steps = { older: open(older), newer: open(newer) };
  useShortcuts({ j: () => steps.older?.(), k: () => steps.newer?.() });
  return (
    <span className="flex gap-1">
      <IconButton
        size="xs"
        icon={ChevronUp}
        label="Newer commit (K)"
        onClick={steps.newer}
        disabled={!steps.newer}
      />
      <IconButton
        size="xs"
        icon={ChevronDown}
        label="Older commit (J)"
        onClick={steps.older}
        disabled={!steps.older}
      />
    </span>
  );
}

/** The copy of a commit's id beside its name on the page bar. */
function CommitId({ sha }: { sha: string }) {
  const source = useSource();
  const found = useQuery(commitRowOptions(source, sha));
  return <CopySha sha={found.data?.rows[0]?.sha ?? sha} />;
}

/** One commit's page bar: its short id, the way back to Commits and to the commits beside it. */
export function commitBar({ route, go, link }: BarProps): OwnBar | null {
  const sha = route.sha;
  if (!sha) return null;
  return {
    bar: (
      <PageBar
        title={sha.slice(0, 7)}
        crumb={{ page: TITLES.commits, href: link(screenRoute(route, "commits")) }}
        beside={<CommitId sha={sha} />}
        actions={<CommitSteps sha={sha} go={go} />}
        backOnly
      />
    ),
    page: `Commit ${sha.slice(0, 7)}`,
  };
}

/** The Commits screen while it is read: its heading, the search and rows of commits in their shape. */
export function CommitsLoading() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-4 px-6 pt-7 pb-5 max-sm:px-4">
        <span aria-hidden className="h-6.5 w-80 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-3 w-96 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-10 w-full rounded-md bg-data-track" />
      </div>
      <div className="border-t border-line-default">
        {Array.from({ length: 10 }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    </div>
  );
}
