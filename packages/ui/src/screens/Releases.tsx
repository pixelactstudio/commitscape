import { useState } from "react";
import { CalendarRange, GitCompareArrows, Hourglass, Tag as TagIcon } from "lucide-react";
import {
  NOT_IN_REPORT,
  OVERVIEW_TOP,
  TOP_MAX,
  type HostedReleases,
  type Overview,
  type ReleaseRow,
  type ReleaseSummary,
} from "@commitscape/data";
import { useData, useLazyData } from "../data";
import { date, grouped, many } from "../format";
import { Badge, Delta, Fact, Legend, Signed, Swatch, cx } from "../sheet/atoms";
import { MoreLink, Segmented } from "../sheet/controls";
import { Columns, Col, Hero, Ledger, RuleH, SecHead, Section, Kv, Rows } from "../sheet/layout";
import { ShareBar } from "../sheet/marks";
import { SectionState, Skel, SkelBars, SkelLedger, SkelRows } from "../sheet/states";
import {
  ago,
  filled,
  inSpan,
  listed,
  median,
  splitOf,
  stepOf,
  STEP_WORDS,
  stepTone,
  waitWords,
  YEAR,
  type StepKey,
} from "../releases/model";
import { Rhythm, type Measure } from "../releases/Rhythm";
import { Years } from "../releases/Years";
import { ReleasePage } from "../releases/ReleasePage";
import { UNRELEASED } from "../releases/picker";
import type { ScreenProps } from "./props";

const SHOWN = 10;
const RELEASES: Record<string, string | number> = { top: TOP_MAX, channel: "all" };

/** A step's mark: a diamond in the step's colour, filled for majors and minors, hollow for patches and pre-releases; dashed for the work no release holds yet. */
export function StepMark({ step, size = 12 }: { step: StepKey | "unreleased"; size?: number }) {
  if (step === "unreleased")
    return <Swatch shape="dashed" size={size - 2} colour="var(--color-text-tertiary)" />;
  return <Swatch shape={filled(step) ? "diamond" : "hollow"} size={size} tone={stepTone(step)} />;
}

/** The Releases screen: the main family's rhythm over the last 12 months as one lollipop per release, the tags newest first with the Unreleased work on top, the events of every year, the steps and how long work waits; or one release, when the address names it. */
export function ReleasesScreen(props: ScreenProps) {
  if (props.route.tag) return <ReleasePage {...props} tag={props.route.tag} />;
  return <ReleaseList {...props} />;
}

function ReleaseList({ meta, route, go }: ScreenProps) {
  const { data, error } = useData<HostedReleases>("/api/releases", RELEASES);
  const overview = useLazyData<Overview>("/api/overview", { window: "all", top: OVERVIEW_TOP });
  const recent = useLazyData<Overview>(data && data.tags.length === 0 ? "/api/overview" : null, {
    window: "1y",
    top: OVERVIEW_TOP,
  });
  const [measure, setMeasure] = useState<Measure>("commits");
  const [all, setAll] = useState(false);
  const pick = (tag: string) => go({ tag, base: undefined });
  if (error || !data) {
    return (
      <Section last>
        <SectionState
          kind="error"
          title="The releases could not be read"
          text={
            error === NOT_IN_REPORT
              ? "This Report was written before the Releases screen. Share it again with a newer commitscape to add it."
              : (error ?? undefined)
          }
        />
      </Section>
    );
  }
  const anchor = meta.anchor;
  const from = anchor - YEAR;
  const stable = listed(data.tags, false);
  const year = inSpan(data.tags, from, anchor);
  const before = inSpan(data.tags, from - YEAR, from);
  const pre = data.tags.filter(
    (t) => t.version && t.channel === "pre-release" && t.time > from && t.time <= anchor,
  ).length;
  const s = data.summary;
  const u = data.unreleased;
  const latest = stable[0];
  const typical = median(year.map((t) => t.commits));
  const patches = year.filter((t) => stepOf(t) === "patch").length;
  const quick = year.filter(
    (t) => stepOf(t) === "patch" && t.days_since_base !== null && t.days_since_base <= s.quick_days,
  ).length;
  const largest = [...year].sort((a, b) => b.commits - a.commits)[0];
  const withPre = route.channel === "all";
  const rows = listed(data.tags, withPre);
  const totals = overview.data?.totals;
  if (stable.length === 0 && data.tags.filter((t) => t.version).length === 0)
    return <NoTags meta={meta} totals={totals ?? null} onMain={recent.data?.commits ?? null} />;
  return (
    <div className="flex w-full flex-col">
      <Hero
        ledger={
          <Ledger
            label="Releases in 12 months"
            figure={grouped(year.length)}
            below={<Delta value={year.length - before.length} against="on the 12 months before" />}
            rows={[
              {
                label: "Typical gap",
                value:
                  s.typical_gap_days === null
                    ? "–"
                    : `${s.typical_gap_days} ${s.typical_gap_days === 1 ? "day" : "days"}`,
                aux:
                  s.typical_gap_days_all !== null && s.typical_gap_days_all !== s.typical_gap_days
                    ? `all time ${s.typical_gap_days_all}`
                    : undefined,
                explain:
                  "The middle gap between two release events in the last 12 months; tags within a day of each other are one event.",
              },
              {
                label: "Since the last",
                value:
                  s.since_last_days === null
                    ? "–"
                    : `${s.since_last_days} ${s.since_last_days === 1 ? "day" : "days"}`,
                aux: latest?.name,
              },
              {
                label: "A typical release",
                value: typical === null ? "–" : grouped(typical),
                aux: "commits",
              },
              {
                label: `Patched within ${s.quick_days} days`,
                value: quick === 0 ? "None" : grouped(quick),
                aux: `of ${grouped(patches)}`,
              },
              { label: "Pre-releases", value: grouped(pre) },
              { label: "Unreleased work", value: grouped(u?.commits ?? 0), aux: "commits" },
              { label: "Stable, all time", value: grouped(stable.length) },
            ]}
          />
        }
        head={
          <SecHead
            title="Release rhythm"
            sub="Every release of the last 12 months on the day it shipped; its height is what it brought."
            right={
              <Segmented
                label="Height"
                value={measure}
                options={[
                  { value: "commits", label: "Commits" },
                  { value: "people", label: "People" },
                ]}
                onChange={setMeasure}
              />
            }
          />
        }
        chart={
          year.length === 0 ? (
            <SectionState
              icon={TagIcon}
              title="No release in 12 months"
              text={
                latest
                  ? `The last was ${latest.name}, ${date(latest.time)}.`
                  : "No stable release yet."
              }
              minHeight={220}
            />
          ) : (
            <Rhythm
              tags={year}
              from={from}
              to={anchor}
              measure={measure}
              waiting={u?.commits ?? 0}
              onPick={pick}
            />
          )
        }
        foot={
          <Legend
            items={[
              ...(year.some((t) => stepOf(t) === "major")
                ? [{ label: "Major", tone: stepTone("major"), shape: "dot" as const }]
                : []),
              { label: "Minor", tone: stepTone("minor"), shape: "dot" as const },
              { label: "Patch", tone: stepTone("patch"), shape: "dot" as const },
              ...(u && u.commits > 0
                ? [
                    {
                      label: "Unreleased work",
                      colour: "var(--color-text-secondary)",
                      shape: "dashed" as const,
                    },
                  ]
                : []),
            ]}
          />
        }
        footRight={
          largest ? (
            <Fact
              label="Largest"
              value={`${grouped(largest.commits)} commits`}
              aux={largest.name}
            />
          ) : undefined
        }
      />
      <Section label="Releases">
        <Col>
          <SecHead
            title="Releases"
            sub={`Tags of the ${data.main_family ? `${data.main_family} ` : "main "}family, newest first.`}
            right={
              <Segmented
                label="Which tags"
                value={withPre ? "all" : "stable"}
                options={[
                  { value: "stable", label: "Stable" },
                  { value: "all", label: "With pre-releases" },
                ]}
                onChange={(v) => go({ channel: v === "all" ? "all" : undefined }, true)}
              />
            }
          />
          <ReleaseTable
            rows={all ? rows : rows.slice(0, SHOWN)}
            latest={latest?.name ?? null}
            unreleased={u}
            anchor={anchor}
            onPick={pick}
          />
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 px-2">
            <span className="t-small text-ink-3">
              {rows.length > SHOWN && !all
                ? `${grouped(rows.length - SHOWN)} more ${withPre ? "tags" : "releases"}`
                : `${many(rows.length, withPre ? "tag" : "release", withPre ? "tags" : "releases")}`}
            </span>
            <span className="flex items-center gap-6">
              <Legend
                items={[
                  { label: "Feature", tone: "violet" },
                  { label: "Fix", tone: "orange" },
                  { label: "Other", tone: "mist" },
                ]}
              />
              {rows.length > SHOWN && (
                <MoreLink onClick={() => setAll((a) => !a)}>
                  {all ? "Fewer" : `All ${grouped(rows.length)}`}
                </MoreLink>
              )}
            </span>
          </div>
        </Col>
      </Section>
      <Section label="Years and waiting" last>
        <Columns>
          <Col w={560}>
            <SecHead
              title="Every year"
              sub={
                s.years[0]
                  ? `Release events a year, since the first release in ${s.years[0].year}.`
                  : "Release events a year."
              }
              right={
                <Legend
                  items={[
                    { label: "Stable", tone: "brand" },
                    { label: "Pre-release", colour: "var(--brand-200)" },
                  ]}
                />
              }
            />
            {s.years.length === 0 ? (
              <SectionState
                icon={CalendarRange}
                title="No release events"
                text="A year gets a column once its first tag is read."
                minHeight={236}
              />
            ) : (
              <Years years={s.years} now={anchor} />
            )}
          </Col>
          <Col className="gap-8">
            <Steps year={year} stable={stable} />
            <Waits summary={s} />
          </Col>
        </Columns>
      </Section>
    </div>
  );
}

function ReleaseTable({
  rows,
  latest,
  unreleased,
  anchor,
  onPick,
}: {
  rows: readonly ReleaseRow[];
  latest: string | null;
  unreleased: HostedReleases["unreleased"];
  anchor: number;
  onPick: (tag: string) => void;
}) {
  return (
    <div className="flex w-full flex-col overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="flex h-7 items-center gap-4 px-2 t-th text-ink-3">
          <span className="w-[200px] shrink-0">Release</span>
          <span className="flex-1">Step</span>
          <span className="w-[60px] text-end">Commits</span>
          <span className="w-14 text-end">People</span>
          <span className="w-20 text-end whitespace-nowrap">First-timers</span>
          <span className="w-24 text-end">Kinds</span>
          <span className="w-24 text-end">Lines</span>
          <span className="w-14 text-end">Gap</span>
        </div>
        <Rows className="border-t border-rule">
          {unreleased && unreleased.commits > 0 && (
            <button
              type="button"
              onClick={() => onPick(UNRELEASED)}
              className="plain-button row-hover flex min-h-[52px] w-full items-center gap-4 bg-sunken px-2 text-start"
            >
              <span className="flex w-[200px] shrink-0 items-center gap-2.5">
                <StepMark step="unreleased" />
                <span className="flex flex-col">
                  <span className="t-body-m text-ink">Unreleased work</span>
                  <span className="t-small text-ink-3">
                    {unreleased.base
                      ? `since ${unreleased.base}${unreleased.base_time ? `, ${ago(unreleased.base_time, anchor)}` : ""}`
                      : "since the first commit"}
                  </span>
                </span>
              </span>
              <span className="flex-1 t-small text-ink-2">
                {unreleased.days_waiting !== null
                  ? `The oldest commit has waited ${many(unreleased.days_waiting, "day", "days")}.`
                  : "Waiting for the next release."}
              </span>
              <span className="w-[60px] text-end t-body-m text-ink tabular-nums">
                {grouped(unreleased.commits)}
              </span>
              <span className="w-14 text-end t-body text-ink tabular-nums">
                {grouped(unreleased.people)}
              </span>
              <span className="w-20 text-end t-body text-ink tabular-nums">
                {unreleased.first_time > 0 ? (
                  grouped(unreleased.first_time)
                ) : (
                  <span className="text-ink-4">–</span>
                )}
              </span>
              <span className="w-24" />
              <span className="w-24" />
              <span className="w-14 text-end t-body text-ink-4">–</span>
            </button>
          )}
          {rows.map((r) => {
            const step = stepOf(r);
            const split = splitOf(r.kinds);
            const total = split.feature + split.fix + split.other;
            return (
              <button
                key={r.name}
                type="button"
                onClick={() => onPick(r.name)}
                className="plain-button row-hover flex min-h-[52px] w-full items-center gap-4 rounded-md px-2 text-start"
              >
                <span className="flex w-[200px] shrink-0 items-center gap-2.5">
                  <StepMark step={step} />
                  <span className="flex min-w-0 flex-col">
                    <span
                      className={cx(
                        "truncate t-body-m",
                        step === "pre" ? "text-ink-2" : "text-ink",
                      )}
                    >
                      {r.name}
                    </span>
                    <span className="t-small text-ink-3">{date(r.time)}</span>
                  </span>
                </span>
                <span className="flex flex-1 items-center gap-1.5">
                  <Badge tone={stepTone(step)}>{STEP_WORDS[step]}</Badge>
                  {r.name === latest && <Badge outline>Latest</Badge>}
                </span>
                <span className="w-[60px] text-end t-body-m text-ink tabular-nums">
                  {grouped(r.commits)}
                </span>
                <span className="w-14 text-end t-body text-ink tabular-nums">
                  {grouped(r.people)}
                </span>
                <span className="w-20 text-end t-body text-ink tabular-nums">
                  {r.first_time > 0 ? grouped(r.first_time) : <span className="text-ink-4">–</span>}
                </span>
                <span className="flex w-24 justify-end">
                  {total > 0 ? (
                    <ShareBar
                      className="w-24"
                      parts={[
                        {
                          value: split.feature,
                          tone: "violet",
                          label: `${split.feature} features`,
                        },
                        { value: split.fix, tone: "orange", label: `${split.fix} fixes` },
                        { value: split.other, tone: "mist", label: `${split.other} other` },
                      ]}
                    />
                  ) : null}
                </span>
                <span className="flex w-24 justify-end">
                  {r.lines_added !== null ? (
                    <Signed added={r.lines_added} removed={r.lines_removed} short />
                  ) : (
                    <span className="t-body text-ink-4">–</span>
                  )}
                </span>
                <span className="w-14 text-end">
                  {r.days_since_base !== null ? (
                    <>
                      <span className="t-body text-ink tabular-nums">
                        {grouped(r.days_since_base)}
                      </span>
                      <span className="t-small text-ink-3"> d</span>
                    </>
                  ) : (
                    <span className="t-body text-ink-4">–</span>
                  )}
                </span>
              </button>
            );
          })}
        </Rows>
      </div>
    </div>
  );
}

function Steps({ year, stable }: { year: readonly ReleaseRow[]; stable: readonly ReleaseRow[] }) {
  const count = (k: StepKey) => year.filter((t) => stepOf(t) === k).length;
  const majors = count("major");
  const minors = count("minor");
  const patches = count("patch");
  const lastMajor = stable.find((t) => stepOf(t) === "major");
  const quick = year.filter(
    (t) => stepOf(t) === "patch" && t.days_since_base !== null && t.days_since_base <= 7,
  ).length;
  const head = <SecHead title="Steps" sub="Majors, minors and patches in the last 12 months." />;
  if (year.length === 0)
    return (
      <div className="flex flex-col gap-3">
        {head}
        <SectionState
          icon={GitCompareArrows}
          title="No steps to count"
          text="Steps are read from version tags such as v1.2.0."
          minHeight={112}
        />
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      {head}
      <ShareBar
        height={10}
        parts={[
          { value: majors, tone: stepTone("major"), label: "Majors" },
          { value: minors, tone: stepTone("minor"), label: "Minors" },
          { value: patches, tone: stepTone("patch"), label: "Patches" },
        ]}
      />
      <Rows>
        <StepRow
          step="major"
          n={majors}
          aux={lastMajor ? `the last was ${lastMajor.name}, ${date(lastMajor.time)}` : "none yet"}
        />
        <StepRow
          step="minor"
          n={minors}
          aux={
            minors > 1
              ? `every ${Math.max(1, Math.round(12 / minors))} ${Math.round(12 / minors) === 1 ? "month" : "months"}`
              : minors === 1
                ? "one this year"
                : "none this year"
          }
        />
        <StepRow
          step="patch"
          n={patches}
          aux={
            patches === 0
              ? "none this year"
              : quick === 0
                ? "none within 7 days of its release"
                : `${grouped(quick)} within 7 days of its release`
          }
        />
      </Rows>
    </div>
  );
}

function StepRow({ step, n, aux }: { step: StepKey; n: number; aux: string }) {
  return (
    <div className="flex h-9 items-center justify-between gap-3">
      <span className="flex items-center gap-2 t-body text-ink">
        <Swatch tone={stepTone(step)} />
        {STEP_WORDS[step]}
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className="t-body font-medium text-ink tabular-nums">{grouped(n)}</span>
        <span className="t-small text-ink-3">{aux}</span>
      </span>
    </div>
  );
}

function Waits({ summary }: { summary: ReleaseSummary }) {
  const w = summary.wait ?? null;
  return (
    <div className="flex flex-col gap-2">
      <SecHead
        title="How long work waits"
        sub="From a commit to the first stable release that holds it, over the last 12 months."
      />
      {w ? (
        <Rows>
          <Kv label="Typical wait" value={waitWords(w.median)} aux="median" />
          <Kv label="The slowest tenth" value={waitWords(w.p90)} aux="or more" />
          <Kv label="Longest" value={waitWords(w.longest)} aux={`before ${w.longest_tag}`} />
        </Rows>
      ) : (
        <SectionState
          icon={Hourglass}
          title="Nothing has waited for a release"
          text={
            summary.wait === undefined
              ? "The waits are read at the next Build."
              : "No stable release in the last 12 months to measure."
          }
          minHeight={112}
        />
      )}
    </div>
  );
}

function NoTags({
  meta,
  totals,
  onMain,
}: {
  meta: ScreenProps["meta"];
  totals: Overview["totals"] | null;
  onMain: number | null;
}) {
  const first = totals?.first_commit ?? null;
  return (
    <div className="flex w-full flex-col">
      <Hero
        ledger={
          <Ledger
            label="Releases in 12 months"
            figure={
              <>
                0<span className="ms-2 t-body tracking-normal text-ink-3">no tags</span>
              </>
            }
            rows={[
              { label: "Tags, all time", value: "0" },
              {
                label: "On main",
                value: onMain === null ? "–" : grouped(onMain),
                aux: "in 12 months",
              },
              {
                label: "Unreleased work",
                value: totals ? grouped(totals.commits) : "–",
                aux: "every commit",
              },
              { label: "First commit", value: first ? date(first) : "–" },
              { label: "People", value: totals ? grouped(totals.people) : "–" },
            ]}
          />
        }
        head={
          <SecHead
            title="Release rhythm"
            sub="Every release on the day it shipped; its height is what it brought."
          />
        }
        chart={
          <SectionState
            icon={TagIcon}
            title="No releases yet"
            text={`This repository has no version tags. Tag a commit and the rhythm starts here; until then every commit is Unreleased work.`}
            action={{ label: "How releases are read", href: "https://semver.org" }}
            minHeight={198}
          />
        }
        foot={
          first ? (
            <Fact
              label="Oldest unreleased commit"
              value={ago(first, meta.anchor).replace(" ago", "")}
              aux={`since ${date(first)}`}
            />
          ) : undefined
        }
      />
      <Section label="Releases">
        <Col>
          <SecHead title="Releases" sub="Tags of the main family, newest first." />
          <div className="flex w-full flex-col overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="flex h-7 items-center gap-4 px-2 t-th text-ink-3">
                <span className="w-[200px] shrink-0">Release</span>
                <span className="flex-1" />
                <span className="w-[60px] text-end">Commits</span>
                <span className="w-14 text-end">People</span>
                <span className="w-20 text-end whitespace-nowrap">First-timers</span>
                <span className="w-14 text-end">Gap</span>
              </div>
              <div className="flex min-h-[52px] items-center gap-4 border-t border-rule bg-sunken px-2">
                <span className="flex w-[200px] shrink-0 items-center gap-2.5">
                  <StepMark step="unreleased" />
                  <span className="flex flex-col">
                    <span className="t-body-m text-ink">Unreleased work</span>
                    <span className="t-small text-ink-3">
                      {first ? `since the first commit, ${date(first)}` : "since the first commit"}
                    </span>
                  </span>
                </span>
                <span className="flex-1 t-small text-ink-2">
                  Every commit on main still waits for its first release.
                </span>
                <span className="w-[60px] text-end t-body-m text-ink tabular-nums">
                  {totals ? grouped(totals.commits) : "–"}
                </span>
                <span className="w-14 text-end t-body text-ink tabular-nums">
                  {totals ? grouped(totals.people) : "–"}
                </span>
                <span className="w-20 text-end t-body text-ink-4">–</span>
                <span className="w-14 text-end t-body text-ink-4">–</span>
              </div>
            </div>
          </div>
        </Col>
      </Section>
      <Section label="Years and waiting" last>
        <Columns>
          <Col w={560}>
            <SecHead title="Every year" sub="Release events a year." />
            <SectionState
              icon={CalendarRange}
              title="No release events"
              text="A year gets a column once its first tag is read."
              minHeight={236}
            />
          </Col>
          <Col className="gap-8">
            <div className="flex flex-col gap-3">
              <SecHead title="Steps" sub="Majors, minors and patches in the last 12 months." />
              <SectionState
                icon={GitCompareArrows}
                title="No steps to count"
                text="Steps are read from version tags such as v1.2.0."
                minHeight={112}
              />
            </div>
            <div className="flex flex-col gap-2">
              <SecHead
                title="How long work waits"
                sub="From a commit to the first stable release that holds it."
              />
              <SectionState
                icon={Hourglass}
                title="Nothing has waited for a release"
                text="With no releases there is no wait to measure."
                minHeight={112}
              />
            </div>
          </Col>
        </Columns>
      </Section>
    </div>
  );
}

/** The Releases screen while its tags are read: the hero, the list and the years in their shape. */
export function ReleasesSkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-10 px-4 py-8 sm:px-sheet-pad lg:flex-row">
        <SkelLedger rows={7} />
        <div className="flex flex-1 flex-col gap-4">
          <Skel w={160} h={16} />
          <SkelBars n={18} h={240} />
        </div>
      </div>
      <RuleH />
      <div className="flex flex-col gap-3 px-4 py-8 sm:px-sheet-pad">
        <Skel w={120} h={16} />
        <SkelRows n={8} avatar={false} />
      </div>
    </div>
  );
}
