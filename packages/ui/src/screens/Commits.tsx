import { EntityLink } from "../kit/link";
import * as to from "../to";
import { useCallback, useMemo, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  CalendarDays,
  Clock,
  GitMerge,
  Shapes,
  Tag as TagIcon,
  Users,
  X,
  SearchX,
  GitCommitHorizontal,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import {
  pullOf,
  releasePage,
  TOP_MAX,
  UNKNOWN_PERSON,
  type Activity,
  type CommitPage,
  type CommitQuery,
  type CommitRow,
  type HostedReleases,
  type People,
  type PersonRef,
} from "@commitscape/data";
import { useLazyData, useSource } from "../data";
import { useGitOptional } from "../git/source";
import { compact, grouped, many, WINDOW_WORDS, within } from "../format";
import { focusOf, NO_DRILL, type Route } from "../route";
import { Avatar, Badge, cx, Swatch } from "../sheet/atoms";
import { Button, MoreLink, Segmented } from "../sheet/controls";
import { FilterField, FilterSelect } from "../sheet/filters";
import { RuleH } from "../sheet/layout";
import { SectionState, Skel } from "../sheet/states";
import { fill, STEP } from "../sheet/tones";
import {
  clock,
  DAY,
  DAY_SHOWN,
  daysOf,
  dayWords,
  kindOf,
  landedDay,
  shortDay,
  stripOf,
  type DayGroup,
  type StreamItem,
  type Tag,
} from "../commits/stream";
import { ReleasedIn } from "../pulls/ReleasedIn";
import { UNRELEASED } from "../releases/picker";
import type { ScreenProps } from "./props";

const SPANS: Record<string, number> = { "30d": 30 * DAY, "90d": 90 * DAY, "1y": 365 * DAY };
const PAGE = 100;

function rangeOf(params: ScreenProps["params"], anchor: number): { from?: number; to?: number } {
  if (params.from !== undefined || params.to !== undefined)
    return {
      from: params.from === undefined ? undefined : Number(params.from),
      to: params.to === undefined ? undefined : Number(params.to),
    };
  const span = SPANS[String(params.window)];
  return span === undefined ? {} : { from: anchor - span, to: anchor };
}

/** The Commit List: the Window's commits by Kind in one strip, then every commit as a stream on a spine, a day at a time, the releases cutting it where they shipped; found by words, Kind, Scope and person, and by whatever a chart was clicked for. */
export function Commits({ meta, route, params, go }: ScreenProps) {
  const source = useSource();
  const git = useGitOptional();
  const range = rangeOf(params, meta.anchor);
  const asked = route.q?.trim() ?? "";
  const who = route.who ?? route.person;
  const query: CommitQuery = {
    q: asked || undefined,
    person: who,
    kind: route.kind === undefined ? undefined : Number(route.kind),
    scope: route.scope,
    from: range.from,
    to: range.to,
    since: route.since,
    until: route.until,
    weekday: route.weekday,
    hour: route.hour,
    merges: route.merges === "out" ? 0 : undefined,
    mainline: route.branches === "all" ? undefined : 1,
    under: route.under ?? focusOf(route).folder,
    limit: PAGE,
  };
  const release = route.tag ? { tag: route.tag, base: route.base } : null;
  const pages = useInfiniteQuery({
    queryKey: ["commits", source.id, release ?? query],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      release ? releasePage(source, release, pageParam) : source.commits(query, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: CommitPage) => last.next ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: false,
  });
  const windowed: CommitQuery = { from: range.from, to: range.to, limit: 1 };
  const onMain = useQuery({
    queryKey: ["commits", source.id, { ...windowed, mainline: 1 }],
    queryFn: () => source.commits({ ...windowed, mainline: 1 }),
    staleTime: Infinity,
    retry: false,
  });
  const offMain = useQuery({
    queryKey: ["commits", source.id, { ...windowed, mainline: 0 }],
    queryFn: () => source.commits({ ...windowed, mainline: 0 }),
    staleTime: Infinity,
    retry: false,
  });
  const activity = useLazyData<Activity>("/api/activity", params);
  const releases = useLazyData<HostedReleases>("/api/releases", { top: TOP_MAX });
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const rows = useMemo(() => pages.data?.pages.flatMap((p) => p.rows) ?? [], [pages.data]);
  const first = pages.data?.pages[0];
  const people: Record<string, PersonRef> = useMemo(
    () => Object.assign({}, ...(pages.data?.pages.map((p) => p.people) ?? [])),
    [pages.data],
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isPlaceholderData } = pages;
  const top = route.until === undefined && route.to === undefined && params.to === undefined;
  const tags: Tag[] = useMemo(
    () =>
      (releases.data?.tags ?? [])
        .filter((t) => t.version && t.mainline !== false)
        .map((t) => ({
          name: t.name,
          time: t.time,
          step: t.step,
          channel: t.channel,
          commits: t.commits,
          people: t.people,
        })),
    [releases.data],
  );
  const days = useMemo(
    () => daysOf(rows, tags, { top, more: !!hasNextPage }),
    [rows, tags, top, hasNextPage],
  );
  const onPerson = useCallback((id: number) => go({ screen: "people", id, tab: undefined }), [go]);
  const onPull = useCallback(
    (pr: number) => go({ screen: "pulls", pr, id: undefined, ...NO_DRILL, q: undefined }),
    [go],
  );
  const onTag = useCallback(
    (tag: string) => go({ screen: "releases", tag, base: undefined, ...NO_DRILL, q: undefined }),
    [go],
  );
  const filtered =
    asked !== "" ||
    who !== undefined ||
    route.kind !== undefined ||
    route.scope !== undefined ||
    route.since !== undefined ||
    route.until !== undefined ||
    route.weekday !== undefined ||
    route.hour !== undefined ||
    !!route.under ||
    !!route.tag;
  const clear = () =>
    go({ ...NO_DRILL, person: undefined, q: undefined, tag: undefined, base: undefined }, true);
  const total = first?.total ?? rows.length;
  const today = Math.floor(meta.anchor / DAY);
  const unreleased = releases.data?.unreleased;
  const solo = (activity.data?.people.length ?? 2) <= 1;
  return (
    <div className="flex w-full flex-col">
      <KindsSection
        route={route}
        go={go}
        onMain={onMain.data?.total ?? null}
        offMain={offMain.data?.total ?? null}
        activity={activity.data}
        names={first?.kinds ?? []}
        error={activity.error}
        span={within(
          params.from !== undefined || params.to !== undefined
            ? "range"
            : String(params.window ?? "all"),
        )}
      />
      <RuleH />
      <section
        aria-label="Commit List"
        className="flex w-full flex-col gap-3 px-4 pt-5 pb-8 sm:px-sheet-pad"
      >
        {route.tag && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              trailing={X}
              onClick={() => go({ tag: undefined, base: undefined }, true)}
            >
              {`Released in ${route.tag}${route.base ? ` since ${route.base}` : ""}`}
            </Button>
            {first && (
              <span className="t-small text-ink-3">
                {many(first.total ?? 0, "commit", "commits")}, Merge Commits left out
              </span>
            )}
          </div>
        )}
        <Toolbar
          route={route}
          go={go}
          params={params}
          kinds={first?.kinds ?? []}
          solo={solo}
          people={people}
        />
        {pages.error && !pages.data ? (
          <SectionState
            kind="error"
            title="The commits could not be read"
            text={pages.error.message}
            minHeight={320}
          />
        ) : !first ? (
          <StreamSkeleton />
        ) : rows.length === 0 ? (
          filtered ? (
            <NoMatch
              query={query}
              route={route}
              people={people}
              kinds={first.kinds}
              all={onMain.data?.total ?? first.all}
              onClear={clear}
              go={go}
            />
          ) : (
            <SectionState
              icon={GitCommitHorizontal}
              title="No commits in this Window"
              text={`Nothing landed on ${route.branches === "all" ? "any branch" : "the default branch"} in ${WINDOW_WORDS[String(params.window)] ?? "the dates chosen"}.`}
              action={
                params.window !== "all"
                  ? {
                      label: "Show all time",
                      onClick: () => go({ window: "all", from: undefined, to: undefined }),
                    }
                  : undefined
              }
              minHeight={320}
            />
          )
        ) : (
          <div
            className={cx(
              "flex flex-col gap-5 transition-opacity",
              isPlaceholderData && "opacity-60",
            )}
            aria-busy={pages.isFetching || undefined}
          >
            {top &&
              unreleased &&
              unreleased.commits > 0 &&
              !filtered &&
              route.branches !== "all" && (
                <ReleaseMarker
                  name="Unreleased work"
                  what={`${many(unreleased.commits, "commit", "commits")} from ${many(unreleased.people, "person", "people")} wait for the next release`}
                  more="See what waits"
                  onOpen={() => onTag(UNRELEASED)}
                />
              )}
            {days.map((g, i) => (
              <Day
                key={`${g.day}:${i}`}
                group={g}
                today={today}
                link={first.link}
                people={people}
                kinds={first.kinds}
                solo={solo}
                full={
                  opened.has(g.day) || (route.since !== undefined && route.since === route.until)
                }
                onFull={() => setOpened((s) => new Set(s).add(g.day))}
                loading={i === days.length - 1 && isFetchingNextPage}
                onPerson={onPerson}
                onPull={git ? onPull : undefined}
                onTag={onTag}
              />
            ))}
          </div>
        )}
        {first && rows.length > 0 && (
          <>
            <RuleH className="mt-2" />
            <div className="flex min-h-[26px] flex-wrap items-center justify-between gap-3 px-2">
              <span role="status" className="t-small text-ink-3 tabular-nums">
                {hasNextPage
                  ? `${grouped(rows.length)} of ${many(total, "commit", "commits")}, newest first`
                  : rows.length === 1
                    ? "The only commit"
                    : `All ${many(rows.length, "commit", "commits")}, newest first`}
                {route.merges === "out" ? ", merges hidden" : ""}
              </span>
              {hasNextPage && (
                <Button
                  size="sm"
                  icon={ArrowDown}
                  onClick={() => void fetchNextPage()}
                  disabled={isFetchingNextPage}
                >
                  {isFetchingNextPage ? "Reading…" : "Older commits"}
                </Button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function KindsSection({
  route,
  go,
  onMain,
  offMain,
  activity,
  names,
  error,
  span,
}: {
  route: Route;
  go: ScreenProps["go"];
  onMain: number | null;
  offMain: number | null;
  activity: Activity | null;
  names: readonly string[];
  error: string | null;
  span: string;
}) {
  const strip = activity && names.length > 0 ? stripOf(activity.kinds, names) : null;
  const sum = strip?.reduce((s, k) => s + k.commits, 0) ?? 0;
  const chosen = route.kind === undefined ? null : Number(route.kind);
  const pick = (index: number) => go({ kind: chosen === index ? undefined : String(index) }, true);
  return (
    <section
      aria-label="The Window's commits"
      className="flex w-full flex-col gap-5 px-4 pt-8 pb-6 sm:px-sheet-pad"
    >
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-3">
        {onMain === null ? (
          <Skel w={360} h={24} />
        ) : (
          <p className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="t-figure-l text-ink tabular-nums">{grouped(onMain)}</span>
            <span className="t-body text-ink-2">
              {onMain === 1 ? "commit" : "commits"} on the Mainline {span}
            </span>
            {offMain !== null && offMain > 0 && (
              <span className="t-body text-ink-3">and {grouped(offMain)} on other branches</span>
            )}
          </p>
        )}
        <Segmented
          label="Which commits"
          value={route.branches === "all" ? "all" : "main"}
          options={[
            { value: "main", label: "Main only" },
            { value: "all", label: "Every branch" },
          ]}
          onChange={(v) => go({ branches: v === "all" ? "all" : undefined }, true)}
        />
      </div>
      <div className="flex flex-col gap-3">
        {error ? (
          <p className="m-0 t-small text-ink-3">
            The Kinds of the Window’s commits could not be read.
          </p>
        ) : !strip ? (
          <div aria-hidden className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <Skel h={8} />
              <Skel w={420} h={16} className="max-w-full" />
            </div>
            <Skel w={480} h={16} className="max-w-full" />
          </div>
        ) : strip.length === 0 ? (
          <p className="m-0 t-small text-ink-3">No commits in the Window to tell apart by Kind.</p>
        ) : (
          <>
            <div
              role="group"
              aria-label="Commits by Kind; choose one to list only those"
              className="hidden w-full gap-[3px] md:flex"
            >
              {strip.map((k) => {
                const { label, tone } = kindOf(k.kind);
                const on = chosen === k.index;
                return (
                  <button
                    key={k.kind}
                    type="button"
                    aria-pressed={on}
                    title={`${grouped(k.commits)} ${label.toLowerCase()} commits, ${Math.round((k.commits * 100) / Math.max(1, sum))}%`}
                    onClick={() => pick(k.index)}
                    className={cx(
                      "plain-button group flex flex-col gap-2 pe-2 text-start",
                      chosen !== null && !on && "opacity-45",
                    )}
                    style={{ flex: `${k.commits} 1 0`, minWidth: "max-content" }}
                  >
                    <span
                      className="block h-2 w-full rounded-[2px] transition-opacity group-hover:opacity-80"
                      style={{ background: fill(tone) }}
                    />
                    <span className="flex items-baseline gap-1.5 whitespace-nowrap">
                      <span className="t-small-m text-ink">{label}</span>
                      <span className="t-small text-ink-3 tabular-nums">{grouped(k.commits)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col gap-3 md:hidden">
              <span className="flex h-2 w-full gap-[1.5px] overflow-hidden rounded-[2px]">
                {strip.map((k) => (
                  <span
                    key={k.kind}
                    className="block h-full"
                    style={{ flex: `${k.commits} 1 0`, background: fill(kindOf(k.kind).tone) }}
                  />
                ))}
              </span>
              <span className="flex flex-wrap gap-x-3.5 gap-y-1.5">
                {strip.map((k) => (
                  <button
                    key={k.kind}
                    type="button"
                    aria-pressed={chosen === k.index}
                    onClick={() => pick(k.index)}
                    className="plain-button inline-flex items-center gap-1.5 t-small text-ink-2"
                  >
                    <Swatch tone={kindOf(k.kind).tone} />
                    <span className="font-medium text-ink">{kindOf(k.kind).label}</span>
                    <span className="text-ink-3 tabular-nums">{grouped(k.commits)}</span>
                  </button>
                ))}
              </span>
            </div>
            <p className="m-0 t-small text-ink-3">
              By Commit Kind, told from each commit’s own words. The same colours mark the list
              below.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function Toolbar({
  route,
  go,
  params,
  kinds,
  solo,
  people,
}: {
  route: Route;
  go: ScreenProps["go"];
  params: ScreenProps["params"];
  kinds: readonly string[];
  solo: boolean;
  people: Record<string, PersonRef>;
}) {
  const who = route.who ?? route.person;
  const everyone = useLazyData<People>("/api/people", params);
  const activity = useLazyData<Activity>("/api/activity", params);
  const listed = (everyone.data?.people ?? []).slice(0, 300).map((r) => ({
    value: String(r.person.id),
    label: r.person.name,
    hint: grouped(r.commits),
    lead: <Avatar login={r.person.login} name={r.person.name} size={16} />,
  }));
  const chosen = who === undefined ? undefined : people[String(who)];
  if (who !== undefined && chosen && !listed.some((p) => p.value === String(who)))
    listed.unshift({
      value: String(who),
      label: chosen.name,
      hint: "",
      lead: <Avatar login={chosen.login} name={chosen.name} size={16} />,
    });
  const scopes = (activity.data?.scopes ?? []).map((s) => ({
    value: s.scope,
    label: s.scope,
    hint: grouped(s.commits),
  }));
  if (route.scope && !scopes.some((s) => s.value === route.scope))
    scopes.unshift({ value: route.scope, label: route.scope, hint: "" });
  return (
    <div role="toolbar" aria-label="Find commits" className="flex flex-wrap items-center gap-2">
      <FilterField
        name="commits"
        label="Find commits by subject, hash, person or #pull request"
        placeholder="Subject, person or #pull request"
        value={route.q ?? ""}
        onChange={(q) => go({ q: q.trim() ? q : undefined }, true)}
      />
      <FilterSelect
        label="Kind"
        icon={Shapes}
        value={route.kind ?? null}
        options={kinds.map((k, i) => ({
          value: String(i),
          label: kindOf(k).label,
          lead: <Swatch tone={kindOf(k).tone} />,
        }))}
        onChange={(v) => go({ kind: v ?? undefined }, true)}
      />
      {scopes.length > 0 && (
        <FilterSelect
          label="Scope"
          icon={TagIcon}
          value={route.scope ?? null}
          options={scopes}
          search="Find a Scope"
          onChange={(v) => go({ scope: v ?? undefined }, true)}
        />
      )}
      {!solo && (
        <FilterSelect
          label="Author"
          icon={Users}
          all="Everyone"
          value={who === undefined ? null : String(who)}
          options={listed}
          search="Find a person"
          onChange={(v) => go({ who: v === null ? undefined : Number(v), person: undefined }, true)}
        />
      )}
      <span className="hidden flex-1 sm:block" />
      <Button
        size="sm"
        variant="ghost"
        icon={GitMerge}
        onClick={() => go({ merges: route.merges === "out" ? undefined : "out" }, true)}
        className={route.merges === "out" ? "text-ink-3" : undefined}
      >
        {route.merges === "out" ? "Merges hidden" : "Merges shown"}
      </Button>
      <JumpToDay until={route.until} onJump={(until) => go({ until, since: undefined }, true)} />
    </div>
  );
}

function JumpToDay({
  until,
  onJump,
}: {
  until: number | undefined;
  onJump: (day: number | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const value = until === undefined ? "" : new Date(until * DAY * 1000).toISOString().slice(0, 10);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="plain-button press focus-ring inline-flex h-[26px] items-center gap-1 rounded-md px-[9px] t-small-m text-ink-2 hover:bg-hover hover:text-ink">
        <CalendarDays size={14} strokeWidth={1.75} aria-hidden />
        Jump to a day
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="z-50 flex w-[240px] flex-col gap-2 rounded-lg bg-canvas p-3 shadow-overlay outline-none data-closed:hidden"
      >
        <label className="flex flex-col gap-1.5 t-small text-ink-2">
          The list starts at the end of
          <input
            type="date"
            defaultValue={value}
            onChange={(e) => {
              const t = Date.parse(`${e.target.value}T00:00:00Z`);
              if (Number.isFinite(t)) {
                onJump(Math.floor(t / 1000 / DAY));
                setOpen(false);
              }
            }}
            className="h-8 rounded-md border border-rule-strong bg-canvas px-2 t-body text-ink outline-none focus:border-ink-4"
          />
        </label>
        {until !== undefined && (
          <Button
            size="sm"
            variant="ghost"
            icon={X}
            onClick={() => {
              onJump(undefined);
              setOpen(false);
            }}
          >
            Back to the newest
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Day({
  group,
  today,
  link,
  people,
  kinds,
  solo,
  full,
  onFull,
  loading,
  onPerson,
  onPull,
  onTag,
}: {
  group: DayGroup;
  today: number;
  link: string | null;
  people: Record<string, PersonRef>;
  kinds: readonly string[];
  solo: boolean;
  full: boolean;
  onFull: () => void;
  loading: boolean;
  onPerson: (id: number) => void;
  onPull?: (pr: number) => void;
  onTag: (tag: string) => void;
}) {
  const words = dayWords(group.day, today);
  let shown = 0;
  const items: StreamItem[] = [];
  for (const it of group.items) {
    if (it.type === "row") {
      if (!full && shown >= DAY_SHOWN) continue;
      shown++;
    }
    items.push(it);
  }
  const hidden = group.rows.length - shown;
  const what = `${group.cut ? `${grouped(group.rows.length)}+` : grouped(group.rows.length)} ${group.rows.length === 1 && !group.cut ? "commit" : "commits"}${solo ? "" : ` from ${many(group.people, "person", "people")}`}`;
  return (
    <div role="group" aria-label={`${words.title}, ${words.sub}`} className="flex flex-col gap-1">
      <div className="flex min-h-9 items-center gap-3 px-2">
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <h3 className="m-0 t-h2 text-ink">{words.title}</h3>
          <span className="t-body text-ink-3">{words.sub}</span>
        </span>
        <span className="shrink-0 t-small text-ink-3 tabular-nums">{what}</span>
        <Lines added={group.cut ? null : group.added} removed={group.cut ? null : group.removed} />
        <span aria-hidden className="hidden w-[58px] shrink-0 sm:block" />
      </div>
      <div className="flex flex-col">
        {items.map((it, i) =>
          it.type === "row" ? (
            <Commit
              key={it.row.sha}
              edge={edgeOf(i, items.length)}
              row={it.row}
              who={people[it.row.personId]}
              kind={kinds[it.row.kind]}
              link={link}
              solo={solo}
              onPerson={onPerson}
              onPull={onPull}
            />
          ) : (
            <ReleaseMarker
              key={`tag-${it.tag.name}`}
              edge={edgeOf(i, items.length)}
              name={it.tag.name}
              time={clock(it.tag.time, group.rows[0]?.offset ?? 0)}
              step={it.tag.step ?? (it.tag.channel === "pre-release" ? "pre" : null)}
              what={`released with ${many(it.tag.commits, "commit", "commits")} from ${many(it.tag.people, "person", "people")}`}
              onOpen={() => onTag(it.tag.name)}
            />
          ),
        )}
        {loading && <SkelCommits n={2} />}
        {hidden > 0 && (
          <div className="flex h-9 items-center justify-between gap-3 ps-2 pe-2 sm:ps-[82px]">
            <span className="t-small text-ink-3 tabular-nums">
              {grouped(hidden)}
              {group.cut ? "+" : ""} more on{" "}
              {words.title === "Today" || words.title === "Yesterday"
                ? words.title.toLowerCase()
                : words.title}
            </span>
            <MoreLink onClick={onFull}>Show the day</MoreLink>
          </div>
        )}
      </div>
    </div>
  );
}

type Edge = "only" | "first" | "last" | "middle";

const edgeOf = (i: number, n: number): Edge =>
  n === 1 ? "only" : i === 0 ? "first" : i === n - 1 ? "last" : "middle";

const RAIL: Record<Edge, string> = {
  only: "hidden",
  first: "top-[22px] bottom-0",
  last: "top-0 h-[22px]",
  middle: "inset-y-0",
};

const MARK_RAIL: Record<Edge, string> = {
  only: "hidden",
  first: "top-1/2 bottom-0",
  last: "top-0 bottom-1/2",
  middle: "inset-y-0",
};

const STEP_WORD: Record<string, string> = {
  major: "Major",
  minor: "Minor",
  patch: "Patch",
  pre: "Pre-release",
};

function ReleaseMarker({
  name,
  time,
  step,
  what,
  more = "Open the release",
  onOpen,
  edge = "middle",
}: {
  edge?: Edge;
  name: string;
  time?: string;
  step?: string | null;
  what: string;
  more?: string;
  onOpen: () => void;
}) {
  const un = step === undefined;
  const tone = step ? STEP[step] : undefined;
  return (
    <div className="flex min-h-11 items-center gap-3 px-2">
      <span className="hidden w-9 shrink-0 t-small text-ink-3 tabular-nums sm:block">{time}</span>
      <span className="relative flex w-3.5 shrink-0 justify-center self-stretch">
        {!un && (
          <span
            aria-hidden
            className={cx(
              "absolute start-1/2 w-px -translate-x-1/2 bg-rule-strong",
              MARK_RAIL[edge],
            )}
          />
        )}
        <span className="relative grid place-items-center self-center">
          {un ? (
            <Swatch shape="dashed" size={10} colour="var(--color-text-tertiary)" />
          ) : step === "patch" || step === "pre" ? (
            <Swatch shape="hollow" size={11} tone={tone} className="bg-canvas" />
          ) : (
            <Swatch shape="diamond" size={12} tone={tone ?? "violet"} />
          )}
        </span>
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="t-body-m text-ink">{name}</span>
        {step && STEP_WORD[step] && <Badge tone={tone}>{STEP_WORD[step]}</Badge>}
        <span className="t-small text-ink-3">{what}</span>
      </span>
      <span
        aria-hidden
        className={cx("hidden h-px min-w-6 flex-1 sm:block", un ? "bg-rule" : "bg-rule-strong")}
      />
      <span className="ms-auto shrink-0 sm:ms-0">
        <MoreLink onClick={onOpen}>{more}</MoreLink>
      </span>
    </div>
  );
}

function Lines({ added, removed }: { added: number | null; removed: number | null }) {
  return (
    <>
      <span className="hidden w-12 shrink-0 items-center justify-end t-small text-add tabular-nums sm:flex">
        {added !== null ? `+${compact(added)}` : null}
      </span>
      <span className="hidden w-12 shrink-0 items-center justify-end t-small text-remove tabular-nums sm:flex">
        {removed !== null ? `−${compact(removed)}` : null}
      </span>
    </>
  );
}

function Commit({
  edge,
  row,
  who,
  kind,
  link,
  solo,
  onPerson,
  onPull,
}: {
  edge: Edge;
  row: CommitRow;
  who: PersonRef | undefined;
  kind: string | undefined;
  link: string | null;
  solo: boolean;
  onPerson: (id: number) => void;
  onPull?: (pr: number) => void;
}) {
  const k = kindOf(kind);
  const pr = pullOf(row.subject);
  const subject = pr !== null ? row.subject.replace(/\s*\(#\d+\)\s*$/, "") : row.subject;
  const written = Math.floor((row.at + row.offset * 60) / DAY);
  const landed = landedDay(row);
  const short = row.sha.slice(0, 7);
  const bot = !!who?.login?.endsWith("[bot]");
  const [seen, setSeen] = useState(false);
  const name =
    who && who.id !== UNKNOWN_PERSON
      ? bot
        ? (who.login ?? who.name).replace(/\[bot\]$/, "")
        : who.name
      : "someone unknown";
  const person = (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar login={who?.login} name={name} size={20} bot={bot} />
      <span className="truncate t-body text-ink">{name}</span>
    </span>
  );
  return (
    <div
      data-commit
      className="row-hover flex min-h-14 items-stretch gap-3 rounded-lg px-2"
      onPointerEnter={() => setSeen(true)}
      onFocus={() => setSeen(true)}
    >
      <span className="hidden w-9 shrink-0 pt-[11px] t-small text-ink-3 tabular-nums sm:block">
        {clock(row.landed, row.offset)}
      </span>
      <span className="relative flex w-3.5 shrink-0 justify-center">
        <span
          aria-hidden
          className={cx("absolute start-1/2 w-px -translate-x-1/2 bg-rule-strong", RAIL[edge])}
        />
        <span
          className="relative mt-[15px] grid size-3.5 place-items-center bg-canvas"
          title={
            row.merge ? "A merge commit" : !row.mainline ? "Not on the default branch" : k.label
          }
        >
          {row.merge ? (
            <GitMerge size={13} strokeWidth={1.75} className="text-ink-3" aria-hidden />
          ) : !row.mainline ? (
            <Swatch shape="ring" size={8} colour="var(--data-past)" />
          ) : (
            <Swatch shape="dot" size={8} tone={k.tone} />
          )}
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span
            className={cx(
              "min-w-0 break-words",
              row.merge ? "t-body text-ink-2" : "t-body-m text-ink",
            )}
          >
            {subject || <span className="text-ink-3">(no subject)</span>}
          </span>
          {pr !== null &&
            (onPull ? (
              <button
                type="button"
                onClick={() => onPull(pr)}
                className="plain-button t-small text-ink-3 tabular-nums hover:text-ink hover:underline"
                title={`Open pull request #${pr}`}
              >
                #{pr}
              </button>
            ) : (
              <span className="t-small text-ink-3 tabular-nums">#{pr}</span>
            ))}
          {!row.mainline && <Badge outline>Not on main</Badge>}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          {row.merge ? (
            <span className="t-small text-ink-3">Merge commit</span>
          ) : (
            <span className="t-small-m text-ink-2">{k.label}</span>
          )}
          {row.scope && !row.merge && <span className="t-mono text-ink-3">{row.scope}</span>}
          {row.mainline && !row.merge && (
            <span className="t-small">
              <ReleasedIn sha={row.sha} merged={seen} />
            </span>
          )}
          {written !== landed && (
            <span
              className="inline-flex items-center gap-1 t-small text-ink-3"
              title="Written on another day than it reached the history"
            >
              <Clock size={12} strokeWidth={1.75} aria-hidden />
              written {shortDay(written)}
            </span>
          )}
          <span className="t-small text-ink-3 sm:hidden">
            {clock(row.landed, row.offset)}
            {solo ? "" : ` · ${name}`}
          </span>
        </span>
      </span>
      {!solo && (
        <span className="hidden w-[148px] shrink-0 items-center md:flex">
          {who && who.id !== UNKNOWN_PERSON && !bot ? (
            <button
              type="button"
              onClick={() => onPerson(who.id)}
              className="plain-button min-w-0 hover:[&_.t-body]:underline"
            >
              {person}
            </button>
          ) : (
            person
          )}
        </span>
      )}
      <span className="hidden w-12 shrink-0 items-center justify-end t-small text-ink-3 tabular-nums lg:flex">
        <EntityLink to={to.commit(row.sha)} title="Open this commit">
          {many(row.files, "file", "files")}
        </EntityLink>
      </span>
      <Lines added={row.added} removed={row.removed} />
      <span className="hidden w-[58px] shrink-0 items-center justify-end sm:flex">
        {link ? (
          <a
            href={`${link}${row.sha}`}
            target="_blank"
            rel="noreferrer noopener"
            title="Open this commit on GitHub"
            aria-label={`Commit ${short}, open on GitHub`}
            className="t-mono text-ink-3 no-underline hover:text-ink hover:underline"
          >
            {short}
          </a>
        ) : (
          <code className="t-mono text-ink-3">{short}</code>
        )}
      </span>
    </div>
  );
}

function NoMatch({
  query,
  route,
  people,
  kinds,
  all,
  onClear,
  go,
}: {
  query: CommitQuery;
  route: Route;
  people: Record<string, PersonRef>;
  kinds: readonly string[];
  all: number;
  onClear: () => void;
  go: ScreenProps["go"];
}) {
  const source = useSource();
  const loose: CommitQuery = { ...query, q: undefined, limit: 1 };
  const words = !!query.q;
  const without = useQuery({
    queryKey: ["commits", source.id, loose],
    queryFn: () => source.commits(loose),
    enabled: words,
    staleTime: Infinity,
    retry: false,
  });
  const who = query.person === undefined ? null : people[String(query.person)];
  const kind = query.kind === undefined ? null : kindOf(kinds[query.kind]).label.toLowerCase();
  const parts = [
    kind ? `No ${kind}` : "No commit",
    who ? `by ${who.name}` : null,
    query.scope ? `in ${query.scope}` : null,
    words ? `mentions “${query.q}”` : "was found",
    "in the Window.",
  ].filter(Boolean);
  const n = without.data?.total ?? null;
  return (
    <div className="flex flex-col gap-2">
      <SectionState
        icon={SearchX}
        title="No commits match"
        text={`${parts.join(" ")} ${all > 0 ? `All ${grouped(all)} are hidden by these filters.` : ""}`}
        action={{ label: "Clear the filters", onClick: onClear }}
        minHeight={320}
      />
      {words && n !== null && n > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-2">
          <span className="t-small text-ink-3">
            Without the words, {n === 1 ? "one commit matches" : `${grouped(n)} commits match`}.
          </span>
          <MoreLink onClick={() => go({ q: undefined }, true)}>
            Show {n === 1 ? "it" : "them"}
          </MoreLink>
        </div>
      )}
      {route.branches !== "all" && <span className="sr-only">On the default branch only.</span>}
    </div>
  );
}

function SkelCommits({ n }: { n: number }) {
  return (
    <div aria-hidden className="flex flex-col">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex h-14 items-center gap-3 px-2">
          <Skel w={36} h={10} className="hidden sm:block" />
          <Skel w={8} h={8} round />
          <span className="flex flex-1 flex-col gap-1.5">
            <Skel w={`${40 + ((i * 23) % 35)}%`} h={12} />
            <Skel w={90} h={10} />
          </span>
          <Skel w={110} h={12} className="hidden md:block" />
          <Skel w={70} h={12} className="hidden sm:block" />
        </div>
      ))}
    </div>
  );
}

function StreamSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-5">
      {[5, 4].map((n, d) => (
        <div key={d} className="flex flex-col gap-1">
          <div className="flex h-9 items-center justify-between px-2">
            <Skel w={180} h={14} />
            <Skel w={140} h={10} />
          </div>
          <SkelCommits n={n} />
        </div>
      ))}
    </div>
  );
}

/** The Commits screen while its list is read: the strip, the toolbar and days of commits in their shape. */
export function CommitsLoading() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-5 px-4 pt-8 pb-6 sm:px-sheet-pad">
        <div className="flex h-7 items-center justify-between">
          <Skel w={360} h={24} />
          <Skel w={164} h={26} />
        </div>
        <Skel h={8} />
        <Skel w={420} h={12} />
      </div>
      <RuleH />
      <div className="flex flex-col gap-3 px-4 pt-5 pb-8 sm:px-sheet-pad">
        <div className="flex gap-2">
          <Skel w={260} h={28} />
          <Skel w={90} h={26} />
          <Skel w={90} h={26} />
        </div>
        <StreamSkeleton />
      </div>
    </div>
  );
}
