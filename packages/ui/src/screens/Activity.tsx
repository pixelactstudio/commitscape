import { useContext, useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Tag } from "lucide-react";
import type { Activity as Data, CommitSizes } from "@commitscape/data";
import { Brush, BrushNote } from "../charts/Brush";
import { useZoom } from "../charts/zoom";
import { Donut } from "../charts/Donut";
import { Tooltip } from "../charts/Tip";
import { useTip } from "../charts/tip";
import { dataQuery, StaleContext, useSource } from "../data";
import { compact, grouped } from "../format";
import { activityAsked } from "../route";
import { Delta, Legend, ScopeTag, Swatch, cx } from "../sheet/atoms";
import { Segmented } from "../sheet/controls";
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
import { fill, STEP } from "../sheet/tones";
import { bucketed } from "../story/buckets";
import { Columns, type Column, type Diamond } from "../story/Columns";
import { kindColour, kindKey, kindWord, type Maybe } from "../story/kinds";
import { OneLine } from "../story/parts";
import {
  median,
  monthWords,
  offsetWords,
  points,
  shortDay,
  WEEKDAY_NAMES,
  MONTH_NAMES,
  weekShare,
} from "../story/time";
import { WeekGrid } from "../story/Week";
import { openers, type ScreenProps } from "./props";
import { useReload } from "./reload";

type Plus = Maybe<Data, "weeks" | "offsets" | "landed" | "kinds_before" | "apart" | "line_sizes">;

/** How the work moved: commits a week against the same weeks a year before with the releases above, the hours of the week and whose clocks they are on, the kinds of work, where the work went, how big a commit is, how long it took to land, and what is counted apart. */
export function Activity({ params, route, go }: ScreenProps) {
  const source = useSource();
  const stale = useContext(StaleContext);
  const reload = useReload();
  const q = useSuspenseQuery(
    dataQuery<Data>(source, "/api/activity", activityAsked(route, params)),
  );
  const a = q.data.data as Plus | null;
  if (!a)
    return (
      <SectionState
        kind="error"
        title="Activity did not load"
        text={q.data.error ?? undefined}
        action={{ label: "Try again", onClick: reload }}
        minHeight={320}
      />
    );
  const open = openers(go, route);
  const daily = a.days.map((d) => d.reduce((s, n) => s + n, 0));
  const total = daily.reduce((s, n) => s + n, 0);
  return (
    <Sheet className={cx("transition-opacity", stale && "opacity-60")}>
      <Weeks
        a={a}
        daily={daily}
        total={total}
        onWeek={(since, until) => open.commits({ since, until })}
      />
      {a.week.length > 0 && (
        <Section>
          <Col w={760}>
            <Rhythm a={a} />
          </Col>
          <RuleV />
          <Col>
            <WeekSays a={a} />
            <Clocks a={a} />
          </Col>
        </Section>
      )}
      <Section>
        <Kinds a={a} onKind={(kind) => open.commits({ kind })} />
      </Section>
      <Section>
        <Col w={600}>
          <Scopes a={a} onScope={(scope) => open.commits({ scope })} />
        </Col>
        <RuleV />
        <Col>
          <Sizes lines={a.line_sizes ?? null} files={a.sizes} />
        </Col>
      </Section>
      <Section last>
        <Col w={640}>
          <Landed a={a} />
        </Col>
        <RuleV />
        <Col>
          <Apart a={a} />
        </Col>
      </Section>
    </Sheet>
  );
}

function version(name: string): [number, number, number] | null {
  const m = /v?(\d+)\.(\d+)\.(\d+)$/.exec(name.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function stepOf(name: string): "major" | "minor" | "patch" {
  const v = version(name);
  return v === null ? "minor" : v[1] === 0 && v[2] === 0 ? "major" : v[2] === 0 ? "minor" : "patch";
}

function releaseMarks(
  a: Plus,
  named: boolean,
  thin: boolean,
): { marks: Diamond[]; steps: Set<string> } {
  const steps = new Set<string>();
  const all = a.releases.map((r) => ({ r, step: stepOf(r.name) }));
  const keep = !thin
    ? null
    : all.some((x) => x.step === "major")
      ? new Set(["major"])
      : new Set(["major", "minor"]);
  const marks = all
    .filter((x) => keep === null || keep.has(x.step))
    .map(({ r, step }) => {
      steps.add(step);
      return {
        at: r.time,
        label: step === "patch" && !named ? undefined : r.name,
        hollow: step === "patch",
        colour: fill(STEP[step] ?? "violet"),
      };
    });
  return { marks, steps };
}

function weeksOf(firstDay: number, daily: readonly number[]): NonNullable<Plus["weeks"]> {
  const out: NonNullable<Plus["weeks"]> = [];
  daily.forEach((n, i) => {
    const day = firstDay + i;
    const monday = day - ((day + 3) % 7);
    const last = out.at(-1);
    if (last && last.start === monday * 86_400) last.commits += n;
    else
      out.push({
        start: monday * 86_400,
        commits: n,
        people: 0,
        added: null,
        removed: null,
        year_before: 0,
      });
  });
  return out;
}

type Period = Plus["over_time"]["periods"][number];

function monthly(t: Plus["over_time"]): Period[] {
  if (t.step !== "week") return t.periods;
  const out: Period[] = [];
  for (const p of t.periods) {
    const d = new Date(p.start * 1000);
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
    const last = out.at(-1);
    if (last && last.start === start) {
      last.commits += p.commits;
      last.kinds = last.kinds.map((n, i) => n + (p.kinds[i] ?? 0));
      last.scopes = last.scopes.map((n, i) => n + (p.scopes[i] ?? 0));
    } else out.push({ ...p, start, kinds: [...p.kinds], scopes: [...p.scopes] });
  }
  return out;
}

const WEEK = 7 * 86_400;

const MONTHLY_AFTER = 104;

type Group = {
  start: number;
  since: number;
  until: number;
  from: number;
  to: number;
  commits: number;
  people: number;
  year_before: number;
  added: number | null;
  removed: number | null;
};

function Weeks({
  a,
  daily,
  total,
  onWeek,
}: {
  a: Plus;
  daily: number[];
  total: number;
  onWeek: (from: number, to: number) => void;
}) {
  const [measure, setMeasure] = useState<"commits" | "people">("commits");
  const all = a.weeks && a.weeks.length > 0 ? a.weeks : weeksOf(a.first_day, daily);
  const zoom = useZoom(all);
  const weeks = zoom.shown;
  const zoomed = zoom.range !== null;
  const monthly = weeks.length > MONTHLY_AFTER;
  const groups: Group[] = (
    monthly
      ? bucketed(weeks, "month")
      : weeks.map((w, i) => ({ start: w.start, from: i, to: i, items: [w] }))
  ).map((g) => {
    const lined = g.items.some((w) => w.added !== null);
    const sum = (f: (w: (typeof weeks)[number]) => number) => g.items.reduce((s, w) => s + f(w), 0);
    return {
      start: g.start,
      since: g.items[0]?.start ?? g.start,
      until: (g.items.at(-1)?.start ?? g.start) + WEEK,
      from: g.from,
      to: g.to,
      commits: sum((w) => w.commits),
      people: Math.round(sum((w) => w.people) / Math.max(1, g.items.length)),
      year_before: sum((w) => w.year_before),
      added: lined ? sum((w) => w.added ?? 0) : null,
      removed: lined ? sum((w) => w.removed ?? 0) : null,
    };
  });
  const hasLines = weeks.some((w) => w.added !== null);
  const value = (g: Group) => (measure === "commits" ? g.commits : g.people);
  const { marks, steps } = releaseMarks(a, zoomed && !monthly, monthly);
  const releaseIn = (g: Group) => a.releases.filter((r) => r.time >= g.since && r.time < g.until);
  const cols: Column[] = groups.map((g) => ({
    start: g.start,
    value: value(g),
    inWindow: true,
    compare: measure === "commits" ? g.year_before : undefined,
  }));
  const from = weeks[0]?.start ?? a.first_day * 86_400;
  const to = (weeks.at(-1)?.start ?? from) + WEEK;
  const days = zoomed
    ? daily.filter((_, i) => {
        const t = (a.first_day + i) * 86_400;
        return t >= from && t < to;
      })
    : daily;
  const counted = zoomed ? weeks.reduce((s, w) => s + w.commits, 0) : total;
  const before = weeks.reduce((s, w) => s + w.year_before, 0);
  const change = before > 0 ? ((counted - before) * 100) / before : null;
  const counts = weeks.map((w) => w.commits);
  const busiest = weeks.reduce<(typeof weeks)[number] | null>(
    (b, w) => (b === null || w.commits > b.commits ? w : b),
    null,
  );
  const active = days.filter((n) => n > 0).length;
  let run = 0;
  let best = 0;
  for (const n of days) {
    run = n > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  const added = weeks.reduce((s, w) => s + (w.added ?? 0), 0);
  const removed = weeks.reduce((s, w) => s + (w.removed ?? 0), 0);
  const landed = a.landed ?? [];
  const landedAll = landed.reduce((s, n) => s + n, 0);
  const later =
    landedAll > 0 ? Math.round(((landedAll - (landed[0] ?? 0)) * 100) / landedAll) : null;
  const tick = (c: Column, i: number) => {
    const d = new Date(c.start * 1000);
    const prev = i > 0 ? new Date((cols[i - 1]?.start ?? 0) * 1000) : null;
    if (prev && prev.getUTCMonth() === d.getUTCMonth()) return null;
    if (cols.length > 60 && i > 0 && d.getUTCMonth() % 3 !== 0) return null;
    return d.getUTCMonth() === 0 || i === 0
      ? `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`
      : (MONTH_NAMES[d.getUTCMonth()] ?? "");
  };
  const tip = (c: Column, i: number) => {
    const g = groups[i] as Group;
    const rel = releaseIn(g);
    const named = rel.find((r) => stepOf(r.name) === "major") ?? rel.at(-1);
    return (
      <Tooltip
        title={
          monthly
            ? monthWords(g.start)
            : `Week of ${new Date(g.start * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`
        }
        rows={[
          measure === "commits"
            ? { label: "Commits", value: grouped(g.commits), tone: "brand" }
            : {
                label: monthly ? "People a week" : "People",
                value: grouped(g.people),
                tone: "brand",
              },
          ...(measure === "commits"
            ? [
                {
                  label: "A year before",
                  value: grouped(g.year_before),
                  colour: "var(--data-past-soft)",
                },
              ]
            : []),
          ...(g.added !== null
            ? [
                {
                  label: "Lines added",
                  value: `+${grouped(g.added)}`,
                  colour: "var(--added-solid)",
                },
                {
                  label: "Lines removed",
                  value: `−${grouped(g.removed ?? 0)}`,
                  colour: "var(--removed-solid)",
                },
              ]
            : []),
          ...(named
            ? [
                (() => {
                  const st = stepOf(named.name);
                  return {
                    label:
                      rel.length > 1
                        ? `${grouped(rel.length)} releases`
                        : st === "patch"
                          ? "Patch release"
                          : st === "major"
                            ? "Major release"
                            : "Minor release",
                    value: rel.length > 1 ? `${named.name} …` : named.name,
                    colour: fill(STEP[st] ?? "violet"),
                    shape: st === "patch" ? ("ring" as const) : ("diamond" as const),
                  };
                })(),
              ]
            : []),
        ]}
        hint={c.value > 0 ? `Click to open the ${monthly ? "month" : "week"}'s commits` : undefined}
      />
    );
  };
  const weekWords = (i: number) => {
    const t = all[i]?.start ?? 0;
    return all.length > MONTHLY_AFTER
      ? monthWords(t)
      : `${shortDay(t)} ${new Date(t * 1000).getUTCFullYear()}`;
  };
  return (
    <Hero
      ledger={
        <Ledger
          label={zoomed ? "Commits in the range" : "Commits in the Window"}
          figure={grouped(counted)}
          below={
            change !== null ? (
              <Delta value={change} unit="%" against="on the year before" />
            ) : undefined
          }
          rows={[
            { label: "A typical week", value: grouped(Math.round(median(counts))), aux: "median" },
            {
              label: "Busiest week",
              value: busiest ? grouped(busiest.commits) : "0",
              aux: busiest ? shortDay(busiest.start) : undefined,
            },
            { label: "Active days", value: grouped(active), aux: `of ${grouped(days.length)}` },
            { label: "Longest streak", value: `${grouped(best)} ${best === 1 ? "day" : "days"}` },
            ...(hasLines
              ? [
                  { label: "Lines added", value: compact(added) },
                  { label: "Lines removed", value: compact(removed) },
                ]
              : []),
            ...(later !== null && !zoomed
              ? [
                  {
                    label: "Landed a later day",
                    value: `${later}%`,
                    explain:
                      "Commits that reached the Mainline on a later day than their author wrote them.",
                  },
                ]
              : []),
          ]}
        />
      }
      head={
        <SecHead
          title={`${measure === "commits" ? "Commits" : "People"} by ${monthly ? "month" : "week"}`}
          sub={
            monthly
              ? measure === "commits"
                ? "A column a month over a long range. Behind each bar, the same weeks a year before."
                : "People with a commit in a typical week of each month."
              : measure === "commits"
                ? "Weeks start on Monday. Behind each bar, the same week a year before."
                : "People with a commit each week."
          }
          right={
            a.people.length > 1 && (
              <Segmented
                label="What to count"
                value={measure}
                options={[
                  { value: "commits" as const, label: "Commits" },
                  { value: "people" as const, label: "People" },
                ]}
                onChange={setMeasure}
              />
            )
          }
        />
      }
      chart={
        total === 0 ? (
          <SectionState
            title="No commits in this Window"
            text="Choose a longer Window to see the weeks."
            minHeight={200}
          />
        ) : all.length === 0 ? (
          <SectionState
            title="Weeks come with the next Build"
            text="This Report was written before commits were counted by week."
            minHeight={200}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <Columns
              cols={cols}
              height={hasLines ? 190 : 210}
              label={`${measure} by ${monthly ? "month" : "week"}`}
              windowBand={false}
              marks={marks}
              tick={monthly ? undefined : tick}
              tip={tip}
              values={zoomed && !monthly}
              onPick={(c, i) => {
                const g = groups[i];
                if (g && c.value > 0) onWeek(g.since, g.until - 1);
              }}
              onBrush={(i, j) => {
                const lo = groups[Math.min(i, j)];
                const hi = groups[Math.max(i, j)];
                if (lo && hi) zoom.zoom(lo.from, hi.to);
              }}
              onReset={zoom.reset}
              lines={
                hasLines
                  ? {
                      height: 76,
                      values: groups.map((g) => ({ added: g.added ?? 0, removed: g.removed ?? 0 })),
                      cut: monthly || groups.length > 60 ? () => null : undefined,
                    }
                  : undefined
              }
            />
            {all.length > 8 && (
              <Brush
                values={all.map((w) => w.commits)}
                range={zoom.range}
                onChange={zoom.set}
                onReset={zoom.reset}
                label="Weeks shown"
                words={weekWords}
              />
            )}
          </div>
        )
      }
      foot={
        <Legend
          items={[
            { label: zoomed ? "This range" : "This Window", tone: "brand" },
            ...(measure === "commits"
              ? [{ label: "A year before", colour: "var(--data-past-soft)" }]
              : []),
            ...(hasLines
              ? [
                  { label: "Added", colour: "var(--added-solid)" },
                  { label: "Removed", colour: "var(--removed-solid)" },
                ]
              : []),
            ...(steps.has("major")
              ? [
                  {
                    label: monthly ? "Major release, the rest on hover" : "Major release",
                    tone: STEP.major,
                    shape: "diamond" as const,
                  },
                ]
              : []),
            ...(steps.has("minor")
              ? [{ label: "Minor release", tone: STEP.minor, shape: "diamond" as const }]
              : []),
            ...(steps.has("patch")
              ? [{ label: "Patch", tone: "slate" as const, shape: "ring" as const }]
              : []),
          ]}
        />
      }
      footRight={all.length > 4 ? <BrushNote zoomed={zoomed} /> : undefined}
    />
  );
}

function Rhythm({ a }: { a: Plus }) {
  const total = a.week.flat().reduce((s, n) => s + n, 0);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <SecHead
        title="Week rhythm"
        sub="Every commit at the hour its author made it, on the author's own clock."
      />
      {total === 0 ? (
        <SectionState title="No commits in this Window" minHeight={260} />
      ) : (
        <WeekGrid week={a.week} label="Commits by weekday and hour" cell={28} fill />
      )}
    </div>
  );
}

function WeekSays({ a }: { a: Plus }) {
  let best = { d: 0, h: 0, n: 0 };
  a.week.forEach((hours, d) => hours.forEach((n, h) => n > best.n && (best = { d, h, n })));
  const byDay = a.week.map((h) => h.reduce((s, n) => s + n, 0));
  const busyDay = byDay.indexOf(Math.max(...byDay));
  const office = weekShare(a.week, [0, 1, 2, 3, 4], 9, 18);
  const weekend = weekShare(a.week, [5, 6], 0, 24);
  const night = weekShare(a.week, [0, 1, 2, 3, 4, 5, 6], 22, 5);
  const pc = (x: { n: number; total: number }) =>
    x.total > 0 ? `${Math.round((x.n * 100) / x.total)}%` : "–";
  if (best.n === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <SecHead title="What the week says" />
      <Rows label="What the week says">
        <Kv
          label="Busiest hour"
          value={`${WEEKDAY_NAMES[best.d]?.slice(0, 3)} ${String(best.h).padStart(2, "0")}:00`}
          aux={`${grouped(best.n)} commits`}
        />
        <Kv
          label="Busiest weekday"
          value={WEEKDAY_NAMES[busyDay]}
          aux={grouped(byDay[busyDay] ?? 0)}
        />
        <Kv label="Weekdays, 09:00 to 18:00" value={pc(office)} />
        <Kv label="Weekends" value={pc(weekend)} aux={grouped(weekend.n)} />
        <Kv label="Nights, 22:00 to 05:00" value={pc(night)} aux={grouped(night.n)} />
      </Rows>
    </div>
  );
}

const CLOCKS_SHOWN = 4;

function Clocks({ a }: { a: Plus }) {
  const offsets = a.offsets ?? [];
  if (offsets.length === 0) return null;
  const total = offsets.reduce((s, o) => s + o.commits, 0);
  const shown = offsets.slice(0, CLOCKS_SHOWN);
  const rest = offsets.slice(shown.length);
  return (
    <div className="mt-4 flex flex-col gap-3">
      <SecHead
        title="Whose clocks"
        sub={offsets.length === 1 ? "Every commit was made on one clock." : undefined}
      />
      <Rows label="Whose clocks">
        {shown.map((o) => (
          <Tr key={o.minutes} small>
            <Cell w={64} className="t-body-m text-ink">
              {offsetWords(o.minutes)}
            </Cell>
            <Cell w={68} className="t-small text-ink-3">
              {grouped(o.people)} {o.people === 1 ? "person" : "people"}
            </Cell>
            <Cell grow>
              <span className="min-w-8 flex-1">
                <Meter value={o.commits} max={total} />
              </span>
            </Cell>
            <Cell w={40} num className="t-body font-medium text-ink">
              {Math.round((o.commits * 100) / Math.max(1, total))}%
            </Cell>
          </Tr>
        ))}
      </Rows>
      {rest.length > 0 && (
        <span className="px-2 t-small text-ink-3">
          {grouped(rest.length)} more clocks made {grouped(rest.reduce((s, o) => s + o.commits, 0))}{" "}
          commits
        </span>
      )}
    </div>
  );
}

function Kinds({ a, onKind }: { a: Plus; onKind: (kind: string) => void }) {
  const [as, setAs] = useState<"commits" | "share">("commits");
  const t = a.over_time;
  const kinds = a.kinds;
  const total = kinds.reduce((s, k) => s + k.commits, 0) + a.unclassified;
  const before = new Map((a.kinds_before ?? []).map((k) => [k.kind, k.commits]));
  const beforeTotal = (a.kinds_before ?? []).reduce((s, k) => s + k.commits, 0);
  const periods = monthly(t);
  const zoom = useZoom(periods);
  const quarterly = t.step === "quarter" || zoom.shown.length > QUARTERLY_AFTER;
  const groups = (
    quarterly && t.step !== "quarter"
      ? bucketed(zoom.shown, "quarter")
      : zoom.shown.map((p, i) => ({ start: p.start, from: i, to: i, items: [p] }))
  ).map((g) => ({
    start: g.start,
    from: g.from,
    to: g.to,
    commits: g.items.reduce((s, p) => s + p.commits, 0),
    kinds: t.kinds.map((_, i) => g.items.reduce((s, p) => s + (p.kinds[i] ?? 0), 0)),
  }));
  const cols: Column[] = groups.map((p) => {
    const sum = p.kinds.reduce((s, n) => s + n, 0) || 1;
    const parts = t.kinds.map((k, i) => ({
      value: as === "share" ? ((p.kinds[i] ?? 0) * 100) / sum : (p.kinds[i] ?? 0),
      colour: fill(kindColour(k)),
    }));
    return {
      start: p.start,
      value: parts.reduce((s, x) => s + x.value, 0),
      inWindow: true,
      parts,
    };
  });
  const tick = (c: Column, i: number) => {
    const d = new Date(c.start * 1000);
    const prev = i > 0 ? new Date((cols[i - 1]?.start ?? 0) * 1000) : null;
    if (prev && prev.getUTCMonth() === d.getUTCMonth()) return null;
    return d.getUTCMonth() === 0 || i === 0
      ? `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`
      : (MONTH_NAMES[d.getUTCMonth()] ?? "");
  };
  const periodWords = (start: number) =>
    quarterly
      ? `Q${Math.floor(new Date(start * 1000).getUTCMonth() / 3) + 1} ${new Date(start * 1000).getUTCFullYear()}`
      : monthWords(start);
  const tip = (_: Column, i: number) => {
    const p = groups[i];
    if (!p) return null;
    const sum = Math.max(
      1,
      p.kinds.reduce((s, n) => s + n, 0),
    );
    const ranked = t.kinds
      .map((k, j) => ({ k, n: p.kinds[j] ?? 0 }))
      .filter((x) => x.n > 0)
      .sort((x, y) => y.n - x.n);
    return (
      <Tooltip
        title={periodWords(p.start)}
        rows={[
          { label: "Commits", value: grouped(p.commits), shape: "none" as const },
          ...ranked.slice(0, 6).map((x) => ({
            label: kindWord(x.k),
            value: as === "share" ? `${Math.round((x.n * 100) / sum)}%` : grouped(x.n),
            colour: fill(kindColour(x.k)),
          })),
        ]}
      />
    );
  };
  const c = a.classified;
  const told =
    c.commits > 0
      ? `Told by a prefix ${Math.round((c.prefix * 100) / c.commits)}%, by the first word ${Math.round((c.word * 100) / c.commits)}%, by the files changed ${Math.round((c.files * 100) / c.commits)}%.`
      : "";
  const max = Math.max(1, ...kinds.map((k) => k.commits));
  return (
    <>
      <Col w={560}>
        <SecHead
          title="Kinds of work"
          sub={`What each commit is, told from its own words. A column a ${quarterly ? "quarter" : "month"}.`}
          right={
            kinds.length > 0 ? (
              <Segmented
                label="Show as"
                value={as}
                onChange={setAs}
                options={[
                  { value: "commits", label: "Commits" },
                  { value: "share", label: "Share" },
                ]}
              />
            ) : undefined
          }
        />
        {kinds.length === 0 ? (
          <SectionState
            title="Too few commits say what they are"
            text="Over half the commits in this Window name no Kind, so the Kinds are left out."
            minHeight={240}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <Columns
              cols={cols}
              height={250}
              label="Commits by Kind over time"
              windowBand={false}
              tick={quarterly ? undefined : tick}
              tip={tip}
              unit={as === "share" ? "%" : ""}
              max={as === "share" ? 100 : undefined}
              fallback={560}
              onBrush={(i, j) => {
                const lo = groups[Math.min(i, j)];
                const hi = groups[Math.max(i, j)];
                if (lo && hi) zoom.zoom(lo.from, hi.to);
              }}
              onReset={zoom.reset}
            />
            {periods.length > 6 && (
              <Brush
                values={periods.map((p) => p.commits)}
                range={zoom.range}
                onChange={zoom.set}
                onReset={zoom.reset}
                label="Periods shown"
                words={(i) => monthWords(periods[i]?.start ?? 0)}
              />
            )}
          </div>
        )}
      </Col>
      <RuleV />
      <Col>
        {kinds.length > 0 && (
          <div className="flex flex-col">
            <Th>
              <Cell grow>Commit Kind</Cell>
              <Cell w={120}>Share of the Window</Cell>
              <Cell w={48} num>
                Commits
              </Cell>
              <Cell w={36} num>
                Share
              </Cell>
              {beforeTotal > 0 && <Cell w={64}>On last year</Cell>}
            </Th>
            <RuleH />
            <Rows label="Commit Kinds">
              {kinds.slice(0, 8).map((k) => {
                const pts =
                  beforeTotal > 0
                    ? points(
                        k.commits / Math.max(1, total),
                        (before.get(k.kind) ?? 0) / beforeTotal,
                      )
                    : null;
                return (
                  <Tr key={k.kind} small onClick={() => onKind(kindKey(k.kind))}>
                    <Cell grow className="gap-2">
                      <Swatch tone={kindColour(k.kind)} />
                      <span className="truncate t-body text-ink">{kindWord(k.kind)}</span>
                    </Cell>
                    <Cell w={120}>
                      <Meter value={k.commits} max={max} tone={kindColour(k.kind)} />
                    </Cell>
                    <Cell w={48} num className="t-body font-medium text-ink">
                      {grouped(k.commits)}
                    </Cell>
                    <Cell w={36} num className="t-body text-ink-3">
                      {Math.round((k.commits * 100) / Math.max(1, total))}%
                    </Cell>
                    {pts !== null && (
                      <Cell w={64}>
                        <Delta value={pts} unit={Math.abs(pts) === 1 ? " pt" : " pts"} />
                      </Cell>
                    )}
                  </Tr>
                );
              })}
            </Rows>
            <RuleH />
            <span className="px-2 pt-3 t-small text-ink-3">{told}</span>
          </div>
        )}
      </Col>
    </>
  );
}

const QUARTERLY_AFTER = 48;

const SCOPES_SHOWN = 7;

function Scopes({ a, onScope }: { a: Plus; onScope: (scope: string) => void }) {
  const t = a.over_time;
  const total = a.days.reduce((s, d) => s + d.reduce((x, n) => x + n, 0), 0);
  const rows = a.scopes.slice(0, SCOPES_SHOWN);
  const none = Math.max(0, total - a.scoped_commits);
  const max = Math.max(1, ...rows.map((r) => r.commits), none);
  const sparkOf = (scope: string) => {
    const i = t.scopes.indexOf(scope);
    return i === -1 ? null : monthly(t).map((p) => p.scopes[i] ?? 0);
  };
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Where the work went"
        sub="Commit Scopes, the parts of the code the commits name."
      />
      {rows.length === 0 ? (
        <SectionState
          title="No Commit Scopes"
          text="No commit in this Window names a part of the code, as in “fix(router): …”."
          minHeight={220}
        />
      ) : (
        <div className="flex flex-col">
          <Th>
            <Cell grow>Commit Scope</Cell>
            <Cell w={104}>A month each</Cell>
            <Cell w={120}>Share of the Window</Cell>
            <Cell w={48} num>
              Commits
            </Cell>
            <Cell w={36} num>
              Share
            </Cell>
          </Th>
          <RuleH />
          <Rows label="Commit Scopes">
            {rows.map((r) => {
              const spark = sparkOf(r.scope);
              return (
                <Tr key={r.scope} small onClick={() => onScope(r.scope)}>
                  <Cell grow>
                    <ScopeTag scope={r.scope} />
                  </Cell>
                  <Cell w={104}>
                    {spark && <Spark values={spark.slice(-13)} width={104} tone="past" />}
                  </Cell>
                  <Cell w={120}>
                    <Meter value={r.commits} max={max} />
                  </Cell>
                  <Cell w={48} num className="t-body font-medium text-ink">
                    {grouped(r.commits)}
                  </Cell>
                  <Cell w={36} num className="t-body text-ink-3">
                    {Math.round((r.commits * 100) / Math.max(1, total))}%
                  </Cell>
                </Tr>
              );
            })}
            {none > 0 && (
              <Tr small>
                <Cell grow className="t-body text-ink-3">
                  no scope
                </Cell>
                <Cell w={104} />
                <Cell w={120}>
                  <Meter value={none} max={max} tone="mist" />
                </Cell>
                <Cell w={48} num className="t-body font-medium text-ink">
                  {grouped(none)}
                </Cell>
                <Cell w={36} num className="t-body text-ink-3">
                  {Math.round((none * 100) / Math.max(1, total))}%
                </Cell>
              </Tr>
            )}
          </Rows>
          {a.scopes_total > rows.length && (
            <>
              <RuleH />
              <span className="flex min-h-9 items-center px-2 t-small text-ink-3">
                {grouped(a.scopes_total - rows.length)} more Commit Scopes
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function rebucket(
  buckets: CommitSizes["buckets"],
  bounds: readonly number[],
): CommitSizes["buckets"] {
  const out = [
    ...bounds.map((to, i) => ({
      from: i === 0 ? 1 : (bounds[i - 1] ?? 0) + 1,
      to: to as number | null,
      commits: 0,
    })),
    { from: (bounds.at(-1) ?? 0) + 1, to: null as number | null, commits: 0 },
  ];
  for (const b of buckets) {
    const target = out.find((o) => b.from >= o.from && (o.to === null || b.from <= o.to));
    if (target) target.commits += b.commits;
  }
  return out;
}

const SIZE_TONES = [
  "var(--brand-200)",
  "var(--brand-300)",
  "var(--brand-400)",
  "var(--brand-500)",
  "var(--brand-700)",
];

function Sizes({ lines, files }: { lines: CommitSizes | null; files: CommitSizes }) {
  const sizes = lines ?? files;
  const buckets = lines
    ? sizes.buckets.filter((b) => b.to === null || b.to > 0)
    : rebucket(files.buckets, [1, 3, 10, 50]);
  const unit = lines ? "lines" : "files";
  const sizeWords = (b: CommitSizes["buckets"][number]) =>
    b.to === null
      ? `Over ${grouped(b.from - 1)}`
      : b.from === b.to
        ? `${grouped(b.from)} ${b.from === 1 ? unit.slice(0, -1) : unit}`
        : `${grouped(b.from)} to ${grouped(b.to)}${b.from === 1 ? ` ${unit}` : ""}`;
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Commit size"
        sub={
          lines
            ? `Lines changed in a commit, in ${buckets.length} sizes.`
            : `Files changed in a commit, in ${buckets.length} sizes.`
        }
      />
      {sizes.commits === 0 ? (
        <SectionState title="No commits in this Window" minHeight={200} />
      ) : (
        <>
          <Donut
            label={`Commits by size: median ${grouped(sizes.median)} ${unit}`}
            figure={compact(sizes.median)}
            unit={`${unit}, median`}
            size={136}
            thick={20}
            parts={buckets.map((b, i) => ({
              label: sizeWords(b),
              value: b.commits,
              colour: SIZE_TONES[
                Math.min(
                  SIZE_TONES.length - 1,
                  Math.round((i * (SIZE_TONES.length - 1)) / Math.max(1, buckets.length - 1)),
                )
              ] as string,
            }))}
          />
          <Rows label="Commit size">
            <Kv label="The biggest 10% are over" value={`${grouped(sizes.p90)} ${unit}`} />
            <Kv
              label="Files in a commit"
              value={grouped(files.median)}
              aux={`median, ${grouped(files.p90)} at p90`}
            />
          </Rows>
        </>
      )}
    </div>
  );
}

const LANDED = ["The same day", "The next day", "2 to 3 days", "4 to 7 days"] as const;

function Landed({ a }: { a: Plus }) {
  const landed = a.landed ?? [];
  const total = landed.reduce((s, n) => s + n, 0);
  const tip = useTip();
  const later = landed[4] ?? 0;
  const cols = LANDED.map((label, i) => {
    const by = landed.slice(0, i + 1).reduce((s, n) => s + n, 0);
    return { label, added: landed[i] ?? 0, share: total > 0 ? (by * 100) / total : 0 };
  });
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="From written to landed"
        sub={
          total > 0
            ? `The share of commits on the Mainline within each wait. ${grouped(later)} commits, ${Math.round((later * 100) / total)}%, waited longer than a week.`
            : "How long a commit waited to reach the Mainline."
        }
      />
      {landed.length === 0 ? (
        <SectionState title="Comes with the next Build" minHeight={180} />
      ) : total === 0 ? (
        <SectionState title="No commits in this Window" minHeight={180} />
      ) : (
        <div
          className="flex gap-2"
          role="img"
          aria-label="Share of commits landed within each wait"
        >
          <div className="flex h-[168px] flex-col justify-between pb-0 text-end t-tick text-(--chart-tick)">
            <span>100%</span>
            <span>50%</span>
            <span>0%</span>
          </div>
          <div className="flex flex-1 flex-col">
            <div className="relative flex h-[168px] items-end gap-6 border-b border-(--chart-axis) px-3">
              <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-(--chart-grid)" />
              <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-(--chart-grid)" />
              {cols.map((c, i) => (
                <div
                  key={c.label}
                  tabIndex={0}
                  className="focus-ring relative flex h-full flex-1 flex-col items-center justify-end rounded-sm"
                  {...tip(
                    <Tooltip
                      title={c.label}
                      rows={[
                        {
                          label: "Landed by then",
                          value: `${Math.round(c.share)}%`,
                          colour: "var(--brand-300)",
                        },
                        {
                          label: i === 0 ? "Commits" : "More commits",
                          value: `${i === 0 ? "" : "+"}${grouped(c.added)}`,
                          colour: "var(--brand-300)",
                        },
                      ]}
                    />,
                  )}
                >
                  <span className="mb-1 t-small-m text-ink tabular-nums">
                    {Math.round(c.share)}%
                  </span>
                  <span
                    className="block w-full rounded-t-[3px] bg-brand-300"
                    style={{ height: `${Math.max(1, (c.share / 100) * 140)}px` }}
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-6 px-3 pt-1.5">
              {cols.map((c, i) => (
                <span key={c.label} className="flex flex-1 flex-col items-center text-center">
                  <span className="t-micro text-ink-2">{c.label}</span>
                  <span className="t-micro text-ink-3 tabular-nums">
                    {i === 0 ? `${grouped(c.added)} commits` : `+${grouped(c.added)}`}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Apart({ a }: { a: Plus }) {
  const x = a.apart;
  return (
    <div className="flex flex-col gap-5">
      <SecHead
        title="Counted apart"
        sub="Left out of the numbers above, or counted on their own."
      />
      {!x ? (
        <OneLine icon={Tag}>Bulk Commits: {grouped(a.sizes.bulk)}.</OneLine>
      ) : (
        <Rows label="Counted apart">
          <Kv label="Bot commits" value={grouped(x.bots)} />
          <Kv label="Merge commits" value={grouped(x.merges)} />
          <Kv
            label="Bulk Commits"
            value={grouped(x.bulk)}
            aux={`over ${grouped(a.sizes.max_changeset_size)} files each`}
          />
          <Kv
            label="Off the Mainline"
            value={grouped(x.off_mainline)}
            aux={
              x.off_mainline_people > 0
                ? `by ${grouped(x.off_mainline_people)} ${x.off_mainline_people === 1 ? "person" : "people"}`
                : undefined
            }
          />
        </Rows>
      )}
    </div>
  );
}

/** Activity while its answer is fetched. */
export function ActivitySkeleton() {
  return (
    <Sheet>
      <Section>
        <SkelLedger rows={5} />
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={140} h={15} />
          <SkelBars n={52} h={210} />
        </div>
      </Section>
      <Section last>
        <Col w={760}>
          <Skel w={120} h={15} />
          <Skel h={260} />
        </Col>
        <RuleV />
        <Col>
          <SkelRows n={5} avatar={false} />
        </Col>
      </Section>
    </Sheet>
  );
}
