import { useMemo, useRef, useState, type ReactNode } from "react";
import { useSuspenseQueries } from "@tanstack/react-query";
import {
  isGathering,
  TOP_MAX,
  type Affiliation,
  type People,
  type PersonRef,
  type Places,
  type Releases,
  type Responses,
  type Vitals,
  type WeekPoint,
} from "@commitscape/data";
import { ChevronDown } from "lucide-react";
import { useLogin } from "../components/login";
import {
  dataQuery,
  GATHERING_POLL_MS,
  sectionOf,
  useLazyData,
  useSource,
  type Answer,
  type Section as Aside,
} from "../data";
import { compact, date, grouped, many, share } from "../format";
import { screenRoute } from "../route";
import { Avatar, Badge, Legend, Swatch, cx } from "../sheet/atoms";
import { MoreLink, Segmented } from "../sheet/controls";
import { Col, Hero, Kv, Ledger, RuleV, Rows, Section, SecHead } from "../sheet/layout";
import { Meter } from "../sheet/marks";
import { monthLabel, niceMax, useChartWidth } from "../sheet/chart";
import { Skel, SkelBars, SkelLedger, SkelRows, SectionState } from "../sheet/states";
import { fill } from "../sheet/tones";
import { PlacesBlock } from "../signals/PlacesBlock";
import { SignalsSection } from "../signals/SignalsSection";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";
import { TipMark, Tooltip } from "../charts/Tip";
import { Brush, BrushNote } from "../charts/Brush";
import { Donut } from "../charts/Donut";
import { useZoom } from "../charts/zoom";

const DAY = 86_400;

const STATUS_WORDS: Record<Vitals["status"], string> = {
  active: "Active",
  quiet: "Quiet",
  abandoned: "Abandoned",
  archived: "Archived",
};

const STATUS_TONE: Record<Vitals["status"], "active" | "quiet" | "gone"> = {
  active: "active",
  quiet: "quiet",
  abandoned: "gone",
  archived: "gone",
};

const STATUS_NOTE: Record<Vitals["status"], string> = {
  active: "Someone made 3 or more commits in the last 90 days",
  quiet: "A commit in the last 365 days, but no Maintainer",
  abandoned: "No commit in the last 365 days",
  archived: "GitHub says the repository is archived",
};

function ago(anchor: number, at: number): string {
  const days = (anchor - at) / DAY;
  if (days < 1 / 24) return "minutes ago";
  if (days < 1)
    return `${Math.round(days * 24)} ${Math.round(days * 24) === 1 ? "hour" : "hours"} ago`;
  if (days < 45) return `${Math.round(days)} ${Math.round(days) === 1 ? "day" : "days"} ago`;
  if (days < 365) return `${Math.round(days / 30.4)} months ago`;
  return `on ${date(at)}`;
}

function hours(h: number | null): string {
  if (h === null) return "–";
  if (h < 48) return `${Math.max(1, Math.round(h))}h`;
  return `${Math.round(h / 24)}d`;
}

function pct(part: number, whole: number): string {
  return whole > 0 ? share(part, whole) : "–";
}

function asked<T>(source: ReturnType<typeof useSource>, path: string) {
  return {
    ...dataQuery<T>(source, path, {}),
    refetchInterval: (q: { state: { data?: Answer<T> } }) =>
      isGathering(q.state.data?.data) ? GATHERING_POLL_MS : false,
  };
}

function useVitals() {
  const source = useSource();
  const [v, responses, releases, affiliation] = useSuspenseQueries({
    queries: [
      asked<Vitals>(source, "/api/vitals"),
      asked<Responses>(source, "/api/responses"),
      asked<Releases>(source, "/api/releases"),
      asked<Affiliation>(source, "/api/affiliation"),
    ],
  });
  const aside = <T,>(a: Answer<T>): Aside<T> => ({ ...sectionOf(a), stale: false });
  return {
    vitals: v.data,
    responses: aside(responses.data),
    releases: aside(releases.data),
    affiliation: aside(affiliation.data),
  };
}

/** A repository's Vitals at the last Build: whether it is alive, its commits and people month by month, who keeps it going, how it releases and answers, who holds its code, who pays for it and how old and spread it is. */
export function VitalsScreen({ meta, go, route }: ScreenProps) {
  const { vitals: answer, responses, releases, affiliation } = useVitals();
  const everyone = useLazyData<People>("/api/people", { window: "all", top: TOP_MAX }).data;
  const [step, setStep] = useState<"months" | "weeks">("months");
  const weekly = useLazyData<{ weeks: WeekPoint[] }>(step === "weeks" ? "/api/activity" : null, {
    window: "all",
  }).data;
  const reload = useReload();
  const { data: v, error } = answer;
  const series = useMemo(
    () =>
      step === "weeks"
        ? weekly
          ? lastWeeks(weekly.weeks, meta.anchor)
          : null
        : (answer.data?.months ?? []),
    [step, weekly, meta.anchor, answer.data],
  );
  const zoom = useZoom(series ?? []);
  const recent = step === "weeks" ? 52 : 12;
  const since =
    series && series.length > recent ? series[series.length - recent]?.start : undefined;
  if (error || !v)
    return (
      <Section last label="Vitals">
        <SectionState
          kind="error"
          title="The Vitals could not be read"
          text={error ?? undefined}
          action={{ label: "Try again", onClick: reload }}
          minHeight={320}
        />
      </Section>
    );
  const months = v.months;
  const lastYear = months.slice(-12).reduce((n, m) => n + m.commits, 0);
  const yearBefore = months.slice(-24, -12).reduce((n, m) => n + m.commits, 0);
  const peopleMost = Math.max(0, ...months.map((m) => m.people));
  const solo = peopleMost <= 2 && v.maintainers.length <= 1;
  const r = responses.data;
  const toRisk = () => go(screenRoute(route, "risk"));
  const toReleases = () => go(screenRoute(route, "releases"));
  return (
    <>
      <Hero
        ledger={
          <Ledger
            label="Status"
            figure={STATUS_WORDS[v.status]}
            below={
              <span title={STATUS_NOTE[v.status]}>
                <Swatch
                  tone={STATUS_TONE[v.status]}
                  shape="dot"
                  size={6}
                  className="me-1.5 align-middle"
                />
                <span className="t-small text-ink-2">
                  {v.last_commit === null
                    ? "No commit yet"
                    : `Last commit ${ago(meta.anchor, v.last_commit)}`}
                </span>
              </span>
            }
            rows={[
              {
                label: "Commits",
                value: grouped(lastYear),
                aux: yearBefore > 0 ? change(lastYear, yearBefore) : "in 12 months",
                explain:
                  "Commits on the default branch in the last 12 months, merges left out, against the 12 months before",
              },
              {
                label: "People",
                value: grouped(v.trend.people),
                aux: `in 90 days${v.trend.people_before !== v.trend.people ? `, ${Math.abs(v.trend.people - v.trend.people_before)} ${v.trend.people > v.trend.people_before ? "more" : "fewer"}` : ""}`,
              },
              {
                label: "Maintainers",
                value: grouped(v.maintainers.length),
                aux: "now",
                explain: "3 or more commits in the last 90 days",
              },
              {
                label: "Bus Factor",
                value: v.bus_factor === null ? "–" : grouped(v.bus_factor),
                aux: solo && v.bus_factor === 1 ? "by definition" : undefined,
              },
              { label: "Releases", value: grouped(v.releases.in_year), aux: "a year" },
              {
                label: "Issues answered",
                value: r && r.issues.asked > 0 ? pct(r.issues.answered, r.issues.asked) : "–",
                aux: r ? undefined : responses.gathering ? "reading" : "not read",
              },
              {
                label: "Stars",
                value: r ? grouped(r.stars) : "–",
                aux: r ? undefined : "not read",
              },
            ]}
          />
        }
        head={
          <SecHead
            title="The last 24 months"
            sub={`Commits and people with a commit, a ${step === "weeks" ? "week" : "month"} each.`}
            right={
              <Segmented
                label="A bar for each"
                value={step}
                onChange={(next) => {
                  zoom.reset();
                  setStep(next);
                }}
                options={[
                  { value: "months", label: "Months" },
                  { value: "weeks", label: "Weeks" },
                ]}
              />
            }
          />
        }
        chart={
          months.some((m) => m.commits > 0) ? (
            series ? (
              <div className="flex flex-col gap-2" onDoubleClick={zoom.reset}>
                <TwoLanes
                  months={zoom.shown}
                  since={since}
                  onBrush={zoom.zoom}
                  onPick={(from, until) => openers(go, route).commits({ since: from, until })}
                />
                {series.length > 8 && (
                  <Brush
                    values={series.map((m) => m.commits)}
                    range={zoom.range}
                    onChange={zoom.set}
                    onReset={zoom.reset}
                    label={step === "weeks" ? "Weeks shown" : "Months shown"}
                    words={(i) => monthLabel(series[i]?.start ?? 0, true)}
                  />
                )}
              </div>
            ) : (
              <SkelBars n={52} h={276} />
            )
          ) : (
            <SectionState
              kind="empty"
              title="No commits in two years"
              text={
                v.last_commit === null
                  ? "The default branch has no commit yet."
                  : `The last commit on the default branch was on ${date(v.last_commit)}.`
              }
              minHeight={276}
            />
          )
        }
        foot={
          months.length > 12 && months.some((m) => m.commits > 0) ? (
            <Legend
              items={[
                { label: "The last 12 months", colour: "var(--data)" },
                { label: "Before it", colour: "var(--data-past)" },
              ]}
            />
          ) : undefined
        }
        footRight={
          months.some((m) => m.commits > 0) ? (
            <BrushNote
              zoomed={zoom.range !== null}
              range={
                zoom.range && zoom.shown[0]
                  ? `${monthLabel(zoom.shown[0].start, true)} – ${monthLabel(zoom.shown.at(-1)?.start ?? zoom.shown[0].start, true)}`
                  : undefined
              }
            />
          ) : undefined
        }
      />
      <Section label="Who keeps it going">
        <Col>
          <Maintainers
            vitals={v}
            solo={solo}
            everyone={everyone}
            anchor={meta.anchor}
            onPerson={(id) => openers(go, route).person(id)}
          />
        </Col>
        <RuleV />
        <Col>
          <Rhythm vitals={v} releases={releases} onReleases={toReleases} />
        </Col>
        <RuleV />
        <Col>
          <ResponsesBlock responses={responses} />
        </Col>
      </Section>
      <Section label="What holds it up">
        <Col w={380}>
          <Holders vitals={v} onRisk={toRisk} />
        </Col>
        <RuleV />
        <Col>
          <WhoPays affiliation={affiliation} solo={solo} />
        </Col>
        <RuleV />
        <Col>
          <AgeAndSpread vitals={v} responses={r} solo={solo} everyone={everyone} />
        </Col>
      </Section>
      <SignalsSection last />
    </>
  );
}

function change(now: number, before: number): string {
  const d = Math.round(((now - before) / before) * 100);
  if (d === 0) return "as many";
  return `${Math.abs(d)}% ${d > 0 ? "more" : "fewer"}`;
}

const WEEK = 7 * 86_400;

function lastWeeks(weeks: readonly WeekPoint[], anchor: number): Vitals["months"] {
  const from = anchor - 104 * WEEK;
  return weeks
    .filter((w) => w.start + WEEK > from && w.start <= anchor)
    .map((w) => ({ start: w.start, commits: w.commits, people: w.people }));
}

function TwoLanes({
  months,
  since,
  onBrush,
  onPick,
}: {
  months: readonly Vitals["months"][number][];
  since: number | undefined;
  onBrush: (from: number, to: number) => void;
  onPick?: (since: number, until: number) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const [drag, setDrag] = useState<{ from: number; to: number; moved: boolean } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const dragged = useRef(false);
  const span = months.length > 1 ? (months[1]?.start ?? 0) - (months[0]?.start ?? 0) : 30 * DAY;
  const gx = 34;
  const H = 276;
  const n = Math.max(1, months.length);
  const step = (width - gx) / n;
  const bw = Math.max(1, Math.min(28, step - (step > 10 ? 8 : 1.5)));
  const commits = niceMax(Math.max(1, ...months.map((m) => m.commits)), 2);
  const people = niceMax(Math.max(1, ...months.map((m) => m.people)), 2);
  const lanes = [
    { name: "Commits", key: "commits" as const, scale: commits, y0: 26, y1: 158 },
    { name: "People", key: "people" as const, scale: people, y0: 192, y1: 248 },
  ];
  const found = since === undefined ? -1 : months.findIndex((m) => m.start >= since);
  const from = since === undefined ? 0 : found < 0 ? n : found;
  const wx = gx + from * step;
  const indexAt = (clientX: number, svg: SVGSVGElement) =>
    Math.max(
      0,
      Math.min(n - 1, Math.floor((clientX - svg.getBoundingClientRect().left - gx) / step)),
    );
  const yearOf = (k: number) => new Date((months[k]?.start ?? 0) * 1000).getUTCFullYear();
  const starts = months.map((_, i) => i).filter((i) => i === 0 || yearOf(i) !== yearOf(i - 1));
  const ticks = starts.filter((i, k) => i !== 0 || (starts[k + 1] ?? n) * step >= 64);
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={H}
        role="img"
        aria-label="Commits and people with a commit, each of the last 24 months"
        className="block touch-pan-y overflow-visible"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const i = indexAt(e.clientX, e.currentTarget);
          dragged.current = false;
          setDrag({ from: i, to: i, moved: false });
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const i = indexAt(e.clientX, e.currentTarget);
          if (i !== drag.to) setDrag({ from: drag.from, to: i, moved: true });
        }}
        onPointerUp={() => {
          if (drag?.moved && drag.from !== drag.to) {
            dragged.current = true;
            onBrush(drag.from, drag.to);
          }
          setDrag(null);
        }}
        onPointerLeave={() => setHover(null)}
      >
        {drag?.moved && (
          <rect
            x={gx + Math.min(drag.from, drag.to) * step}
            y={8}
            width={(Math.abs(drag.to - drag.from) + 1) * step}
            height={242}
            rx={3}
            fill="var(--brand-50)"
            stroke="var(--brand-200)"
          />
        )}
        {from > 0 && from < n && (
          <>
            <rect x={wx} y={8} width={width - wx} height={242} rx={4} fill="var(--brand-50)" />
            <text
              x={width - 8}
              y={21}
              textAnchor="end"
              className="t-tick"
              fontWeight={500}
              fill="var(--brand-600)"
            >
              The last 12 months
            </text>
          </>
        )}
        {hover !== null && !drag?.moved && (
          <rect
            x={gx + hover * step}
            y={8}
            width={step}
            height={242}
            rx={3}
            fill="var(--color-bg-hover)"
            className="pointer-events-none"
          />
        )}
        {lanes.map((L) => {
          const y = (v: number) => L.y1 - (v / L.scale.top) * (L.y1 - L.y0);
          return (
            <g key={L.key}>
              <text x={0} y={L.y0 - 12} className="t-small-m" fill="var(--color-text-primary)">
                {L.name}
              </text>
              {L.scale.ticks.map((t) => (
                <g key={t}>
                  <line
                    x1={gx}
                    x2={width}
                    y1={y(t)}
                    y2={y(t)}
                    stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"}
                  />
                  <text
                    x={gx - 8}
                    y={y(t) + 3.5}
                    textAnchor="end"
                    className="t-tick"
                    fill="var(--chart-tick)"
                  >
                    {compact(t)}
                  </text>
                </g>
              ))}
              {months.map((m, i) => {
                const v = m[L.key];
                if (v <= 0) return null;
                return (
                  <rect
                    key={m.start}
                    x={gx + i * step + (step - bw) / 2}
                    y={y(v)}
                    width={bw}
                    height={Math.max(1, L.y1 - y(v))}
                    rx={2}
                    fill={i >= from ? "var(--data)" : "var(--data-past)"}
                    fillOpacity={hover === null || hover === i ? 1 : 0.55}
                    className="pointer-events-none transition-[fill-opacity] duration-(--duration-instant)"
                  />
                );
              })}
            </g>
          );
        })}
        {months.map((m, i) => {
          const tone = i >= from ? "var(--data)" : "var(--data-past)";
          const until = (months[i + 1]?.start ?? m.start + span) - 1;
          return (
            <TipMark
              key={m.start}
              label={`${monthLabel(m.start, true)}: ${many(m.commits, "commit", "commits")}, ${many(m.people, "person", "people")}`}
              onClick={
                onPick && m.commits > 0
                  ? () => {
                      if (!dragged.current) onPick(m.start, until);
                    }
                  : undefined
              }
              className={onPick && m.commits > 0 ? "cursor-pointer" : undefined}
              tip={
                <Tooltip
                  title={monthLabel(m.start, true)}
                  rows={[
                    { label: "Commits", value: grouped(m.commits), colour: tone },
                    { label: "People", value: grouped(m.people), colour: tone },
                  ]}
                  hint={onPick && m.commits > 0 ? "Click to see these commits" : undefined}
                />
              }
            >
              <rect
                x={gx + i * step}
                y={8}
                width={step}
                height={242}
                rx={3}
                fill="transparent"
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover((h) => (h === i ? null : h))}
              />
            </TipMark>
          );
        })}
        {months.map((m, i) => {
          if (!ticks.includes(i)) return null;
          const x = gx + i * step;
          return (
            <g key={m.start}>
              <line x1={x} x2={x} y1={248} y2={252} stroke="var(--chart-axis)" />
              <text x={x + 3} y={265} className="t-tick" fill="var(--chart-tick)">
                {monthLabel(m.start, true)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Face({
  p,
  size = 32,
  onPick,
}: {
  p: PersonRef;
  size?: 20 | 24 | 32;
  onPick?: (id: number) => void;
}) {
  const login = useLogin(p);
  if (!onPick)
    return (
      <span title={p.name} className="inline-flex">
        <Avatar login={login} name={p.name} size={size} />
      </span>
    );
  return (
    <button
      type="button"
      title={p.name}
      aria-label={p.name}
      onClick={() => onPick(p.id)}
      className="plain-button focus-ring inline-flex rounded-full transition-transform duration-(--duration-instant) hover:-translate-y-0.5 hover:ring-2 hover:ring-brand-200"
    >
      <Avatar login={login} name={p.name} size={size} />
    </button>
  );
}

function since(at: number, anchor: number): string {
  const d = new Date(at * 1000);
  const sameYear = d.getUTCFullYear() === new Date(anchor * 1000).getUTCFullYear();
  return `since ${d.toLocaleDateString("en", { month: "short", year: sameYear ? undefined : "numeric", timeZone: "UTC" })}`;
}

function newestOf(list: Vitals["maintainers"], everyone: People | null) {
  if (!everyone || list.length < 2) return null;
  const first = new Map(everyone.people.map((p) => [p.person.id, p.first]));
  let best: { person: PersonRef; first: number } | null = null;
  for (const m of list) {
    const at = first.get(m.person.id);
    if (at === undefined) return null;
    if (!best || at > best.first) best = { person: m.person, first: at };
  }
  return best;
}

function Maintainers({
  vitals,
  solo,
  everyone,
  anchor,
  onPerson,
}: {
  vitals: Vitals;
  solo: boolean;
  everyone: People | null;
  anchor: number;
  onPerson: (id: number) => void;
}) {
  const list = vitals.maintainers;
  const top = list[0];
  const newest = newestOf(list, everyone);
  return (
    <>
      <SecHead title="Maintainers" sub="Three or more commits in the last 90 days." />
      {list.length === 0 ? (
        <p className="m-0 t-body text-ink-3">No one made three commits in the last 90 days.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {list.slice(0, 7).map((m) => (
              <Face key={m.person.id} p={m.person} onPick={onPerson} />
            ))}
            {list.length > 7 && (
              <span className="inline-grid size-8 place-items-center rounded-full bg-hover t-small-m text-ink-2">
                +{list.length - 7}
              </span>
            )}
          </div>
          <Rows>
            {top && (
              <Kv
                label={solo || list.length === 1 ? "Keeps it" : "Most commits"}
                value={top.person.name}
                aux={`${grouped(top.commits)} in 90 days`}
              />
            )}
            {!solo && newest && newest.person.id !== top?.person.id && (
              <Kv label="Newest" value={newest.person.name} aux={since(newest.first, anchor)} />
            )}
          </Rows>
        </>
      )}
    </>
  );
}

function Big({ label, value, unit }: { label: string; value: ReactNode; unit?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="t-small text-ink-3">{label}</span>
      <span className="flex items-baseline gap-1">
        <span className="t-figure-l text-ink tabular-nums">{value}</span>
        {unit && <span className="t-small text-ink-3">{unit}</span>}
      </span>
    </div>
  );
}

function Rhythm({
  vitals,
  releases,
  onReleases,
}: {
  vitals: Vitals;
  releases: Aside<Releases>;
  onReleases: () => void;
}) {
  const rr = vitals.releases;
  const s = releases.data?.summary;
  const u = releases.data?.unreleased;
  const gap = rr.typical_gap_days;
  const since = rr.since_last_days;
  return (
    <>
      <SecHead title="Release rhythm" sub="Stable Release events in the last 365 days." />
      {rr.in_year === 0 && since === null ? (
        <p className="m-0 t-body text-ink-3">No release yet: no tag has been read as one.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-6">
            <Big label="In a year" value={grouped(rr.in_year)} />
            <Big
              label="Typical gap"
              value={gap === null ? "–" : grouped(gap)}
              unit={gap === null ? undefined : gap === 1 ? "day" : "days"}
            />
            <Big
              label="Since the last"
              value={since === null ? "–" : since === 0 ? "Today" : grouped(since)}
              unit={since === null || since === 0 ? undefined : since === 1 ? "day" : "days"}
            />
          </div>
          {releases.gathering ? (
            <SkelRows n={2} avatar={false} />
          ) : s ? (
            <Rows>
              <Kv
                label="Patches"
                value={grouped(s.patches)}
                aux={
                  s.quick_patches > 0
                    ? `${grouped(s.quick_patches)} within ${s.quick_days} days`
                    : `none within ${s.quick_days} days`
                }
              />
              {u && u.commits > 0 ? (
                <Kv
                  label="Unreleased work"
                  value={many(u.commits, "commit", "commits")}
                  aux={
                    u.days_waiting === null
                      ? undefined
                      : u.days_waiting < 1
                        ? "under a day old"
                        : `${many(Math.round(u.days_waiting), "day", "days")} old`
                  }
                />
              ) : (
                <Kv label="Unreleased work" value="None" aux="all released" />
              )}
            </Rows>
          ) : null}
        </>
      )}
      <MoreLink onClick={onReleases}>Releases</MoreLink>
    </>
  );
}

function ResponsesBlock({ responses }: { responses: Aside<Responses> }) {
  const r = responses.data;
  return (
    <>
      <SecHead title="Responses" sub="Issues and pull requests, from GitHub." />
      {responses.gathering ? (
        <SkelRows n={4} avatar={false} />
      ) : responses.error ? (
        <SectionState
          kind="error"
          title="GitHub could not be read"
          text={responses.error}
          minHeight={150}
        />
      ) : !r ? (
        <SectionState
          kind="empty"
          title="Not read"
          text="How fast issues and pull requests are answered is read from GitHub for hosted Reports."
          minHeight={150}
        />
      ) : r.issues.asked === 0 && r.pulls.opened === 0 ? (
        <p className="m-0 t-body text-ink-3">
          None from outside yet: no issue or pull request in the last year.
        </p>
      ) : (
        <Rows>
          <Kv
            label="Issues answered"
            value={pct(r.issues.answered, r.issues.asked)}
            aux={`${grouped(r.issues.answered)} of ${grouped(r.issues.asked)}`}
          />
          <Kv label="Typical first answer" value={hours(r.issues.typical_hours)} aux="issues" />
          <Kv
            label="Pull requests reviewed"
            value={pct(r.pulls.reviewed, r.pulls.opened)}
            aux={`${grouped(r.pulls.reviewed)} of ${grouped(r.pulls.opened)}`}
          />
          <Kv
            label="Typical review"
            value={hours(r.pulls.typical_review_hours)}
            aux={
              r.pulls.typical_merge_hours === null
                ? undefined
                : `merge in ${hours(r.pulls.typical_merge_hours)}`
            }
          />
        </Rows>
      )}
    </>
  );
}

const HOLD = [
  { key: "active", label: "Active", tone: "active" },
  { key: "quiet", label: "Quiet", tone: "quiet" },
  { key: "gone", label: "Gone", tone: "gone" },
  { key: "nobody", label: "Nobody", tone: "nobody" },
] as const;

function Holders({ vitals, onRisk }: { vitals: Vitals; onRisk: () => void }) {
  const k = vitals.knowledge;
  return (
    <>
      <SecHead
        title="Who holds the code"
        sub="Code lines by their main owner's Presence."
        right={<MoreLink onClick={onRisk}>Risk</MoreLink>}
      />
      {k.lines === 0 ? (
        <p className="m-0 t-body text-ink-3">No code lines at HEAD.</p>
      ) : (
        <Donut
          label="Code lines by their main owner's Presence"
          size={112}
          thick={14}
          format={compact}
          figure={pct(k.active, k.lines)}
          unit="Active"
          parts={HOLD.map((h) => ({ label: h.label, value: k[h.key], colour: fill(h.tone) }))}
        />
      )}
    </>
  );
}

function WhoPays({ affiliation, solo }: { affiliation: Aside<Affiliation>; solo: boolean }) {
  const a = affiliation.data;
  const [profiles, setProfiles] = useState(false);
  const head = (
    <SecHead title="Who pays for it" sub="Commits by the author's email domain, last year." />
  );
  if (affiliation.gathering)
    return (
      <>
        {head}
        <SkelRows n={3} avatar={false} />
      </>
    );
  if (affiliation.error)
    return (
      <>
        {head}
        <SectionState
          kind="error"
          title="Affiliation could not be read"
          text={affiliation.error}
          minHeight={150}
        />
      </>
    );
  if (!a || a.commits === 0)
    return (
      <>
        {head}
        <p className="m-0 t-body text-ink-3">No commit in the last year to read a domain from.</p>
      </>
    );
  if (solo)
    return (
      <>
        {head}
        <p className="m-0 t-body text-ink-3">
          One person is not a company: a repository this size has no affiliation to read.
        </p>
      </>
    );
  const lead = a.lead;
  const places = (a as Affiliation & { places?: Places }).places;
  const personal = !lead && a.personal_commits * 2 > a.commits;
  const rows: { name: string; meta?: string; commits: number }[] = [
    ...a.domains.slice(0, 5).map((d) => ({
      name: d.domain,
      meta: many(d.people, "person", "people"),
      commits: d.commits,
    })),
    ...(a.domains.length > 5
      ? [
          {
            name: `${a.domains.length - 5} other companies`,
            meta: many(
              a.domains.slice(5).reduce((n, d) => n + d.people, 0),
              "person",
              "people",
            ),
            commits: a.domains.slice(5).reduce((n, d) => n + d.commits, 0),
          },
        ]
      : []),
    { name: "Personal addresses", commits: a.personal_commits },
  ].filter((r) => r.commits > 0);
  const most = Math.max(1, ...rows.map((r) => r.commits));
  return (
    <>
      {head}
      <div className="flex items-center gap-2">
        <Badge outline>{lead ? "Company-led" : personal ? "Independent" : "Community"}</Badge>
        <span className="t-small text-ink-2">
          {lead
            ? `by ${lead}`
            : personal
              ? `${pct(a.personal_commits, a.commits)} from personal addresses`
              : `no domain holds half of ${many(a.commits, "commit", "commits")}`}
        </span>
      </div>
      <Rows>
        {rows.map((r) => (
          <div
            key={r.name}
            className={cx("flex items-center gap-3", r.meta ? "min-h-[41px] py-1" : "h-9")}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate t-body text-ink">{r.name}</span>
              {r.meta && <span className="truncate t-small text-ink-3">{r.meta}</span>}
            </span>
            <Meter value={r.commits} max={most} width={72} />
            <span className="w-10 text-end t-body font-medium text-ink tabular-nums">
              {pct(r.commits, a.commits)}
            </span>
          </div>
        ))}
      </Rows>
      {a.elephant != null && (
        <div
          title={`The fewest companies whose people made half the commits from company addresses. ${Math.round(a.elephant_left_out * 100)}% of commits are left out, from personal addresses or none.`}
        >
          <Kv
            label="Elephant Factor"
            value={grouped(a.elephant)}
            aux={`${Math.round(a.elephant_left_out * 100)}% left out`}
          />
        </div>
      )}
      {places && places.people > 0 && (
        <button
          type="button"
          aria-expanded={profiles}
          onClick={() => setProfiles(!profiles)}
          className="plain-button inline-flex items-center gap-1 self-start t-small-m text-ink-2 hover:text-ink"
        >
          {profiles ? "Hide" : "Show"} where they work and live
          <ChevronDown
            size={14}
            aria-hidden
            className={cx("text-ink-3 transition-transform", profiles && "rotate-180")}
          />
        </button>
      )}
      {profiles && <PlacesBlock places={places} />}
    </>
  );
}

function holdersOf(vitals: Vitals, everyone: People | null): string | undefined {
  const held = everyone?.bus_factor.people ?? [];
  if (vitals.bus_factor === null || held.length !== vitals.bus_factor || held.length === 0)
    return undefined;
  const names = held.map((p) => p.person.name.split(" ")[0] ?? p.person.name);
  return names.length <= 3
    ? names.join(", ")
    : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

function AgeAndSpread({
  vitals,
  responses,
  solo,
  everyone,
}: {
  vitals: Vitals;
  responses: Responses | null;
  solo: boolean;
  everyone: People | null;
}) {
  const c = vitals.concentration;
  return (
    <>
      <SecHead title="Age and spread" sub="How old the code is and where change goes." />
      <Rows>
        <Kv
          label="Older than a year"
          value={
            vitals.older_than_year === null ? "–" : `${Math.round(vitals.older_than_year * 100)}%`
          }
          aux={`of ${vitals.code_lines < 10_000 ? many(vitals.code_lines, "code line", "code lines") : `${compact(vitals.code_lines)} code lines`}`}
        />
        <Kv
          label={c ? `Busiest ${c.busiest}% of files` : "Busiest files"}
          value={c && c.files > 0 ? `${Math.round(c.share * 100)}%` : "–"}
          aux={c && c.files > 0 ? `of ${grouped(c.changes)} changes` : "no change in a year"}
        />
        <Kv
          label="Bus Factor"
          value={vitals.bus_factor === null ? "–" : grouped(vitals.bus_factor)}
          aux={vitals.bus_factor === 1 && solo ? "by definition" : holdersOf(vitals, everyone)}
        />
        {responses && (
          <Kv
            label="Stars"
            value={grouped(responses.stars)}
            aux={`read ${date(responses.read_at)}`}
          />
        )}
      </Rows>
    </>
  );
}

/** The Vitals screen while its answer is fetched. */
export function VitalsSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <Section label="Loading">
        <SkelLedger rows={7} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <Skel w={180} h={16} />
          <Skel w={300} h={12} />
          <SkelBars n={24} h={240} />
        </div>
      </Section>
      <Section last label="Loading">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-1 flex-col gap-4">
            <Skel w={140} h={16} />
            <SkelRows n={3} avatar={false} />
          </div>
        ))}
      </Section>
    </div>
  );
}
