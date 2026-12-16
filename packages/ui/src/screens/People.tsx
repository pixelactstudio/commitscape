import { useContext, useState, type ReactNode } from "react";
import { useSuspenseQueries } from "@tanstack/react-query";
import { Bot, Check, Info, User, UserPlus } from "lucide-react";
import type { FlowMonth, People as Data, PersonRef, PersonRow, Suspects } from "@commitscape/data";
import { copyText } from "../clipboard";
import { dataQuery, StaleContext, useSource } from "../data";
import { date, grouped } from "../format";
import { Avatar, Badge, Count, Delta, Fact, Legend, cx } from "../sheet/atoms";
import { fill } from "../sheet/tones";
import { Button, MoreLink, Segmented } from "../sheet/controls";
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
import { Meter, Spark } from "../sheet/marks";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import { Columns, type Column } from "../story/Columns";
import { useZoom } from "../charts/zoom";
import { Brush, BrushNote } from "../charts/Brush";
import { Tooltip } from "../charts/Tip";
import { Donut } from "../charts/Donut";
import { useIsYou } from "../story/context";
import { OneLine } from "../story/parts";
import type { Maybe } from "../story/kinds";
import { ago, monthStart, monthWords, shortSpan } from "../story/time";
import { openers, type ScreenProps } from "./props";
import { Person } from "./Person";
import { useReload } from "./reload";

type Plus = Omit<Maybe<Data, "months" | "month_starts">, "suspects"> & {
  suspects: Maybe<Suspects, "reason" | "commits">[];
};

const DAY = 86_400;

const ROWS_SHOWN = 7;

/** The people of a repository: who is Active over time and who came and went, everyone in the Window, how long people stay, who is new, the Standings, the identities that may be one person and the bots; or one person in full. */
export function People(props: ScreenProps & { extra?: ReactNode }) {
  if (props.route.id !== undefined) return <Person {...props} id={props.route.id} />;
  return <Everyone {...props} />;
}

function Everyone({ params, route, go, meta }: ScreenProps) {
  const source = useSource();
  const stale = useContext(StaleContext);
  const reload = useReload();
  const whole = params.window !== "all" || params.from !== undefined || params.to !== undefined;
  const [q, wider] = useSuspenseQueries({
    queries: [
      dataQuery<Data>(source, "/api/people", params),
      ...(whole ? [dataQuery<Data>(source, "/api/people", { window: "all" })] : []),
    ],
  });
  const all = wider ?? q;
  const d = q.data.data as Plus | null;
  if (!d)
    return (
      <SectionState
        kind="error"
        title="People did not load"
        text={q.data.error ?? undefined}
        action={{ label: "Try again", onClick: reload }}
        minHeight={320}
      />
    );
  const open = openers(go, route);
  const history = (whole ? all.data.data : d) as Plus | null;
  const ever = Math.max(d.people.length, history?.people.length ?? 0);
  const few = ever <= 2;
  const one = ever <= 1;
  return (
    <Sheet className={cx("transition-opacity", stale && "opacity-60")}>
      <Flow d={d} history={history} windowed={whole} one={one} anchor={meta.anchor} />
      <Section>
        <EveryoneTable
          d={d}
          gone={
            (history?.people ?? []).filter(
              (r) => r.state === "gone" && !d.people.some((x) => x.person.id === r.person.id),
            ).length
          }
          firsts={new Map((history ?? d).people.map((r) => [r.person.id, r.first]))}
          anchor={meta.anchor}
          windowWords={windowWords(d.window)}
          onPerson={open.person}
        />
      </Section>
      <Section>
        <Col w={560}>
          <Tenure d={d} few={few} anchor={meta.anchor} />
        </Col>
        <RuleV />
        <Col>
          <NewComers d={d} onPerson={open.person} />
        </Col>
      </Section>
      <Section last>
        <Col w={640}>
          <Duplicates d={d} onPerson={open.person} />
        </Col>
        <RuleV />
        <Col>
          <Apart d={d} />
        </Col>
      </Section>
    </Sheet>
  );
}

function windowWords(w: string): string {
  return w === "30d"
    ? "the last 30 days"
    : w === "90d"
      ? "the last 90 days"
      : w === "1y"
        ? "the last 12 months"
        : w === "all"
          ? "its whole history"
          : "the dates chosen";
}

function sum(months: readonly FlowMonth[], key: "joined" | "returned" | "went_quiet"): number {
  return new Set(months.flatMap((m) => m[key])).size;
}

function Flow({
  d,
  history,
  windowed,
  one,
  anchor,
}: {
  d: Plus;
  history: Plus | null;
  windowed: boolean;
  one: boolean;
  anchor: number;
}) {
  const [measure, setMeasure] = useState<"active" | "month">("active");
  const isYou = useIsYou();
  const months = (history ?? d).flow.months;
  const windowFrom = windowed && d.flow.months[0] ? d.flow.months[0].start : null;
  const inMonth = (history ?? d).months;
  const starts = (history ?? d).month_starts;
  const hasInMonth = !!inMonth && !!starts && starts.length > 0;
  const activeAt = (m: FlowMonth) => m.active;
  const peopleIn = (m: FlowMonth) => {
    if (!inMonth || !starts) return m.active;
    const i = starts.indexOf(monthStart(m.start));
    return i === -1 ? 0 : inMonth.reduce((s, row) => s + ((row[i] ?? 0) > 0 ? 1 : 0), 0);
  };
  const shown = measure === "month" && hasInMonth ? "month" : "active";
  const value = shown === "active" ? activeAt : peopleIn;
  const zoom = useZoom(months);
  const cols: Column[] = zoom.shown.map((m) => {
    const inWindow = windowFrom === null || m.end > windowFrom;
    return {
      start: m.start,
      value: value(m),
      inWindow,
      colour: inWindow ? undefined : "var(--brand-200)",
    };
  });
  const nowActive = d.flow.months.at(-1)?.active ?? 0;
  const yearAgo = months.length > 12 ? (months.at(-13)?.active ?? null) : null;
  const peak = months.reduce<FlowMonth | null>(
    (a, m) => (a === null || m.active > a.active ? m : a),
    null,
  );
  const joined = d.first_timers.length;
  const back = sum(d.flow.months, "returned");
  const quiet = sum(d.flow.months, "went_quiet");
  const bots = d.bots.length;
  const solo = one ? d.people[0] : undefined;
  const first = solo ? solo.first : null;
  return (
    <Hero
      ledger={
        <Ledger
          label="Active people"
          figure={
            <span className="flex items-baseline gap-2">
              {grouped(nowActive)}
              <span className="t-body text-ink-3">
                {solo && isYou(solo.person) ? "now, you" : "now"}
              </span>
            </span>
          }
          below={
            yearAgo !== null && !one ? (
              <Delta value={nowActive - yearAgo} against="on a year ago" />
            ) : undefined
          }
          rows={
            one
              ? [
                  { label: "In the Window", value: grouped(d.basis.people) },
                  { label: "Joined", value: grouped(joined), aux: "in the Window" },
                  {
                    label: "All time",
                    value: grouped(Math.max(1, history?.people.length ?? 1)),
                    aux: first ? `since ${monthWords(first)}` : undefined,
                  },
                  {
                    label: "Active months",
                    value: grouped(d.flow.months.filter((m) => m.active > 0).length),
                    aux: `of ${grouped(d.flow.months.length)}`,
                  },
                  { label: "Bots", value: grouped(bots) },
                ]
              : [
                  {
                    label: "In the Window",
                    value: grouped(d.basis.people),
                    aux:
                      history && history.people.length > d.basis.people
                        ? `of ${grouped(history.people.length)}`
                        : undefined,
                  },
                  { label: "Joined", value: grouped(joined), aux: "first commit" },
                  { label: "Came back", value: grouped(back) },
                  { label: "Went quiet", value: grouped(quiet) },
                  {
                    label: "Bus Factor",
                    value: grouped(d.bus_factor.people.length),
                    aux: d.bus_factor.people.length === 1 ? "person" : "people",
                  },
                  { label: "Median tenure", value: shortSpan(d.tenure.median_days) },
                  { label: "Bots", value: grouped(bots), aux: "counted apart" },
                ]
          }
        />
      }
      head={
        <SecHead
          title="People over time"
          sub={
            shown === "active"
              ? "Active at each month's end; hover a month for who came and went."
              : "People with a commit in each month; hover a month for who came and went."
          }
          right={
            hasInMonth ? (
              <Segmented
                label="What to count"
                value={shown}
                options={[
                  { value: "active", label: "Active" },
                  { value: "month", label: "In the month" },
                ]}
                onChange={setMeasure}
              />
            ) : undefined
          }
        />
      }
      chart={
        cols.length > 0 ? (
          <>
            <Columns
              cols={cols}
              height={one ? 252 : 290}
              label="People Active at each month's end"
              windowBand={windowed}
              onBrush={zoom.zoom}
              onReset={zoom.reset}
              tip={(_, i) => {
                const m = zoom.shown[i];
                if (!m) return null;
                return (
                  <Tooltip
                    title={monthWords(m.start)}
                    rows={[
                      {
                        label: shown === "active" ? "Active at its end" : "With a commit",
                        value: grouped(value(m)),
                        colour: cols[i]?.colour ?? "var(--data)",
                      },
                      ...(one
                        ? []
                        : [
                            {
                              label: "Joined",
                              value: grouped(m.joined.length),
                              shape: "none" as const,
                            },
                            {
                              label: "Came back",
                              value: grouped(m.returned.length),
                              shape: "none" as const,
                            },
                            {
                              label: "Went quiet",
                              value: grouped(m.went_quiet.length),
                              shape: "none" as const,
                            },
                          ]),
                    ]}
                  />
                );
              }}
            />
            {months.length > 8 && (
              <Brush
                values={months.map((m) => value(m))}
                range={zoom.range}
                onChange={zoom.set}
                onReset={zoom.reset}
                label="Months shown"
                words={(i) => monthWords(months[i]?.start ?? 0)}
              />
            )}
          </>
        ) : (
          <SectionState title="Nobody yet" minHeight={240} />
        )
      }
      foot={
        one ? (
          <>
            {solo && first !== null && (
              <Fact
                label={isYou(solo.person) ? "You" : solo.person.name}
                value={shortSpan((anchor - first) / DAY)}
                aux={`since ${date(first)}`}
              />
            )}
          </>
        ) : (
          <Legend
            items={[
              {
                label: shown === "active" ? "Active at the month's end" : "With a commit",
                tone: "brand",
              },
              ...(windowed ? [{ label: "Before the Window", colour: "var(--brand-200)" }] : []),
            ]}
          />
        )
      }
      footRight={
        <>
          {!one && peak && peak.active > 0 && zoom.range === null && (
            <Fact
              label="Peak"
              value={`${grouped(peak.active)} Active`}
              aux={monthWords(peak.start)}
            />
          )}
          <BrushNote
            zoomed={zoom.range !== null}
            range={
              zoom.range && zoom.shown[0]
                ? `${monthWords(zoom.shown[0].start)} – ${monthWords(zoom.shown.at(-1)?.start ?? zoom.shown[0].start)}`
                : undefined
            }
          />
        </>
      }
    />
  );
}

type Filter = "all" | "active" | "quiet";

function metaOf(r: PersonRow): string {
  if (r.identities > 1) return `${r.identities} identities merged`;
  return r.person.login ? `@${r.person.login}` : "no account";
}

function EveryoneTable({
  d,
  gone,
  firsts,
  anchor,
  windowWords: span,
  onPerson,
}: {
  d: Plus;
  gone: number;
  firsts: ReadonlyMap<number, number>;
  anchor: number;
  windowWords: string;
  onPerson: (id: number) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [more, setMore] = useState(false);
  const isYou = useIsYou();
  const rows = d.people;
  const counts = {
    all: rows.length,
    active: rows.filter((r) => r.state === "active").length,
    quiet: rows.filter((r) => r.state === "quiet").length,
  };
  const kept = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => filter === "all" || r.state === filter);
  const shown = more ? kept : kept.slice(0, ROWS_SHOWN);
  const rest = kept.slice(shown.length);
  const total = rows.reduce((s, r) => s + r.commits, 0);
  const days = ({ "30d": 30, "90d": 90, "1y": 365 } as Record<string, number>)[d.window] ?? 0;
  const newcomers = new Set(d.first_timers.map((f) => f.person.id));
  const one = rows.length === 1;
  return (
    <div className="flex w-full flex-col gap-5">
      <SecHead
        title="Everyone in the Window"
        sub={`${grouped(rows.length)} ${rows.length === 1 ? "person" : "people"} with a commit on the Mainline in ${span}.`}
        right={
          rows.length > 1 ? (
            <Segmented
              label="Who to show"
              value={filter}
              onChange={(f) => {
                setFilter(f);
                setMore(false);
              }}
              options={[
                { value: "all", label: "All", count: grouped(counts.all) },
                {
                  value: "active",
                  label: "Active",
                  count: grouped(counts.active),
                  disabled: counts.active === 0,
                },
                {
                  value: "quiet",
                  label: "Quiet",
                  count: grouped(counts.quiet),
                  disabled: counts.quiet === 0,
                },
              ]}
            />
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <SectionState
          title="Nobody made a commit in this Window"
          text={
            d.basis.wider
              ? `Choose ${d.basis.wider === "all" ? "All time" : d.basis.wider} to see who did.`
              : "Choose a longer Window."
          }
          minHeight={200}
        />
      ) : (
        <div className="flex flex-col overflow-x-auto">
          <div className="flex min-w-[760px] flex-col">
            {!one && (
              <>
                <Th>
                  <Cell grow>Person</Cell>
                  <Cell w={104}>A month each</Cell>
                  <Cell w={52} num>
                    Commits
                  </Cell>
                  <Cell w={44} num>
                    Share
                  </Cell>
                  <Cell w={92} num>
                    Active days
                  </Cell>
                  <Cell w={44} num>
                    Areas
                  </Cell>
                  <Cell w={88} num>
                    First commit
                  </Cell>
                  <Cell w={84} num>
                    Last commit
                  </Cell>
                </Th>
                <RuleH />
              </>
            )}
            <Rows label="Everyone in the Window">
              {shown.map(({ r, i }) => {
                const you = isYou(r.person);
                const spark = d.months?.[i];
                return (
                  <Tr
                    key={r.person.id}
                    you={you}
                    onClick={() => onPerson(r.person.id)}
                    className="min-h-[52px]"
                  >
                    <Cell grow>
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Avatar login={r.person.login} name={r.person.name} size={24} />
                        <span className="flex min-w-0 flex-col">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate t-body-m text-ink">{r.person.name}</span>
                            {you && <Badge tone="brand">You</Badge>}
                            {newcomers.has(r.person.id) && <Badge>New</Badge>}
                            {r.state === "quiet" && <Badge tone="quiet">Quiet</Badge>}
                            {r.state === "gone" && <Badge tone="gone">Gone</Badge>}
                          </span>
                          <span className="truncate t-small text-ink-3">{metaOf(r)}</span>
                        </span>
                      </span>
                    </Cell>
                    <Cell w={104}>
                      {spark ? (
                        <Spark values={spark} width={104} tone={you ? "brand" : "past"} />
                      ) : null}
                    </Cell>
                    <Cell w={52} num className="t-body font-medium text-ink">
                      {grouped(r.commits)}
                    </Cell>
                    <Cell w={44} num className="t-body text-ink-3">
                      {total > 0
                        ? `${Math.max(r.commits > 0 ? 1 : 0, Math.round((r.commits * 100) / total))}%`
                        : "–"}
                    </Cell>
                    <Cell w={92} num className="t-body text-ink">
                      {grouped(r.active_days)}
                      {days > 0 && (
                        <span className="t-small text-ink-3">&nbsp;of {grouped(days)}</span>
                      )}
                    </Cell>
                    <Cell w={44} num className="t-body text-ink">
                      {grouped(r.areas)}
                    </Cell>
                    <Cell w={88} num>
                      <span className="flex flex-col items-end">
                        <span className="t-body text-ink">
                          {monthWords(firsts.get(r.person.id) ?? r.first)}
                        </span>
                        <span className="t-small text-ink-3">
                          {tenure(firsts.get(r.person.id) ?? r.first, anchor)}
                        </span>
                      </span>
                    </Cell>
                    <Cell w={84} num className="t-body text-ink">
                      {ago(r.last_commit ?? r.last, anchor)}
                    </Cell>
                  </Tr>
                );
              })}
            </Rows>
            {(rest.length > 0 || more || gone > 0) && (
              <>
                <RuleH />
                <div className="flex min-h-9 items-center justify-between gap-4 px-2">
                  <span className="t-small text-ink-3">
                    {rest.length > 0
                      ? `${grouped(rest.length)} more ${rest.length === 1 ? "person" : "people"} made ${grouped(rest.reduce((s, x) => s + x.r.commits, 0))} commits`
                      : ""}
                    {gone > 0 &&
                      `${rest.length > 0 ? "; " : ""}${grouped(gone)} Gone ${gone === 1 ? "person is" : "people are"} not in the Window`}
                  </span>
                  {(rest.length > 0 || more) && (
                    <MoreLink onClick={() => setMore(!more)}>
                      {more ? "Show fewer" : `Show all ${grouped(kept.length)}`}
                    </MoreLink>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function tenure(first: number, anchor: number): string {
  const days = (anchor - first) / DAY;
  if (days < 60) return `${Math.max(1, Math.round(days))} days`;
  if (days < 365) return `${Math.round(days / 30.44)} months`;
  const y = Math.floor(days / 365.25);
  return `${y} ${y === 1 ? "year" : "years"}`;
}

const TENURE_GROUPS = [
  { label: "Under 3 months", to: 90 },
  { label: "3 to 12 months", to: 365 },
  { label: "1 to 2 years", to: 730 },
  { label: "2 to 5 years", to: 1826 },
  { label: "5 years or more", to: Infinity },
] as const;

function Tenure({ d, few, anchor }: { d: Plus; few: boolean; anchor: number }) {
  const isYou = useIsYou();
  const groups = TENURE_GROUPS.map((g, i) => {
    const from = i === 0 ? 0 : (TENURE_GROUPS[i - 1]?.to ?? 0);
    const inIt = d.tenure.buckets.filter((b) => b.from_days >= from && b.from_days < g.to);
    return {
      label: g.label,
      people: inIt.reduce((s, b) => s + b.people, 0),
      active: inIt.reduce((s, b) => s + b.active, 0),
    };
  }).filter((g) => g.people > 0);
  const by = {
    active: d.people.filter((r) => r.state === "active").length,
    quiet: d.people.filter((r) => r.state === "quiet").length,
    gone: d.people.filter((r) => r.state === "gone").length,
  };
  const solo = d.people[0];
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Presence and tenure"
        sub={
          few
            ? "Tenure, from a person's first commit to their last."
            : `Who is Active now, and how long the ${grouped(d.tenure.people)} people of the Window stayed, from their first commit to their last.`
        }
      />
      {few ? (
        <OneLine icon={User}>
          A repository of {d.people.length === 1 ? "one" : "two"} has no tenure to compare.
          {solo
            ? ` ${isYou(solo.person) ? "You have" : `${solo.person.name} has`} been here ${tenure(solo.first, anchor)}.`
            : ""}
        </OneLine>
      ) : d.tenure.people === 0 ? (
        <SectionState title="Nobody in this Window" minHeight={160} />
      ) : (
        <>
          <Donut
            label="People of the Window by Presence"
            size={140}
            thick={14}
            figure={shortSpan(d.tenure.median_days)}
            unit="median tenure"
            parts={[
              {
                label: "Active",
                value: by.active,
                colour: fill("active"),
                note: "a commit in the last 180 days",
              },
              { label: "Quiet", value: by.quiet, colour: fill("quiet"), note: "180 to 365 days" },
              {
                label: "Gone",
                value: by.gone,
                colour: fill("mist"),
                note: "no commit for a year or more",
              },
            ]}
          />
          <div className="flex flex-col">
            <Th>
              <Cell w={140}>Tenure</Cell>
              <Cell grow>Active among them</Cell>
              <Cell w={56} num>
                People
              </Cell>
              <Cell w={72} num>
                Active
              </Cell>
            </Th>
            <RuleH />
            <Rows label="Tenure">
              {groups.map((g) => (
                <Tr key={g.label} small>
                  <Cell w={140} className="t-body text-ink">
                    {g.label}
                  </Cell>
                  <Cell grow>
                    <Meter value={g.active} max={g.people} tone="active" />
                  </Cell>
                  <Cell w={56} num className="t-body font-medium text-ink">
                    {grouped(g.people)}
                  </Cell>
                  <Cell w={72} num className="t-body text-ink">
                    {grouped(g.active)}&nbsp;
                    <span className="t-small text-ink-3">
                      {Math.round((g.active * 100) / Math.max(1, g.people))}%
                    </span>
                  </Cell>
                </Tr>
              ))}
            </Rows>
          </div>
        </>
      )}
    </div>
  );
}

const NEW_SHOWN = 3;

function NewComers({ d, onPerson }: { d: Plus; onPerson: (id: number) => void }) {
  const [all, setAll] = useState(false);
  const isYou = useIsYou();
  const firsts = [...d.first_timers].sort((a, b) => b.commits - a.commits);
  const shown = all ? firsts : firsts.slice(0, NEW_SHOWN);
  const rest = firsts.slice(shown.length);
  const named = new Map(d.flow.named.map((p) => [p.id, p]));
  const back = d.flow.months.flatMap((m) => m.returned.map((id) => ({ id, at: m.start })));
  const rows = new Map(d.people.map((r) => [r.person.id, r]));
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="New in the Window"
        sub={
          firsts.length === 0
            ? "First commits in the Window."
            : `${grouped(firsts.length)} ${firsts.length === 1 ? "person" : "people"} made their first commit.${back.length > 0 ? ` ${grouped(back.length)} came back after six months away.` : ""}`
        }
      />
      {firsts.length === 0 && back.length === 0 ? (
        <OneLine icon={UserPlus}>Nobody new joined in the Window.</OneLine>
      ) : (
        <>
          {firsts.length > 0 && (
            <div className="flex flex-col">
              <Th>
                <Cell grow>First-timer</Cell>
                <Cell w={96} num>
                  Since
                </Cell>
                <Cell w={60} num>
                  Commits
                </Cell>
              </Th>
              <RuleH />
              <Rows label="First-timers">
                {shown.map((f) => {
                  const row = rows.get(f.person.id);
                  return (
                    <Tr
                      key={f.person.id}
                      you={isYou(f.person)}
                      onClick={() => onPerson(f.person.id)}
                      className="min-h-[52px]"
                    >
                      <Cell grow>
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Avatar login={f.person.login} name={f.person.name} size={24} />
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate t-body-m text-ink">{f.person.name}</span>
                            <span className="truncate t-small text-ink-3">
                              {row
                                ? `${grouped(row.areas)} ${row.areas === 1 ? "Area" : "Areas"}`
                                : f.person.login
                                  ? `@${f.person.login}`
                                  : ""}
                            </span>
                          </span>
                        </span>
                      </Cell>
                      <Cell w={96} num>
                        <span className="flex flex-col items-end">
                          <span className="t-body text-ink">{date(f.first)}</span>
                          <span className="t-small text-ink-3">first commit</span>
                        </span>
                      </Cell>
                      <Cell w={60} num className="t-body font-medium text-ink">
                        {grouped(f.commits)}
                      </Cell>
                    </Tr>
                  );
                })}
              </Rows>
              {(rest.length > 0 || all) && (
                <>
                  <RuleH />
                  <div className="flex min-h-9 items-center justify-between gap-4 px-2">
                    <span className="t-small text-ink-3">
                      {rest.length > 0
                        ? `${grouped(rest.length)} more made ${grouped(Math.min(...rest.map((r) => r.commits)))} to ${grouped(Math.max(...rest.map((r) => r.commits)))} commits each`
                        : ""}
                    </span>
                    <MoreLink onClick={() => setAll(!all)}>
                      {all ? "Fewer" : `All ${grouped(firsts.length)}`}
                    </MoreLink>
                  </div>
                </>
              )}
            </div>
          )}
          {back.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="flex items-center gap-2 t-small-m text-ink">
                Came back <Count n={back.length} />
              </span>
              <Rows label="Came back">
                {back.slice(0, 2).map(({ id, at }) => {
                  const p: PersonRef | undefined = named.get(id) ?? rows.get(id)?.person;
                  if (!p) return null;
                  const row = rows.get(id);
                  return (
                    <Tr key={`${id}-${at}`} small onClick={() => onPerson(id)}>
                      <Cell grow>
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar login={p.login} name={p.name} size={20} />
                          <span className="truncate t-body-m text-ink">{p.name}</span>
                          <span className="truncate t-small text-ink-3">in {monthWords(at)}</span>
                          {row?.state === "quiet" && <Badge tone="quiet">Quiet</Badge>}
                        </span>
                      </Cell>
                    </Tr>
                  );
                })}
              </Rows>
              {back.length > 2 && (
                <span className="px-2 t-small text-ink-3">
                  {grouped(back.length - 2)} more came back
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const REASONS: Record<string, string> = {
  same_email_name: "Same name before the @ in the email",
  same_account: "One GitHub account, two names",
  same_login: "One GitHub account, two names",
  same_name: "The same name, different emails",
};

const DUPES_SHOWN = 3;

function Duplicates({ d, onPerson }: { d: Plus; onPerson: (id: number) => void }) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const rows = new Map(d.people.map((r) => [r.person.id, r]));
  const groups = d.suspects.filter((g) => !hidden.has(keyOf(g)));
  const shown = all ? groups : groups.slice(0, DUPES_SHOWN);
  const solo = d.people.length <= 1;
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Suspected duplicates"
        count={groups.length > 0 ? groups.length : undefined}
        sub="Identities that look like one person. Merging writes a .mailmap line."
      />
      {groups.length === 0 ? (
        <SectionState
          kind="clear"
          title="No suspected duplicates"
          text={
            solo
              ? "Every commit is from one identity."
              : "Every identity looks like a different person."
          }
          minHeight={160}
        />
      ) : (
        <>
          <Rows label="Suspected duplicates">
            {shown.map((g) => {
              const k = keyOf(g);
              return (
                <div key={k} className="flex flex-col gap-2 px-2 py-4">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
                      {g.people.map((p, i) => (
                        <span key={p.id} className="flex min-w-0 items-center gap-3">
                          {i > 0 && (
                            <span aria-hidden className="text-ink-3">
                              ≈
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onPerson(p.id)}
                            className="plain-button flex min-w-0 items-center gap-2 text-start"
                          >
                            <Avatar login={p.login} name={p.name} size={24} />
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate t-body-m text-ink">{p.name}</span>
                              <span className="truncate t-small text-ink-3">
                                {g.commits?.[i] !== undefined
                                  ? `${grouped(g.commits[i] ?? 0)} commits`
                                  : rows.get(p.id)
                                    ? `${grouped(rows.get(p.id)?.commits ?? 0)} commits`
                                    : "outside the Window"}
                                , {p.login ? `@${p.login}` : "no account"}
                              </span>
                            </span>
                          </button>
                        </span>
                      ))}
                    </span>
                    <span className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setHidden(new Set([...hidden, k]))}
                      >
                        Not the same
                      </Button>
                      {g.mailmap !== "" && (
                        <Button
                          size="sm"
                          icon={copied === k ? Check : undefined}
                          onClick={() =>
                            void copyText(g.mailmap).then(() => {
                              setCopied(k);
                              setTimeout(() => setCopied(null), 1600);
                            })
                          }
                        >
                          {copied === k ? "Line copied" : "Merge"}
                        </Button>
                      )}
                    </span>
                  </div>
                  {g.reason && REASONS[g.reason] && (
                    <span className="flex items-center gap-1.5 ps-8 t-small text-ink-2">
                      <Info size={13} aria-hidden className="text-ink-3" />
                      {REASONS[g.reason]}
                    </span>
                  )}
                </div>
              );
            })}
          </Rows>
          {groups.length > DUPES_SHOWN && (
            <MoreLink onClick={() => setAll(!all)}>
              {all ? "Fewer" : `All ${grouped(groups.length)}`}
            </MoreLink>
          )}
        </>
      )}
    </div>
  );
}

function keyOf(g: Pick<Suspects, "people">): string {
  return g.people.map((p) => p.id).join("-");
}

function Apart({ d }: { d: Plus }) {
  const merged = d.people.filter((r) => r.identities > 1).length;
  return (
    <div className="flex flex-col gap-5">
      <SecHead title="Counted apart" sub="Bots never count as people." />
      {d.bots.length === 0 && merged === 0 ? (
        <SectionState
          icon={Bot}
          title="No bots"
          text="Dependency bots show here once they commit."
          minHeight={160}
        />
      ) : (
        <Rows label="Counted apart">
          {d.bots.slice(0, 6).map((b) => (
            <Tr key={b.person.id} small>
              <Cell grow>
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar name={b.person.name} bot size={20} />
                  <span className="truncate t-body-m text-ink">{b.person.name}</span>
                </span>
              </Cell>
              <Cell w={56} num className="t-body font-medium text-ink">
                {grouped(b.commits)}
              </Cell>
            </Tr>
          ))}
          {d.bots.length > 6 && (
            <Tr small>
              <span className="t-small text-ink-3">{grouped(d.bots.length - 6)} more bots</span>
            </Tr>
          )}
          <Tr small>
            <Cell grow className="t-body text-ink-2">
              Identities merged
            </Cell>
            <span className="flex items-baseline gap-1.5 whitespace-nowrap">
              <span className="t-body font-medium text-ink">
                {grouped(merged)} {merged === 1 ? "person" : "people"}
              </span>
              <span className="t-small text-ink-3">by email and account</span>
            </span>
          </Tr>
        </Rows>
      )}
    </div>
  );
}

/** People while their answer is fetched, in the shape of the screen. */
export function PeopleSkeleton() {
  return (
    <Sheet>
      <Section>
        <SkelLedger rows={7} />
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={140} h={15} />
          <SkelBars n={40} h={250} />
        </div>
      </Section>
      <Section last>
        <div className="flex w-full flex-col gap-4">
          <Skel w={180} h={15} />
          <SkelRows n={7} />
        </div>
      </Section>
    </Sheet>
  );
}
