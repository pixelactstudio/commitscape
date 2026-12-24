import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ChevronDown, ChevronUp } from "@untitledui/icons";
import {
  UNKNOWN_PERSON,
  type CommitPage,
  type CommitRow,
  type Folders,
  type Meta,
  type Outline,
  type People,
} from "@commitscape/data";
import { botCommits, historyDays, WHOLE } from "../briefs";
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
  titleOf,
  toldByMessage,
  type Tag,
} from "../commits/model";
import { commitListOptions, commitRowOptions, windowCountOptions } from "../commits/queries";
import { clock, DAY } from "../commits/stream";
import { useCommit, useReleases } from "../commits/useCommit";
import { briefQuery, dataQuery, useSource } from "../data";
import { WEEKDAYS } from "../drawings/format";
import { Filter, FilterMenu, IconButton, Refreshing, SkeletonRow, WaitingPane } from "../ds";
import { PageBar } from "../ds/frame/PageBar";
import { useReportClock } from "../ds/now";
import { date, day, dayAt, grouped, many, short } from "../format";
import { useShortcuts } from "../keys";
import { useTo } from "../entityLink";
import { NO_DRILL, screenRoute, TITLES, type Go, type Route } from "../route";
import * as to from "../to";
import type { BarProps, OwnBar } from "./bar";
import type { ScreenProps } from "./props";

/** The Commits screen: the list by day, or one commit's page when the address names one. */
export function Commits({ meta, route, go }: ScreenProps) {
  return route.sha ? (
    <OneCommit key={route.sha} sha={route.sha} meta={meta} route={route} go={go} />
  ) : (
    <CommitList meta={meta} route={route} go={go} />
  );
}

const NO_TAGS: readonly Tag[] = [];

const listed = new WeakMap<CommitRow, ListCommit>();

function itemOf(r: CommitRow, page: CommitPage, offset: number): ListCommit {
  const held = listed.get(r);
  if (held) return held;
  const { title, pull } = titleOf(r.subject);
  const person = page.people[String(r.personId)];
  const item: ListCommit = {
    sha: r.sha,
    title,
    pull,
    person: {
      name: person && person.id !== UNKNOWN_PERSON ? person.name : "Someone unknown",
      login: person?.login ?? null,
    },
    kind: kindLine(page.kinds[r.kind], r.scope),
    added: r.added,
    removed: r.removed,
    time: clock(r.landed, offset),
    hour: ((((r.landed + offset * 60) % DAY) + DAY) % DAY) / 3600,
  };
  listed.set(r, item);
  return item;
}

function CommitList({ meta, route, go }: Pick<ScreenProps, "meta" | "route" | "go">) {
  const source = useSource();
  const client = useQueryClient();
  const link = useTo();
  const { now, offset } = useReportClock();
  const list = useInfiniteQuery({
    ...commitListOptions(source, route),
    placeholderData: keepPreviousData,
  });
  const outline = useQuery(dataQuery<Outline>(source, "/api/outline", {}));
  const days = useQuery(briefQuery(source, historyDays, WHOLE));
  const count = useQuery(windowCountOptions(source, "1y", meta));
  const { releases, reading } = useReleases();
  const who = route.who ?? route.person;
  const bots = useQuery(briefQuery(source, botCommits, { window: "all" }));
  const everyone = dataQuery<People>(source, "/api/people", { window: "all" });
  const people = useQuery({ ...everyone, enabled: who !== undefined }).data?.data;
  const everyFolder = dataQuery<Folders>(source, "/api/folders", { window: "all" });
  const folders = useQuery({ ...everyFolder, enabled: false }).data?.data;

  const pages = list.data?.pages;
  const first = pages?.[0];
  const filtered = filteredOf(route);
  const tags = releases?.tags ?? NO_TAGS;
  const all = days.data?.data ?? null;
  const commitsOn = (d: number) => all?.days[d - all.first_day] ?? 0;

  const built = useMemo(() => {
    if (!pages) return null;
    const rows = pages.flatMap((p) => p.rows);
    const items = new Map<string, ListCommit>();
    for (const p of pages) for (const r of p.rows) items.set(r.sha, itemOf(r, p, offset));
    const groups = dayGroups(rows, offset);
    const order = groups.flatMap((g) => g.rows.map((r) => r.sha));
    return { rows: rows.length, groups, items, order, at: new Map(order.map((s, i) => [s, i])) };
  }, [pages, offset]);
  const today = dayAt(now, offset);
  const hasMore = !!list.hasNextPage;
  const shown = useMemo<ListDay[] | null>(() => {
    if (!built) return null;
    const { groups, items } = built;
    return groups.map((g, i) => {
      const cut = hasMore && i === groups.length - 1;
      const held = all ? (all.days[g.day - all.first_day] ?? 0) : 0;
      return {
        day: g.day,
        title: dayTitle(g.day, today),
        count: cut && !filtered ? Math.max(g.rows.length, held) : g.rows.length,
        release: dayRelease(g.rows, tags),
        rows: g.rows.map((r) => items.get(r.sha)!),
        cut,
      };
    });
  }, [built, tags, filtered, hasMore, all, today]);
  const rows = built?.order.length ?? 0;

  const total = first?.total ?? rows;
  const outlined = outline.data?.data ?? null;
  const whole = outlined
    ? bots.data
      ? listTitle(outlined.commits, outlined.people, bots.data.data ?? 0)
      : null
    : !outline.isPending && first
      ? many(first.all, "commit", "commits")
      : null;
  const title = !filtered ? whole : first ? many(total, "commit matches", "commits match") : null;
  const waiting = releases?.waiting ?? null;
  const sub = !first
    ? null
    : filtered
      ? whole === null
        ? null
        : `In all: ${whole}.`
      : reading || days.isLoading || count.isLoading
        ? null
        : listSub({
            window: "1y",
            inWindow: count.data?.total ?? null,
            waiting,
            today: commitsOn(today),
            released: releases ? tags.length > 0 : true,
          });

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
  const picked =
    route.peek === "none" || (first && rows === 0)
      ? null
      : (route.peek ?? shown?.[0]?.rows[0]?.sha ?? null);
  const at = picked === null ? -1 : (built?.at.get(picked) ?? -1);
  const order = built?.order ?? [];
  const pick = (sha: string | undefined) => sha && go({ peek: sha }, true);
  const known = useMemo(() => {
    if (!pages || picked === null) return undefined;
    const page = pages.find((p) => p.rows.some((r) => r.sha === picked));
    const row = page?.rows.find((r) => r.sha === picked);
    return page && row ? { ...page, rows: [row], next: null, total: 1 } : undefined;
  }, [pages, picked]);

  const under = route.under;
  const inner = (folders?.folders ?? []).flatMap((f) => [f, ...f.inside]);
  const filters = !first ? null : reading ? (
    <span aria-hidden className="h-8 max-sm:h-11" />
  ) : (
    <>
      <FilterMenu
        name="Person"
        search="Find a person"
        onWake={() => client.prefetchQuery(everyone)}
        value={who === undefined ? null : String(who)}
        options={[...(people?.people ?? [])]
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
          onWake={() => client.prefetchQuery(everyFolder)}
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
            .map((t) => ({ value: t.name, label: t.name, hint: date(t.time, offset) }))}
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
      history={all ? { first: all.first_day, counts: all.days } : null}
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
      hrefOf={(sha) => link.href(to.commit(sha)) ?? "#"}
      releaseHref={(tag) => link.href(to.release(tag))}
      error={list.error?.message ?? null}
      nothing={
        first && rows === 0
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
        hasMore
          ? {
              onMore: () => void list.fetchNextPage({ cancelRefetch: false }),
              busy: list.isFetchingNextPage,
              failed: list.isFetchNextPageError,
              loaded: rows,
            }
          : null
      }
      finish={
        route.tag
          ? "That is every commit of the release."
          : filtered
            ? `That is all ${grouped(total)} that ${total === 1 ? "matches" : "match"}.`
            : "That is the first commit."
      }
      stale={list.isPlaceholderData}
      resetKey={JSON.stringify([commitQueryOf(route), route.tag, route.base])}
      peek={
        picked ? (
          <PickedPeek
            sha={picked}
            meta={meta}
            known={known}
            onPrevious={at > 0 ? () => pick(order[at - 1]) : undefined}
            onNext={at >= 0 && at < order.length - 1 ? () => pick(order[at + 1]) : undefined}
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
  known,
  onPrevious,
  onNext,
  onClose,
}: {
  sha: string;
  meta: Meta;
  known?: CommitPage;
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
}) {
  const link = useTo();
  const c = useCommit(sha, meta, known);
  const held = useRef<ReactNode>(null);
  if (c.missing) return null;
  let view: ReactNode = null;
  if (c.settled && c.title) {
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
          !c.released && c.waiting
            ? `${many(c.waiting, "commit waits", "commits wait")}`
            : undefined,
      });
    const lines = c.totals ? c.totals.added + c.totals.removed : null;
    const moment = dayTitle(dayAt(c.at, c.offset), c.today);
    view = (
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
        total={c.filesTotal}
        lines={lines}
        facts={facts}
        onPrevious={onPrevious}
        onNext={onNext}
        onClose={onClose}
      />
    );
    held.current = view;
  }
  return (
    <Refreshing busy={view === null && held.current !== null} markPlace="top-4 right-28">
      {view ?? held.current ?? (
        <div aria-busy className="flex flex-col pt-13">
          {Array.from({ length: 5 }, (_, i) => (
            <SkeletonRow key={i} />
          ))}
        </div>
      )}
    </Refreshing>
  );
}

function OneCommit({ sha, meta, route, go }: { sha: string; meta: Meta; route: Route; go: Go }) {
  const link = useTo();
  const c = useCommit(sha, meta, undefined, true);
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
  if (c.loading || !c.title || !c.head) return <CommitLoading />;
  const written = dayAt(c.at, c.offset);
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
      filesTotal={c.filesTotal}
      cut={c.cut}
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

/** The Commits screen while it is read: its heading, the search and rows of commits in their shape, down to the foot of the window. */
export function CommitsLoading() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-4 px-6 pt-7 pb-5 max-sm:px-4">
        <span aria-hidden className="my-1 h-6.5 w-80 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="my-1 h-3 w-96 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-10 w-full rounded-md bg-data-track" />
      </div>
      <div className="border-t border-line-default">
        <WaitingPane
          height="calc(100dvh - 13rem)"
          rows={24}
          shape="one"
          rowClassName="h-11"
          words="Reading commits"
        />
      </div>
    </div>
  );
}
