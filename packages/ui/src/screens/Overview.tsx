import { useContext, useState } from "react";
import { useSuspenseQueries } from "@tanstack/react-query";
import { Bot, CalendarDays, FileCode2, GitCommitHorizontal, Tag, User, Users } from "lucide-react";
import {
  OVERVIEW_TOP,
  type ListPage,
  type Overview as Data,
  type People,
  type PersonRow,
  type QuarterPeople,
  type Releases,
} from "@commitscape/data";
import { dataQuery, StaleContext, useLazyData, useSource } from "../data";
import { compact, date, grouped, many } from "../format";
import { Avatar, Badge, Delta, Fact, Legend, Signed, cx } from "../sheet/atoms";
import { MoreLink, Segmented } from "../sheet/controls";
import {
  Cell,
  Col,
  Hero,
  Kv,
  Ledger,
  RuleH,
  RuleV,
  Rows,
  SecHead,
  Section,
  Sheet,
  Th,
  Tr,
} from "../sheet/layout";
import { Meter, Spark } from "../sheet/marks";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { langColour, roleTone, type Mark } from "../sheet/tones";
import { Columns, type Column } from "../story/Columns";
import { useZoom } from "../charts/zoom";
import { Brush, BrushNote } from "../charts/Brush";
import { Tooltip } from "../charts/Tip";
import { useIsYou, useRepo } from "../story/context";
import { pickMoments } from "../story/moments";
import {
  MomentItem,
  OneLine,
  ReadingCards,
  ReadingCardsSkeleton,
  ShareList,
  type ShareItem,
} from "../story/parts";
import {
  ago,
  daysToMonths,
  joined,
  median,
  monthWords,
  nextMonth,
  points,
  span,
  weekShare,
} from "../story/time";
import { WeekGrid } from "../story/Week";
import type { Maybe } from "../story/kinds";
import { openers, type ScreenProps } from "./props";
import { useReload } from "./reload";

type Month = { start: number; commits: number; people: number; lines: number | null };

type Plus = Maybe<Data, "before" | "months" | "active_people" | "people_months" | "month_starts">;

type PeoplePlus = Maybe<People, "months" | "month_starts">;

type Measure = "commits" | "people" | "lines";

const DAY = 86_400;

const ROWS_SHOWN = 7;

/** The repository at a glance: who it is and its five facts, its whole history a month a column with the Moments that shaped it, who writes it, what it is made of, each quarter, and how old its code is. */
export function Overview({ params, route, go, meta }: ScreenProps) {
  const source = useSource();
  const stale = useContext(StaleContext);
  const reload = useReload();
  const youOf = useIsYou();
  const whole = params.window !== "all" || params.from !== undefined || params.to !== undefined;
  const main = dataQuery<Data>(source, "/api/overview", { ...params, top: OVERVIEW_TOP });
  const [overview, people, wider] = useSuspenseQueries({
    queries: [
      main,
      dataQuery<People>(source, "/api/people", params),
      ...(whole
        ? [dataQuery<Data>(source, "/api/overview", { window: "all", top: OVERVIEW_TOP })]
        : []),
    ],
  });
  const all = wider ?? overview;
  const files = useLazyData<{ lists: Record<string, ListPage> }>("/api/files", {
    window: "all",
    top: 1,
  });
  const releases = useLazyData<Releases>("/api/releases", {});
  const o = overview.data.data as Plus | null;
  if (!o)
    return (
      <SectionState
        kind="error"
        title="The Overview did not load"
        text={overview.data.error ?? undefined}
        action={{ label: "Try again", onClick: reload }}
        minHeight={320}
      />
    );
  const p = people.data.data as PeoplePlus | null;
  const history = (whole ? all.data.data : o) as Plus | null;
  const few = o.totals.people <= 2;
  const one = o.totals.people <= 1;
  return (
    <Sheet className={cx("transition-opacity", stale && "opacity-60")}>
      <Head o={o} people={p} releases={releases.data} anchor={meta.anchor} one={one} />
      <RuleH />
      <History o={o} history={history} windowed={whole} one={one} />
      <Section>
        <Col w={640}>
          <WhoWrites
            o={o}
            people={p}
            few={few}
            one={one}
            anchor={meta.anchor}
            onPerson={openers(go, route).person}
            onAll={() => go({ screen: "people", id: undefined, tab: undefined })}
          />
          {one && <SoloWeek params={params} you={!!p?.people[0] && youOf(p.people[0].person)} />}
        </Col>
        <RuleV />
        <Col className="gap-6">
          <Languages o={o} />
          <RuleH />
          <Roles lists={files.data?.lists ?? null} generated={o.totals.generated_files} />
        </Col>
      </Section>
      <Section last>
        <Col w={640}>
          <Quarters
            quarters={o.quarters}
            one={one}
            counted={o.lines_over_time.counted}
            windowFrom={o.window === "all" ? null : o.first_day * DAY}
          />
        </Col>
        <RuleV />
        <Col>
          <CodeAge o={o} anchor={meta.anchor} />
        </Col>
      </Section>
    </Sheet>
  );
}

function presenceOfRepo(last: number | null, anchor: number): { tone: Mark; word: string } {
  if (last === null) return { tone: "gone", word: "No commits" };
  const days = (anchor - last) / DAY;
  if (days <= 90) return { tone: "active", word: "Active" };
  if (days <= 365) return { tone: "quiet", word: "Quiet" };
  return { tone: "gone", word: "Inactive" };
}

function Head({
  o,
  people,
  releases,
  anchor,
  one,
}: {
  o: Plus;
  people: PeoplePlus | null;
  releases: Releases | null;
  anchor: number;
  one: boolean;
}) {
  const repo = useRepo();
  const isYou = useIsYou();
  const t = o.totals;
  const state = presenceOfRepo(t.last_commit, anchor);
  const latest = releases?.tags[0] ?? null;
  const since = releases?.unreleased?.commits ?? 0;
  const bus = people?.bus_factor.people ?? [];
  const busNames = bus
    .slice(0, 3)
    .map((b) => (isYou(b.person) ? "you" : (b.person.name.split(" ")[0] ?? b.person.name)));
  const solo = one ? people?.people[0] : undefined;
  return (
    <section aria-label="The repository" className="flex flex-col gap-6 px-4 py-7 sm:px-sheet-pad">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="m-0 flex min-w-0 items-baseline gap-1.5 t-display">
            <span className="truncate text-ink-3">{repo?.owner}</span>
            <span className="text-ink-4">/</span>
            <span className="truncate text-ink">{repo?.name}</span>
          </h2>
          <span className="flex items-center gap-1.5 pt-1">
            {repo?.visibility && <Badge outline>{repo.visibility}</Badge>}
            <Badge tone={state.tone}>{state.word}</Badge>
          </span>
        </div>
        {repo?.about && (
          <p className="m-0 max-w-[720px] t-body text-ink-2 text-pretty">{repo.about}</p>
        )}
        {(repo?.language || typeof repo?.stars === "number") && (
          <p className="m-0 t-small text-ink-3">
            {[
              repo.language,
              typeof repo.stars === "number" ? many(repo.stars, "star", "stars") : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>
      <ReadingCards
        label="The repository in five facts"
        items={[
          {
            key: "first",
            icon: CalendarDays,
            label: "First commit",
            value: t.first_commit === null ? "None yet" : date(t.first_commit),
            sub: t.first_commit === null ? undefined : `${span(t.first_commit, anchor)} ago`,
          },
          {
            key: "mainline",
            icon: GitCommitHorizontal,
            label: "On the Mainline",
            value: `${grouped(t.commits - t.merges)} commits`,
            sub: one
              ? "all of them yours"
              : `${grouped(t.people)} people${o.active_people !== undefined ? `, ${grouped(o.active_people)} Active now` : ""}`,
          },
          {
            key: "head",
            icon: FileCode2,
            label: "At HEAD",
            value: `${compact(t.code_lines)} code lines`,
            sub: `${grouped(t.files)} files, ${compact(t.prose_lines)} lines of prose`,
          },
          {
            key: "release",
            icon: Tag,
            label: "Latest release",
            value: latest ? latest.name : releases ? "None yet" : <Skel w={60} h={16} />,
            sub: latest
              ? `${ago(latest.time, anchor).replace(/^./, (c) => c.toUpperCase())}, ${since === 0 ? "nothing since" : `${grouped(since)} ${since === 1 ? "commit" : "commits"} since`}`
              : releases
                ? "no tags read"
                : undefined,
          },
          one
            ? {
                key: "who",
                icon: User,
                label: "Who",
                value:
                  solo && isYou(solo.person) ? "Only you" : (solo?.person.name ?? "One person"),
                sub: "every commit, every line",
                lead: solo ? (
                  <Avatar login={solo.person.login} name={solo.person.name} size={20} />
                ) : undefined,
              }
            : {
                key: "bus",
                icon: Users,
                label: "Bus Factor",
                value: bus.length > 0 ? grouped(bus.length) : "–",
                sub:
                  bus.length > 0
                    ? bus.length <= 3
                      ? joined(busNames).replace(/^./, (c) => c.toUpperCase())
                      : `${busNames.slice(0, 2).join(", ")} and ${bus.length - 2} more`
                    : "no commits in the Window",
                lead:
                  bus.length > 0 ? (
                    <span className="flex -space-x-1.5">
                      {bus.slice(0, 3).map((b) => (
                        <span
                          key={b.person.id}
                          className="rounded-full ring-2 ring-(--color-bg-page)"
                        >
                          <Avatar login={b.person.login} name={b.person.name} size={20} />
                        </span>
                      ))}
                    </span>
                  ) : undefined,
              },
        ]}
      />
    </section>
  );
}

function monthsOf(history: Plus | null, o: Plus): Month[] {
  if (history?.months && history.months.length > 0) return history.months;
  const from = history ?? o;
  if (from.window === "all" || from === history)
    return daysToMonths(from.first_day, from.days).map((m) => ({
      start: m.start,
      commits: m.value,
      people: 0,
      lines: null,
    }));
  return daysToMonths(o.first_day, o.days).map((m) => ({
    start: m.start,
    commits: m.value,
    people: 0,
    lines: null,
  }));
}

function linesIn(o: Plus): { added: number; removed: number } | null {
  if (!o.lines_over_time.counted) return null;
  return o.lines_over_time.periods.reduce(
    (s, x) => ({ added: s.added + x.added, removed: s.removed + x.removed }),
    { added: 0, removed: 0 },
  );
}

function History({
  o,
  history,
  windowed,
  one,
}: {
  o: Plus;
  history: Plus | null;
  windowed: boolean;
  one: boolean;
}) {
  const isYou = useIsYou();
  const youOne = one && o.people.length > 0 && isYou(o.people[0]?.person);
  const [measure, setMeasure] = useState<Measure>("commits");
  const months = monthsOf(history, o);
  const windowFrom = windowed ? o.first_day * DAY : null;
  const hasPeople = months.some((m) => m.people > 0) && !one;
  const hasLines = months.some((m) => m.lines !== null);
  const shown: Measure =
    (measure === "people" && !hasPeople) || (measure === "lines" && !hasLines)
      ? "commits"
      : measure;
  const value = (m: Month) =>
    shown === "commits" ? m.commits : shown === "people" ? m.people : (m.lines ?? 0);
  const zoom = useZoom(months);
  const cols: Column[] = zoom.shown.map((m) => {
    const inWindow = windowFrom === null || nextMonth(m.start) > windowFrom;
    return {
      start: m.start,
      value: value(m),
      inWindow,
      colour: inWindow ? undefined : "var(--brand-200)",
    };
  });
  const unitWord = shown === "commits" ? "Commits" : shown === "people" ? "People" : "Code lines";
  const moments = pickMoments(history?.timeline ?? o.timeline);
  const named = new Set(
    [...moments]
      .sort((a, b) => b.size - a.size || a.time - b.time)
      .slice(0, 3)
      .map((m) => `${m.time}:${m.title}`),
  );

  const lines = linesIn(o);
  const releasesIn = o.timeline.filter((m) => m.kind === "release").length;
  const before = o.before;
  const change =
    before && before.commits > 0 ? ((o.commits - before.commits) * 100) / before.commits : null;
  const windowDays = o.days.length;
  const busiest = months.reduce<Month | null>(
    (a, m) => (a === null || m.commits > a.commits ? m : a),
    null,
  );
  const typical = median(months.filter((m) => m.commits > 0).map((m) => m.commits));
  const now = months.at(-1);
  const year = new Date((now?.start ?? 0) * 1000).getUTCFullYear();
  const thisYear = months
    .filter((m) => new Date(m.start * 1000).getUTCFullYear() === year)
    .reduce((a, m) => a + m.commits, 0);
  const segs = [
    { value: "commits" as const, label: "Commits" },
    ...(hasPeople ? [{ value: "people" as const, label: "People" }] : []),
    ...(hasLines ? [{ value: "lines" as const, label: "Code lines" }] : []),
  ];
  const peopleNow = o.basis.people;
  const peopleBefore = before ? before.people.length : null;
  return (
    <>
      <Hero
        last
        ledger={
          <Ledger
            label="Commits in the Window"
            figure={grouped(o.commits)}
            below={
              change !== null ? (
                <Delta value={change} unit="%" against={`on the ${windowWords(o.window)} before`} />
              ) : undefined
            }
            rows={[
              ...(one
                ? []
                : [
                    {
                      label: "People",
                      value: grouped(peopleNow),
                      aux:
                        peopleBefore !== null && peopleNow !== peopleBefore
                          ? `${grouped(Math.abs(peopleNow - peopleBefore))} ${peopleNow > peopleBefore ? "more" : "fewer"}`
                          : undefined,
                    },
                  ]),
              {
                label: "Active days",
                value: grouped(o.active_days),
                aux: `of ${grouped(windowDays)}`,
              },
              ...(lines
                ? [
                    { label: "Lines added", value: compact(lines.added) },
                    { label: "Lines removed", value: compact(lines.removed) },
                  ]
                : []),
              { label: "Releases", value: grouped(releasesIn) },
              ...(one
                ? [
                    { label: "Longest gap", value: `${grouped(longestGap(o.days))} days` },
                    { label: "People", value: "1", aux: youOne ? "you" : undefined },
                  ]
                : []),
            ]}
          />
        }
        head={
          <SecHead
            title="History"
            sub={`${shown === "commits" ? "Commits" : shown === "people" ? "People with a commit" : "Code lines at the end of"} a month since the first commit, with the Moments that shaped it.`}
            right={
              segs.length > 1 ? (
                <Segmented
                  label="What History counts"
                  value={shown}
                  options={segs}
                  onChange={setMeasure}
                />
              ) : undefined
            }
          />
        }
        chart={
          cols.length > 0 ? (
            <div className="flex flex-col gap-3">
              <Columns
                cols={cols}
                label={`History: ${shown} a month since the first commit`}
                marks={moments.map((m) => ({
                  at: m.time,
                  label: named.has(`${m.time}:${m.title}`) ? m.title : undefined,
                  colour: "var(--color-text-secondary)",
                }))}
                windowBand={windowed}
                onBrush={zoom.zoom}
                onReset={zoom.reset}
                tip={(c, i) => {
                  const m = zoom.shown[i];
                  if (!m) return null;
                  const here = moments.filter(
                    (x) => x.time >= m.start && x.time < nextMonth(m.start),
                  );
                  return (
                    <Tooltip
                      title={monthWords(m.start)}
                      rows={[
                        {
                          label: unitWord,
                          value: grouped(value(m)),
                          colour: c.colour ?? "var(--data)",
                        },
                        ...(shown !== "people" && m.people > 0
                          ? [{ label: "People", value: grouped(m.people), shape: "none" as const }]
                          : []),
                        ...here.slice(0, 2).map((x) => ({
                          label: x.title,
                          value: "",
                          colour: "var(--color-text-secondary)",
                          shape: "diamond" as const,
                        })),
                      ]}
                    />
                  );
                }}
              />
              {months.length > 8 && (
                <Brush
                  values={months.map((m) => m.commits)}
                  range={zoom.range}
                  onChange={zoom.set}
                  onReset={zoom.reset}
                  label="Months shown"
                  words={(i) => monthWords(months[i]?.start ?? 0)}
                />
              )}
            </div>
          ) : (
            <SectionState
              title="No commits yet"
              text="The history starts with the first commit on the Mainline."
              minHeight={200}
            />
          )
        }
        foot={
          <>
            {busiest && busiest.commits > 0 && (
              <Fact
                label="Busiest month"
                value={grouped(busiest.commits)}
                aux={monthWords(busiest.start)}
              />
            )}
            {!one && typical > 0 && (
              <Fact
                label="A typical month"
                value={grouped(Math.round(typical))}
                aux={`the median of ${grouped(months.filter((m) => m.commits > 0).length)}`}
              />
            )}
            {!one && now && <Fact label="This month" value={grouped(now.commits)} aux="so far" />}
            {one && <Fact label="This year" value={grouped(thisYear)} aux="commits" />}
          </>
        }
        footRight={
          <>
            {windowed && zoom.range === null && (
              <Legend
                items={[
                  { label: "The Window", tone: "brand" },
                  { label: "Before it", colour: "var(--brand-200)" },
                ]}
              />
            )}
            <BrushNote zoomed={zoom.range !== null} />
          </>
        }
      />
      {moments.length > 0 && (
        <>
          <section
            aria-label="Moments"
            className="grid grid-cols-2 gap-5 px-4 pb-8 sm:grid-cols-3 sm:px-sheet-pad lg:flex lg:gap-5"
          >
            {moments.map((m) => (
              <MomentItem
                key={`${m.time}-${m.title}`}
                when={m.when}
                title={m.title}
                about={m.about}
              />
            ))}
          </section>
        </>
      )}
      <RuleH />
    </>
  );
}

function longestGap(days: readonly number[]): number {
  let best = 0;
  let run = 0;
  let seen = false;
  for (const n of days) {
    if (n > 0) {
      if (seen) best = Math.max(best, run);
      seen = true;
      run = 0;
    } else run += 1;
  }
  return best;
}

function windowWords(w: string): string {
  return w === "30d" ? "30 days" : w === "90d" ? "90 days" : w === "1y" ? "12 months" : "same span";
}

function rowMeta(row: PersonRow, anchor: number): string {
  if (row.state === "quiet" || row.state === "gone")
    return `since ${date(row.last_commit ?? row.last)}`;
  return ago(row.last_commit ?? row.last, anchor);
}

function WhoWrites({
  o,
  people,
  few,
  one,
  anchor,
  onPerson,
  onAll,
}: {
  o: Plus;
  people: PeoplePlus | null;
  few: boolean;
  one: boolean;
  anchor: number;
  onPerson: (id: number) => void;
  onAll: () => void;
}) {
  const isYou = useIsYou();
  const rows = people?.people ?? [];
  const total = people?.basis.people ?? o.basis.people;
  const commits = o.commits;
  const bus = people?.bus_factor;
  const shown = rows.slice(0, one ? 1 : ROWS_SHOWN);
  const rest = rows.slice(shown.length);
  const restCommits = rest.reduce((s, r) => s + r.commits, 0);
  const bots = people?.bots ?? [];
  const botCommits = bots.reduce((s, b) => s + b.commits, 0);
  const before = o.before ? new Map(o.before.people.map((x) => [x.person.id, x.commits])) : null;
  const beforeTotal = o.before?.commits ?? 0;
  const monthsOfRow = (i: number) => people?.months?.[i] ?? null;
  const held = bus ? bus.people.length : 0;
  const busShare = bus && bus.commits > 0 ? (bus.held * 100) / bus.commits : 0;
  const sub = one
    ? "One person, the whole history."
    : total === 0
      ? "Nobody made a commit in the Window."
      : `${grouped(total)} ${total === 1 ? "person" : "people"} made the Window's commits.${held > 0 && !few ? ` ${held === 1 ? "One of them" : `${numberWord(held)} of them`} made more than ${Math.round((bus?.line ?? 0.8) * 100)}%.` : ""}`;
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Who writes it"
        sub={sub}
        right={
          !one && total > 0 ? (
            <MoreLink onClick={onAll}>All {grouped(total)} people</MoreLink>
          ) : undefined
        }
      />
      {total === 0 ? (
        <SectionState
          title="No commits in this Window"
          text="Choose a longer Window to see who writes it."
          minHeight={200}
        />
      ) : (
        <>
          {!few && bus && bus.people.length > 0 && (
            <BusBar
              rows={rows}
              set={bus.people.map((b) => b.person.id)}
              total={commits}
              share={busShare}
              isYou={(r) => isYou(r.person)}
            />
          )}
          <div className="-mx-2 overflow-x-auto px-2">
            <div className="flex min-w-[560px] flex-col">
              {!one && (
                <>
                  <Th>
                    <Cell grow>Person, last commit</Cell>
                    <Cell w={104}>A month each</Cell>
                    <Cell w={44} num>
                      Commits
                    </Cell>
                    <Cell w={36} num>
                      Share
                    </Cell>
                    {before && <Cell w={64}>On last year</Cell>}
                  </Th>
                  <RuleH />
                </>
              )}
              <Rows label="Who writes it">
                {shown.map((r, i) => {
                  const you = isYou(r.person);
                  const m = monthsOfRow(i);
                  const was = before
                    ? (before.get(r.person.id) ?? 0) / Math.max(1, beforeTotal)
                    : 0;
                  return (
                    <Tr key={r.person.id} you={you} onClick={() => onPerson(r.person.id)}>
                      <Cell grow>
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar login={r.person.login} name={r.person.name} size={24} />
                          <span className="truncate t-body-m text-ink">{r.person.name}</span>
                          <span className="truncate t-small text-ink-3">{rowMeta(r, anchor)}</span>
                          {you && <Badge tone="brand">You</Badge>}
                          {(r.state === "quiet" || r.state === "gone") && (
                            <Badge tone={r.state}>{r.state === "quiet" ? "Quiet" : "Gone"}</Badge>
                          )}
                        </span>
                      </Cell>
                      <Cell w={104}>
                        {m ? <Spark values={m} width={104} tone={you ? "brand" : "past"} /> : null}
                      </Cell>
                      {one ? (
                        <Cell w={96} num className="t-body font-medium text-ink">
                          {grouped(r.commits)}
                          <span className="ms-1 font-normal t-small text-ink-3">
                            {r.commits === 1 ? "commit" : "commits"}
                          </span>
                        </Cell>
                      ) : (
                        <>
                          <Cell w={44} num className="t-body font-medium text-ink">
                            {grouped(r.commits)}
                          </Cell>
                          <Cell w={36} num className="t-body text-ink-3">
                            {pct(r.commits, commits)}
                          </Cell>
                        </>
                      )}
                      {before && (
                        <Cell w={64}>
                          <Delta
                            value={points(r.commits / Math.max(1, commits), was)}
                            unit={
                              Math.abs(points(r.commits / Math.max(1, commits), was)) === 1
                                ? " pt"
                                : " pts"
                            }
                          />
                        </Cell>
                      )}
                    </Tr>
                  );
                })}
              </Rows>
              {one ? (
                <OneLine icon={User}>
                  A repository of one has no Bus Factor or Standings to compare. All{" "}
                  {compact(o.totals.code_lines)} lines are theirs.
                </OneLine>
              ) : (
                (rest.length > 0 || bots.length > 0) && (
                  <>
                    <RuleH />
                    <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 px-2 t-small text-ink-3">
                      <span>
                        {rest.length > 0
                          ? `${grouped(rest.length)} more ${rest.length === 1 ? "person" : "people"} made ${grouped(restCommits)} commits`
                          : ""}
                      </span>
                      {bots.length > 0 && (
                        <span className="flex items-center gap-1.5">
                          <Bot size={14} aria-hidden />
                          {grouped(bots.length)} {bots.length === 1 ? "bot" : "bots"} made{" "}
                          {grouped(botCommits)} commits, counted apart
                        </span>
                      )}
                    </div>
                  </>
                )
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function numberWord(n: number): string {
  return (
    ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][n] ??
    grouped(n)
  );
}

function pct(n: number, whole: number): string {
  if (whole <= 0) return "–";
  const p = (n * 100) / whole;
  return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
}

function BusBar({
  rows,
  set,
  total,
  share,
  isYou,
}: {
  rows: readonly PersonRow[];
  set: readonly number[];
  total: number;
  share: number;
  isYou: (r: PersonRow) => boolean;
}) {
  const named = rows.slice(0, 8);
  const rest = Math.max(0, total - named.reduce((s, r) => s + r.commits, 0));
  const inSet = new Set(set);
  const setCommits = named.filter((r) => inSet.has(r.person.id)).reduce((s, r) => s + r.commits, 0);
  const width = Math.max(1, total);
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-baseline gap-2">
        <span className="t-small-m text-ink">Bus Factor set</span>
        <span className="t-small text-ink-3">
          {set.length} {set.length === 1 ? "person" : "people"}, {share.toFixed(1)}% of commits
        </span>
      </span>
      <div className="relative pt-3">
        <span
          aria-hidden
          className="absolute top-0 left-0 h-[7px] rounded-t-[2px] border-x border-t border-ink-3"
          style={{ width: `calc(${(setCommits * 100) / width}% - 2px)` }}
        />
        <span
          className="flex h-3 w-full gap-[2px]"
          role="img"
          aria-label={`The Bus Factor set holds ${share.toFixed(1)}% of the Window's commits`}
        >
          {named.map((r, i) => (
            <span
              key={r.person.id}
              title={`${r.person.name}: ${grouped(r.commits)}`}
              className="block h-full rounded-[2.5px]"
              style={{
                flexGrow: r.commits,
                flexBasis: 0,
                minWidth: 3,
                background: isYou(r)
                  ? "var(--data)"
                  : inSet.has(r.person.id)
                    ? i % 2 === 0
                      ? "var(--cat-slate)"
                      : "color-mix(in oklab, var(--cat-slate) 55%, var(--cat-mist))"
                    : "var(--cat-mist)",
              }}
            />
          ))}
          {rest > 0 && (
            <span
              title={`Everyone else: ${grouped(rest)}`}
              className="block h-full rounded-[2.5px]"
              style={{
                flexGrow: rest,
                flexBasis: 0,
                minWidth: 3,
                background: "var(--data-past-soft)",
              }}
            />
          )}
        </span>
      </div>
    </div>
  );
}

function SoloWeek({ params, you }: { params: ScreenProps["params"]; you: boolean }) {
  const activity = useLazyData<{ week: number[][] }>("/api/activity", params);
  const week = activity.data?.week;
  const total = week?.flat().reduce((a, b) => a + b, 0) ?? 0;
  const pc = (x: { n: number; total: number }) =>
    x.total > 0 ? `${Math.round((x.n * 100) / x.total)}%` : "–";
  return (
    <div className="mt-6 flex flex-col gap-5">
      <SecHead
        title={you ? "When you work on it" : "When the work happens"}
        sub={`All ${grouped(total)} commits in the Window, at the hour ${you ? "you" : "they"} made them.`}
      />
      {!week ? (
        <Skel h={180} />
      ) : total === 0 ? (
        <SectionState title="No commits in this Window" minHeight={140} />
      ) : (
        <div className="flex flex-col gap-6 md:flex-row md:items-start">
          <div className="min-w-0 flex-1">
            <WeekGrid
              week={week}
              label="Commits by weekday and hour"
              cell={16}
              parts={false}
              scale={false}
            />
          </div>
          <Rows label="When the work happens" className="md:w-[176px]">
            <Kv label="Weekends" value={pc(weekShare(week, [5, 6], 0, 24))} />
            <Kv label="Weekday evenings" value={pc(weekShare(week, [0, 1, 2, 3, 4], 18, 24))} />
            <Kv label="Weekdays, 9 to 6" value={pc(weekShare(week, [0, 1, 2, 3, 4], 9, 18))} />
          </Rows>
        </div>
      )}
    </div>
  );
}

const LANGS_SHOWN = 3;

function Languages({ o }: { o: Plus }) {
  const total = o.languages.reduce((s, l) => s + l.lines, 0);
  const named = o.languages.slice(0, LANGS_SHOWN);
  const rest = o.languages.slice(LANGS_SHOWN);
  const items: ShareItem[] = [
    ...named.map((l) => ({
      key: l.name,
      label: l.name,
      value: l.lines,
      colour: langColour(l.name),
    })),
    ...(rest.length > 0
      ? [
          {
            key: "rest",
            label: `${grouped(rest.length)} more`,
            value: rest.reduce((s, l) => s + l.lines, 0),
            colour: "var(--lang-other)",
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="Languages" sub={`${compact(o.totals.code_lines)} code lines at HEAD`} />
      {items.length === 0 ? (
        <SectionState
          title="No code at HEAD"
          text="No file at HEAD is in a language this tool knows."
          minHeight={120}
        />
      ) : (
        <ShareList
          items={items}
          total={total}
          short
          label="Languages by code lines"
          unit="code lines"
        />
      )}
    </div>
  );
}

const ROLE_WORDS: Record<string, string> = {
  code: "Code",
  test: "Tests",
  docs: "Docs",
  ci: "CI and dependencies",
  config: "CI and dependencies",
  dependencies: "CI and dependencies",
  assets: "Assets",
  generated: "Generated",
};

function Roles({
  lists,
  generated,
}: {
  lists: Record<string, ListPage> | null;
  generated: number;
}) {
  const by = lists?.files?.by_role ?? null;
  const merged = new Map<string, { value: number; role: string }>();
  for (const [role, n] of Object.entries(by ?? {})) {
    const word = ROLE_WORDS[role] ?? role.replace(/^./, (c) => c.toUpperCase());
    const was = merged.get(word);
    merged.set(word, { value: (was?.value ?? 0) + n, role: was?.role ?? role });
  }
  const items: ShareItem[] = [...merged.entries()]
    .sort((a, b) => b[1].value - a[1].value)
    .map(([word, v]) => ({ key: word, label: word, value: v.value, tone: roleTone(v.role) }));
  const total = items.reduce((s, i) => s + i.value, 0);
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Files by Role"
        sub={
          by
            ? `${grouped(total)} files, told from each file's path`
            : "Files at HEAD, told from each file's path"
        }
      />
      {by === null ? (
        <div className="flex flex-col gap-3">
          <Skel h={10} />
          <SkelRows n={4} avatar={false} />
        </div>
      ) : items.length === 0 ? (
        <SectionState title="No files at HEAD" minHeight={120} />
      ) : (
        <>
          <ShareList items={items} total={total} label="Files by Role" unit="files" />
          {generated > 0 && (
            <span className="t-small text-ink-3">
              {grouped(generated)} generated, vendored or binary files are counted apart.
            </span>
          )}
        </>
      )}
    </div>
  );
}

const QUARTERS_SHOWN = 8;

function Quarters({
  quarters,
  counted,
  windowFrom,
  one,
}: {
  quarters: readonly QuarterPeople[];
  counted: boolean;
  windowFrom: number | null;
  one: boolean;
}) {
  const rows = [...quarters].reverse().slice(0, QUARTERS_SHOWN);
  const max = Math.max(1, ...rows.map((q) => q.commits));
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Quarter by quarter"
        sub={
          one
            ? counted
              ? "What each quarter added."
              : "Each quarter's commits."
            : counted
              ? "What each quarter added, and who was there."
              : "Each quarter's commits, and who was there."
        }
      />
      {rows.length === 0 ? (
        <SectionState title="No quarters yet" minHeight={160} />
      ) : (
        <div className="-mx-2 overflow-x-auto px-2">
          <div className="flex min-w-[600px] flex-col">
            <Th>
              <Cell w={96}>Quarter</Cell>
              <Cell grow>Commits</Cell>
              {!one && (
                <>
                  <Cell w={48} num>
                    People
                  </Cell>
                  <Cell w={44} num>
                    Joined
                  </Cell>
                </>
              )}
              {counted && (
                <>
                  <Cell w={52} num>
                    Added
                  </Cell>
                  <Cell w={56} num>
                    Removed
                  </Cell>
                  <Cell w={64} num>
                    Code lines
                  </Cell>
                </>
              )}
            </Th>
            <RuleH />
            <Rows label="Quarters">
              {rows.map((q, i) => {
                const inWindow = windowFrom === null || q.end > windowFrom;
                return (
                  <Tr key={q.quarter} small>
                    <Cell w={96}>
                      <span className="truncate t-body-m text-ink">
                        {quarterWords(q.quarter)}
                        {i === 0 && <span className="font-normal t-small text-ink-3"> so far</span>}
                      </span>
                    </Cell>
                    <Cell grow className="gap-2.5">
                      <span className="min-w-0 flex-1">
                        <Meter
                          value={q.commits}
                          max={max}
                          tone={inWindow ? "brand" : "violet"}
                          className={inWindow ? undefined : "opacity-45"}
                        />
                      </span>
                      <span className="w-10 text-end t-body font-medium text-ink tabular-nums">
                        {q.commits > 0 ? grouped(q.commits) : "–"}
                      </span>
                    </Cell>
                    {!one && (
                      <>
                        <Cell w={48} num className="t-body text-ink">
                          {grouped(q.people)}
                        </Cell>
                        <Cell w={44} num className="t-body text-ink-2">
                          {q.joined > 0 ? `+${grouped(q.joined)}` : "–"}
                        </Cell>
                      </>
                    )}
                    {counted && (
                      <>
                        <Cell w={52} num>
                          <Signed added={q.added} removed={undefined} short />
                        </Cell>
                        <Cell w={56} num>
                          <Signed added={undefined} removed={q.removed} short />
                        </Cell>
                        <Cell w={64} num className="t-body text-ink">
                          {compact(q.lines)}
                        </Cell>
                      </>
                    )}
                  </Tr>
                );
              })}
            </Rows>
          </div>
        </div>
      )}
    </div>
  );
}

function quarterWords(q: string): string {
  const m = /^(\d{4}) (Q\d)$/.exec(q);
  return m ? `${m[2]} ${m[1]}` : q;
}

function CodeAge({ o, anchor }: { o: Plus; anchor: number }) {
  const sorted = [...o.code_age].sort((a, b) => a.year - b.year || a.quarter - b.quarter);
  const first = sorted[0];
  const cols: Column[] = [];
  if (first) {
    const last = sorted.at(-1) ?? first;
    for (
      let y = first.year, q = first.quarter;
      y < last.year || (y === last.year && q <= last.quarter);
      q === 4 ? ((q = 1), y++) : q++
    ) {
      const lines = sorted.find((x) => x.year === y && x.quarter === q)?.lines ?? 0;
      const start = Date.UTC(y, (q - 1) * 3, 1) / 1000;
      cols.push({
        start,
        value: lines,
        inWindow: anchor - start < 366 * DAY,
        title: `Q${q} ${y}: ${grouped(lines)} lines`,
      });
    }
  }
  const total = cols.reduce((s, c) => s + c.value, 0);
  let acc = 0;
  const half = cols.findIndex((c) => (acc += c.value) >= total / 2);
  const years = new Set(cols.map((c) => new Date(c.start * 1000).getUTCFullYear())).size;
  const tick = (c: Column, i: number) => {
    const d = new Date(c.start * 1000);
    const q = Math.floor(d.getUTCMonth() / 3) + 1;
    if (years <= 3)
      return i === 0 || q === 1 ? `Q${q} ’${String(d.getUTCFullYear()).slice(2)}` : `Q${q}`;
    const every = Math.max(1, Math.ceil(years / 5));
    return q === 1 && d.getUTCFullYear() % every === 0 ? String(d.getUTCFullYear()) : null;
  };
  const halfCol = cols[half];
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="Code age"
        sub="Code lines at HEAD by the quarter their file first appeared."
      />
      {cols.length === 0 || total === 0 ? (
        <SectionState title="No dated code at HEAD" minHeight={190} />
      ) : (
        <Columns
          cols={cols}
          height={190}
          label="Code lines at HEAD by the quarter their file first appeared"
          windowBand={false}
          tick={tick}
          fallback={358}
          marker={
            halfCol && half > 0
              ? { index: half, label: "half is younger", note: `${quarterOf(halfCol.start)} →` }
              : undefined
          }
        />
      )}
    </div>
  );
}

function quarterOf(start: number): string {
  const d = new Date(start * 1000);
  return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
}

/** The Overview while its answers are fetched, in the shape of the screen they fill. */
export function OverviewSkeleton() {
  return (
    <Sheet>
      <section aria-hidden className="flex flex-col gap-6 px-4 py-7 sm:px-sheet-pad">
        <div className="flex flex-col gap-3">
          <Skel w={260} h={28} />
          <Skel w={420} h={13} />
        </div>
        <ReadingCardsSkeleton />
      </section>
      <RuleH />
      <Section>
        <SkelLedger rows={5} />
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={120} h={15} />
          <SkelBars n={48} h={200} />
        </div>
      </Section>
      <Section last>
        <Col w={640}>
          <Skel w={140} h={15} />
          <SkelRows n={7} />
        </Col>
        <RuleV />
        <Col>
          <Skel w={100} h={15} />
          <Skel h={10} />
          <SkelRows n={4} avatar={false} />
        </Col>
      </Section>
    </Sheet>
  );
}
