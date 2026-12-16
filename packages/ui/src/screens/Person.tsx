import { useContext, useState } from "react";
import { useSuspenseQueries } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookOpen,
  CalendarOff,
  Check,
  FlaskConical,
  Flame,
  Moon,
  Sunrise,
  Swords,
  User,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  NOT_IN_REPORT,
  OVERVIEW_TOP,
  type Overview,
  type People,
  type Person as Data,
  type RiskPerson,
} from "@commitscape/data";
import { kindColour, kindWord, type Maybe } from "../story/kinds";
import { copyText } from "../clipboard";
import { dataQuery, StaleContext, useLazyData, useSource } from "../data";
import { compact, date, grouped } from "../format";
import { AreaCell, Avatar, Badge, Delta, Fact, FileCell, Legend, cx } from "../sheet/atoms";
import { HeatScale } from "../sheet/chart";
import { Button, MoreLink } from "../sheet/controls";
import {
  Cell,
  Col,
  Hero,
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
import { SectionState, Skel, SkelRows } from "../sheet/states";
import { roleTone } from "../sheet/tones";
import { Calendar } from "../story/Calendar";
import { useIsYou, useRepo } from "../story/context";
import { OneLine, Readings, ShareList, type ShareItem } from "../story/parts";
import {
  ago,
  median,
  offsetWords,
  points,
  shortDay,
  span,
  WEEKDAY_NAMES,
  longestRun,
} from "../story/time";
import { WeekGrid } from "../story/Week";
import * as to from "../to";
import { FilesTheyReview, PersonLinks, TheirFiles, WorksWith } from "./PersonLinks";
import { type ScreenProps } from "./props";
import { useReload } from "./reload";

type Plus = Maybe<Data, "kinds" | "roles" | "offset" | "habits">;

const DAY = 86_400;

const YEAR_DAYS = 371;

/** One person in full: who they are and five facts, their year a square a day, their week, what sets their work apart, the Areas they work in and what they hold, what it would mean if they left, what they commit and the identities joined into them. */
export function Person({ params, go, meta, id }: ScreenProps & { id: number }) {
  const source = useSource();
  const stale = useContext(StaleContext);
  const reload = useReload();
  const whole = params.window !== "all" || params.from !== undefined || params.to !== undefined;
  const [q, inWindow, wider] = useSuspenseQueries({
    queries: [
      dataQuery<Data>(source, "/api/person", { ...params, id }),
      dataQuery<People>(source, "/api/people", params),
      ...(whole ? [dataQuery<People>(source, "/api/people", { window: "all" })] : []),
    ],
  });
  const people = { data: inWindow.data.data };
  const ever = { data: (wider ?? inWindow).data.data };
  const risk = useLazyData<RiskPerson>("/api/risk/person", {
    window: params.window,
    from: params.from,
    to: params.to,
    id,
  });
  const overview = useLazyData<Maybe<Overview, "before">>("/api/overview", {
    ...params,
    top: OVERVIEW_TOP,
  });
  const back = (
    <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={() => go({ id: undefined })}>
      Everyone
    </Button>
  );
  const p = q.data.data as Plus | null;
  if (!p) {
    const missing = q.data.error === NOT_IN_REPORT;
    return (
      <Sheet>
        <Section last>
          <div className="flex w-full flex-col gap-4">
            <span>{back}</span>
            <SectionState
              kind={missing ? "empty" : "error"}
              icon={missing ? User : undefined}
              title={missing ? "Not kept for this Window" : "This person did not load"}
              text={
                missing
                  ? "The Report keeps each Window's detail for the people with most commits in it. Try All time, or another person."
                  : (q.data.error ?? undefined)
              }
              action={missing ? undefined : { label: "Try again", onClick: reload }}
              minHeight={260}
            />
          </div>
        </Section>
      </Sheet>
    );
  }
  const rows = people.data?.people ?? [];
  const rank = rows.findIndex((r) => r.person.id === id);
  const firstEver =
    ever.data?.people.find((r) => r.person.id === id)?.first ?? p.row?.first ?? null;
  const few = (ever.data?.people.length ?? rows.length) <= 2;
  return (
    <Sheet className={cx("transition-opacity", stale && "opacity-60")}>
      <Head
        p={p}
        rank={rank}
        of={rows.length}
        windowCommits={overview.data?.commits ?? null}
        firstEver={firstEver}
        anchor={meta.anchor}
      />
      <RuleH />
      <Year p={p} overview={overview.data} few={few} />
      <Section>
        <Col w={520}>
          <Week p={p} />
        </Col>
        <RuleV />
        <Col>
          <Traits p={p} few={few} />
        </Col>
      </Section>
      <Section>
        <Col w={640}>
          <Areas p={p} risk={risk.data} loading={risk.data === null && risk.error === null} />
        </Col>
        <RuleV />
        <Col className="gap-8">
          <Holds risk={risk.data} onRisk={() => go({ screen: "risk", id: undefined })} />
          {!few && <IfLeft risk={risk.data} />}
        </Col>
      </Section>
      <Section>
        <Col>
          <TheirFiles work={p.work} />
          <FilesTheyReview login={p.person.login} />
        </Col>
        <RuleV />
        <Col>
          <WorksWith people={p.works_with ?? []} />
        </Col>
      </Section>
      <Section last>
        <Col>
          <Kinds p={p} />
        </Col>
        <RuleV />
        <Col>
          <Roles p={p} />
        </Col>
        <RuleV />
        <Col>
          <Identities p={p} />
        </Col>
      </Section>
    </Sheet>
  );
}

function Head({
  p,
  rank,
  of,
  windowCommits,
  firstEver,
  anchor,
}: {
  p: Plus;
  rank: number;
  of: number;
  windowCommits: number | null;
  firstEver: number | null;
  anchor: number;
}) {
  const repo = useRepo();
  const isYou = useIsYou();
  const you = isYou(p.person);
  const r = p.row;
  const login = p.person.login;
  const viewer = repo?.viewer ?? null;
  const last = p.last_commit;
  const local = last !== null ? new Date((last + (p.offset ?? 0) * 60) * 1000) : null;
  const identities = p.addresses.length > 0 ? p.addresses.length : (r?.identities ?? 1);
  const how = p.traits.includes("same_account")
    ? "merged by GitHub account"
    : p.traits.includes("same_login")
      ? "merged by login"
      : p.traits.includes("same_name")
        ? "merged by email name"
        : identities > 1
          ? "merged by the .mailmap"
          : "one address";
  return (
    <section aria-label="The person" className="flex flex-col gap-6 px-4 py-7 sm:px-sheet-pad">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar login={login} name={p.person.name} size={56} />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="m-0 flex items-center gap-2 truncate t-display text-ink">
              <bdi>{p.person.name}</bdi>
              {you && <Badge tone="brand">You</Badge>}
            </h1>
            <span className="flex flex-wrap items-center gap-x-2 t-body text-ink-2">
              {login ? (
                <span>@{login}</span>
              ) : (
                <span className="text-ink-3">no GitHub account</span>
              )}
              {p.state !== "active" && (
                <>
                  <span className="text-ink-4">·</span>
                  <Badge tone={p.state}>{p.state === "quiet" ? "Quiet" : "Gone"}</Badge>
                </>
              )}
            </span>
          </div>
        </div>
        <span className="flex items-center gap-2">
          <PersonLinks id={p.person.id} login={login} />
          {login && viewer && !you && (
            <Button variant="ghost" icon={Swords} href={`/vs/${viewer}/${login}`}>
              Versus you
            </Button>
          )}
          {login && (
            <Button icon={User} href={`/u/${login}`}>
              Profile
            </Button>
          )}
        </span>
      </div>
      <Readings
        label={`${p.person.name} in five facts`}
        items={[
          {
            key: "first",
            label: "First commit",
            value: firstEver !== null ? date(firstEver) : "–",
            sub: firstEver !== null ? `${span(firstEver, anchor)} ago` : undefined,
          },
          {
            key: "window",
            label: "In the Window",
            value: `${grouped(r?.commits ?? 0)} commits`,
            sub:
              of <= 1
                ? "the only person"
                : rank >= 0 && windowCommits
                  ? `#${rank + 1} of ${grouped(of)}, ${Math.round(((r?.commits ?? 0) * 100) / Math.max(1, windowCommits))}% of the commits`
                  : undefined,
          },
          {
            key: "last",
            label: "Last commit",
            value: last !== null ? ago(last, anchor).replace(/^./, (c) => c.toUpperCase()) : "–",
            sub: local
              ? `${WEEKDAY_NAMES[(local.getUTCDay() + 6) % 7]} at ${String(local.getUTCHours()).padStart(2, "0")}:${String(local.getUTCMinutes()).padStart(2, "0")}${p.offset !== undefined && p.offset !== null ? ", their time" : " UTC"}`
              : undefined,
          },
          {
            key: "ids",
            label: "Identities",
            value: `${grouped(identities)} ${identities === 1 ? "address" : "addresses"}`,
            sub: how,
          },
        ]}
      />
    </section>
  );
}

function Year({
  p,
  overview,
  few,
}: {
  p: Plus;
  overview: Maybe<Overview, "before"> | null;
  few: boolean;
}) {
  const r = p.row;
  const cut = Math.max(0, p.days.length - YEAR_DAYS);
  const days = p.days.slice(cut);
  const first = p.first_day + cut;
  const run = longestRun(p.first_day, p.days);
  const max = Math.max(0, ...days);
  const busiest = days.indexOf(max);
  const active = days.filter((n) => n > 0);
  const weeks = new Set(days.flatMap((n, i) => (n > 0 ? [Math.floor((first + i + 3) / 7)] : [])))
    .size;
  const allWeeks = Math.ceil(days.length / 7);
  const share = overview && overview.commits > 0 && r ? r.commits / overview.commits : null;
  const before = overview?.before;
  const was =
    before && before.commits > 0
      ? (before.people.find((x) => x.person.id === p.person.id)?.commits ?? 0) / before.commits
      : null;
  return (
    <Hero
      ledger={
        <Ledger
          label="Commits in the Window"
          figure={grouped(r?.commits ?? 0)}
          below={
            !few && share !== null && was !== null ? (
              <Delta value={points(share, was)} unit=" pts" against="of all, on the span before" />
            ) : undefined
          }
          rows={[
            {
              label: "Active days",
              value: grouped(r?.active_days ?? active.length),
              aux: `of ${grouped(p.days.length)}`,
            },
            {
              label: "Longest streak",
              value: p.longest_streak
                ? `${grouped(p.longest_streak)} ${p.longest_streak === 1 ? "day" : "days"}`
                : "–",
              aux:
                run && run.days > 1
                  ? `${shortDay(run.from * DAY)}–${shortDay((run.from + run.days - 1) * DAY)}`
                  : undefined,
            },
            ...(r?.co_authored
              ? [
                  {
                    label: "Co-authored",
                    value: grouped(r.co_authored),
                    aux: "counted in their commits; the lines stay with each author",
                  },
                ]
              : []),
            ...(r && r.lines_added !== null
              ? [
                  { label: "Lines added", value: compact(r.lines_added) },
                  { label: "Lines removed", value: compact(r.lines_removed ?? 0) },
                ]
              : []),
          ]}
        />
      }
      head={
        <SecHead
          title="Their year, a square a day"
          sub={
            cut > 0
              ? "Their commits on the Mainline in the last 53 weeks of the Window."
              : "Their commits on the Mainline in the Window."
          }
        />
      }
      chart={
        max > 0 ? (
          <Calendar
            firstDay={first}
            days={days}
            label="Commits a day"
            streak={run && run.from >= first ? run : null}
          />
        ) : (
          <SectionState
            title="No commits in this Window"
            text="Choose a longer Window to see their days."
            minHeight={150}
          />
        )
      }
      foot={
        max > 0 ? (
          <>
            <Fact
              label="Busiest day"
              value={grouped(max)}
              aux={shortDay((first + busiest) * DAY)}
            />
            <Fact
              label="A typical active day"
              value={grouped(Math.round(median(active)))}
              aux={Math.round(median(active)) === 1 ? "commit" : "commits"}
            />
            <Fact
              label="Weeks with a commit"
              value={grouped(weeks)}
              aux={`of ${grouped(allWeeks)}`}
            />
          </>
        ) : undefined
      }
      footRight={max > 0 ? <HeatScale low="1" high={`${grouped(max)} a day`} /> : undefined}
    />
  );
}

function Week({ p }: { p: Plus }) {
  const total = p.week.flat().reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Their week"
        sub={`Their commits at the hour they made them, on their own clock${p.offset !== undefined && p.offset !== null ? `, ${offsetWords(p.offset)}` : ""}.`}
      />
      {total === 0 ? (
        <SectionState title="No commits in this Window" minHeight={200} />
      ) : (
        <WeekGrid week={p.week} label="Their commits by weekday and hour" cell={18} inline />
      )}
    </div>
  );
}

const HABITS: Record<string, { title: (high: boolean) => string; rule: string; icon: LucideIcon }> =
  {
    early: {
      title: () => "Starts early",
      rule: "Days whose first commit is before 09:00 on their clock",
      icon: Sunrise,
    },
    late: {
      title: () => "Night owl",
      rule: "Commits between 22:00 and 05:00 on their clock",
      icon: Moon,
    },
    weekends: {
      title: (high) => (high ? "Works weekends" : "Weekends off"),
      rule: "Commits on Saturday or Sunday",
      icon: CalendarOff,
    },
    tests: {
      title: () => "Tests with the code",
      rule: "Code commits that also change a test",
      icon: FlaskConical,
    },
    fixes: { title: () => "Finisher", rule: "Fix commits", icon: Wrench },
    docs: { title: () => "Writes the docs", rule: "Commits that change the docs", icon: BookOpen },
  };

const TRAIT_WORDS: Record<string, string> = {
  same_name: "Addresses joined because they share a name.",
  same_account: "Addresses joined because GitHub links them to one account.",
  same_login: "An address joined because it carries the login as its name.",
  kept_apart: "A merge was undone here: these addresses are kept apart.",
  bot: "An automation account.",
};

function Traits({ p, few }: { p: Plus; few: boolean }) {
  const habits = (p.habits ?? []).filter((h) => h.of >= 5 && HABITS[h.id]);
  const picked = [...habits]
    .sort((a, b) => Math.abs(b.value - b.everyone) - Math.abs(a.value - a.everyone))
    .slice(0, 4);
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Traits"
        sub={
          few
            ? "How they work, each with its rule."
            : "What sets their work apart, each with its rule."
        }
      />
      {picked.length === 0 ? (
        p.traits.length > 0 ? (
          <Rows label="Traits">
            {p.traits.map((t) => (
              <Tr key={t} small>
                <span className="t-body text-ink-2">{TRAIT_WORDS[t] ?? t}</span>
              </Tr>
            ))}
          </Rows>
        ) : (
          <SectionState
            title="Not enough commits yet"
            text="Traits need a few commits in the Window to say anything."
            minHeight={180}
          />
        )
      ) : (
        <Rows label="Traits">
          {picked.map((h) => {
            const spec = HABITS[h.id];
            if (!spec) return null;
            const high = h.value >= h.everyone;
            return (
              <div key={h.id} className="flex min-h-[57px] items-center gap-3 py-2">
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-md bg-sunken text-ink-3"
                >
                  <spec.icon size={18} strokeWidth={1.6} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body-m text-ink">{spec.title(high)}</span>
                  <span className="t-small text-ink-3">
                    {spec.rule}
                    {few ? "." : `, against ${Math.round(h.everyone * 100)}% for everyone.`}
                  </span>
                </span>
                <span
                  className="t-figure-m text-ink"
                  title={`${grouped(h.count)} of ${grouped(h.of)}`}
                >
                  {Math.round(h.value * 100)}%
                </span>
              </div>
            );
          })}
        </Rows>
      )}
    </div>
  );
}

const AREAS_SHOWN = 6;

function Areas({ p, risk, loading }: { p: Plus; risk: RiskPerson | null; loading: boolean }) {
  const folders = risk
    ? [...risk.folders]
        .sort((a, b) => b.theirs - a.theirs)
        .map((f) => ({ folder: f.folder, theirs: f.theirs, all: f.commits, alone: f.alone }))
    : p.areas.map((a) => ({ folder: a.folder, theirs: a.theirs, all: a.all, alone: true }));
  const shown = folders.slice(0, AREAS_SHOWN);
  const rest = folders.slice(shown.length);
  const max = Math.max(1, ...shown.map((f) => f.all));
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Their Areas"
        sub="Their commits in each Area against everyone's, in the Window."
        right={
          <Legend
            items={[
              { label: "Theirs", tone: "brand" },
              { label: "Everyone", colour: "var(--data-past)" },
            ]}
          />
        }
      />
      {loading && folders.length === 0 ? (
        <SkelRows n={5} avatar={false} />
      ) : folders.length === 0 ? (
        <SectionState
          title="No Areas in this Window"
          text="Areas are the folders a person works in most."
          minHeight={180}
        />
      ) : (
        <div className="flex flex-col">
          <Th>
            <Cell w={150}>Area</Cell>
            <Cell grow />
            <Cell w={48} num>
              Theirs
            </Cell>
            <Cell w={48} num>
              All
            </Cell>
            <Cell w={96} num>
              Their share
            </Cell>
          </Th>
          <RuleH />
          <Rows label="Their Areas">
            {shown.map((f) => (
              <Tr key={f.folder} small>
                <Cell w={150}>
                  <AreaCell path={f.folder} to={to.folder(f.folder)} />
                </Cell>
                <Cell grow>
                  <span
                    className="relative block h-1.5 rounded-full bg-(--data-past)"
                    style={{ width: `${(f.all * 100) / max}%` }}
                  >
                    <span
                      className="absolute inset-y-0 left-0 rounded-full bg-data"
                      style={{ width: `${(f.theirs * 100) / Math.max(1, f.all)}%`, minWidth: 3 }}
                    />
                  </span>
                </Cell>
                <Cell w={48} num className="t-body font-medium text-ink">
                  {grouped(f.theirs)}
                </Cell>
                <Cell w={48} num className="t-body text-ink-2">
                  {grouped(f.all)}
                </Cell>
                <Cell w={96} num className="gap-2">
                  {f.alone && <Badge tone="active">Island</Badge>}
                  <span className="t-body text-ink-3">
                    {Math.round((f.theirs * 100) / Math.max(1, f.all))}%
                  </span>
                </Cell>
              </Tr>
            ))}
          </Rows>
          {rest.length > 0 && (
            <>
              <RuleH />
              <span className="flex min-h-9 items-center px-2 t-small text-ink-3">
                {grouped(rest.length)} more {rest.length === 1 ? "Area" : "Areas"},{" "}
                {grouped(rest.reduce((s, f) => s + f.theirs, 0))} commits
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Holds({ risk, onRisk }: { risk: RiskPerson | null; onRisk: () => void }) {
  const hot = risk?.hotspots.filter((h) => h.share >= 0.3) ?? [];
  const islands = risk?.folders.filter((f) => f.alone) ?? [];
  const items = [
    ...hot.slice(0, 2).map((h) => ({ kind: "hot" as const, key: h.path, h })),
    ...islands.slice(0, 1).map((f) => ({ kind: "island" as const, key: f.folder, f })),
  ];
  const more = hot.length + islands.length - items.length;
  return (
    <div className="flex flex-col gap-4">
      <SecHead
        title="What they hold"
        sub="Code where they are the main owner."
        right={<MoreLink onClick={onRisk}>Risk</MoreLink>}
      />
      {risk === null ? (
        <SkelRows n={3} avatar={false} />
      ) : items.length === 0 ? (
        <OneLine icon={Flame}>
          They are not the main owner of a Hotspot or the one holder of an Area.
        </OneLine>
      ) : (
        <>
          <Rows label="What they hold">
            {items.map((it) =>
              it.kind === "hot" ? (
                <Tr key={it.key} small>
                  <Cell grow>
                    <FileCell path={it.h.path} to={to.file(it.h.path)} />
                  </Cell>
                  <span className="flex items-center gap-1.5 t-small text-ink-2">
                    <Flame size={13} aria-hidden className="text-ink-3" />
                    Hotspot
                  </span>
                  <Cell w={40} num className="t-body font-medium text-ink">
                    {Math.round(it.h.share * 100)}%
                  </Cell>
                </Tr>
              ) : (
                <Tr key={it.key} small>
                  <Cell grow>
                    <AreaCell path={it.f.folder} to={to.folder(it.f.folder)} />
                  </Cell>
                  <Badge tone="active">Island</Badge>
                  <Cell w={40} num className="t-body font-medium text-ink">
                    {Math.round(it.f.share * 100)}%
                  </Cell>
                </Tr>
              ),
            )}
          </Rows>
          {more > 0 && (
            <span className="px-2 t-small text-ink-3">{grouped(more)} more Hotspots and Areas</span>
          )}
        </>
      )}
    </div>
  );
}

function IfLeft({ risk }: { risk: RiskPerson | null }) {
  if (!risk) return null;
  const k = risk.knowledge;
  if (k.code_lines === 0) return null;
  const now = k.without_active_now_share;
  const after = k.without_active_after_share;
  const more = k.without_active_after - k.without_active_now;
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="If they left" sub="Code lines with no Active owner." />
      <div className="flex items-center gap-4">
        <span className="flex flex-col">
          <span className="t-small text-ink-3">Today</span>
          <span className="t-figure-m text-ink">{Math.round(now * 100)}%</span>
        </span>
        <svg
          viewBox="0 0 200 12"
          className="h-3 min-w-0 flex-1"
          preserveAspectRatio="none"
          aria-hidden
        >
          <line x1={0} x2={200} y1={6} y2={6} stroke="var(--track)" strokeWidth={2} />
          <line
            x1={now * 200}
            x2={after * 200}
            y1={6}
            y2={6}
            stroke="var(--presence-gone)"
            strokeWidth={2}
          />
          <circle
            cx={Math.max(4, now * 200)}
            cy={6}
            r={3.5}
            fill="var(--color-bg-page)"
            stroke="var(--color-text-tertiary)"
            strokeWidth={1.25}
          />
          <circle cx={Math.min(196, after * 200)} cy={6} r={3.5} fill="var(--presence-gone)" />
        </svg>
        <span className="flex flex-col items-end">
          <span className="t-small text-ink-3">Without them</span>
          <span className="t-figure-m text-ink">{Math.round(after * 100)}%</span>
        </span>
      </div>
      <span className="t-small text-ink-3 text-pretty">
        {more > 0 ? `${compact(more)} more lines` : "No more lines"}
        {risk.files.length > 0
          ? `; ${grouped(risk.files.length)} ${risk.files.length === 1 ? "file has" : "files have"} no other author.`
          : "."}
      </span>
    </div>
  );
}

const KINDS_SHOWN = 4;

function Kinds({ p }: { p: Plus }) {
  const kinds = p.kinds ?? [];
  const named = kinds.slice(0, KINDS_SHOWN);
  const rest = kinds.slice(KINDS_SHOWN);
  const items: ShareItem[] = [
    ...named.map((k) => ({
      key: k.kind,
      label: kindWord(k.kind),
      value: k.commits,
      tone: kindColour(k.kind),
    })),
    ...(rest.length > 0
      ? [
          {
            key: "rest",
            label: `${grouped(rest.length)} more`,
            value: rest.reduce((s, k) => s + k.commits, 0),
            tone: "mist" as const,
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="What they commit" sub="Their Commit Kinds in the Window." />
      {p.kinds === undefined ? (
        <SectionState title="Kinds come with the next Build" minHeight={140} />
      ) : items.length === 0 ? (
        <SectionState title="No commits in this Window" minHeight={140} />
      ) : (
        <ShareList items={items} label="Their Commit Kinds" />
      )}
    </div>
  );
}

const ROLE_WORDS: Record<string, string> = {
  code: "Code",
  test: "Tests",
  docs: "Docs",
  ci: "CI",
  config: "Config",
  dependencies: "Dependencies",
  assets: "Assets",
  generated: "Generated",
};

function Roles({ p }: { p: Plus }) {
  const by = p.roles
    ? p.roles.map((r) => ({ role: r.role, files: r.files }))
    : Object.entries(p.lists.work?.by_role ?? {}).map(([role, files]) => ({ role, files }));
  const items: ShareItem[] = [...by]
    .sort((a, b) => b.files - a.files)
    .map((r) => ({
      key: r.role,
      label: ROLE_WORDS[r.role] ?? r.role,
      value: r.files,
      tone: roleTone(r.role),
    }));
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="Which files" sub="Files they changed, by Role." />
      {items.length === 0 ? (
        <SectionState title="No files in this Window" minHeight={140} />
      ) : (
        <ShareList items={items} label="Files they changed by Role" />
      )}
    </div>
  );
}

function Identities({ p }: { p: Plus }) {
  const [copied, setCopied] = useState(false);
  const how = p.traits.includes("same_account")
    ? "Merged by GitHub account"
    : p.traits.includes("same_login")
      ? "Merged by login"
      : p.traits.includes("same_name")
        ? "Merged by the name before the @"
        : "Joined by the .mailmap";
  return (
    <div className="flex flex-col gap-4">
      <SecHead title="Identities" sub="Counted as one person." />
      {p.addresses.length === 0 ? (
        <OneLine icon={User}>
          {(p.row?.identities ?? 1) > 1
            ? `${grouped(p.row?.identities ?? 0)} addresses, kept private in this Report.`
            : "One address, kept private in this Report."}
        </OneLine>
      ) : (
        <>
          <Rows label="Identities">
            {p.addresses.slice(0, 5).map((a) => (
              <Tr key={a.email} small>
                <Cell grow className="truncate t-body text-ink">
                  <span className="truncate">{a.email}</span>
                </Cell>
                <span className="flex items-baseline gap-1 whitespace-nowrap">
                  <span className="t-body font-medium text-ink tabular-nums">
                    {grouped(a.commits)}
                  </span>
                  <span className="t-small text-ink-3">commits</span>
                </span>
              </Tr>
            ))}
          </Rows>
          <div className="flex items-center justify-between gap-3 px-2">
            <span className="t-small text-ink-3">
              {p.addresses.length > 1 ? how : "One address"}
            </span>
            {p.mailmap !== "" && (
              <Button
                size="sm"
                variant="ghost"
                icon={copied ? Check : undefined}
                onClick={() =>
                  void copyText(p.mailmap).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  })
                }
              >
                {copied ? "Copied" : "Mailmap"}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** One person while their answer is fetched. */
export function PersonSkeleton() {
  return (
    <Sheet>
      <section aria-hidden className="flex items-center gap-4 px-4 py-7 sm:px-sheet-pad">
        <Skel w={56} h={56} round />
        <span className="flex flex-col gap-2">
          <Skel w={200} h={24} />
          <Skel w={140} h={12} />
        </span>
      </section>
      <RuleH />
      <Section last>
        <SkelRows n={6} />
      </Section>
    </Sheet>
  );
}
